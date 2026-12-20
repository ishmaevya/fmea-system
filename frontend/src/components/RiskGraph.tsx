import { useMemo } from "react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { ActionPriority, RevisionGraph } from "../api/types";
import "@xyflow/react/dist/style.css";
import "./RiskGraph.css";

interface RiskNodeData extends Record<string, unknown> {
  code: string;
  failureMode: string;
  rpn: number;
  priority: ActionPriority;
}

type RiskNode = Node<RiskNodeData, "risk">;

function RiskNodeCard({ data }: NodeProps<RiskNode>) {
  return (
    <div className={`risk-node risk-node-${data.priority}`}>
      <Handle type="target" position={Position.Top} />
      <div className="risk-node-code">{data.code}</div>
      <div className="risk-node-mode">{data.failureMode}</div>
      <div className="risk-node-rpn">RPN {data.rpn}</div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { risk: RiskNodeCard };

const NODE_WIDTH = 220;
const NODE_HEIGHT = 110;

function layoutNodes(nodes: RiskNode[], edges: Edge[]): RiskNode[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "TB", nodesep: 50, ranksep: 80, marginx: 20, marginy: 20 });
  nodes.forEach((node) => g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT }));
  edges.forEach((edge) => g.setEdge(edge.source, edge.target));
  dagre.layout(g);
  return nodes.map((node) => {
    const pos = g.node(node.id);
    return {
      ...node,
      position: { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 },
      targetPosition: Position.Top,
      sourcePosition: Position.Bottom,
    };
  });
}

interface RiskGraphProps {
  graph: RevisionGraph;
}

export function RiskGraph({ graph }: RiskGraphProps) {
  const nodes = useMemo<RiskNode[]>(
    () =>
      graph.nodes.map((node) => ({
        id: String(node.id),
        type: "risk",
        position: { x: 0, y: 0 },
        data: {
          code: node.component_code,
          failureMode: node.failure_mode,
          rpn: node.rpn,
          priority: node.action_priority,
        },
      })),
    [graph.nodes],
  );

  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((edge) => ({
        id: String(edge.id),
        source: String(edge.source),
        target: String(edge.target),
        label: edge.relation_type_display,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed },
        className: `risk-edge risk-edge-${edge.relation_type}`,
      })),
    [graph.edges],
  );

  const layoutedNodes = useMemo(() => layoutNodes(nodes, edges), [nodes, edges]);

  return (
    <div className="risk-graph">
      <ReactFlow
        nodes={layoutedNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
      >
        <Background gap={20} size={1} />
        <Controls />
      </ReactFlow>
    </div>
  );
}

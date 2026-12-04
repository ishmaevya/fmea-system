import { useMemo } from "react";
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
      <Handle type="target" position={Position.Left} />
      <div className="risk-node-code">{data.code}</div>
      <div className="risk-node-mode">{data.failureMode}</div>
      <div className="risk-node-rpn">RPN {data.rpn}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { risk: RiskNodeCard };

interface RiskGraphProps {
  graph: RevisionGraph;
}

export function RiskGraph({ graph }: RiskGraphProps) {
  const nodes = useMemo<RiskNode[]>(
    () =>
      graph.nodes.map((node, index) => ({
        id: String(node.id),
        type: "risk",
        position: {
          x: (index % 4) * 280,
          y: Math.floor(index / 4) * 160,
        },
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

  return (
    <div className="risk-graph">
      <ReactFlow
        nodes={nodes}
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

import { Badge } from "react-bootstrap";
import type {
  ActionPriority,
  Criticality,
  ProductStatus,
  RevisionStatus,
} from "../api/types";
import {
  actionPriorityLabels,
  criticalityLabels,
  productStatusLabels,
  revisionStatusLabels,
} from "../utils/format";

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return (
    <Badge bg={status === "active" ? "success" : "secondary"}>
      {productStatusLabels[status]}
    </Badge>
  );
}

export function RevisionStatusBadge({ status }: { status: RevisionStatus }) {
  const variants: Record<RevisionStatus, string> = {
    draft: "secondary",
    review: "warning",
    approved: "success",
    archived: "dark",
  };
  return <Badge bg={variants[status]}>{revisionStatusLabels[status]}</Badge>;
}

export function CriticalityBadge({ criticality }: { criticality: Criticality }) {
  const variants: Record<Criticality, string> = {
    low: "secondary",
    medium: "info",
    high: "warning",
    critical: "danger",
  };
  return (
    <Badge bg={variants[criticality]}>{criticalityLabels[criticality]}</Badge>
  );
}

export function ActionPriorityBadge({
  priority,
}: {
  priority: ActionPriority;
}) {
  const variants: Record<ActionPriority, string> = {
    low: "success",
    medium: "warning",
    high: "danger",
    critical: "dark",
  };
  return (
    <Badge bg={variants[priority]}>{actionPriorityLabels[priority]}</Badge>
  );
}

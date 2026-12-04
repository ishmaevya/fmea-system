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
import "./StatusBadges.css";

export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  return (
    <span className={`status-badge status-${status}`}>
      {productStatusLabels[status]}
    </span>
  );
}

export function RevisionStatusBadge({ status }: { status: RevisionStatus }) {
  return (
    <span className={`status-badge status-${status}`}>
      {revisionStatusLabels[status]}
    </span>
  );
}

export function CriticalityBadge({ criticality }: { criticality: Criticality }) {
  return (
    <span className={`status-badge status-${criticality}`}>
      {criticalityLabels[criticality]}
    </span>
  );
}

export function ActionPriorityBadge({
  priority,
}: {
  priority: ActionPriority;
}) {
  return (
    <span className={`status-badge status-${priority}`}>
      {actionPriorityLabels[priority]}
    </span>
  );
}

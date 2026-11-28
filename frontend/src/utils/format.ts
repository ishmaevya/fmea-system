import type {
  ActionPriority,
  Criticality,
  ProductStatus,
  RevisionStatus,
} from "../api/types";

export const productStatusLabels: Record<ProductStatus, string> = {
  active: "Активное",
  archived: "Архивное",
};

export const revisionStatusLabels: Record<RevisionStatus, string> = {
  draft: "Черновик",
  review: "На проверке",
  approved: "Утверждена",
  archived: "Архивная",
};

export const criticalityLabels: Record<Criticality, string> = {
  low: "Низкая",
  medium: "Средняя",
  high: "Высокая",
  critical: "Критическая",
};

export const actionPriorityLabels: Record<ActionPriority, string> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  critical: "Критический",
};

export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatBytes(value: number): string {
  if (value < 1024) {
    return `${value} Б`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} КБ`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} МБ`;
}

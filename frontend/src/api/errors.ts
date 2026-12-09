import { AxiosError } from "axios";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractMessage(value: unknown): string | null {
  if (typeof value === "string") {
    const message = value.trim();
    return message || null;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    const message = value[0].trim();
    return message || null;
  }
  if (isRecord(value)) {
    for (const key of ["message", "detail", "error"]) {
      const nested = value[key];
      if (typeof nested === "string" && nested.trim()) {
        return nested.trim();
      }
    }
  }
  return null;
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof AxiosError)) {
    // WebLLM rejects with a plain string (err.toString() from the worker),
    // so accept strings and message-like objects in addition to Error.
    return extractMessage(error) ?? "Неизвестная ошибка";
  }

  const data: unknown = error.response?.data;
  if (isRecord(data)) {
    const detail = extractMessage(data.detail);
    if (detail) {
      return detail;
    }
    for (const value of Object.values(data)) {
      const message = extractMessage(value);
      if (message) {
        return message;
      }
    }
  }

  return error.message || "Ошибка запроса";
}

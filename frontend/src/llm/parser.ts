import type { SuggestionResponse } from "../api/types";

export type LlmSuggestion = SuggestionResponse["suggestions"][number];

export interface ParsedLlmSuggestions {
  suggestions: LlmSuggestion[];
  rawResponse: string;
}

type JsonRecord = Record<string, unknown>;

const DEFAULT_SOURCE_REFERENCE =
  "Локальная модель WebLLM (проверить инженером)";

const COPIED_TEMPLATE_PHRASES = [
  "Потеря герметичности корпуса",
  "Деградация уплотнительного кольца",
  "Попадание жидкости в электронный блок",
];

function isTemplateText(value: string): boolean {
  return (
    /<[^>]+>/.test(value) ||
    COPIED_TEMPLATE_PHRASES.some((phrase) => value.includes(phrase))
  );
}

function isCopiedTemplate(suggestion: LlmSuggestion): boolean {
  return [
    suggestion.failure_mode,
    suggestion.failure_cause,
    suggestion.failure_effect,
    suggestion.recommended_action,
  ].some(isTemplateText);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(record: JsonRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return undefined;
}

function firstValue(record: JsonRecord, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) {
      return record[key];
    }
  }

  return undefined;
}

function normalizeScore(value: unknown): number {
  const numericValue =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value.replace(",", "."))
        : Number.NaN;

  if (!Number.isFinite(numericValue)) {
    return 5;
  }

  return Math.min(10, Math.max(1, Math.round(numericValue)));
}

function normalizeSuggestion(
  value: unknown,
  fallbackSourceReference: string,
): LlmSuggestion | null {
  if (!isRecord(value)) {
    return null;
  }

  const failureMode = firstString(value, [
    "failure_mode",
    "failureMode",
    "mode",
  ]);

  if (!failureMode) {
    return null;
  }

  const failureCause = firstString(value, [
    "failure_cause",
    "failureCause",
    "cause",
    "root_cause",
  ]);
  const failureEffect = firstString(value, [
    "failure_effect",
    "failureEffect",
    "patient_effect",
    "effect",
  ]);

  return {
    failure_mode: failureMode,
    failure_cause: failureCause || "Причина не указана моделью",
    failure_effect: failureEffect || "Последствие не указано моделью",
    severity: normalizeScore(firstValue(value, ["severity", "sev", "s"])),
    occurrence: normalizeScore(
      firstValue(value, ["occurrence", "probability", "likelihood", "occ", "o"]),
    ),
    detection: normalizeScore(
      firstValue(value, ["detection", "detectability", "det", "d"]),
    ),
    recommended_action:
      firstString(value, [
        "recommended_action",
        "recommendedAction",
        "recommendation",
        "action",
      ]) || "Проверить риск и определить корректирующее действие",
    source_reference:
      firstString(value, [
        "source_reference",
        "sourceReference",
        "source",
      ]) || fallbackSourceReference,
  };
}

function extractBalancedJson(
  text: string,
  startIndex: number,
): string | null {
  const opening = text[startIndex];

  if (opening !== "[" && opening !== "{") {
    return null;
  }

  const closing = opening === "[" ? "]" : "}";
  let depth = 0;
  let isInsideString = false;
  let isEscaped = false;

  for (let index = startIndex; index < text.length; index += 1) {
    const character = text[index];

    if (isInsideString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (character === "\\") {
        isEscaped = true;
      } else if (character === '"') {
        isInsideString = false;
      }

      continue;
    }

    if (character === '"') {
      isInsideString = true;
      continue;
    }

    if (character === opening) {
      depth += 1;
      continue;
    }

    if (character === closing) {
      depth -= 1;

      if (depth === 0) {
        return text.slice(startIndex, index + 1);
      }
    }
  }

  return null;
}

function parseJsonCandidates(text: string): unknown[] {
  const candidates: unknown[] = [];
  const starts = text.matchAll(/[[{]/g);

  for (const match of starts) {
    if (match.index === undefined) {
      continue;
    }

    const jsonSlice = extractBalancedJson(text, match.index);

    if (!jsonSlice) {
      continue;
    }

    try {
      candidates.push(JSON.parse(jsonSlice));
    } catch {
      continue;
    }
  }

  return candidates;
}

function getSuggestionArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) {
    return value;
  }

  if (isRecord(value) && Array.isArray(value.suggestions)) {
    return value.suggestions;
  }

  return null;
}

export function parseLlmSuggestions(
  rawResponse: string,
  fallbackSourceReference = DEFAULT_SOURCE_REFERENCE,
): ParsedLlmSuggestions {
  for (const candidate of parseJsonCandidates(rawResponse)) {
    const suggestionArray = getSuggestionArray(candidate);

    if (!suggestionArray) {
      continue;
    }

    const suggestions = suggestionArray
      .map((value) => normalizeSuggestion(value, fallbackSourceReference))
      .filter((value): value is LlmSuggestion => value !== null)
      .filter((value) => !isCopiedTemplate(value));

    if (suggestions.length > 0) {
      return {
        suggestions,
        rawResponse,
      };
    }
  }

  return {
    suggestions: [],
    rawResponse,
  };
}

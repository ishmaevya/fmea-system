import type { SuggestionResponse } from "../api/types";

export type LlmSuggestion = SuggestionResponse["suggestions"][number];

export interface ParsedLlmSuggestions {
  suggestions: LlmSuggestion[];
  rawResponse: string;
}

type JsonRecord = Record<string, unknown>;

const DEFAULT_SOURCE_REFERENCE =
  "Локальная модель WebLLM (проверить инженером)";

// Small models occasionally slip into another language (mostly CJK) or echo
// field labels inside values ("Причина: ..."). Both make the card unreadable,
// so the parser normalizes text before building a suggestion.
const INVISIBLE_CHARACTERS = /[\u200B-\u200D\uFEFF]/g;
const FOREIGN_SCRIPT_CHARACTERS =
  /[\u3000\u3001-\u303F\u3040-\u30FF\u3100-\u312F\u31A0-\u31BF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60\uFF66-\uFF9F]/g;

const FIELD_LABELS =
  "(?:вид\\s+отказа|название(?:\\s+отказа)?|причин[аы](?:\\s+отказа)?|последстви[ея]|воздействие|эффект|рекомендаци[яи]|действие|failure\\s*mode|cause|effect|recommendation|action)";
const LEADING_FIELD_LABEL = new RegExp(
  `^\\s*${FIELD_LABELS}\\s*[:：]\\s*`,
  "i",
);
const INLINE_FIELD_LABEL = new RegExp(
  `([.;!?]\\s+)${FIELD_LABELS}\\s*[:：]\\s*`,
  "gi",
);

function cleanText(value: string): string {
  let result = value
    .replace(INVISIBLE_CHARACTERS, "")
    .replace(FOREIGN_SCRIPT_CHARACTERS, (character) =>
      character === "\u3000" ? " " : "",
    )
    .replace(INLINE_FIELD_LABEL, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    // Small models occasionally distort common technical words. Normalize the
    // most frequent artifacts so cards stay readable and duplicates still match.
    .replace(/вентаци/gi, "вентиляци")
    .replace(/влжност/gi, "влажност")
    .replace(/всплойк/gi, "всплеск")
    .trim();

  while (LEADING_FIELD_LABEL.test(result)) {
    result = result.replace(LEADING_FIELD_LABEL, "").trim();
  }

  return result;
}

function hasPlaceholder(value: string): boolean {
  return /<[^>]+>/.test(value);
}

function hasUnresolvedPlaceholder(suggestion: LlmSuggestion): boolean {
  return [
    suggestion.failure_mode,
    suggestion.failure_cause,
    suggestion.failure_effect,
    suggestion.recommended_action,
  ].some(hasPlaceholder);
}

function normalizeForComparison(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string): Set<string> {
  return new Set(
    normalizeForComparison(value)
      .split(" ")
      .filter((token) => token.length >= 3),
  );
}

function jaccardSimilarity(left: string, right: string): number {
  const leftTokens = tokenize(left);
  const rightTokens = tokenize(right);

  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      intersection += 1;
    }
  }

  return intersection / (leftTokens.size + rightTokens.size - intersection);
}

function buildCharTrigrams(value: string): Set<string> {
  const normalized = value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const trigrams = new Set<string>();

  for (let index = 0; index < normalized.length - 2; index += 1) {
    const trigram = normalized.slice(index, index + 3);
    if (trigram.trim().length >= 2) {
      trigrams.add(trigram);
    }
  }

  return trigrams;
}

function trigramContainment(left: string, right: string): number {
  const leftTrigrams = buildCharTrigrams(left);
  const rightTrigrams = buildCharTrigrams(right);

  if (leftTrigrams.size === 0 || rightTrigrams.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const trigram of leftTrigrams) {
    if (rightTrigrams.has(trigram)) {
      intersection += 1;
    }
  }

  return intersection / Math.min(leftTrigrams.size, rightTrigrams.size);
}

function effectRestatesMode(mode: string, effect: string): boolean {
  const normalizedMode = normalizeForComparison(mode);
  const normalizedEffect = normalizeForComparison(effect);

  if (!normalizedMode) {
    return false;
  }

  if (normalizedEffect.includes(normalizedMode)) {
    return true;
  }

  const modeTokens = tokenize(mode);
  if (modeTokens.size === 0) {
    return false;
  }

  const effectTokens = tokenize(effect);
  let hits = 0;
  for (const token of modeTokens) {
    if (effectTokens.has(token)) {
      hits += 1;
    }
  }

  return hits / modeTokens.size >= 0.8;
}

function causeRestatesMode(mode: string, cause: string): boolean {
  const normalizedMode = normalizeForComparison(mode);
  const normalizedCause = normalizeForComparison(cause);

  if (!normalizedMode || !normalizedCause) {
    return false;
  }

  if (normalizedMode === normalizedCause) {
    return true;
  }

  const modeTokens = tokenize(mode);
  const causeTokens = tokenize(cause);

  if (modeTokens.size === 0) {
    return false;
  }

  // Only treat a cause as a restatement when it is almost the same length as
  // the mode. A longer cause that explains the mechanism is valid even if it
  // repeats the mode name.
  if (causeTokens.size > modeTokens.size + 2) {
    return false;
  }

  let hits = 0;
  for (const token of modeTokens) {
    if (causeTokens.has(token)) {
      hits += 1;
    }
  }

  return hits / modeTokens.size >= 0.85;
}

function hasRedundantEffect(suggestion: LlmSuggestion): boolean {
  if (effectRestatesMode(suggestion.failure_mode, suggestion.failure_effect)) {
    return true;
  }

  return (
    trigramContainment(suggestion.failure_cause, suggestion.failure_effect) >=
    0.6
  );
}

// Small models sometimes cut the cause mid-sentence ("Проблемы с термостатом,
// вызванные"). Such a card cannot be shown to an engineer, so drop it.
const DANGLING_CAUSE_SUFFIX =
  /(?:вызванн(?:ые|ый|ого|ыми|ая|ое)|приводящ(?:ие|ий|его|ими|ая|ее)|котор(?:ые|ый|ая|ое|ого|ых)|из-за|вследствие|что|при|для|и|или|ибо)\s*$/i;

function hasDanglingCause(suggestion: LlmSuggestion): boolean {
  const cause = suggestion.failure_cause.trim();

  if (!cause) {
    return true;
  }

  if (DANGLING_CAUSE_SUFFIX.test(cause)) {
    return true;
  }

  return /[,:;–—-]\s*$/.test(cause);
}

function getSuggestionRisk(suggestion: LlmSuggestion): number {
  return (
    suggestion.severity * suggestion.occurrence * suggestion.detection
  );
}

function isNearDuplicate(
  left: LlmSuggestion,
  right: LlmSuggestion,
): boolean {
  const leftMode = normalizeForComparison(left.failure_mode);
  const rightMode = normalizeForComparison(right.failure_mode);

  if (leftMode === rightMode) {
    return true;
  }

  if (jaccardSimilarity(leftMode, rightMode) >= 0.7) {
    return true;
  }

  if (
    jaccardSimilarity(left.failure_mode, right.failure_cause) >= 0.7 ||
    jaccardSimilarity(right.failure_mode, left.failure_cause) >= 0.7
  ) {
    return true;
  }

  // Same mechanism and same consequence with a slightly reworded title is
  // still the same card; merge it instead of showing near-identical rows.
  return (
    jaccardSimilarity(left.failure_cause, right.failure_cause) >= 0.75 &&
    jaccardSimilarity(left.failure_effect, right.failure_effect) >= 0.75
  );
}

function dedupeSuggestions(suggestions: LlmSuggestion[]): LlmSuggestion[] {
  const unique: LlmSuggestion[] = [];

  for (const suggestion of suggestions) {
    const duplicateIndex = unique.findIndex((existing) =>
      isNearDuplicate(existing, suggestion),
    );

    if (duplicateIndex === -1) {
      unique.push(suggestion);
      continue;
    }

    if (
      getSuggestionRisk(suggestion) >
      getSuggestionRisk(unique[duplicateIndex])
    ) {
      unique[duplicateIndex] = suggestion;
    }
  }

  return unique;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(record: JsonRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string" && value.trim()) {
      const cleaned = cleanText(value);

      if (cleaned) {
        return cleaned;
      }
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
    // The model sometimes invents a source or copies the RAG report. The
    // source is always the local model itself and must be verified by an
    // engineer, so ignore whatever the model wrote.
    source_reference: fallbackSourceReference || DEFAULT_SOURCE_REFERENCE,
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

    const normalizedSuggestions = suggestionArray
      .map((value) => normalizeSuggestion(value, fallbackSourceReference))
      .filter((value): value is LlmSuggestion => value !== null)
      .filter((value) => !hasUnresolvedPlaceholder(value))
      .filter((value) => {
        if (hasDanglingCause(value)) {
          console.warn(
            "[WebLLM] dropped suggestion with dangling cause",
            value.failure_mode,
          );
          return false;
        }
        return true;
      })
      .filter((value) => {
        if (causeRestatesMode(value.failure_mode, value.failure_cause)) {
          console.warn(
            "[WebLLM] dropped suggestion whose cause restates the mode",
            value.failure_mode,
          );
          return false;
        }
        return true;
      })
      .filter((value) => {
        if (hasRedundantEffect(value)) {
          console.warn(
            "[WebLLM] dropped suggestion with redundant effect",
            value.failure_mode,
          );
          return false;
        }
        return true;
      });

    const suggestions = dedupeSuggestions(normalizedSuggestions);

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

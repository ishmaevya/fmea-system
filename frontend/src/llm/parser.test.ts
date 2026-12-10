import { describe, expect, it } from "vitest";

import { parseLlmSuggestions } from "./parser";

const baseSuggestion = {
  failure_mode: "Перегрев нагревателя",
  failure_cause:
    "Заклинивание термостата не размыкает цепь нагрева при достижении заданной температуры.",
  failure_effect:
    "Повышается температура вдыхаемой смеси и возможен ожог дыхательных путей.",
  severity: 8,
  occurrence: 4,
  detection: 6,
  recommended_action:
    "Проверить и заменить термостат, затем проконтролировать температуру на выходе.",
  source_reference: "FDA MAUDE report 1234567-2025-12345",
};

function toResponse(suggestions: unknown[]): string {
  return JSON.stringify(suggestions);
}

describe("parseLlmSuggestions", () => {
  it("always uses the fixed local-model source reference", () => {
    const parsed = parseLlmSuggestions(toResponse([baseSuggestion]));

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].source_reference).toBe(
      "Локальная модель WebLLM (проверить инженером)",
    );
  });

  it("drops a card whose cause only restates the failure mode", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_mode: "Перегрев нагревателя",
          failure_cause: "Перегрев нагревателя",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(0);
  });

  it("keeps a card whose cause explains the mechanism", () => {
    const parsed = parseLlmSuggestions(toResponse([baseSuggestion]));

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_mode).toBe("Перегрев нагревателя");
  });
});

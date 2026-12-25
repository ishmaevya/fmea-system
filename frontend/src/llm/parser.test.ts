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

  it("keeps a cause that repeats the mode name and adds the mechanism", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_mode: "Перегрев нагревателя",
          failure_cause:
            "Перегрев нагревателя из-за заклинивания термостата, который не размыкает цепь.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_cause).toContain("заклинивания");
  });

  it("drops a cause that only extends the mode with filler", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_mode: "Перегрев нагревателя",
          failure_cause: "Перегрев нагревателя происходит",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(0);
  });

  it("replaces English words leaked into Russian text", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_effect:
            "Потенциальная overheating, что может повредить окружающие компоненты.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_effect).toContain("перегрев");
    expect(parsed.suggestions[0].failure_effect).not.toMatch(/[A-Za-z]/);
  });

  it("drops a card copied from the prompt template", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          failure_mode: "Пример отказа динамика или цепи сигнализации",
          failure_cause:
            "Пример причины, полностью объясняющей механизм отказа динамика.",
          failure_effect:
            "Пример последствия для пациента, оператора или устройства.",
          severity: 6,
          occurrence: 7,
          detection: 4,
          recommended_action:
            "Проверить и заменить пример компонента при подтверждении отказа.",
          source_reference: "Similar incidents from FDA MAUDE knowledge base",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(0);
  });

  it("keeps cards that use 'например' or 'примерно' as normal words", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_effect:
            "Температура смеси растёт, например при работе на максимальной мощности.",
        },
        {
          ...baseSuggestion,
          failure_mode: "Недостаточный нагрев",
          failure_cause:
            "Нагревательный элемент деградирует, примерно половина мощности теряется.",
          failure_effect:
            "Вдыхаемая смесь остаётся холодной и раздражает дыхательные пути.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(2);
  });

  it("normalizes words the model garbled during live runs", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_effect:
            "Неполадка в работе блока управления, отировка динамика или цепи сигнализации.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_effect).toContain("отказ динамика");
    expect(parsed.suggestions[0].failure_effect).not.toContain("отировка");
  });

  it("fixes the garbled 'сила реле' phrase", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_cause:
            "Сила реле или тиристор отказала, что привело к прекращению нагрева.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_cause).toContain("силовое реле");
  });

  it("cleans hyphen artifacts and repeated signal wording", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        {
          ...baseSuggestion,
          failure_cause:
            "Потеря контактов на дорожках PCB-платы блока управления.",
          failure_effect:
            "Невозможность нормальной передачи сигнальных сигналов между компонентами.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_cause).toContain("дорожках платы");
    expect(parsed.suggestions[0].failure_cause).not.toContain("-платы");
    expect(parsed.suggestions[0].failure_effect).toContain("передачи сигналов");
    expect(parsed.suggestions[0].failure_effect).not.toContain(
      "сигнальных сигналов",
    );
  });

  it("salvages cards whose keys are unquoted or have trailing commas", () => {
    const raw = `[{failure_mode: "Недостаточное увлажнение", transitional_cause: "Пустая камера увлажнителя не поставляет воду.", severity: 6, occurrence: 5, detection: 3, recommended_action: "Заполнить камеру водой.",},]`;

    const parsed = parseLlmSuggestions(raw);

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_mode).toBe("Недостаточное увлажнение");
    expect(parsed.suggestions[0].failure_cause).toBe(
      "Пустая камера увлажнителя не поставляет воду.",
    );
    expect(parsed.suggestions[0].severity).toBe(6);
  });

  it("salvages complete cards from a truncated JSON array", () => {
    const raw = `[{"failure_mode": "Перегрев нагревателя", "failure_cause": "Заклинивание термостата не размыкает цепь.", "failure_effect": "Температура смеси растёт и обжигает дыхательные пути.", "severity": 8, "occurrence": 4, "detection": 6, "recommended_action": "Заменить термостат."}, {"failure_mode": "Недогрев смеси", "failure_cause": "Деградация`;

    const parsed = parseLlmSuggestions(raw);

    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.suggestions[0].failure_mode).toBe("Перегрев нагревателя");
  });

  it("collapses duplicate cards and keeps the distinct one", () => {
    const parsed = parseLlmSuggestions(
      toResponse([
        baseSuggestion,
        baseSuggestion,
        {
          failure_mode: "Перегрев корпуса",
          failure_cause:
            "Накипь на теплообменнике ухудшает отвод тепла и повышает температуру корпуса.",
          failure_effect:
            "Корпус становится горячим и может обжечь оператора при касании.",
          severity: 8,
          occurrence: 3,
          detection: 5,
          recommended_action:
            "Очистить теплообменник от накипи и проверить температуру корпуса.",
        },
      ]),
    );

    expect(parsed.suggestions).toHaveLength(2);
  });
});

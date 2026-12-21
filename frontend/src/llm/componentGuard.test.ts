import { describe, expect, it, vi } from "vitest";

import { filterSuggestionsForComponent } from "./componentGuard";
import type { LlmSuggestion } from "./parser";
import type { LlmSuggestionInput } from "./prompt";

function makeInput(overrides: Partial<LlmSuggestionInput> = {}): LlmSuggestionInput {
  return {
    product_code: "P-1",
    product_name: "Увлажнитель",
    component_code: "HEATER",
    component_name: "Нагреватель",
    component_type: "Электрический",
    component_description: "",
    ...overrides,
  };
}

function makeSuggestion(
  failureMode: string,
  failureCause: string,
): LlmSuggestion {
  return {
    failure_mode: failureMode,
    failure_cause: failureCause,
    failure_effect: "Возможен перегрев дыхательной смеси.",
    severity: 7,
    occurrence: 4,
    detection: 5,
    recommended_action: "Проверить и заменить компонент.",
    source_reference: "Локальная модель WebLLM (проверить инженером)",
  };
}

describe("filterSuggestionsForComponent", () => {
  it("drops a sibling-component card that never mentions the selected component", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Засорение воздушного фильтра",
        "Пыль и конденсат блокируют фильтр вентиляции.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "HEATER" }),
    );

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("keeps a selected-component card that mentions a neighbouring part in the cause", () => {
    const suggestions = [
      makeSuggestion(
        "Перегрев нагревателя",
        "Заклинивание термостата не размыкает цепь нагрева.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "HEATER" }),
    );

    expect(filtered).toHaveLength(1);
  });

  it("keeps a circuit connector card", () => {
    const suggestions = [
      makeSuggestion(
        "Разъединение коннектора контура",
        "Ослабление фиксации коннектора при перемещении пациента.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "CIRCUIT", component_name: "Дыхательный контур" }),
    );

    expect(filtered).toHaveLength(1);
  });

  it("keeps a patient-circuit obstruction card for PAT", () => {
    const suggestions = [
      makeSuggestion(
        "Перегиб или обструкция контура",
        "Перегиб или обструкция контура пациента может быть вызвана механическим воздействием на контур.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({
        product_code: "VENT-001",
        product_name: "Аппарат респираторной поддержки",
        component_code: "PAT",
        component_name: "Контур пациента и канюля",
        component_type: "Расходный контур",
      }),
    );

    expect(filtered).toHaveLength(1);
  });

  it("keeps a power-supply card for a control unit", () => {
    const suggestions = [
      makeSuggestion(
        "Деградация источника питания",
        "Потеря надежности источника питания из-за короткого замыкания или утечки тока.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "BU", component_name: "Блок управления" }),
    );

    expect(filtered).toHaveLength(1);
  });

  it("drops a temperature-sensor card for the heater", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Дрейф или отказ датчика температуры",
        "Датчик температуры выходит из строя, что влияет на точность регулирования.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "HEATER" }),
    );

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("drops a chamber leak card for a foreign component", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Разгерметизация камеры",
        "Трещина в камере увлажнения приводит к утечке воды.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "HEATER" }),
    );

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("keeps a control-unit card whose cause mentions ventilation", () => {
    const suggestions = [
      makeSuggestion(
        "Сбой прошивки или логики",
        "Неполадная прошивка блока управления вызвана неправильной корректировкой температуры вентиляции.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "BU", component_name: "Блок управления" }),
    );

    expect(filtered).toHaveLength(1);
  });

  it("drops a card whose failure mode names a foreign component", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Засорение фильтра вентиляции",
        "Пыль блокирует фильтр, поток воздуха снижается.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({ component_code: "HEATER" }),
    );

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("does not filter when the selected component is unknown", () => {
    const suggestions = [
      makeSuggestion("Отказ узла", "Неизвестная причина."),
      makeSuggestion("Засорение фильтра", "Пыль блокирует фильтр."),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({
        component_code: "CUSTOM",
        component_name: "Специальный узел",
        component_type: "Прочее",
      }),
    );

    expect(filtered).toHaveLength(2);
  });
});

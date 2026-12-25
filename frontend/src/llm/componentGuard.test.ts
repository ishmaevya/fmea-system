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

  it("keeps a patient-circuit pressure-drop card for PAT", () => {
    const suggestions = [
      makeSuggestion(
        "Падение давления в контуре",
        "Перегиб или обструкция контура ограничивает подачу смеси.",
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

  it("drops a flow-generator pressure card for PAT", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Падение давления CPAP",
        "Засорение генератора потока и отказ клапана давления снижают подачу.",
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

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("drops battery cards about noise or device temperature", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Повышенный уровень генерации шума",
        "Износ вентилятора охлаждения аккумулятора повышает шум.",
      ),
      makeSuggestion("Повышение температуры устройства", "Перегрев корпуса при продолжительной работе."),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({
        product_code: "DEFIB-001",
        product_name: "Дефибриллятор-монитор",
        component_code: "BATT",
        component_name: "Аккумуляторная батарея",
        component_type: "Питание",
      }),
    );

    expect(filtered).toHaveLength(0);
    warn.mockRestore();
  });

  it("keeps a battery capacity card and drops an alarm card about a generic board", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const battery = filterSuggestionsForComponent(
      [
        makeSuggestion(
          "Деградация ёмкости аккумулятора",
          "Старение ячеек снижает запас энергии при разряде.",
        ),
      ],
      makeInput({
        product_code: "DEFIB-001",
        product_name: "Дефибриллятор-монитор",
        component_code: "BATT",
        component_name: "Аккумуляторная батарея",
        component_type: "Питание",
      }),
    );
    const alarm = filterSuggestionsForComponent(
      [
        makeSuggestion("Сбой прошивки платы", "Ошибка программы контроллера нарушает обмен по шине."),
      ],
      makeInput({
        product_code: "PULSE-001",
        product_name: "Пульсоксиметр",
        component_code: "ALARM",
        component_name: "Панель управления и звуковая сигнализация",
        component_type: "Сигнализация",
      }),
    );

    expect(battery).toHaveLength(1);
    expect(alarm).toHaveLength(0);
    warn.mockRestore();
  });

  it("drops a patient cannula card for the humidification module", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const suggestions = [
      makeSuggestion(
        "Разъединение канюли",
        "Ослабление коннектора на стороне пациента вызывает утечку.",
      ),
    ];

    const filtered = filterSuggestionsForComponent(
      suggestions,
      makeInput({
        product_code: "VENT-001",
        product_name: "Аппарат респираторной поддержки",
        component_code: "HUM",
        component_name: "Модуль подогрева и увлажнения",
        component_type: "Контур пациента",
      }),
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

import { describe, expect, it } from "vitest";

import { buildLlmPromptMessages, type LlmSuggestionInput } from "./prompt";

function makeInput(overrides: Partial<LlmSuggestionInput> = {}): LlmSuggestionInput {
  return {
    product_code: "P-1",
    product_name: "Увлажнитель",
    component_code: "BU",
    component_name: "Блок управления",
    component_type: "Электронный",
    component_description: "",
    ...overrides,
  };
}

function systemPrompt(input: LlmSuggestionInput): string {
  return buildLlmPromptMessages(input)[0].content;
}

function userPrompt(input: LlmSuggestionInput): string {
  const messages = buildLlmPromptMessages(input);
  return messages[messages.length - 1].content;
}

describe("buildLlmPromptMessages", () => {
  it("returns only system and user messages without a copyable example", () => {
    const messages = buildLlmPromptMessages(makeInput());

    expect(messages.map((message) => message.role)).toEqual([
      "system",
      "user",
    ]);
    expect(messages[0].content).not.toContain("Пример вида отказа");
    expect(messages[0].content).not.toContain("Example component");
    expect(messages[1].content).not.toContain("EXAMPLE-1");
  });

  it("asks for a JSON array with the required keys", () => {
    const system = systemPrompt(makeInput());

    expect(system).toContain("Return a JSON array of objects");
    expect(system).toContain("failure_mode, failure_cause, failure_effect");
  });

  it("keeps the requested card count explicit", () => {
    const messages = buildLlmPromptMessages(makeInput({ count: 3 }));
    const system = messages[0].content;
    const user = messages[messages.length - 1].content;

    expect(system).toContain("The final array must contain exactly 3 objects");
    expect(user).toContain("Return exactly 3 failure mode objects.");
  });

  it("does not mention template words that the model can copy", () => {
    const system = systemPrompt(makeInput());

    expect(system).not.toMatch(/пример/i);
    expect(system).not.toMatch(/example/i);
  });

  it("asks for diverse root causes and forbids English words", () => {
    const system = systemPrompt(makeInput());

    expect(system).toContain("different root-cause category");
    expect(system).toContain("Never insert an English word");
  });

  it("gives control-unit hints without defaulting to connector damage", () => {
    const user = userPrompt(makeInput());

    expect(user).toContain("сигнализац");
    expect(user).not.toContain("повреждение разъёмов");
  });

  it("gives heater hints for overheating and insufficient heating", () => {
    const user = userPrompt(
      makeInput({
        component_code: "HEATER",
        component_name: "Нагреватель воды",
        component_type: "Электрический",
      }),
    );

    expect(user).toContain("перегрев");
    expect(user).toContain("недостаточный нагрев");
    expect(user).toContain("терморегулятор");
    expect(user).not.toContain("датчика температуры");
  });

  it("limits firmware cards for a control unit", () => {
    const system = systemPrompt(makeInput());

    expect(system).toContain("do not output more than one card about firmware");
  });

  it("requires a named part, consistent effects, and one primary action", () => {
    const system = systemPrompt(makeInput());

    expect(system).toContain("must name the affected part of THIS component");
    expect(system).toContain("stay logically consistent with failure_cause");
    expect(system).toContain("one primary corrective action");
  });

  it("requires recommendations to match the cause and effects to be consequences", () => {
    const system = systemPrompt(makeInput());

    expect(system).toContain("must directly fix the stated failure_cause");
    expect(system).toContain("consequence for the patient, operator, or therapy");
  });

  it("gives defibrillator electrode and energy hints", () => {
    const pads = userPrompt(
      makeInput({
        product_code: "DEFIB-001",
        product_name: "Дефибриллятор-монитор",
        component_code: "PADS",
        component_name: "Электроды дефибрилляции",
        component_type: "Терапевтический контур",
      }),
    );
    const highVoltage = userPrompt(
      makeInput({
        product_code: "DEFIB-001",
        product_name: "Дефибриллятор-монитор",
        component_code: "HV",
        component_name: "Высоковольтный модуль и контур разряда",
        component_type: "Терапевтический контур",
      }),
    );

    expect(pads).toContain("импеданс");
    expect(pads).not.toContain("датчика температуры");
    expect(highVoltage).toContain("энергия разряда");
    expect(highVoltage).toContain("конденсатора");
  });

  it("gives pulse oximeter saturation and alarm hints", () => {
    const sensor = userPrompt(
      makeInput({
        product_code: "PULSE-001",
        product_name: "Пульсоксиметр",
        component_code: "SENSOR",
        component_name: "Датчик SpO2",
        component_type: "Интерфейс пациента",
      }),
    );
    const alarm = userPrompt(
      makeInput({
        product_code: "PULSE-001",
        product_name: "Пульсоксиметр",
        component_code: "ALARM",
        component_name: "Панель управления и звуковая сигнализация",
        component_type: "Сигнализация",
      }),
    );

    expect(sensor).toContain("перфузи");
    expect(sensor).toContain("засветк");
    expect(alarm).toContain("ложная тревога");
  });

  it("gives respiratory gas and humidification hints", () => {
    const flow = userPrompt(
      makeInput({
        product_code: "VENT-001",
        product_name: "Аппарат респираторной поддержки",
        component_code: "FLOW",
        component_name: "Генератор потока и клапан давления",
        component_type: "Контур подачи",
      }),
    );
    const humidifier = userPrompt(
      makeInput({
        product_code: "VENT-001",
        product_name: "Аппарат респираторной поддержки",
        component_code: "HUM",
        component_name: "Модуль подогрева и увлажнения",
        component_type: "Контур пациента",
      }),
    );

    expect(flow).toContain("давления");
    expect(flow).toContain("конденсата");
    expect(humidifier).toContain("недостаточное увлажнение");
  });
});

export interface RAGContextItem {
  source_id?: string;
  device_name?: string;
  event_type: string;
  device_problem: string;
  description?: string;
  patient_effect?: string;
  component_keywords: string[];
  event_date?: string | null;
  rag_excerpt: string;
  score?: number;
  matched_terms?: string[];
}

export interface LlmSuggestionInput {
  product_code: string;
  product_name: string;
  component_code: string;
  component_name: string;
  component_type: string;
  component_description?: string;
  hints?: string;
  count?: number;
  rag_context?: RAGContextItem[];
}

export interface LlmPromptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function getFailureModeCount(count?: number): number {
  if (!Number.isFinite(count)) {
    return 3;
  }

  return Math.min(5, Math.max(1, Math.round(count ?? 3)));
}

const COMPONENT_FAILURE_HINTS: Array<{ pattern: RegExp; hints: string }> = [
  {
    pattern: /(heater|heating|нагрев|тепл|термостат)/i,
    hints:
      "обрыв или пробой нагревательного элемента; перегрев из-за заклинивания термостата; отказ силового реле или тиристора; отказ цепи управления нагревом или терморегулятора; накипь или загрязнение теплообменника; утечка воды; недостаточный нагрев; перегрев корпуса",
  },
  {
    pattern: /(pump|насос)/i,
    hints:
      "заклинивание ротора; износ подшипников; кавитация; засорение проточной части; утечка через уплотнение; обрыв или короткое замыкание обмотки",
  },
  {
    pattern: /(sensor|датчик|thermometer|термометр)/i,
    hints:
      "дрейф показаний; обрыв или короткое замыкание; загрязнение чувствительного элемента; потеря калибровки; отказ разъёма или контакта; повреждение мембраны или корпуса датчика",
  },
  {
    pattern: /(valve|клапан)/i,
    hints:
      "заклинивание затвора; износ или повреждение уплотнения; утечка через седло; отказ привода; загрязнение проточной части",
  },
  {
    pattern:
      /\bbu\b|(control|controller|board|pcb|блок|плат|электрон|панель|panel|контроллер)/i,
    hints:
      "отказ динамика или цепи звуковой сигнализации; отказ индикации или дисплея; деградация источника питания; отказ реле или силового ключа; сбой прошивки или логики; повреждение дорожек или пайки платы; перегрев платы; потеря связи по шине",
  },
  {
    pattern: /(fan|вентилятор|vent|вентил)/i,
    hints:
      "заклинивание подшипника; загрязнение лопастей; обрыв обмотки; снижение производительности; вибрация или дисбаланс; засорение вентиляционных отверстий",
  },
  {
    pattern: /(housing|корпус|enclosure)/i,
    hints:
      "трещина или скол корпуса; ослабление крепежа; повреждение защёлок; деформация; нарушение уплотнения; коррозия; попадание жидкости",
  },
  {
    pattern: /(button|кнопк|switch|переключател)/i,
    hints:
      "залипание кнопки; износ механизма; окисление или обрыв контактов; загрязнение; механическое повреждение; ложное или отсутствующее срабатывание; обрыв шлейфа",
  },
  {
    pattern: /(cable|кабель|провод|adapter|адаптер)/i,
    hints:
      "обрыв жилы; короткое замыкание; износ или повреждение изоляции; повреждение разъёма; ослабление контакта; перегрев из-за повышенного сопротивления",
  },
  {
    pattern: /(chamber|камер)/i,
    hints:
      "трещина или разрушение стенки; износ уплотнения; разгерметизация соединения; накипь или биоплёнка; деформация при нагреве; перелив или неправильная установка; повреждение tubing",
  },
  {
    pattern: /(circuit|контур(?! разряд)|tubing|трубк)/i,
    hints:
      "негерметичность или разъединение коннекторов; перегиб или пережатие; обструкция; конденсат или водяная пробка; отказ нагревательного провода; падение давления; контаминация",
  },
  {
    pattern: /(flow|поток|давлен|клапан|blower|генератор потока)/i,
    hints:
      "ограничение потока из-за обструкции; утечка через клапан/седло; заклинивание затвора; нестабильное давление; отказ привода клапана; износ уплотнения; неверная подача объёма",
  },
  {
    pattern: /(humid|увлажн|chamber|камера увлажн)/i,
    hints:
      "недостаточное увлажнение; перегрев нагревателя камеры; отказ датчика температуры; перелив или утечка воды; скопление конденсата; загрязнение/накипь камеры",
  },
  {
    pattern: /(cannula|канюл|patient circuit|контур пациента|маск)/i,
    hints:
      "разъединение канюли/коннектора; перегиб или обструкция контура; утечка в месте соединения; смещение или спадение канюли; скопление конденсата в контуре пациента",
  },
  {
    pattern: /(bracket|кронштейн|креплен|mount|fastener)/i,
    hints:
      "деформация или изгиб; трещина; ослабление крепежа; коррозия; усталость материала; вибрация; перегрузка; неверный момент затяжки; отрыв крепления",
  },
  {
    pattern: /(autofill|автозаполн|water supply|подача воды)/i,
    hints:
      "засорение или обструкция патрубка; отказ клапана подачи; утечка; неправильный уровень воды; отказ датчика уровня; заклинивание насоса; воздушная пробка",
  },
  {
    pattern: /(batt|аккумулятор|батаре|charge|заряд|питани)/i,
    hints:
      "деградация ячеек и падение ёмкости; отказ цепи заряда; перегрев во время зарядки; самопроизвольный разряд; окисление контактов; отказ контроля питания",
  },
  {
    pattern: /(pads?|electrode|электрод|impedance|импеданс)/i,
    hints:
      "сухой или загрязнённый контакт; смещение накладного электрода; недостаточное прижатие; старение проводящего геля; неверная укладка; высокий импеданс контакта",
  },
  {
    pattern: /(high voltage|capacitor|discharge|defibril|шок|импульс|энерг|разряд|высоковольт|конденсатор)/i,
    hints:
      "недостаточная энергия разряда; пробой конденсатора; сбой высоковольтного ключа; искажение формы импульса; утечка накопителя; сбой формообразователя",
  },
  {
    pattern: /(ecg|ekg|electrocardio|ритм)/i,
    hints:
      "помехи и артефакты сигнала; обрыв кабеля или отказ усилителя; сбой алгоритма анализа ритма; ложное распознавание; потеря сигнала",
  },
  {
    pattern: /(spo2|oximetr|перфузи|насыщен|сатурац|пульсоксим)/i,
    hints:
      "занижение показаний при плохом контакте; завышение при засветке; ошибка при низкой перфузии; артефакт движения; отказ калибровки оптического канала",
  },
  {
    pattern: /(alarm|сигнализац|audible|звуков|beep|prompt)/i,
    hints:
      "отказ звукового излучателя или усилителя; отсутствие оповещения; ложная тревога из-за неверных порогов; сбой цепи управления сигнализацией",
  },
  {
    pattern: /(display|screen|дисплей|экран|индикац)/i,
    hints:
      "отказ матрицы или подсветки; искажение изображения; зависание отображения; отказ контроллера индикации",
  },
  {
    pattern: /(gas line|газов|mixture|смес|pressure|давлен|condens|конденсат|flow|поток)/i,
    hints:
      "перегиб или засорение газовой линии; утечка в соединениях; отклонение давления; водяная пробка из конденсата; неверное соотношение смеси",
  },
  {
    pattern: /(humid|увлажн|condens|конденсат)/i,
    hints:
      "недостаточное увлажнение; перелив или неправильная установка камеры; загрязнение воды; отказ подачи; скопление конденсата в контуре",
  },
];

function getComponentFailureHints(input: LlmSuggestionInput): string {
  const haystack = [
    input.component_code,
    input.component_name,
    input.component_type,
    input.component_description ?? "",
  ].join(" ");

  const matched = COMPONENT_FAILURE_HINTS.filter(({ pattern }) =>
    pattern.test(haystack),
  ).map(({ hints }) => hints);

  if (matched.length === 0) {
    return "электрические, механические, тепловые и управляющие отказы этого компонента";
  }

  return matched.join("; ");
}

function formatRagContext(items?: RAGContextItem[]): string {
  const context = (items ?? [])
    .filter((item) => item.rag_excerpt?.trim() || item.device_problem?.trim())
    .slice(0, 3);

  if (context.length === 0) {
    return "";
  }

  const lines = [
    "",
    "Similar incidents from the FDA MAUDE knowledge base (reference only, NOT the current device):",
  ];

  context.forEach((item, index) => {
    const keywords =
      item.component_keywords?.length > 0
        ? item.component_keywords.join(", ")
        : "not specified";
    lines.push(
      `${index + 1}. Problem: ${item.device_problem || "not specified"}; event type: ${item.event_type || "not specified"}; keywords: ${keywords}.`,
      `   Summary: ${item.rag_excerpt?.trim() || "not available"}`,
    );
  });

  lines.push(
    "Use these summaries only as background to propose plausible failure modes for the current component.",
    "Do NOT copy manufacturer or device names, model numbers, report identifiers, dates, or exact wording from these incidents.",
    "Do NOT claim that these incidents happened to the current device.",
  );

  return lines.join("\n");
}

export function buildLlmPromptMessages(
  input: LlmSuggestionInput,
): LlmPromptMessage[] {
  const count = getFailureModeCount(input.count);
  const hints = input.hints?.trim() || "No additional hints provided.";
  const failureHints = getComponentFailureHints(input);
  const ragContext = formatRagContext(input.rag_context);

  const system = [
    "You are an FMEA assistant for a medical device quality management system.",
    "Analyze the component and propose realistic potential failure modes for a risk analysis.",
    "Return ONLY a valid JSON array. Do not use markdown fences. Do not add commentary before or after the JSON.",
    `Return exactly ${count} failure mode objects. Each object must describe a distinct failure mode.`,
    "Return a JSON array of objects. Every object must have exactly these keys with real values: failure_mode, failure_cause, failure_effect, severity, occurrence, detection, recommended_action, source_reference.",
    "Use only those 8 keys. Do not add extra keys such as transitional_cause, notes, or comments, and always quote every key.",
    "Do not output template, filler, or angle-bracket text. Every value must be real and specific to the current component.",
    "Write grammatically correct Russian and use only common technical Russian words. Do not invent, truncate, or distort words; if unsure, use a simpler form.",
    "Write every text value in Russian using only Cyrillic letters, digits, spaces, and punctuation. Never output Chinese, Japanese, Korean, or any other non-Cyrillic characters.",
    "Never insert an English word inside a Russian sentence. Write 'перегрев', 'утечка', 'сигнализация', not 'overheating', 'leak', 'alarm'.",
    "Do not prefix any value with labels such as 'Причина:', 'Последствие:', 'Воздействие:', 'Рекомендация:' or 'Вид отказа:'. The JSON key already carries the meaning.",
    "Each object must contain exactly these keys:",
    "failure_mode, failure_cause, failure_effect, severity, occurrence, detection, recommended_action, source_reference.",
    "severity, occurrence, and detection must be integers from 1 to 10.",
    "Use occurrence as probability of the cause occurring.",
    "failure_mode must be a short name of 2 to 5 words, and failure_cause must explain the mechanism that produces that exact failure mode.",
    "failure_mode must name the affected part of THIS component, not only a generic symptom such as 'обструкция' or 'отказ'.",
    "failure_cause must not repeat or paraphrase failure_mode. A cause that only renames the mode is invalid.",
    "Do not repeat a failure_mode or use another card's cause as a failure_mode.",
    "Every card must use a different root-cause category: electrical, electronic/software, mechanical, thermal, or alarm/indication. Do not output two cards with the same cause mechanism.",
    "Only propose failures for THIS component and its direct function. Do not propose failures of other subsystems: no fan faults for a cable, no thermostat faults for a housing, no pump faults for a bracket, no display faults for a thermostat.",
    "For a defibrillator, keep the high-voltage discharge circuit, capacitor, electrode pads, ECG leads, display, audio prompts and battery charging as separate components.",
    "For a pulse oximeter, keep the SpO2 sensor, signal processing, display, alarm, cable and power supply as separate components.",
    "For a respiratory support device, keep the gas mixture, flow and pressure, humidification, heater and patient circuit as separate components.",
    "For a respiratory support device: FLOW means generator/valve/pressure delivery (not patient tubing); HUM means heater/humidification chamber/water heating (not tubing disconnection); PAT means patient circuit/cannula/mask/connectors at patient side.",
    "For a battery (BATT), propose only battery-cell, charging-circuit, contact or power-control failures: capacity loss, cell degradation, charging fault, overheating during charge, self-discharge, oxidized contacts. Never propose fan, airflow, pressure, noise, display or device-wide temperature failures for a battery.",
    "For an audio alarm or signalling panel (ALARM), propose failures of the speaker/buzzer, sound amplifier, alarm driver circuit, alarm thresholds or false alarms. Do not output generic board, firmware or bus cards unless failure_mode itself names the audible alarm.",
    "For a humidification module (HUM), keep failures inside the heater, water chamber, water supply, temperature sensor or condensate; never propose patient cannula or connector disconnection.",
    "For a patient circuit (PAT), keep failures on the patient side (circuit, tubing, cannula, mask, connectors, condensate, leaks, kinks); never propose flow-generator, valve or gas-mixture failures.",
    "Make every failure_effect distinct and directly tied to its own failure_cause; do not reuse the same consequence across cards.",
    "Each card must describe exactly one failure of the current component. Do not combine two sibling components in one card.",
    "For a control unit, do not make connector damage the default cause. Prefer the power supply, relay or switch, PCB, firmware, speaker or alarm circuit, or display and indication; name a connector only when the card is specifically about an internal connector.",
    "For a control unit, do not output more than one card about firmware or software. The remaining cards must cover different mechanisms: power supply, relay or power switch, speaker or alarm circuit, display or indication, or PCB traces and solder joints.",
    "failure_cause must fully explain the mechanism and must not end with dangling words such as 'вызванные', 'приводящие', 'которые', 'из-за', 'что', 'при', 'для', 'и', 'или'.",
    "Use failure_effect as a direct consequence of failure_cause for THIS component. State the consequence for the patient, operator, or therapy, not just repeated component damage, and do not copy another card's failure_mode.",
    "failure_effect is mandatory and must be a concrete consequence such as loss of therapy, false alarm, no alarm, insufficient humidification, patient burn risk, or incorrect SpO2 reading. Never leave it empty and never write that it is not specified.",
    "failure_effect must stay logically consistent with failure_cause: a cause that increases temperature must not produce an underheating effect, and a leak must not produce a pressure increase.",
    "Do not propose physically impossible failures for this component.",
    "recommended_action must name a concrete action for THIS component: inspect, replace, adjust, clean, calibrate, tighten, test, or repair. Avoid vague actions like 'провести контроль', 'провести диагностику', 'обеспечить качество'.",
    "recommended_action must directly fix the stated failure_cause. Do not mix unrelated actions: a firmware update must not be recommended for mechanical damage.",
    "recommended_action must contain one primary corrective action for the stated cause, optionally followed by one verification step. Do not list several unrelated fixes.",
    "Select severity, occurrence, detection conservatively and plausibly for this component type.",
    `The final array must contain exactly ${count} objects. Count them before answering; do not return fewer or more.`,
  ].join("\n");

  const user = [
    `Product code: ${input.product_code}`,
    `Product name: ${input.product_name}`,
    `Component code: ${input.component_code}`,
    `Component name: ${input.component_name}`,
    `Component type: ${input.component_type}`,
    `Component description: ${input.component_description?.trim() || "Not specified."}`,
    `Plausible failure categories for this component: ${failureHints}`,
    `Additional hints: ${hints}`,
    ragContext,
    `Return exactly ${count} failure mode objects.`,
  ].filter(Boolean).join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

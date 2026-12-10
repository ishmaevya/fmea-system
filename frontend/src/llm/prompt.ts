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
      "пробой или обрыв нагревательного элемента; дрейф или отказ датчика температуры; заклинивание или отказ термостата; утечка воды; накипь или загрязнение теплообменника; отказ реле или силового ключа",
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
    pattern: /(control|controller|board|pcb|блок|плат|электрон|панель|panel)/i,
    hints:
      "отказ питания; короткое замыкание; отказ реле или силового ключа; программный сбой; помехи или потеря связи; повреждение разъёмов; перегрев компонентов платы; отказ индикации",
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
    pattern: /(circuit|контур|tubing|трубк)/i,
    hints:
      "негерметичность или разъединение коннекторов; перегиб или пережатие; обструкция; конденсат или водяная пробка; отказ нагревательного провода; падение давления; контаминация",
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
    "The example dialogue below is only a JSON shape reference. Do NOT reuse its text or numeric values; it is unrelated to the current component.",
    "Write grammatically correct Russian and use only common technical Russian words. Do not invent or distort words; if unsure, use a simpler form.",
    "Write every text value in Russian using only Cyrillic letters, digits, spaces, and punctuation. Never output Chinese, Japanese, Korean, or any other non-Cyrillic characters.",
    "Do not prefix any value with labels such as 'Причина:', 'Последствие:', 'Воздействие:', 'Рекомендация:' or 'Вид отказа:'. The JSON key already carries the meaning.",
    "Each object must contain exactly these keys:",
    "failure_mode, failure_cause, failure_effect, severity, occurrence, detection, recommended_action, source_reference.",
    "severity, occurrence, and detection must be integers from 1 to 10.",
    "Use occurrence as probability of the cause occurring.",
    "failure_mode must be a short name of 2 to 5 words, and failure_cause must explain the mechanism that produces that exact failure mode.",
    "failure_cause must not repeat or paraphrase failure_mode. A cause that only renames the mode is invalid.",
    "Do not repeat a failure_mode or use another card's cause as a failure_mode.",
    "Only propose failures for THIS component and its direct function. Do not propose failures of other subsystems: no fan faults for a cable, no thermostat faults for a housing, no pump faults for a bracket, no display faults for a thermostat.",
    "Each card must describe exactly one failure of the current component. Do not combine two sibling components in one card.",
    "failure_cause must fully explain the mechanism and must not end with dangling words such as 'вызванные', 'приводящие', 'которые', 'из-за', 'что', 'при', 'для', 'и', 'или'.",
    "Use failure_effect as a direct consequence of failure_cause for THIS component. Do not restate failure_mode or failure_cause in failure_effect.",
    "Do not propose physically impossible failures for this component.",
    "recommended_action must name a concrete action for THIS component: inspect, replace, adjust, clean, calibrate, tighten, test, or repair. Avoid vague actions like 'провести контроль', 'провести диагностику', 'обеспечить качество'.",
    "Select severity, occurrence, detection conservatively and plausibly for this component type.",
  ].join("\n");

  const exampleUser = [
    "Product code: EXAMPLE-1",
    "Product name: Example device",
    "Component code: EXAMPLE",
    "Component name: Example component",
    "Component type: Mechanical",
    "Component description: Not specified.",
    "Plausible failure categories for this component: example categories",
    "Additional hints: No additional hints provided.",
    "Return exactly 1 failure mode.",
  ].join("\n");

  const exampleAssistant = JSON.stringify([
    {
      failure_mode: "Пример вида отказа",
      failure_cause: "Пример причины, полностью объясняющей механизм.",
      failure_effect: "Пример последствия для пациента, оператора или устройства.",
      severity: 5,
      occurrence: 5,
      detection: 5,
      recommended_action: "Проверить и заменить пример компонента при подтверждении отказа.",
      source_reference: "Локальная модель WebLLM (проверить инженером)",
    },
  ]);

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
  ].filter(Boolean).join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: exampleUser },
    { role: "assistant", content: exampleAssistant },
    { role: "user", content: user },
  ];
}

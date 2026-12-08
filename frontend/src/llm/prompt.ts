export interface RAGContextItem {
  device_problem: string;
  event_type: string;
  component_keywords: string[];
  rag_excerpt: string;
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
  role: "system" | "user";
  content: string;
}

const STRUCTURAL_EXAMPLE = [
  {
    failure_mode: "<название вида отказа>",
    failure_cause: "<причина отказа>",
    failure_effect: "<последствие для пациента или системы>",
    severity: 5,
    occurrence: 5,
    detection: 5,
    recommended_action: "<конкретное действие по снижению риска>",
    source_reference: "Локальная модель WebLLM (проверить инженером)",
  },
];

function getFailureModeCount(count?: number): number {
  if (!Number.isFinite(count)) {
    return 3;
  }

  return Math.min(5, Math.max(1, Math.round(count ?? 3)));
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
  const ragContext = formatRagContext(input.rag_context);

  const system = [
    "You are an FMEA assistant for a medical device quality management system.",
    "Analyze the component and propose realistic potential failure modes for a risk analysis.",
    "Return ONLY a valid JSON array. Do not use markdown fences. Do not add commentary before or after the JSON.",
    `Return between 1 and ${count} failure mode objects.`,
    "The example block below is only a JSON shape reference. Do NOT reuse its text or numeric values; they are unrelated to the current component.",
    "Write grammatically correct Russian and do not invent words.",
    "Each object must contain exactly these keys:",
    "failure_mode, failure_cause, failure_effect, severity, occurrence, detection, recommended_action, source_reference.",
    "severity, occurrence, and detection must be integers from 1 to 10.",
    "Use occurrence as probability of the cause occurring.",
    "Use failure_effect as the patient or system effect. Do not use a separate patient_effect key.",
    "Keep the array sorted by severity and occurrence risk from highest to lowest.",
    "Avoid duplicate failure modes.",
    "Write failure_mode, failure_cause, failure_effect, recommended_action, and source_reference strictly in Russian language.",
    'Set source_reference to "Локальная модель WebLLM (проверить инженером)".',
    "If similar incident summaries are provided, treat them only as background reference for plausible failure modes. Do not copy specific devices, manufacturers, identifiers, dates, or wording from them.",
  ].join("\n");

  const user = [
    "Component context:",
    `Product code: ${input.product_code}`,
    `Product name: ${input.product_name}`,
    `Component code: ${input.component_code}`,
    `Component name: ${input.component_name}`,
    `Component type: ${input.component_type}`,
    `Component description: ${input.component_description?.trim() || "Not specified."}`,
    `Additional hints: ${hints}`,
    ragContext,
    "",
    "Structural example (use this exact JSON shape, but write NEW content specific to the component):",
    JSON.stringify(STRUCTURAL_EXAMPLE, null, 2),
    "IMPORTANT: Replace all <...> placeholders with actual Russian text. Do NOT copy placeholder text.",
    "",
    "CRITICAL: Generate completely new failure modes specific to this component.",
    "Do NOT copy any text from examples or previous messages.",
    "Each failure_mode must be unique and relevant to the component described above.",
    "Choose scores yourself from 1..10 for this component; example scores are illustrative.",
    "",
    "Return the JSON array now.",
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export interface LlmModelOption {
  id: string;
  label: string;
  vramRequiredMb: number;
  lowResourceRequired: boolean;
  contextWindowSize: number;
}

export const DEFAULT_LLM_MODEL_ID =
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

export const FALLBACK_LLM_MODEL_ID =
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";

export const LLM_MODEL_OPTIONS: LlmModelOption[] = [
  {
    id: DEFAULT_LLM_MODEL_ID,
    label: "Qwen2.5 1.5B (рекомендуется для мощного GPU)",
    vramRequiredMb: 1629.75,
    lowResourceRequired: true,
    contextWindowSize: 4096,
  },
  {
    id: FALLBACK_LLM_MODEL_ID,
    label: "Qwen2.5 0.5B (для слабого GPU)",
    vramRequiredMb: 944.62,
    lowResourceRequired: true,
    contextWindowSize: 4096,
  },
];

export function getLlmModelOption(modelId: string): LlmModelOption {
  return (
    LLM_MODEL_OPTIONS.find((option) => option.id === modelId) ??
    LLM_MODEL_OPTIONS[0]
  );
}

export interface LlmModelOption {
  id: string;
  label: string;
  vramRequiredMb: number;
  lowResourceRequired: boolean;
  contextWindowSize: number;
}

export const DEFAULT_LLM_MODEL_ID =
  "Qwen2.5-3B-Instruct-q4f16_1-MLC";

export const LLM_MODEL_OPTIONS: LlmModelOption[] = [
  {
    id: DEFAULT_LLM_MODEL_ID,
    label: "Qwen2.5 3B",
    vramRequiredMb: 2504.76,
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

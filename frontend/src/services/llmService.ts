import type {
  ChatCompletion,
  ChatCompletionMessageParam,
  InitProgressReport,
  WebWorkerMLCEngine,
} from "@mlc-ai/web-llm";
import { filterSuggestionsForComponent } from "../llm/componentGuard";
import { DEFAULT_LLM_MODEL_ID } from "../llm/model";
import {
  parseLlmSuggestions,
  type LlmSuggestion,
} from "../llm/parser";
import {
  buildLlmPromptMessages,
  type LlmSuggestionInput,
} from "../llm/prompt";

export interface LlmGenerationResult {
  suggestions: LlmSuggestion[];
  raw_response: string;
  model_id: string;
  gpu_vendor: string;
  max_storage_buffer_binding_size: number;
}

export interface GenerateLlmSuggestionsOptions {
  input: LlmSuggestionInput;
  modelId?: string;
  onProgress?: (report: InitProgressReport) => void;
}

interface EngineMetadata {
  model_id: string;
  gpu_vendor: string;
  max_storage_buffer_binding_size: number;
}

/**
 * The WebLLM worker serializes every failure with `err.toString()` and the
 * client rejects the promise with that plain string. Without normalization the
 * real message never reaches the UI (and shows as "Неизвестная ошибка").
 */
function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    return new Error(value.trim());
  }

  try {
    const serialized = JSON.stringify(value);
    if (serialized && serialized !== "{}" && serialized !== "null") {
      return new Error(serialized);
    }
  } catch {
    // Ignore circular structures and fall back to String(value).
  }

  return new Error(String(value));
}

export class LlmLoadCancelledError extends Error {
  constructor() {
    super("Загрузка модели отменена.");
    this.name = "LlmLoadCancelledError";
  }
}

export class LlmGenerationCancelledError extends Error {
  constructor() {
    super("Генерация отменена.");
    this.name = "LlmGenerationCancelledError";
  }
}

export class LlmParseError extends Error {
  readonly rawResponse: string;

  constructor(rawResponse: string) {
    super("Не удалось разобрать ответ локальной модели.");
    this.name = "LlmParseError";
    this.rawResponse = rawResponse;
  }
}

let engine: WebWorkerMLCEngine | null = null;
let worker: Worker | null = null;
let initPromise: Promise<WebWorkerMLCEngine> | null = null;
let initModelId: string | null = null;
let engineMetadata: EngineMetadata | null = null;
let progressListener: ((report: InitProgressReport) => void) | undefined;
let loadToken = 0;
let generationToken = 0;

async function resetEngine(): Promise<void> {
  const currentEngine = engine;
  const currentWorker = worker;

  engine = null;
  worker = null;
  initPromise = null;
  initModelId = null;
  engineMetadata = null;
  progressListener = undefined;

  if (currentEngine) {
    try {
      await currentEngine.unload();
    } catch (error) {
      console.warn("[WebLLM] failed to unload engine", error);
    }
  }

  currentWorker?.terminate();
}

export async function cancelLlmLoad(): Promise<void> {
  loadToken += 1;
  generationToken += 1;

  try {
    engine?.interruptGenerate();
  } catch (error) {
    console.warn("[WebLLM] failed to interrupt generation", error);
  }

  await resetEngine();
}

export function cancelLlmGeneration(): void {
  generationToken += 1;

  try {
    engine?.interruptGenerate();
  } catch (error) {
    console.warn("[WebLLM] failed to interrupt generation", error);
  }
}

export async function unloadLlm(): Promise<void> {
  loadToken += 1;
  generationToken += 1;
  await resetEngine();
}

export function isLlmLoaded(): boolean {
  return engine !== null;
}

export function getLoadedLlmModelId(): string | null {
  return engineMetadata?.model_id ?? null;
}

export async function initLlm(
  modelId = DEFAULT_LLM_MODEL_ID,
  onProgress?: (report: InitProgressReport) => void,
): Promise<WebWorkerMLCEngine> {
  if (engine && initModelId === modelId) {
    onProgress?.({
      progress: 1,
      timeElapsed: 0,
      text: "Модель уже загружена.",
    });
    return engine;
  }

  if (initPromise && initModelId === modelId) {
    if (onProgress) {
      progressListener = onProgress;
    }

    return initPromise;
  }

  loadToken += 1;
  const currentLoadToken = loadToken;

  await resetEngine();

  if (currentLoadToken !== loadToken) {
    throw new LlmLoadCancelledError();
  }

  const currentWorker = new Worker(
    new URL("../workers/llmWorker.ts", import.meta.url),
    { type: "module" },
  );

  worker = currentWorker;
  initModelId = modelId;
  progressListener = onProgress;

  const currentInitPromise = (async () => {
    const webllm = await import("@mlc-ai/web-llm");
    const createdEngine = await webllm.CreateWebWorkerMLCEngine(
      currentWorker,
      modelId,
      {
        initProgressCallback: (report) => {
          if (currentLoadToken === loadToken) {
            progressListener?.(report);
          }
        },
      },
    );

    if (currentLoadToken !== loadToken) {
      throw new LlmLoadCancelledError();
    }

    const gpuVendor = await createdEngine
      .getGPUVendor()
      .catch(() => "unknown");
    const maxStorageBufferBindingSize = await createdEngine
      .getMaxStorageBufferBindingSize()
      .catch(() => 0);
    const activeModelId = createdEngine.modelId?.[0] ?? modelId;

    engine = createdEngine;
    engineMetadata = {
      model_id: activeModelId,
      gpu_vendor: gpuVendor,
      max_storage_buffer_binding_size: maxStorageBufferBindingSize,
    };

    console.info("[WebLLM] engine ready", {
      requested_model_id: modelId,
      active_model_id: activeModelId,
      gpu_vendor: gpuVendor,
      max_storage_buffer_binding_size: maxStorageBufferBindingSize,
    });

    return createdEngine;
  })();

  initPromise = currentInitPromise;

  try {
    return await currentInitPromise;
  } catch (error) {
    if (currentLoadToken === loadToken) {
      await resetEngine();
    }

    console.error("[WebLLM] model load failed", error);
    throw toError(error);
  }
}

export async function generateLlmSuggestions(
  options: GenerateLlmSuggestionsOptions,
): Promise<LlmGenerationResult> {
  const modelId = options.modelId ?? DEFAULT_LLM_MODEL_ID;
  const activeEngine = await initLlm(modelId, options.onProgress);
  const currentGenerationToken = generationToken + 1;
  generationToken = currentGenerationToken;
  const messages: ChatCompletionMessageParam[] = buildLlmPromptMessages(
    options.input,
  );

  let response: ChatCompletion;

  try {
    response = await activeEngine.chat.completions.create({
      messages,
      temperature: 0.25,
      top_p: 0.8,
      repetition_penalty: 1.05,
      max_tokens: 1800,
      stream: false,
    });
  } catch (error) {
    if (currentGenerationToken !== generationToken) {
      throw new LlmGenerationCancelledError();
    }

    console.error("[WebLLM] generation failed", error);
    throw toError(error);
  }

  if (currentGenerationToken !== generationToken) {
    throw new LlmGenerationCancelledError();
  }

  const rawResponse = response.choices[0]?.message.content ?? "";
  const activeModelId = engineMetadata?.model_id ?? modelId;
  const parsed = parseLlmSuggestions(rawResponse);
  const suggestions = filterSuggestionsForComponent(
    parsed.suggestions,
    options.input,
  );

  if (suggestions.length === 0) {
    throw new LlmParseError(rawResponse);
  }

  return {
    suggestions,
    raw_response: rawResponse,
    model_id: activeModelId,
    gpu_vendor: engineMetadata?.gpu_vendor ?? "unknown",
    max_storage_buffer_binding_size:
      engineMetadata?.max_storage_buffer_binding_size ?? 0,
  };
}

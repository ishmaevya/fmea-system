import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, ProgressBar, Row, Spinner } from "react-bootstrap";
import type { InitProgressReport } from "@mlc-ai/web-llm";
import { searchIncidents } from "../api/incidents";
import { applyLocalSuggestion } from "../api/revisions";
import type {
  Component as ProductComponent,
  IncidentResult,
} from "../api/types";
import { getErrorMessage } from "../api/errors";
import {
  DEFAULT_LLM_MODEL_ID,
  LLM_MODEL_OPTIONS,
  getLlmModelOption,
} from "../llm/model";
import {
  buildLlmPromptMessages,
  type LlmSuggestionInput,
  type RAGContextItem,
} from "../llm/prompt";
import type { LlmSuggestion } from "../llm/parser";
import {
  cancelLlmGeneration,
  cancelLlmLoad,
  generateLlmSuggestions,
  getLoadedLlmModelId,
  initLlm,
  isLlmLoaded,
  LlmGenerationCancelledError,
  LlmLoadCancelledError,
  LlmParseError,
  unloadLlm,
} from "../services/llmService";
import { checkWebGpuSupport, type WebGpuSupport } from "../utils/webgpu";
import "./LocalAiAssistant.css";

interface LocalAiAssistantProps {
  revisionId: number;
  productCode: string;
  productName: string;
  components: ProductComponent[];
  canEdit: boolean;
  hasUnsavedChanges: boolean;
  onApplied: () => void | Promise<void>;
}

interface DraftSuggestion extends LlmSuggestion {
  id: string;
  status: "new" | "applied" | "rejected";
}

type IncidentStatus = "idle" | "loading" | "ready" | "empty" | "error";

function toSuggestionInput(
  component: ProductComponent,
  productCode: string,
  productName: string,
  hints: string,
  ragContext: RAGContextItem[] = [],
): LlmSuggestionInput {
  return {
    product_code: productCode,
    product_name: productName,
    component_code: component.code,
    component_name: component.name,
    component_type: component.component_type,
    component_description: component.description,
    hints,
    count: 3,
    rag_context: ragContext,
  };
}

function toRagContext(incidents: IncidentResult[]): RAGContextItem[] {
  return incidents.slice(0, 3).map((incident) => ({
    device_problem: incident.device_problem,
    event_type: incident.event_type,
    component_keywords: incident.component_keywords,
    rag_excerpt: incident.rag_excerpt,
  }));
}

function formatProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(progress * 100)));
}

function formatBytes(value: number): string {
  if (value <= 0) {
    return "—";
  }
  const gib = value / 1024 ** 3;
  if (gib >= 1) {
    return `${gib.toFixed(2)} GiB`;
  }
  return `${(value / 1024 ** 2).toFixed(0)} MiB`;
}

export function LocalAiAssistant({
  revisionId,
  productCode,
  productName,
  components,
  canEdit,
  hasUnsavedChanges,
  onApplied,
}: LocalAiAssistantProps) {
  const [webGpuSupport, setWebGpuSupport] = useState<WebGpuSupport | null>(null);
  const [checkingWebGpu, setCheckingWebGpu] = useState(false);
  const [modelId, setModelId] = useState(DEFAULT_LLM_MODEL_ID);
  const [componentId, setComponentId] = useState("");
  const [hints, setHints] = useState("");
  const [engineLoaded, setEngineLoaded] = useState(isLlmLoaded());
  const [loadedModelId, setLoadedModelId] = useState<string | null>(
    getLoadedLlmModelId(),
  );
  const [loadingModel, setLoadingModel] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [busySuggestionId, setBusySuggestionId] = useState<string | null>(null);
  const [progress, setProgress] = useState<InitProgressReport | null>(null);
  const [suggestions, setSuggestions] = useState<DraftSuggestion[]>([]);
  const [rawResponse, setRawResponse] = useState("");
  const [runtimeInfo, setRuntimeInfo] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [parseError, setParseError] = useState("");
  const [incidents, setIncidents] = useState<IncidentResult[]>([]);
  const [incidentStatus, setIncidentStatus] = useState<IncidentStatus>("idle");
  const [incidentNotice, setIncidentNotice] = useState("");
  const [generatedPrompt, setGeneratedPrompt] = useState("");

  useEffect(() => {
    let active = true;
    const run = async () => {
      setCheckingWebGpu(true);
      const result = await checkWebGpuSupport();
      if (active) {
        setWebGpuSupport(result);
        setCheckingWebGpu(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!componentId && components.length > 0) {
      setComponentId(String(components[0].id));
    }
  }, [componentId, components]);

  const selectedModel = getLlmModelOption(modelId);
  const selectedComponent = components.find((component) => String(component.id) === componentId);

  const handleCheckWebGpu = async () => {
    setCheckingWebGpu(true);
    setWebGpuSupport(await checkWebGpuSupport());
    setCheckingWebGpu(false);
  };

  const handleLoadModel = async () => {
    setError("");
    setParseError("");
    setNotice("");
    setLoadingModel(true);
    setProgress({ progress: 0, timeElapsed: 0, text: "Подготовка к загрузке модели..." });

    try {
      await initLlm(modelId, (report) => setProgress(report));
      setEngineLoaded(true);
      setLoadedModelId(getLoadedLlmModelId() ?? modelId);
      setNotice("Локальная модель загружена. Можно генерировать предложения.");
    } catch (cause) {
      if (cause instanceof LlmLoadCancelledError) {
        setNotice(cause.message);
      } else {
        setError(getErrorMessage(cause));
      }
      setEngineLoaded(isLlmLoaded());
      setLoadedModelId(getLoadedLlmModelId());
    } finally {
      setLoadingModel(false);
    }
  };

  const handleCancelLoad = async () => {
    await cancelLlmLoad();
    setLoadingModel(false);
    setGenerating(false);
    setEngineLoaded(false);
    setLoadedModelId(null);
    setProgress(null);
    setNotice("Загрузка модели остановлена. Частично скачанные данные могут остаться в кэше браузера.");
  };

  const handleGenerate = async () => {
    if (!selectedComponent) {
      setError("Выберите компонент для генерации.");
      return;
    }

    const hintsValue = hints.trim();
    setError("");
    setParseError("");
    setNotice("");
    setRawResponse("");
    setSuggestions([]);
    setGeneratedPrompt("");
    setIncidents([]);
    setIncidentNotice("");
    setIncidentStatus("loading");
    setGenerating(true);

    let ragContext: RAGContextItem[] = [];

    try {
      const searchResult = await searchIncidents({
        component_code: selectedComponent.code,
        component_name: selectedComponent.name,
        component_type: selectedComponent.component_type,
        component_description: selectedComponent.description,
        hints: hintsValue,
        limit: 3,
      });
      const found = searchResult.results.slice(0, 3);
      ragContext = toRagContext(found);
      setIncidents(found);
      setIncidentStatus(found.length > 0 ? "ready" : "empty");
    } catch {
      setIncidentStatus("error");
      setIncidentNotice(
        "Не удалось загрузить контекст инцидентов FDA MAUDE. Генерация продолжится без RAG-контекста.",
      );
    }

    const input = toSuggestionInput(
      selectedComponent,
      productCode,
      productName,
      hintsValue,
      ragContext,
    );
    setGeneratedPrompt(JSON.stringify(buildLlmPromptMessages(input)));

    try {
      const result = await generateLlmSuggestions({
        input,
        modelId,
        onProgress: (report) => setProgress(report),
      });

      setSuggestions(
        result.suggestions.map((suggestion, index) => ({
          ...suggestion,
          id: `${Date.now()}-${index}`,
          status: "new",
        })),
      );
      setRawResponse(result.raw_response);
      setEngineLoaded(true);
      setLoadedModelId(result.model_id);
      setRuntimeInfo(
        `GPU: ${result.gpu_vendor} · maxStorageBufferBindingSize: ${formatBytes(result.max_storage_buffer_binding_size)}`,
      );
      setNotice(`Сгенерировано предложений: ${result.suggestions.length}. Проверьте их перед применением.`);
    } catch (cause) {
      if (cause instanceof LlmGenerationCancelledError || cause instanceof LlmLoadCancelledError) {
        setNotice(cause.message);
      } else if (cause instanceof LlmParseError) {
        setParseError(cause.message);
        setRawResponse(cause.rawResponse);
      } else {
        setError(getErrorMessage(cause));
      }
      setEngineLoaded(isLlmLoaded());
      setLoadedModelId(getLoadedLlmModelId());
    } finally {
      setGenerating(false);
    }
  };

  const handleCancelGeneration = () => {
    cancelLlmGeneration();
    setGenerating(false);
    setNotice("Генерация отменена.");
  };

  const handleUnload = async () => {
    await unloadLlm();
    setEngineLoaded(false);
    setLoadedModelId(null);
    setProgress(null);
    setRuntimeInfo("");
    setNotice("Локальный движок выгружен из памяти.");
  };

  const handleReject = (suggestionId: string) => {
    setSuggestions((current) =>
      current.map((suggestion) =>
        suggestion.id === suggestionId ? { ...suggestion, status: "rejected" } : suggestion,
      ),
    );
  };

  const handleApply = async (suggestion: DraftSuggestion) => {
    if (!selectedComponent) {
      setError("Выберите компонент.");
      return;
    }
    if (hasUnsavedChanges) {
      const confirmed = window.confirm(
        "В таблице FMEA есть несохранённые изменения. После применения локального предложения таблица будет перезагружена. Продолжить?",
      );
      if (!confirmed) {
        return;
      }
    }

    setBusySuggestionId(suggestion.id);
    setError("");
    setNotice("");

    try {
      await applyLocalSuggestion(revisionId, {
        component: selectedComponent.id,
        failure_mode: suggestion.failure_mode,
        failure_cause: suggestion.failure_cause,
        failure_effect: suggestion.failure_effect,
        severity: suggestion.severity,
        occurrence: suggestion.occurrence,
        detection: suggestion.detection,
        recommended_action: suggestion.recommended_action,
        source_reference: suggestion.source_reference,
        model_name: loadedModelId ?? modelId,
        prompt:
          generatedPrompt ||
          JSON.stringify(
            buildLlmPromptMessages(
              toSuggestionInput(
                selectedComponent,
                productCode,
                productName,
                hints.trim(),
                toRagContext(incidents),
              ),
            ),
          ),
      });

      setSuggestions((current) =>
        current.map((item) =>
          item.id === suggestion.id ? { ...item, status: "applied" } : item,
        ),
      );
      setNotice("Предложение применено: пункт FMEA добавлен в ревизию.");
      await onApplied();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusySuggestionId(null);
    }
  };

  return (
    <Card className="table-panel local-ai-panel">
      <Card.Body>
        <div className="d-flex justify-content-between align-items-start gap-3 mb-3">
          <div>
            <h2 className="home-section-title mb-1">Локальный ИИ (WebLLM)</h2>
            <p className="text-muted small mb-0">
              Генерация выполняется в браузере. В backend сохраняются только явно применённые предложения.
            </p>
          </div>
          <Badge bg={engineLoaded ? "success" : "secondary"}>
            {engineLoaded ? "Модель загружена" : "Модель не загружена"}
          </Badge>
        </div>

        <Alert variant="secondary" className="small">
          <div className="fw-semibold mb-1">Перед первой загрузкой</div>
          <div>
            Модель весит примерно {modelId === DEFAULT_LLM_MODEL_ID ? "1.6 ГБ" : "0.95 ГБ"}.
            Нужен доступ к CDN (`huggingface.co`, `raw.githubusercontent.com`). Повторные запуски используют Cache API браузера.
          </div>
        </Alert>

        {notice && <Alert variant="info">{notice}</Alert>}
        {error && <Alert variant="danger">{error}</Alert>}
        {parseError && <Alert variant="warning">{parseError}</Alert>}

        <Row className="g-3 align-items-end mb-3">
          <Col md={4}>
            <Form.Group>
              <Form.Label>Модель</Form.Label>
              <Form.Select
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
                disabled={loadingModel || generating || busySuggestionId !== null}
              >
                {LLM_MODEL_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Form.Select>
              <Form.Text className="text-muted">
                VRAM: {selectedModel.vramRequiredMb} MB
              </Form.Text>
            </Form.Group>
          </Col>
          <Col md={4}>
            <Form.Group>
              <Form.Label>Компонент</Form.Label>
              <Form.Select
                value={componentId}
                onChange={(event) => setComponentId(event.target.value)}
                disabled={!canEdit || loadingModel || generating || busySuggestionId !== null}
              >
                <option value="">Выберите компонент</option>
                {components.map((component) => (
                  <option key={component.id} value={component.id}>
                    {component.code} — {component.name}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
          </Col>
          <Col md={4}>
            <Form.Group>
              <Form.Label>Подсказка (опционально)</Form.Label>
              <Form.Control
                value={hints}
                onChange={(event) => setHints(event.target.value)}
                disabled={!canEdit || loadingModel || generating || busySuggestionId !== null}
                placeholder="Например: отказ питания, перегрев, утечка"
              />
            </Form.Group>
          </Col>
        </Row>

        <div className="d-flex flex-wrap gap-2 mb-3">
          <Button variant="outline-secondary" size="sm" onClick={() => void handleCheckWebGpu()} disabled={checkingWebGpu}>
            {checkingWebGpu ? "Проверка..." : "Проверить WebGPU"}
          </Button>
          <Button className="fmea-button fmea-button-blue" size="sm" onClick={() => void handleLoadModel()} disabled={loadingModel || generating || busySuggestionId !== null}>
            {loadingModel ? "Загрузка..." : "Загрузить модель"}
          </Button>
          <Button variant="outline-danger" size="sm" onClick={() => void handleCancelLoad()} disabled={!loadingModel && !generating}>
            Отменить загрузку
          </Button>
          <Button variant="success" size="sm" onClick={() => void handleGenerate()} disabled={!canEdit || loadingModel || generating || !componentId || busySuggestionId !== null}>
            {generating ? "Генерация..." : "Сгенерировать локально"}
          </Button>
          <Button variant="outline-secondary" size="sm" onClick={handleCancelGeneration} disabled={!generating}>
            Отменить генерацию
          </Button>
          <Button variant="outline-dark" size="sm" onClick={() => void handleUnload()} disabled={loadingModel || generating || !engineLoaded || busySuggestionId !== null}>
            Выгрузить
          </Button>
        </div>

        {checkingWebGpu && !webGpuSupport && (
          <div className="d-flex align-items-center gap-2 text-muted small mb-3">
            <Spinner animation="border" size="sm" />
            <span>Проверяем WebGPU...</span>
          </div>
        )}

        {webGpuSupport && (
          <Alert variant={webGpuSupport.supported && webGpuSupport.adapterAvailable ? "success" : "warning"} className="small">
            <div className="fw-semibold">
              {webGpuSupport.supported && webGpuSupport.adapterAvailable ? "WebGPU доступен" : "WebGPU недоступен или ограничен"}
            </div>
            <div>{webGpuSupport.reason ?? "Адаптер WebGPU найден."}</div>
            {webGpuSupport.adapter && (
              <div className="mt-1">
                {webGpuSupport.adapter.description} · maxStorageBufferBindingSize: {formatBytes(webGpuSupport.adapter.maxStorageBufferBindingSize)}
              </div>
            )}
          </Alert>
        )}

        {progress && (
          <div className="mb-3">
            <div className="d-flex justify-content-between small text-muted mb-1">
              <span>{progress.text || "Выполняется..."}</span>
              <span>{formatProgress(progress.progress)}%</span>
            </div>
            <ProgressBar now={formatProgress(progress.progress)} animated={loadingModel || generating} />
          </div>
        )}

        <div className="small text-muted mb-3">
          Загруженная модель: {loadedModelId ?? "нет"}
          {runtimeInfo ? ` · ${runtimeInfo}` : ""}
        </div>

        {incidentStatus !== "idle" && (
          <div className="local-ai-incidents mb-3">
            <div className="d-flex align-items-center gap-2 mb-1">
              <span className="fw-semibold small">Похожие инциденты FDA MAUDE</span>
              <Badge bg="info" text="dark">RAG-контекст</Badge>
              {incidentStatus === "loading" && <Spinner animation="border" size="sm" />}
            </div>

            {incidentStatus === "loading" && (
              <div className="small text-muted">Поиск похожих инцидентов в базе знаний...</div>
            )}

            {incidentStatus === "empty" && (
              <div className="small text-muted">
                Похожих реальных инцидентов не найдено. Генерация выполняется без RAG-контекста.
              </div>
            )}

            {incidentNotice && <Alert variant="warning" className="small mb-2">{incidentNotice}</Alert>}

            {incidents.length > 0 && (
              <>
                <div className="small text-muted mb-2">
                  Используются только как справочный контекст. Модель не должна переносить названия
                  устройств, номера отчётов и даты.
                </div>
                <ul className="local-ai-incident-list mb-0">
                  {incidents.map((incident) => (
                    <li key={incident.id}>
                      <div className="fw-semibold">
                        {incident.source_url ? (
                          <a href={incident.source_url} target="_blank" rel="noreferrer">
                            {incident.device_problem || incident.event_type || incident.source_id}
                          </a>
                        ) : (
                          incident.device_problem || incident.event_type || incident.source_id
                        )}
                      </div>
                      <div className="small text-muted">{incident.rag_excerpt}</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {!canEdit && (
          <Alert variant="info">
            Ревизия доступна только для просмотра. Применение локальных предложений отключено.
          </Alert>
        )}

        {suggestions.length > 0 ? (
          <div className="suggestion-list">
            {suggestions.map((suggestion) => (
              <Card key={suggestion.id} className="suggestion-card">
                <Card.Body>
                  <div className="suggestion-card-head">
                    <strong>{suggestion.failure_mode}</strong>
                    <span className={`suggestion-status suggestion-status-${suggestion.status === "new" ? "new" : suggestion.status === "applied" ? "applied" : "rejected"}`}>
                      {suggestion.status === "new" ? "Новая" : suggestion.status === "applied" ? "Применена" : "Отклонена"}
                    </span>
                  </div>

                  <div className="suggestion-item">
                    <div>
                      <div><span className="suggestion-label">Причина:</span> {suggestion.failure_cause}</div>
                      <div><span className="suggestion-label">Последствие:</span> {suggestion.failure_effect}</div>
                      <div><span className="suggestion-label">Рекомендация:</span> {suggestion.recommended_action}</div>
                      <div><span className="suggestion-label">Источник:</span> {suggestion.source_reference}</div>
                    </div>
                    <div className="suggestion-scores">
                      <span>S {suggestion.severity}</span>
                      <span>O {suggestion.occurrence}</span>
                      <span>D {suggestion.detection}</span>
                      <strong>RPN {suggestion.severity * suggestion.occurrence * suggestion.detection}</strong>
                    </div>
                  </div>

                  <div className="suggestion-actions">
                    <Button
                      type="button"
                      size="sm"
                      className="fmea-button fmea-button-blue"
                      disabled={!canEdit || busySuggestionId !== null || suggestion.status !== "new"}
                      onClick={() => void handleApply(suggestion)}
                    >
                      {busySuggestionId === suggestion.id ? "Применение..." : "Применить к FMEA"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="fmea-button fmea-button-danger"
                      disabled={busySuggestionId !== null || suggestion.status !== "new"}
                      onClick={() => handleReject(suggestion.id)}
                    >
                      Отклонить
                    </Button>
                  </div>
                </Card.Body>
              </Card>
            ))}
          </div>
        ) : (
          <div className="text-muted">Локальные предложения ещё не сгенерированы.</div>
        )}

        {rawResponse && (
          <details className="mt-3">
            <summary className="small text-muted">Показать raw JSON</summary>
            <pre className="local-ai-raw mt-2">{rawResponse}</pre>
          </details>
        )}
      </Card.Body>
    </Card>
  );
}

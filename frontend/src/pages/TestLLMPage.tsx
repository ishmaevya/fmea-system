import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, ProgressBar, Row, Spinner } from "react-bootstrap";
import type { InitProgressReport } from "@mlc-ai/web-llm";
import {
  DEFAULT_LLM_MODEL_ID,
  LLM_MODEL_OPTIONS,
  getLlmModelOption,
} from "../llm/model";
import { buildLlmPromptMessages, type LlmSuggestionInput } from "../llm/prompt";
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
import "./TestLLMPage.css";

interface FormState {
  modelId: string;
  productCode: string;
  productName: string;
  componentCode: string;
  componentName: string;
  componentType: string;
  componentDescription: string;
  hints: string;
  count: string;
}

const initialForm: FormState = {
  modelId: DEFAULT_LLM_MODEL_ID,
  productCode: "HUM-001",
  productName: "Увлажнитель дыхательных смесей",
  componentCode: "HEATER",
  componentName: "Нагреватель воды",
  componentType: "Электрический",
  componentDescription: "Нагреватель воды с датчиком температуры и защитным термостатом.",
  hints: "Учесть риск перегрева, ожога и недостаточного увлажнения дыхательной смеси.",
  count: "3",
};

function toSuggestionInput(form: FormState): LlmSuggestionInput {
  const countValue = Number(form.count);

  return {
    product_code: form.productCode.trim(),
    product_name: form.productName.trim(),
    component_code: form.componentCode.trim(),
    component_name: form.componentName.trim(),
    component_type: form.componentType.trim(),
    component_description: form.componentDescription.trim(),
    hints: form.hints.trim(),
    count: Number.isFinite(countValue) ? countValue : 3,
  };
}

function formatBytes(value: number): string {
  if (value <= 0) {
    return "—";
  }

  const gib = value / 1024 ** 3;
  if (gib >= 1) {
    return `${gib.toFixed(2)} GiB`;
  }

  const mib = value / 1024 ** 2;
  return `${mib.toFixed(0)} MiB`;
}

function formatProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }

  return Math.min(100, Math.max(0, Math.round(progress * 100)));
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "Произошла непредвиденная ошибка.";
}

export function TestLLMPage() {
  const [form, setForm] = useState<FormState>(initialForm);
  const [webGpuSupport, setWebGpuSupport] = useState<WebGpuSupport | null>(null);
  const [webGpuLoading, setWebGpuLoading] = useState(false);
  const [engineLoaded, setEngineLoaded] = useState(isLlmLoaded());
  const [loadedModelId, setLoadedModelId] = useState<string | null>(
    getLoadedLlmModelId(),
  );
  const [loadingModel, setLoadingModel] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<InitProgressReport | null>(null);
  const [suggestions, setSuggestions] = useState<LlmSuggestion[]>([]);
  const [rawResponse, setRawResponse] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [parseError, setParseError] = useState("");
  const [runtimeInfo, setRuntimeInfo] = useState("");

  useEffect(() => {
    let active = true;

    const run = async () => {
      setWebGpuLoading(true);
      const result = await checkWebGpuSupport();
      if (active) {
        setWebGpuSupport(result);
        setWebGpuLoading(false);
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, []);

  const selectedModel = getLlmModelOption(form.modelId);
  const promptPreview = JSON.stringify(
    buildLlmPromptMessages(toSuggestionInput(form)),
    null,
    2,
  );

  const updateField = (field: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleCheckWebGpu = async () => {
    setWebGpuLoading(true);
    const result = await checkWebGpuSupport();
    setWebGpuSupport(result);
    setWebGpuLoading(false);
  };

  const handleLoadModel = async () => {
    setError("");
    setParseError("");
    setNotice("");
    setLoadingModel(true);
    setProgress({
      progress: 0,
      timeElapsed: 0,
      text: "Подготовка к загрузке модели...",
    });

    try {
      await initLlm(form.modelId, (report) => {
        setProgress(report);
      });
      setEngineLoaded(true);
      setLoadedModelId(getLoadedLlmModelId() ?? form.modelId);
      setNotice("Модель загружена. Можно запускать генерацию.");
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
    setError("");
    setParseError("");
    setNotice("");
    setSuggestions([]);
    setRawResponse("");
    setGenerating(true);

    try {
      const result = await generateLlmSuggestions({
        input: toSuggestionInput(form),
        modelId: form.modelId,
        onProgress: (report) => {
          setProgress(report);
        },
      });

      setSuggestions(result.suggestions);
      setRawResponse(result.raw_response);
      setEngineLoaded(true);
      setLoadedModelId(result.model_id);
      setRuntimeInfo(
        `GPU: ${result.gpu_vendor} · maxStorageBufferBindingSize: ${formatBytes(result.max_storage_buffer_binding_size)}`,
      );
      setNotice(`Сгенерировано предложений: ${result.suggestions.length}.`);
    } catch (cause) {
      if (cause instanceof LlmGenerationCancelledError) {
        setNotice(cause.message);
      } else if (cause instanceof LlmParseError) {
        setParseError(cause.message);
        setRawResponse(cause.rawResponse);
      } else if (cause instanceof LlmLoadCancelledError) {
        setNotice(cause.message);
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

  return (
    <div className="test-llm-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Тест локальной LLM</h1>
          <p className="page-subtitle">
            Проверка WebLLM в браузере без записи предложений в базу.
          </p>
        </div>
        <Badge bg={engineLoaded ? "success" : "secondary"} className="status-badge">
          {engineLoaded ? "Модель загружена" : "Модель не загружена"}
        </Badge>
      </div>

      {notice && <Alert variant="info">{notice}</Alert>}
      {error && <Alert variant="danger">{error}</Alert>}
      {parseError && <Alert variant="warning">{parseError}</Alert>}

      <Row className="g-4">
        <Col xl={5}>
          <Card className="panel-card mb-4">
            <Card.Body>
              <div className="d-flex justify-content-between align-items-start gap-3 mb-3">
                <div>
                  <h2 className="home-section-title mb-1">Проверка WebGPU</h2>
                  <p className="text-muted small mb-0">
                    Для локального запуска нужен Chrome или Edge 113+ с включённым аппаратным ускорением.
                  </p>
                </div>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  onClick={() => void handleCheckWebGpu()}
                  disabled={webGpuLoading}
                >
                  {webGpuLoading ? "Проверка..." : "Проверить"}
                </Button>
              </div>

              {webGpuLoading && !webGpuSupport && (
                <div className="d-flex align-items-center gap-2 text-muted">
                  <Spinner animation="border" size="sm" />
                  <span>Проверяем поддержку WebGPU...</span>
                </div>
              )}

              {webGpuSupport && (
                <Alert
                  variant={
                    webGpuSupport.supported && webGpuSupport.adapterAvailable
                      ? "success"
                      : "warning"
                  }
                  className="mb-0"
                >
                  <div className="fw-semibold mb-1">
                    {webGpuSupport.supported && webGpuSupport.adapterAvailable
                      ? "WebGPU доступен"
                      : "WebGPU недоступен или ограничен"}
                  </div>
                  <div>{webGpuSupport.reason ?? "Адаптер WebGPU найден."}</div>
                  {webGpuSupport.adapter && (
                    <div className="small mt-2">
                      <div>Адаптер: {webGpuSupport.adapter.description}</div>
                      <div>
                        maxBufferSize: {formatBytes(webGpuSupport.adapter.maxBufferSize)}
                      </div>
                      <div>
                        maxStorageBufferBindingSize:{" "}
                        {formatBytes(webGpuSupport.adapter.maxStorageBufferBindingSize)}
                      </div>
                    </div>
                  )}
                </Alert>
              )}
            </Card.Body>
          </Card>

          <Card className="panel-card">
            <Card.Body>
              <h2 className="home-section-title mb-3">Параметры генерации</h2>

              <Form.Group className="mb-3">
                <Form.Label>Модель</Form.Label>
                <Form.Select
                  value={form.modelId}
                  onChange={(event) => updateField("modelId", event.target.value)}
                  disabled={loadingModel || generating}
                >
                  {LLM_MODEL_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </Form.Select>
                <Form.Text className="text-muted">
                  VRAM (оценка): {selectedModel.vramRequiredMb} MB · context: {selectedModel.contextWindowSize}
                </Form.Text>
              </Form.Group>

              <Alert variant="secondary" className="small">
                <div className="fw-semibold mb-1">Перед первой загрузкой</div>
                <div>
                  Модель весит примерно {selectedModel.id === DEFAULT_LLM_MODEL_ID ? "1.6 ГБ" : "0.95 ГБ"}.
                  Первая загрузка может занять несколько минут и требует доступ к CDN
                  (huggingface.co, raw.githubusercontent.com).
                </div>
                <div className="mt-2">
                  При повторном запуске браузер использует Cache API; при обрыве обычно
                  возможна догрузка или переиспользование уже скачанных частей.
                </div>
              </Alert>

              <Row className="g-3">
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Код изделия</Form.Label>
                    <Form.Control
                      value={form.productCode}
                      onChange={(event) => updateField("productCode", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Название изделия</Form.Label>
                    <Form.Control
                      value={form.productName}
                      onChange={(event) => updateField("productName", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Код компонента</Form.Label>
                    <Form.Control
                      value={form.componentCode}
                      onChange={(event) => updateField("componentCode", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Название компонента</Form.Label>
                    <Form.Control
                      value={form.componentName}
                      onChange={(event) => updateField("componentName", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Тип компонента</Form.Label>
                    <Form.Control
                      value={form.componentType}
                      onChange={(event) => updateField("componentType", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Количество предложений</Form.Label>
                    <Form.Control
                      type="number"
                      min={1}
                      max={5}
                      value={form.count}
                      onChange={(event) => updateField("count", event.target.value)}
                    />
                  </Form.Group>
                </Col>
                <Col xs={12}>
                  <Form.Group>
                    <Form.Label>Описание компонента</Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={3}
                      value={form.componentDescription}
                      onChange={(event) =>
                        updateField("componentDescription", event.target.value)
                      }
                    />
                  </Form.Group>
                </Col>
                <Col xs={12}>
                  <Form.Group>
                    <Form.Label>Подсказки</Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={3}
                      value={form.hints}
                      onChange={(event) => updateField("hints", event.target.value)}
                    />
                  </Form.Group>
                </Col>
              </Row>

              <div className="d-flex flex-wrap gap-2 mt-4">
                <Button
                  className="fmea-primary-button"
                  onClick={() => void handleLoadModel()}
                  disabled={loadingModel || generating}
                >
                  {loadingModel ? "Загрузка..." : "Загрузить модель"}
                </Button>
                <Button
                  variant="outline-danger"
                  onClick={() => void handleCancelLoad()}
                  disabled={!loadingModel && !generating}
                >
                  Отменить загрузку
                </Button>
                <Button
                  variant="success"
                  onClick={() => void handleGenerate()}
                  disabled={loadingModel || generating}
                >
                  {generating ? "Генерация..." : "Сгенерировать"}
                </Button>
                <Button
                  variant="outline-secondary"
                  onClick={handleCancelGeneration}
                  disabled={!generating}
                >
                  Отменить генерацию
                </Button>
                <Button
                  variant="outline-dark"
                  onClick={() => void handleUnload()}
                  disabled={loadingModel || generating || !engineLoaded}
                >
                  Выгрузить
                </Button>
              </div>

              {progress && (
                <div className="mt-4">
                  <div className="d-flex justify-content-between small text-muted mb-1">
                    <span>{progress.text || "Выполняется..."}</span>
                    <span>{formatProgress(progress.progress)}%</span>
                  </div>
                  <ProgressBar
                    now={formatProgress(progress.progress)}
                    animated={loadingModel || generating}
                  />
                  <div className="small text-muted mt-2">
                    Время: {progress.timeElapsed.toFixed(1)} сек.
                  </div>
                </div>
              )}

              <div className="small text-muted mt-3">
                Загруженная модель: {loadedModelId ?? "нет"}
              </div>
              {runtimeInfo && <div className="small text-muted mt-1">{runtimeInfo}</div>}
            </Card.Body>
          </Card>
        </Col>

        <Col xl={7}>
          <Card className="panel-card mb-4">
            <Card.Body>
              <h2 className="home-section-title mb-3">Предложения</h2>
              {suggestions.length === 0 ? (
                <div className="text-muted">
                  После генерации здесь появятся карточки предложений. На этом этапе ничего не сохраняется в backend.
                </div>
              ) : (
                <div className="d-flex flex-column gap-3">
                  {suggestions.map((suggestion, index) => (
                    <Card key={`${suggestion.failure_mode}-${index}`} className="suggestion-card">
                      <Card.Body>
                        <div className="d-flex justify-content-between align-items-start gap-3 mb-2">
                          <div className="fw-semibold">{suggestion.failure_mode}</div>
                          <Badge bg="light" text="dark">
                            S {suggestion.severity} / O {suggestion.occurrence} / D {suggestion.detection}
                          </Badge>
                        </div>
                        <div className="small mb-1">
                          <span className="fw-semibold">Причина:</span> {suggestion.failure_cause}
                        </div>
                        <div className="small mb-1">
                          <span className="fw-semibold">Последствие:</span> {suggestion.failure_effect}
                        </div>
                        <div className="small mb-1">
                          <span className="fw-semibold">Действие:</span> {suggestion.recommended_action}
                        </div>
                        <div className="small text-muted">
                          <span className="fw-semibold">Источник:</span> {suggestion.source_reference}
                        </div>
                      </Card.Body>
                    </Card>
                  ))}
                </div>
              )}
            </Card.Body>
          </Card>

          <Card className="panel-card mb-4">
            <Card.Body>
              <h2 className="home-section-title mb-3">Raw JSON</h2>
              {rawResponse ? (
                <pre className="llm-raw-response">{rawResponse}</pre>
              ) : (
                <div className="text-muted">Сырой ответ модели появится здесь.</div>
              )}
            </Card.Body>
          </Card>

          <Card className="panel-card">
            <Card.Body>
              <h2 className="home-section-title mb-3">Prompt preview</h2>
              <pre className="llm-raw-response">{promptPreview}</pre>
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </div>
  );
}

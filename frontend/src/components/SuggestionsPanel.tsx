import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Col, Form, Row } from "react-bootstrap";
import { getErrorMessage } from "../api/errors";
import {
  applySuggestion,
  createSuggestion,
  listSuggestions,
  rejectSuggestion,
} from "../api/suggestions";
import type {
  Component as ProductComponent,
  Suggestion,
  SuggestionStatus,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { formatDate } from "../utils/format";
import "./SuggestionsPanel.css";

interface SuggestionsPanelProps {
  revisionId: number;
  components: ProductComponent[];
  canEdit: boolean;
  onItemsChanged: () => void;
}

const statusLabels: Record<SuggestionStatus, string> = {
  new: "Новая",
  applied: "Применена",
  rejected: "Отклонена",
};

export function SuggestionsPanel({
  revisionId,
  components,
  canEdit,
  onItemsChanged,
}: SuggestionsPanelProps) {
  const { user } = useAuth();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [componentId, setComponentId] = useState("");
  const [hints, setHints] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listSuggestions({
        revision: revisionId,
        page_size: 100,
      });
      setSuggestions(data.results);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [revisionId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!componentId && components.length > 0) {
      setComponentId(String(components[0].id));
    }
  }, [components, componentId]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!componentId) {
      setError("Выберите компонент");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await createSuggestion({
        revision: revisionId,
        component: Number(componentId),
        hints: hints.trim() || undefined,
      });
      setHints("");
      setNotice("Подсказка получена");
      await reload();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (suggestion: Suggestion) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await applySuggestion(suggestion.id);
      setNotice("Подсказка применена, пункт FMEA добавлен");
      await reload();
      onItemsChanged();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (suggestion: Suggestion) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await rejectSuggestion(suggestion.id);
      setNotice("Подсказка отклонена");
      await reload();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const canReject = (suggestion: Suggestion) =>
    suggestion.status === "new" &&
    (suggestion.created_by === user?.id ||
      user?.role === "quality" ||
      user?.role === "admin");

  return (
    <Card className="table-panel suggestions-panel">
      <Card.Body>
        <h2 className="home-section-title">LLM-подсказки</h2>
        <Alert variant="secondary" className="suggestions-disclaimer">
          Демонстрационная заглушка, а не реальная языковая модель. Подсказки
          требуют проверки инженером перед применением.
        </Alert>

        {notice && <Alert variant="success">{notice}</Alert>}
        {error && <Alert variant="danger">{error}</Alert>}

        <Form onSubmit={(event) => void handleCreate(event)} className="mb-4">
          <Row className="g-3 align-items-end">
            <Col md={5}>
              <Form.Group controlId="suggestion-component">
                <Form.Label>Компонент</Form.Label>
                <Form.Select
                  value={componentId}
                  onChange={(event) => setComponentId(event.target.value)}
                  disabled={!canEdit || busy || components.length === 0}
                  required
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
            <Col md={5}>
              <Form.Group controlId="suggestion-hints">
                <Form.Label>Подсказка для заглушки</Form.Label>
                <Form.Control
                  type="text"
                  value={hints}
                  onChange={(event) => setHints(event.target.value)}
                  disabled={!canEdit || busy}
                  placeholder="Например: уплотнение и влага"
                />
              </Form.Group>
            </Col>
            <Col md={2}>
              <Button
                type="submit"
                className="fmea-button fmea-button-blue"
                disabled={!canEdit || busy || !componentId}
              >
                {busy ? "Работа..." : "Запросить"}
              </Button>
            </Col>
          </Row>
        </Form>

        {loading ? (
          <p className="suggestions-empty">Загрузка подсказок...</p>
        ) : suggestions.length === 0 ? (
          <p className="suggestions-empty">Подсказок пока нет</p>
        ) : (
          <div className="suggestion-list">
            {suggestions.map((suggestion) => (
              <Card key={suggestion.id} className="suggestion-card">
                <Card.Body>
                  <div className="suggestion-card-head">
                    <div>
                      <strong>
                        {suggestion.component_code} —{" "}
                        {suggestion.component_name}
                      </strong>
                      <div className="suggestion-meta">
                        {suggestion.provider} · {suggestion.model_name} ·{" "}
                        {formatDate(suggestion.created_at)}
                      </div>
                    </div>
                    <span
                      className={`suggestion-status suggestion-status-${suggestion.status}`}
                    >
                      {statusLabels[suggestion.status]}
                    </span>
                  </div>

                  <div className="suggestions-disclaimer">
                    {suggestion.response.disclaimer}
                  </div>

                  {suggestion.response.suggestions.map((item, index) => (
                    <div key={index} className="suggestion-item">
                      <div>
                        <strong>{item.failure_mode}</strong>
                        <div>
                          <span className="suggestion-label">Причина:</span>{" "}
                          {item.failure_cause}
                        </div>
                        <div>
                          <span className="suggestion-label">Последствие:</span>{" "}
                          {item.failure_effect}
                        </div>
                        <div>
                          <span className="suggestion-label">Рекомендация:</span>{" "}
                          {item.recommended_action}
                        </div>
                        <div>
                          <span className="suggestion-label">Источник:</span>{" "}
                          {item.source_reference}
                        </div>
                      </div>
                      <div className="suggestion-scores">
                        <span>S {item.severity}</span>
                        <span>O {item.occurrence}</span>
                        <span>D {item.detection}</span>
                        <strong>
                          RPN {item.severity * item.occurrence * item.detection}
                        </strong>
                      </div>
                    </div>
                  ))}

                  <div className="suggestion-actions">
                    <Button
                      type="button"
                      size="sm"
                      className="fmea-button fmea-button-blue"
                      disabled={!canEdit || busy || suggestion.status !== "new"}
                      onClick={() => void handleApply(suggestion)}
                    >
                      Применить
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="fmea-button fmea-button-danger"
                      disabled={!canReject(suggestion) || busy}
                      onClick={() => void handleReject(suggestion)}
                    >
                      Отклонить
                    </Button>
                  </div>
                </Card.Body>
              </Card>
            ))}
          </div>
        )}
      </Card.Body>
    </Card>
  );
}

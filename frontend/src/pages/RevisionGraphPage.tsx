import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Col, Form, Row } from "react-bootstrap";
import { Link, useParams } from "react-router-dom";
import { getErrorMessage } from "../api/errors";
import {
  createRevisionDependency,
  deleteDependency,
  getRevision,
  getRevisionGraph,
  listRevisionItems,
} from "../api/revisions";
import type {
  DependencyType,
  FMEAItem,
  Revision,
  RevisionGraph,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { RevisionStatusBadge } from "../components/StatusBadges";
import { RiskGraph } from "../components/RiskGraph";
import { formatDate } from "../utils/format";
import "./RevisionGraphPage.css";

interface GraphData {
  revision: Revision;
  graph: RevisionGraph;
  items: FMEAItem[];
}

const relationLabels: Record<DependencyType, string> = {
  causes: "Приводит к",
  affects: "Влияет на",
  mitigates: "Снижает риск",
};

export function RevisionGraphPage() {
  const { revisionId: revisionIdParam } = useParams();
  const revisionId = Number(revisionIdParam);
  const { user } = useAuth();

  const [data, setData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sourceItem, setSourceItem] = useState("");
  const [targetItem, setTargetItem] = useState("");
  const [relationType, setRelationType] = useState<DependencyType>("causes");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const reload = useCallback(async () => {
    if (!Number.isFinite(revisionId)) {
      setError("Некорректный идентификатор ревизии");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const [revision, graph, items] = await Promise.all([
        getRevision(revisionId),
        getRevisionGraph(revisionId),
        listRevisionItems(revisionId, { page_size: 500 }),
      ]);
      setData({ revision, graph, items: items.results });
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [revisionId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const canEdit =
    data?.revision.status === "draft" ||
    (data?.revision.status === "review" &&
      (user?.role === "quality" || user?.role === "admin"));

  const itemById = new Map(data?.items.map((item) => [item.id, item]) ?? []);
  const itemLabel = (id: number) => {
    const item = itemById.get(id);
    return item ? `${item.component_code} — ${item.failure_mode}` : `Пункт ${id}`;
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || !sourceItem || !targetItem || sourceItem === targetItem) {
      setActionError("Выберите два разных пункта FMEA");
      return;
    }

    setSaving(true);
    setActionError("");
    setNotice("");
    try {
      await createRevisionDependency(revisionId, {
        source_item: Number(sourceItem),
        target_item: Number(targetItem),
        relation_type: relationType,
        description: description.trim() || undefined,
      });
      setSourceItem("");
      setTargetItem("");
      setDescription("");
      setNotice("Связь создана");
      await reload();
    } catch (cause) {
      setActionError(getErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm("Удалить связь?")) {
      return;
    }

    setActionError("");
    setNotice("");
    try {
      await deleteDependency(id);
      setNotice("Связь удалена");
      await reload();
    } catch (cause) {
      setActionError(getErrorMessage(cause));
    }
  };

  if (loading && !data) {
    return <LoadingPanel label="Загрузка графа..." />;
  }

  if (error && !data) {
    return <ErrorPanel message={error} onRetry={() => void reload()} />;
  }

  if (!data) {
    return <Alert variant="warning">Граф недоступен.</Alert>;
  }

  const { revision, graph, items } = data;

  return (
    <div className="revision-graph-page">
      <Breadcrumbs
        items={[
          { label: "Главная", path: "/" },
          { label: "Ревизии", path: "/revisions" },
          { label: `Ревизия ${revision.version}`, path: `/revisions/${revision.id}` },
          { label: "Граф связей" },
        ]}
      />

      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="page-title">Граф связей ревизии {revision.version}</h1>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <RevisionStatusBadge status={revision.status} />
            <span className="page-subtitle">
              {revision.product_code} — {revision.product_name} ·{" "}
              {formatDate(revision.created_at)}
            </span>
          </div>
        </div>
        <Link to={`/revisions/${revision.id}`} className="fmea-button">
          К ревизии
        </Link>
      </div>

      {notice && <Alert variant="success">{notice}</Alert>}
      {actionError && <Alert variant="danger">{actionError}</Alert>}
      {error && <Alert variant="danger">{error}</Alert>}

      <Row className="g-4">
        <Col lg={4}>
          <Card className="filter-panel">
            <Card.Body>
              <h2 className="home-section-title">Новая связь</h2>
              {!canEdit && (
                <Alert variant="info">
                  Связи можно менять в черновике; на проверке — только
                  quality/admin.
                </Alert>
              )}
              <Form onSubmit={(event) => void handleCreate(event)}>
                <Form.Group className="mb-3">
                  <Form.Label>Источник</Form.Label>
                  <Form.Select
                    value={sourceItem}
                    onChange={(event) => setSourceItem(event.target.value)}
                    disabled={!canEdit}
                    required
                  >
                    <option value="">Выберите пункт</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {itemLabel(item.id)}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label>Цель</Form.Label>
                  <Form.Select
                    value={targetItem}
                    onChange={(event) => setTargetItem(event.target.value)}
                    disabled={!canEdit}
                    required
                  >
                    <option value="">Выберите пункт</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {itemLabel(item.id)}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label>Тип связи</Form.Label>
                  <Form.Select
                    value={relationType}
                    onChange={(event) =>
                      setRelationType(event.target.value as DependencyType)
                    }
                    disabled={!canEdit}
                  >
                    {Object.entries(relationLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                <Form.Group className="mb-3">
                  <Form.Label>Описание</Form.Label>
                  <Form.Control
                    type="text"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    disabled={!canEdit}
                    placeholder="Необязательно"
                  />
                </Form.Group>

                <Button
                  type="submit"
                  className="fmea-button fmea-button-blue"
                  disabled={!canEdit || saving}
                >
                  {saving ? "Создание..." : "Добавить связь"}
                </Button>
              </Form>
            </Card.Body>
          </Card>

          <Card className="table-panel mt-3">
            <Card.Body>
              <h2 className="home-section-title">
                Связи ({graph.edges.length})
              </h2>
              {graph.edges.length === 0 ? (
                <p className="revision-graph-empty">Связи ещё не добавлены</p>
              ) : (
                <div className="dependency-list">
                  {graph.edges.map((edge) => (
                    <div key={edge.id} className="dependency-item">
                      <div className="dependency-item-main">
                        <strong>{edge.relation_type_display}</strong>
                        <span>
                          {itemLabel(edge.source)} → {itemLabel(edge.target)}
                        </span>
                        {edge.description && (
                          <span className="dependency-item-description">
                            {edge.description}
                          </span>
                        )}
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          className="product-card-archive"
                          onClick={() => void handleDelete(edge.id)}
                        >
                          Удалить
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card.Body>
          </Card>
        </Col>

        <Col lg={8}>
          <Card className="table-panel h-100">
            <Card.Body>
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h2 className="home-section-title mb-0">Схема связей</h2>
                <span className="page-subtitle">
                  Узлов: {graph.nodes.length} · Связей: {graph.edges.length}
                </span>
              </div>
              {graph.nodes.length === 0 ? (
                <Alert variant="light" className="m-0">
                  Добавьте пункты FMEA в ревизии, чтобы построить граф.
                </Alert>
              ) : (
                <>
                  <RiskGraph graph={graph} />
                  <div className="risk-graph-legend mt-3" aria-label="Легенда графа">
                    <div className="risk-graph-legend-group">
                      <span className="risk-graph-legend-title">Приоритет (RPN):</span>
                      <span className="risk-graph-legend-item"><i className="legend-swatch legend-priority-low" />Низкий &lt; 51</span>
                      <span className="risk-graph-legend-item"><i className="legend-swatch legend-priority-medium" />Средний 51–125</span>
                      <span className="risk-graph-legend-item"><i className="legend-swatch legend-priority-high" />Высокий 126–249</span>
                      <span className="risk-graph-legend-item"><i className="legend-swatch legend-priority-critical" />Критический ≥ 250</span>
                    </div>
                    <div className="risk-graph-legend-group">
                      <span className="risk-graph-legend-title">Связь:</span>
                      <span className="risk-graph-legend-item"><i className="legend-line legend-edge-causes" />Вызывает</span>
                      <span className="risk-graph-legend-item"><i className="legend-line legend-edge-affects" />Влияет</span>
                      <span className="risk-graph-legend-item"><i className="legend-line legend-edge-mitigates" />Снижает риск</span>
                    </div>
                  </div>
                </>
              )}
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </div>
  );
}

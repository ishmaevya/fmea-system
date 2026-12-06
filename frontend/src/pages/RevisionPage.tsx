import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Col, Form, Row, Table } from "react-bootstrap";
import { Link, useNavigate, useParams } from "react-router-dom";
import { listProductComponents } from "../api/catalog";
import { getErrorMessage } from "../api/errors";
import {
  approveRevision,
  archiveRevision,
  bulkUpdateItems,
  cloneRevision,
  getRevision,
  listRevisionItems,
  rejectRevision,
  submitRevision,
} from "../api/revisions";
import type { Component, FMEAItem, ItemStatus, Revision } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { RoleGate } from "../auth/RoleGate";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { LocalAiAssistant } from "../components/LocalAiAssistant";
import { SuggestionsPanel } from "../components/SuggestionsPanel";
import {
  ActionPriorityBadge,
  RevisionStatusBadge,
} from "../components/StatusBadges";
import {
  calculateActionPriority,
  calculateRpn,
  formatDate,
  itemStatusLabels,
} from "../utils/format";
import "./RevisionPage.css";

interface EditableItem {
  id?: number;
  component: number;
  failure_mode: string;
  failure_cause: string;
  failure_effect: string;
  severity: number;
  occurrence: number;
  detection: number;
  recommended_action: string;
  due_date: string;
  status: ItemStatus;
  sourceLabel?: string;
}

function toEditableItem(item: FMEAItem): EditableItem {
  return {
    id: item.id,
    component: item.component,
    failure_mode: item.failure_mode,
    failure_cause: item.failure_cause,
    failure_effect: item.failure_effect,
    severity: item.severity,
    occurrence: item.occurrence,
    detection: item.detection,
    recommended_action: item.recommended_action,
    due_date: item.due_date ?? "",
    status: item.status,
    sourceLabel: item.source_display,
  };
}

function createEmptyItem(componentId: number): EditableItem {
  return {
    component: componentId,
    failure_mode: "",
    failure_cause: "",
    failure_effect: "",
    severity: 1,
    occurrence: 1,
    detection: 1,
    recommended_action: "",
    due_date: "",
    status: "open",
  };
}

export function RevisionPage() {
  const { revisionId: rawRevisionId } = useParams();
  const revisionId = Number(rawRevisionId);
  const navigate = useNavigate();
  const { user } = useAuth();

  const [revision, setRevision] = useState<Revision | null>(null);
  const [components, setComponents] = useState<Component[]>([]);
  const [items, setItems] = useState<EditableItem[]>([]);
  const [deletedIds, setDeletedIds] = useState<number[]>([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState("");

  useEffect(() => {
    if (!Number.isInteger(revisionId) || revisionId <= 0) {
      setError("Некорректный идентификатор ревизии");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    getRevision(revisionId)
      .then(async (revisionData) => {
        const [itemsData, componentsData] = await Promise.all([
          listRevisionItems(revisionId),
          listProductComponents(revisionData.product),
        ]);
        if (!cancelled) {
          setRevision(revisionData);
          setItems(itemsData.results.map(toEditableItem));
          setComponents(componentsData.results);
          setDeletedIds([]);
          setDirty(false);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(getErrorMessage(cause));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [revisionId, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const canEdit =
    revision?.status === "draft" ||
    (revision?.status === "review" &&
      (user?.role === "quality" || user?.role === "admin"));

  const updateItem = (index: number, patch: Partial<EditableItem>) => {
    setDirty(true);
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  };

  const handleAddItem = () => {
    setDirty(true);
    const firstActive = components.find((component) => component.is_active);
    setItems((current) => [
      ...current,
      createEmptyItem(firstActive?.id ?? components[0]?.id ?? 0),
    ]);
  };

  const handleRemoveItem = (index: number) => {
    setDirty(true);
    const item = items[index];
    if (item.id) {
      setDeletedIds((current) => [...current, item.id as number]);
    }
    setItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    setNotice("");

    try {
      const response = await bulkUpdateItems(revisionId, {
        items: items.map((item) => ({
          ...(item.id ? { id: item.id } : {}),
          component: item.component,
          failure_mode: item.failure_mode.trim(),
          failure_cause: item.failure_cause.trim(),
          failure_effect: item.failure_effect.trim(),
          severity: Number(item.severity),
          occurrence: Number(item.occurrence),
          detection: Number(item.detection),
          recommended_action: item.recommended_action.trim(),
          due_date: item.due_date || null,
          status: item.status,
        })),
        deleted_ids: deletedIds,
      });
      setNotice(
        `Сохранено: создано ${response.created}, обновлено ${response.updated}, удалено ${response.deleted}`,
      );
      setDirty(false);
      reload();
    } catch (cause) {
      setSaveError(getErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const runWorkflow = async (
    operation: () => Promise<Revision>,
    message: string,
    after?: (updated: Revision) => void,
  ) => {
    setWorkflowBusy(true);
    setWorkflowError("");
    setNotice("");
    try {
      const updated = await operation();
      setRevision(updated);
      setNotice(message);
      if (after) {
        after(updated);
      }
      reload();
    } catch (cause) {
      setWorkflowError(getErrorMessage(cause));
    } finally {
      setWorkflowBusy(false);
    }
  };

  if (loading && !revision) {
    return <LoadingPanel label="Загрузка ревизии..." />;
  }

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!revision) {
    return <Alert variant="warning">Ревизия не найдена.</Alert>;
  }

  return (
    <div className="revision-page">
      <div className="mb-4">
        <Breadcrumbs
          items={[
            { label: "Главная", path: "/" },
            { label: "Изделия", path: "/products" },
            {
              label: revision.product_code,
              path: `/products/${revision.product}`,
            },
            { label: `Ревизия ${revision.version}` },
          ]}
        />
        <div className="d-flex justify-content-between align-items-start gap-3">
          <div>
            <h1 className="page-title">Ревизия {revision.version}</h1>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <RevisionStatusBadge status={revision.status} />
              <span className="page-subtitle">
                Создана {formatDate(revision.created_at)} ·{" "}
                {revision.created_by_email}
              </span>
            </div>
          </div>
          <div className="d-flex gap-2 flex-wrap justify-content-end">
            <Link
              to={`/revisions/${revision.id}/graph`}
              className="fmea-button"
            >
              Граф
            </Link>
            <Link
              to={`/revisions/${revision.id}/report`}
              className="fmea-button fmea-button-blue"
            >
              Отчёт
            </Link>
            <RoleGate roles={["engineer", "quality", "admin"]}>
              {revision.status === "draft" && (
                <Button
                  size="sm"
                  className="fmea-button"
                  disabled={workflowBusy}
                  onClick={() =>
                    void runWorkflow(
                      () => submitRevision(revision.id),
                      "Ревизия отправлена на проверку",
                    )
                  }
                >
                  На проверку
                </Button>
              )}
            </RoleGate>
            <RoleGate roles={["quality", "admin"]}>
              {revision.status === "review" && (
                <>
                  <Button
                    size="sm"
                    className="fmea-button fmea-button-blue"
                    disabled={workflowBusy}
                    onClick={() =>
                      void runWorkflow(
                        () => approveRevision(revision.id),
                        "Ревизия утверждена",
                      )
                    }
                  >
                    Утвердить
                  </Button>
                  <Button
                    size="sm"
                    className="fmea-button fmea-button-danger"
                    disabled={workflowBusy}
                    onClick={() => {
                      const reason = window.prompt("Причина возврата в черновик:");
                      if (!reason?.trim()) {
                        return;
                      }
                      void runWorkflow(
                        () =>
                          rejectRevision(revision.id, { reason: reason.trim() }),
                        "Ревизия возвращена в черновик",
                      );
                    }}
                  >
                    Вернуть
                  </Button>
                </>
              )}
            </RoleGate>
            <RoleGate roles={["admin"]}>
              {revision.status !== "archived" && (
                <Button
                  size="sm"
                  className="fmea-button fmea-button-danger"
                  disabled={workflowBusy}
                  onClick={() =>
                    void runWorkflow(
                      () => archiveRevision(revision.id),
                      "Ревизия архивирована",
                    )
                  }
                >
                  Архивировать
                </Button>
              )}
            </RoleGate>
            <RoleGate roles={["engineer", "quality", "admin"]}>
              <Button
                size="sm"
                className="fmea-button"
                disabled={workflowBusy}
                onClick={() =>
                  void runWorkflow(
                    () => cloneRevision(revision.id),
                    "Ревизия клонирована",
                    (updated) => navigate(`/revisions/${updated.id}`),
                  )
                }
              >
                Клонировать
              </Button>
            </RoleGate>
          </div>
        </div>
      </div>

      <Card className="detail-card mb-4">
        <Card.Body className="detail-info">
          <Row className="g-3">
            <Col xs={12} md={4}>
              <div className="text-secondary small">Изделие</div>
              <div>
                {revision.product_code} — {revision.product_name}
              </div>
            </Col>
            <Col xs={12} md={4}>
              <div className="text-secondary small">Исполнение</div>
              <div>{revision.variant_code ?? "Без исполнения"}</div>
            </Col>
            <Col xs={12} md={4}>
              <div className="text-secondary small">Основана на</div>
              <div>{revision.based_on ? `Ревизия ${revision.based_on}` : "—"}</div>
            </Col>
            <Col xs={12}>
              <div className="text-secondary small">Причина изменения</div>
              <div>{revision.change_reason || "—"}</div>
            </Col>
            {revision.approved_by_email && (
              <Col xs={12} md={6}>
                <div className="text-secondary small">Утвердил</div>
                <div>
                  {revision.approved_by_email} ·{" "}
                  {formatDate(revision.approved_at)}
                </div>
              </Col>
            )}
          </Row>
        </Card.Body>
      </Card>

      {workflowError && <Alert variant="danger">{workflowError}</Alert>}
      {saveError && <Alert variant="danger">{saveError}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      <Form onSubmit={handleSave}>
        <Card className="table-panel">
          <Card.Header className="revision-table-header d-flex justify-content-between align-items-center">
            <span className="fw-semibold">Пункты FMEA ({items.length})</span>
            {canEdit && (
              <div className="d-flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="fmea-button"
                  onClick={handleAddItem}
                >
                  Добавить пункт
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="fmea-button fmea-button-blue"
                  disabled={saving}
                >
                  {saving ? "Сохранение..." : "Сохранить изменения"}
                </Button>
              </div>
            )}
          </Card.Header>
          <Card.Body className="p-0">
            {!canEdit && (
              <Alert variant="info" className="m-3">
                Ревизия доступна только для просмотра. Изменения разрешены в
                черновике, а на проверке — только quality/admin.
              </Alert>
            )}
            {canEdit && components.length === 0 && (
              <Alert variant="warning" className="m-3">
                Сначала добавьте компоненты в карточке изделия.
              </Alert>
            )}
            <Table
              responsive
              hover
              size="sm"
              className="fmea-table align-middle mb-0"
            >
              <thead>
                <tr>
                  <th style={{ minWidth: "150px" }}>Компонент</th>
                  <th style={{ minWidth: "160px" }}>Отказ</th>
                  <th style={{ minWidth: "150px" }}>Причина</th>
                  <th style={{ minWidth: "150px" }}>Последствие</th>
                  <th style={{ width: "70px" }}>S</th>
                  <th style={{ width: "70px" }}>O</th>
                  <th style={{ width: "70px" }}>D</th>
                  <th style={{ width: "90px" }}>RPN</th>
                  <th style={{ minWidth: "160px" }}>Рекомендация</th>
                  <th style={{ width: "140px" }}>Срок</th>
                  <th style={{ width: "130px" }}>Статус</th>
                  <th style={{ width: "60px" }} />
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={12} className="text-center text-secondary py-4">
                      Пункты FMEA не добавлены
                    </td>
                  </tr>
                )}
                {items.map((item, index) => {
                  const rpn = calculateRpn(
                    Number(item.severity) || 0,
                    Number(item.occurrence) || 0,
                    Number(item.detection) || 0,
                  );
                  const priority = calculateActionPriority(rpn);
                  return (
                    <tr key={item.id ?? `new-${index}`}>
                      <td>
                        <Form.Select
                          size="sm"
                          value={item.component || ""}
                          disabled={!canEdit}
                          required
                          onChange={(event) =>
                            updateItem(index, {
                              component: Number(event.target.value),
                            })
                          }
                        >
                          <option value="">Выберите</option>
                          {components.map((component) => (
                            <option key={component.id} value={component.id}>
                              {component.code} — {component.name}
                              {component.is_active ? "" : " (неактивен)"}
                            </option>
                          ))}
                        </Form.Select>
                      </td>
                      <td>
                        <Form.Control
                          size="sm"
                          value={item.failure_mode}
                          disabled={!canEdit}
                          required
                          onChange={(event) =>
                            updateItem(index, {
                              failure_mode: event.target.value,
                            })
                          }
                        />
                        {item.sourceLabel && (
                          <div className="small text-secondary mt-1">
                            {item.sourceLabel}
                          </div>
                        )}
                      </td>
                      <td>
                        <Form.Control
                          size="sm"
                          value={item.failure_cause}
                          disabled={!canEdit}
                          required
                          onChange={(event) =>
                            updateItem(index, {
                              failure_cause: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <Form.Control
                          size="sm"
                          value={item.failure_effect}
                          disabled={!canEdit}
                          required
                          onChange={(event) =>
                            updateItem(index, {
                              failure_effect: event.target.value,
                            })
                          }
                        />
                      </td>
                      {(
                        ["severity", "occurrence", "detection"] as const
                      ).map((field) => (
                        <td key={field}>
                          <Form.Control
                            size="sm"
                            type="number"
                            min={1}
                            max={10}
                            value={item[field]}
                            disabled={!canEdit}
                            required
                            onChange={(event) =>
                              updateItem(index, {
                                [field]: Number(event.target.value),
                              } as Partial<EditableItem>)
                            }
                          />
                        </td>
                      ))}
                      <td>
                        <div className="fw-semibold">{rpn}</div>
                        <ActionPriorityBadge priority={priority} />
                      </td>
                      <td>
                        <Form.Control
                          size="sm"
                          value={item.recommended_action}
                          disabled={!canEdit}
                          onChange={(event) =>
                            updateItem(index, {
                              recommended_action: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <Form.Control
                          size="sm"
                          type="date"
                          value={item.due_date}
                          disabled={!canEdit}
                          onChange={(event) =>
                            updateItem(index, { due_date: event.target.value })
                          }
                        />
                      </td>
                      <td>
                        <Form.Select
                          size="sm"
                          value={item.status}
                          disabled={!canEdit}
                          onChange={(event) =>
                            updateItem(index, {
                              status: event.target.value as ItemStatus,
                            })
                          }
                        >
                          {(Object.keys(itemStatusLabels) as ItemStatus[]).map(
                            (status) => (
                              <option key={status} value={status}>
                                {itemStatusLabels[status]}
                              </option>
                            ),
                          )}
                        </Form.Select>
                      </td>
                      <td className="text-end">
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="text-danger text-decoration-none"
                          disabled={!canEdit}
                          onClick={() => handleRemoveItem(index)}
                        >
                          ×
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card.Body>
        </Card>
      </Form>

      {canEdit && (
        <LocalAiAssistant
          revisionId={revision.id}
          productCode={revision.product_code}
          productName={revision.product_name}
          components={components}
          canEdit={Boolean(canEdit)}
          hasUnsavedChanges={dirty}
          onApplied={reload}
        />
      )}

      <SuggestionsPanel
        revisionId={revision.id}
        components={components}
        canEdit={Boolean(canEdit)}
        onItemsChanged={reload}
      />
    </div>
  );
}

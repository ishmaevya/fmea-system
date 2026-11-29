import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  InputGroup,
  Modal,
  Row,
  Spinner,
  Table,
} from "react-bootstrap";
import { getErrorMessage } from "../api/errors";
import { getAuditLog, listAuditLogs } from "../api/audit";
import type { ApiParams, AuditLog, Paginated } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { formatDate } from "../utils/format";
import "./AuditPage.css";

const orderingOptions = [
  { value: "-created_at", label: "Сначала новые" },
  { value: "created_at", label: "Сначала старые" },
  { value: "action", label: "Действие (A–Z)" },
  { value: "-action", label: "Действие (Z–A)" },
  { value: "entity_type", label: "Сущность (A–Z)" },
  { value: "-entity_type", label: "Сущность (Z–A)" },
];

function parseId(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : undefined;
}

export function AuditPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Paginated<AuditLog> | null>(null);
  const [filters, setFilters] = useState<ApiParams>({});
  const [searchInput, setSearchInput] = useState("");
  const [userInput, setUserInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const [entityTypeInput, setEntityTypeInput] = useState("");
  const [entityIdInput, setEntityIdInput] = useState("");
  const [dateFromInput, setDateFromInput] = useState("");
  const [dateToInput, setDateToInput] = useState("");
  const [ordering, setOrdering] = useState("-created_at");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const reload = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    listAuditLogs({ ...filters, page })
      .then((result) => {
        if (!cancelled) {
          setData(result);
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
  }, [filters, page, reloadKey]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setFilters({
      search: searchInput.trim() || undefined,
      user: parseId(userInput),
      action: actionInput.trim() || undefined,
      entity_type: entityTypeInput.trim() || undefined,
      entity_id: entityIdInput.trim() || undefined,
      date_from: dateFromInput ? `${dateFromInput}T00:00:00` : undefined,
      date_to: dateToInput ? `${dateToInput}T23:59:59` : undefined,
      ordering,
    });
  };

  const resetFilters = () => {
    setSearchInput("");
    setUserInput("");
    setActionInput("");
    setEntityTypeInput("");
    setEntityIdInput("");
    setDateFromInput("");
    setDateToInput("");
    setOrdering("-created_at");
    setPage(1);
    setFilters({});
  };

  const openDetail = useCallback(async (id: number) => {
    setSelectedId(id);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      setDetail(await getAuditLog(id));
    } catch (cause) {
      setDetailError(getErrorMessage(cause));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const closeDetail = () => {
    setSelectedId(null);
    setDetail(null);
    setDetailError("");
  };

  if (user?.role !== "admin") {
    return <Alert variant="danger">Журнал аудита доступен только администратору.</Alert>;
  }

  if (loading && !data) {
    return <LoadingPanel label="Загрузка журнала аудита..." />;
  }

  if (error && !data) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!data) {
    return null;
  }

  return (
    <div className="audit-page">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h1 className="page-title">Журнал аудита</h1>
          <p className="page-subtitle">
            Ключевые действия пользователей в системе
          </p>
        </div>
        <Button className="fmea-button" onClick={reload}>
          Обновить
        </Button>
      </div>

      <Card className="filter-panel mb-4">
        <Card.Body>
          <Form onSubmit={applyFilters}>
            <Row className="g-3 align-items-end">
              <Col xs={12} md={4}>
                <Form.Group controlId="audit-search">
                  <Form.Label>Поиск</Form.Label>
                  <InputGroup>
                    <Form.Control
                      type="text"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder="Действие, тип или ID"
                    />
                    <Button type="submit" className="search-button">
                      Найти
                    </Button>
                  </InputGroup>
                </Form.Group>
              </Col>
              <Col xs={12} md={2}>
                <Form.Group controlId="audit-user">
                  <Form.Label>ID пользователя</Form.Label>
                  <Form.Control
                    type="number"
                    value={userInput}
                    onChange={(event) => setUserInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-action">
                  <Form.Label>Действие</Form.Label>
                  <Form.Control
                    type="text"
                    value={actionInput}
                    onChange={(event) => setActionInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-entity-type">
                  <Form.Label>Тип сущности</Form.Label>
                  <Form.Control
                    type="text"
                    value={entityTypeInput}
                    onChange={(event) => setEntityTypeInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-entity-id">
                  <Form.Label>ID сущности</Form.Label>
                  <Form.Control
                    type="text"
                    value={entityIdInput}
                    onChange={(event) => setEntityIdInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-date-from">
                  <Form.Label>Дата с</Form.Label>
                  <Form.Control
                    type="date"
                    value={dateFromInput}
                    onChange={(event) => setDateFromInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-date-to">
                  <Form.Label>Дата по</Form.Label>
                  <Form.Control
                    type="date"
                    value={dateToInput}
                    onChange={(event) => setDateToInput(event.target.value)}
                  />
                </Form.Group>
              </Col>
              <Col xs={12} md={3}>
                <Form.Group controlId="audit-ordering">
                  <Form.Label>Сортировка</Form.Label>
                  <Form.Select
                    value={ordering}
                    onChange={(event) => setOrdering(event.target.value)}
                  >
                    {orderingOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>
              </Col>
            </Row>
            <div className="audit-filter-actions">
              <Button type="button" className="fmea-button" onClick={resetFilters}>
                Сбросить
              </Button>
            </div>
          </Form>
        </Card.Body>
      </Card>

      {error && <ErrorPanel message={error} onRetry={reload} />}
      {loading && <LoadingPanel label="Обновление..." />}

      <Card className="table-panel">
        <Card.Body className="p-0">
          {data.results.length === 0 ? (
            <p className="audit-empty">События не найдены</p>
          ) : (
            <Table responsive hover className="align-middle mb-0">
              <thead>
                <tr>
                  <th>Время</th>
                  <th>Пользователь</th>
                  <th>Действие</th>
                  <th>Сущность</th>
                  <th>IP</th>
                  <th className="text-end">Детали</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((log) => (
                  <tr key={log.id}>
                    <td>{formatDate(log.created_at)}</td>
                    <td>{log.user_email ?? "Система"}</td>
                    <td>
                      <span className="audit-action">{log.action}</span>
                    </td>
                    <td>
                      {log.entity_type} #{log.entity_id}
                    </td>
                    <td>{log.ip_address ?? "—"}</td>
                    <td className="text-end">
                      <Button
                        size="sm"
                        className="fmea-button"
                        onClick={() => void openDetail(log.id)}
                      >
                        Открыть
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card.Body>
        {data.count > 0 && (
          <div className="audit-pagination d-flex justify-content-between align-items-center">
            <span className="text-secondary small">Всего: {data.count}</span>
            <div className="d-flex gap-2">
              <Button
                size="sm"
                className="fmea-button"
                disabled={!data.previous || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Назад
              </Button>
              <Button
                size="sm"
                className="fmea-button"
                disabled={!data.next || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Вперёд
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Modal show={selectedId !== null} onHide={closeDetail} size="lg" centered>
        <Modal.Header closeButton>
          <Modal.Title>Событие аудита #{selectedId}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {detailLoading && (
            <div className="audit-detail-loading">
              <Spinner animation="border" size="sm" /> Загрузка...
            </div>
          )}
          {detailError && <Alert variant="danger">{detailError}</Alert>}
          {detail && (
            <>
              <div className="audit-detail-row">
                <span>Время</span>
                <strong>{formatDate(detail.created_at)}</strong>
              </div>
              <div className="audit-detail-row">
                <span>Пользователь</span>
                <strong>{detail.user_email ?? "Система"}</strong>
              </div>
              <div className="audit-detail-row">
                <span>Действие</span>
                <strong>{detail.action}</strong>
              </div>
              <div className="audit-detail-row">
                <span>Сущность</span>
                <strong>
                  {detail.entity_type} #{detail.entity_id}
                </strong>
              </div>
              <div className="audit-detail-row">
                <span>IP-адрес</span>
                <strong>{detail.ip_address ?? "—"}</strong>
              </div>
              <div className="audit-detail-payload">
                <span>Payload</span>
                <pre>{JSON.stringify(detail.payload, null, 2)}</pre>
              </div>
            </>
          )}
        </Modal.Body>
      </Modal>
    </div>
  );
}

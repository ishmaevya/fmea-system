import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Col, Form, InputGroup, Row, Table } from "react-bootstrap";
import { Link } from "react-router-dom";
import { getErrorMessage } from "../api/errors";
import { listRevisions } from "../api/revisions";
import type { Paginated, Revision, RevisionStatus } from "../api/types";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { RevisionStatusBadge } from "../components/StatusBadges";
import { formatDate } from "../utils/format";
import "./RevisionsPage.css";

export function RevisionsPage() {
  const [data, setData] = useState<Paginated<Revision> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"" | RevisionStatus>("");
  const [productInput, setProductInput] = useState("");
  const [product, setProduct] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    const parsedProduct = Number(product);
    listRevisions({
      status: status || undefined,
      product: product && Number.isInteger(parsedProduct) ? parsedProduct : undefined,
      page,
    })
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
  }, [status, product, page, reloadKey]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setProduct(productInput.trim());
  };

  const resetFilters = () => {
    setStatus("");
    setProductInput("");
    setProduct("");
    setPage(1);
  };

  return (
    <div className="revisions-page">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h1 className="page-title">FMEA-ревизии</h1>
          <p className="page-subtitle">
            Версии анализа рисков и статусы согласования
          </p>
        </div>
        <Link to="/products" className="fmea-button">
          К изделиям
        </Link>
      </div>

      <Card className="filter-panel mb-4">
        <Card.Body className="p-0">
          <Form onSubmit={applyFilters}>
            <Row className="g-3 align-items-end">
              <Col xs={12} md={4}>
                <Form.Label htmlFor="revision-status">Статус</Form.Label>
                <Form.Select
                  id="revision-status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as "" | RevisionStatus);
                    setPage(1);
                  }}
                >
                  <option value="">Все</option>
                  <option value="draft">Черновик</option>
                  <option value="review">На проверке</option>
                  <option value="approved">Утверждена</option>
                  <option value="archived">Архивная</option>
                </Form.Select>
              </Col>
              <Col xs={12} md={4}>
                <Form.Label htmlFor="revision-product">ID изделия</Form.Label>
                <InputGroup>
                  <Form.Control
                    id="revision-product"
                    inputMode="numeric"
                    value={productInput}
                    onChange={(event) => setProductInput(event.target.value)}
                    placeholder="Например, 1"
                  />
                  <Button
                    type="submit"
                    variant="outline-primary"
                    className="search-button"
                  >
                    Найти
                  </Button>
                </InputGroup>
              </Col>
              <Col xs={12} md={4}>
                <Button
                  type="button"
                  variant="outline-secondary"
                  className="w-100"
                  onClick={resetFilters}
                >
                  Сбросить
                </Button>
              </Col>
            </Row>
          </Form>
        </Card.Body>
      </Card>

      {error && (
        <ErrorPanel
          message={error}
          onRetry={() => setReloadKey((key) => key + 1)}
        />
      )}

      {loading && !data && <LoadingPanel label="Загрузка ревизий..." />}

      {!loading && !error && data && (
        <Card className="table-panel">
          <Card.Body className="p-0">
            {data.results.length === 0 ? (
              <Alert variant="light" className="m-4 mb-0">
                Ревизии не найдены.
              </Alert>
            ) : (
              <Table responsive hover className="mb-0 align-middle">
                <thead>
                  <tr>
                    <th>Версия</th>
                    <th>Изделие</th>
                    <th>Исполнение</th>
                    <th>Статус</th>
                    <th className="text-center">Пункты</th>
                    <th className="text-center">Связи</th>
                    <th>Создана</th>
                    <th className="text-end">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((revision) => (
                    <tr key={revision.id}>
                      <td>{revision.version}</td>
                      <td>
                        {revision.product_code} — {revision.product_name}
                      </td>
                      <td>{revision.variant_code ?? "Без исполнения"}</td>
                      <td>
                        <RevisionStatusBadge status={revision.status} />
                      </td>
                      <td className="text-center">{revision.items_count}</td>
                      <td className="text-center">{revision.dependencies_count}</td>
                      <td>{formatDate(revision.created_at)}</td>
                      <td className="text-end">
                        <div className="d-flex gap-2 justify-content-end">
                          <Link
                            to={`/revisions/${revision.id}`}
                            className="fmea-button"
                          >
                            Открыть
                          </Link>
                          <Link
                            to={`/revisions/${revision.id}/graph`}
                            className="fmea-button fmea-button-blue"
                          >
                            Граф
                          </Link>
                          <Link
                            to={`/revisions/${revision.id}/report`}
                            className="fmea-button fmea-button-blue"
                          >
                            Отчёт
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card.Body>
          {data.count > 0 && (
            <Card.Footer className="d-flex justify-content-between align-items-center bg-white">
              <span className="text-secondary small">Всего: {data.count}</span>
              <div className="d-flex gap-2">
                <Button
                  variant="outline-secondary"
                  size="sm"
                  disabled={!data.previous}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Назад
                </Button>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  disabled={!data.next}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Вперёд
                </Button>
              </div>
            </Card.Footer>
          )}
        </Card>
      )}
    </div>
  );
}

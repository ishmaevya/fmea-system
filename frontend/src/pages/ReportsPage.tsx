import { useEffect, useState } from "react";
import { Button, Card, Table } from "react-bootstrap";
import { Link } from "react-router-dom";
import { getErrorMessage } from "../api/errors";
import { listRevisions } from "../api/revisions";
import type { Paginated, Revision } from "../api/types";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { RevisionStatusBadge } from "../components/StatusBadges";
import { formatDate } from "../utils/format";
import "./ReportsPage.css";

export function ReportsPage() {
  const [data, setData] = useState<Paginated<Revision> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    listRevisions({ page })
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
  }, [page, reloadKey]);

  if (loading && !data) {
    return <LoadingPanel label="Загрузка отчётов..." />;
  }

  if (error && !data) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!data) {
    return null;
  }

  return (
    <div className="reports-page">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h1 className="page-title">Отчёты по ревизиям</h1>
          <p className="page-subtitle">
            Сводки, топ рисков и экспорт в XLSX
          </p>
        </div>
        <Link to="/revisions" className="fmea-button">
          К ревизиям
        </Link>
      </div>

      {error && <ErrorPanel message={error} onRetry={reload} />}
      {loading && <LoadingPanel label="Обновление..." />}

      <Card className="table-panel">
        <Card.Body className="p-0">
          {data.results.length === 0 ? (
            <p className="reports-empty">Ревизии для отчётов не найдены</p>
          ) : (
            <Table responsive hover className="align-middle mb-0">
              <thead>
                <tr>
                  <th>Ревизия</th>
                  <th>Изделие</th>
                  <th>Статус</th>
                  <th className="text-center">Пункты</th>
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
                    <td>
                      <RevisionStatusBadge status={revision.status} />
                    </td>
                    <td className="text-center">{revision.items_count}</td>
                    <td>{formatDate(revision.created_at)}</td>
                    <td className="text-end">
                      <Link
                        to={`/revisions/${revision.id}/report`}
                        className="fmea-button fmea-button-blue"
                      >
                        Отчёт
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card.Body>
        {data.count > 0 && (
          <div className="reports-pagination d-flex justify-content-between align-items-center">
            <span className="text-secondary small">Всего: {data.count}</span>
            <div className="d-flex gap-2">
              <Button
                variant="outline-secondary"
                size="sm"
                disabled={!data.previous || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Назад
              </Button>
              <Button
                variant="outline-secondary"
                size="sm"
                disabled={!data.next || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Вперёд
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

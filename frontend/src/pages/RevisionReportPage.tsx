import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Form, Row, Table } from "react-bootstrap";
import { Link, useParams } from "react-router-dom";
import { getErrorMessage } from "../api/errors";
import {
  downloadRevisionReportXlsx,
  getRevisionReport,
} from "../api/revisions";
import type { ActionPriority, ItemStatus, RevisionReport } from "../api/types";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import {
  ActionPriorityBadge,
  RevisionStatusBadge,
} from "../components/StatusBadges";
import {
  actionPriorityLabels,
  formatDate,
  itemStatusLabels,
} from "../utils/format";
import "./RevisionReportPage.css";

const limitOptions = [10, 25, 50, 100];

export function RevisionReportPage() {
  const { revisionId: revisionIdParam } = useParams();
  const revisionId = Number(revisionIdParam);
  const [report, setReport] = useState<RevisionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(10);
  const [downloading, setDownloading] = useState(false);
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
      setReport(await getRevisionReport(revisionId, { limit }));
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [revisionId, limit]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleDownload = async () => {
    setDownloading(true);
    setNotice("");
    setActionError("");
    try {
      const blob = await downloadRevisionReportXlsx(revisionId, { limit });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `fmea-report-${report?.revision.version ?? revisionId}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setNotice("XLSX-файл сформирован");
    } catch (cause) {
      setActionError(getErrorMessage(cause));
    } finally {
      setDownloading(false);
    }
  };

  if (loading && !report) {
    return <LoadingPanel label="Построение отчёта..." />;
  }

  if (error && !report) {
    return <ErrorPanel message={error} onRetry={() => void reload()} />;
  }

  if (!report) {
    return <Alert variant="warning">Отчёт недоступен.</Alert>;
  }

  const { revision, summary, top_risks: topRisks } = report;

  return (
    <div className="revision-report-page">
      <Breadcrumbs
        items={[
          { label: "Главная", path: "/" },
          { label: "Отчёты", path: "/reports" },
          { label: `Ревизия ${revision.version}`, path: `/revisions/${revision.id}` },
          { label: "Отчёт" },
        ]}
      />

      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="page-title">Отчёт по ревизии {revision.version}</h1>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <RevisionStatusBadge status={revision.status} />
            <span className="page-subtitle">
              {revision.product_code} — {revision.product_name} · сформирован{" "}
              {formatDate(report.generated_at)}
            </span>
          </div>
        </div>
        <div className="d-flex gap-2 flex-wrap">
          <Link to={`/revisions/${revision.id}`} className="fmea-button">
            К ревизии
          </Link>
          <Button
            className="fmea-button fmea-button-blue"
            disabled={downloading}
            onClick={() => void handleDownload()}
          >
            {downloading ? "Выгрузка..." : "Скачать XLSX"}
          </Button>
        </div>
      </div>

      {notice && <Alert variant="success">{notice}</Alert>}
      {actionError && <Alert variant="danger">{actionError}</Alert>}
      {error && <Alert variant="danger">{error}</Alert>}

      <Card className="filter-panel mb-4">
        <Card.Body>
          <Row className="align-items-end g-3">
            <Col xs={12} md={4}>
              <Form.Group controlId="report-limit">
                <Form.Label>Топ рисков</Form.Label>
                <Form.Select
                  value={limit}
                  onChange={(event) => setLimit(Number(event.target.value))}
                >
                  {limitOptions.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Form.Select>
              </Form.Group>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      <Row className="g-3 mb-4">
        <Col xs={12} md={6} lg={3}>
          <div className="report-stat">
            <span>Пунктов FMEA</span>
            <strong>{summary.items_count}</strong>
          </div>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <div className="report-stat">
            <span>Компонентов</span>
            <strong>{summary.components_count}</strong>
          </div>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <div className="report-stat">
            <span>Средний RPN</span>
            <strong>{summary.avg_rpn}</strong>
          </div>
        </Col>
        <Col xs={12} md={6} lg={3}>
          <div className="report-stat report-stat-danger">
            <span>Максимальный RPN</span>
            <strong>{summary.max_rpn}</strong>
          </div>
        </Col>
      </Row>

      <Row className="g-4 mb-4">
        <Col md={6}>
          <Card className="table-panel h-100">
            <Card.Body>
              <h2 className="home-section-title">По приоритету</h2>
              <div className="report-counts">
                {Object.entries(summary.counts_by_priority).map(
                  ([key, count]) => (
                    <div key={key} className="report-count">
                      <span>{actionPriorityLabels[key as ActionPriority]}</span>
                      <strong>{count}</strong>
                    </div>
                  ),
                )}
              </div>
            </Card.Body>
          </Card>
        </Col>
        <Col md={6}>
          <Card className="table-panel h-100">
            <Card.Body>
              <h2 className="home-section-title">По статусу</h2>
              <div className="report-counts">
                {Object.entries(summary.counts_by_status).map(([key, count]) => (
                  <div key={key} className="report-count">
                    <span>{itemStatusLabels[key as ItemStatus] ?? key}</span>
                    <strong>{count}</strong>
                  </div>
                ))}
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <Card className="table-panel">
        <Card.Body>
          <h2 className="home-section-title">Топ рисков</h2>
          {topRisks.length === 0 ? (
            <Alert variant="light" className="m-0">
              В ревизии нет пунктов FMEA для отчёта.
            </Alert>
          ) : (
            <Table responsive hover size="sm" className="fmea-table align-middle">
              <thead>
                <tr>
                  <th>Компонент</th>
                  <th>Вид отказа</th>
                  <th className="text-center">S</th>
                  <th className="text-center">O</th>
                  <th className="text-center">D</th>
                  <th className="text-center">RPN</th>
                  <th>Приоритет</th>
                  <th>Рекомендуемое действие</th>
                  <th>Ответственный</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {topRisks.map((risk) => (
                  <tr key={risk.id}>
                    <td>
                      <strong>{risk.component_code}</strong>
                      <div className="report-cell-secondary">
                        {risk.component_name}
                      </div>
                    </td>
                    <td>{risk.failure_mode}</td>
                    <td className="text-center">{risk.severity}</td>
                    <td className="text-center">{risk.occurrence}</td>
                    <td className="text-center">{risk.detection}</td>
                    <td className="text-center">
                      <strong>{risk.rpn}</strong>
                    </td>
                    <td>
                      <ActionPriorityBadge priority={risk.action_priority} />
                    </td>
                    <td>{risk.recommended_action || "—"}</td>
                    <td>
                      {risk.responsible_email ?? "—"}
                      {risk.due_date && (
                        <div className="report-cell-secondary">
                          до {risk.due_date}
                        </div>
                      )}
                    </td>
                    <td>{risk.status_display}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card.Body>
      </Card>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  InputGroup,
  Modal,
  Row,
  Table,
} from "react-bootstrap";
import { Link } from "react-router-dom";
import {
  archiveProduct,
  createProduct,
  listProducts,
} from "../api/catalog";
import { getErrorMessage } from "../api/errors";
import type { Paginated, Product, ProductInput, ProductStatus } from "../api/types";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import { ProductStatusBadge } from "../components/StatusBadges";
import { formatDate } from "../utils/format";

const emptyForm: ProductInput = {
  code: "",
  name: "",
  manufacturer: "",
  tu_code: "",
  description: "",
};

export function ProductsPage() {
  const [data, setData] = useState<Paginated<Product> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | ProductStatus>("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<ProductInput>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    listProducts({
      search: search || undefined,
      status: status || undefined,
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
  }, [search, status, page, reloadKey]);

  const applySearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatus("");
    setPage(1);
  };

  const openCreate = () => {
    setForm(emptyForm);
    setFormError("");
    setShowCreate(true);
  };

  const closeCreate = () => {
    setShowCreate(false);
    setFormError("");
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");

    try {
      await createProduct({
        code: form.code.trim(),
        name: form.name.trim(),
        manufacturer: form.manufacturer?.trim() ?? "",
        tu_code: form.tu_code?.trim() ?? "",
        description: form.description?.trim() ?? "",
      });
      closeCreate();
      setPage(1);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setFormError(getErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (product: Product) => {
    if (!window.confirm(`Архивировать изделие ${product.code}?`)) {
      return;
    }
    try {
      await archiveProduct(product.id);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  };

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h1 className="h3 mb-1">Изделия</h1>
          <p className="text-secondary mb-0">
            Каталог медицинских изделий и их FMEA-ревизий
          </p>
        </div>
        <Button onClick={openCreate}>Новое изделие</Button>
      </div>

      <Card className="border-0 shadow-sm mb-4">
        <Card.Body>
          <Form onSubmit={applySearch}>
            <Row className="g-3 align-items-end">
              <Col xs={12} md={6}>
                <Form.Label htmlFor="product-search">Поиск</Form.Label>
                <InputGroup>
                  <Form.Control
                    id="product-search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Код, название или изготовитель"
                  />
                  <Button type="submit" variant="outline-primary">
                    Найти
                  </Button>
                </InputGroup>
              </Col>
              <Col xs={12} md={3}>
                <Form.Label htmlFor="product-status">Статус</Form.Label>
                <Form.Select
                  id="product-status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as "" | ProductStatus);
                    setPage(1);
                  }}
                >
                  <option value="">Все</option>
                  <option value="active">Активное</option>
                  <option value="archived">Архивное</option>
                </Form.Select>
              </Col>
              <Col xs={12} md={3}>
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

      {error && <ErrorPanel message={error} onRetry={() => setReloadKey((key) => key + 1)} />}

      {loading && !data && <LoadingPanel label="Загрузка изделий..." />}

      {!loading && !error && data && (
        <Card className="border-0 shadow-sm">
          <Card.Body className="p-0">
            {data.results.length === 0 ? (
              <Alert variant="light" className="m-4 mb-0">
                Изделия не найдены. Измените фильтры или создайте новое изделие.
              </Alert>
            ) : (
              <Table responsive hover className="mb-0 align-middle">
                <thead>
                  <tr>
                    <th>Код</th>
                    <th>Наименование</th>
                    <th>Статус</th>
                    <th className="text-center">Исполнения</th>
                    <th className="text-center">Компоненты</th>
                    <th className="text-center">Ревизии</th>
                    <th>Обновлено</th>
                    <th className="text-end">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((product) => (
                    <tr key={product.id}>
                      <td>
                        <Link to={`/products/${product.id}`}>{product.code}</Link>
                      </td>
                      <td>{product.name}</td>
                      <td>
                        <ProductStatusBadge status={product.status} />
                      </td>
                      <td className="text-center">{product.variants_count}</td>
                      <td className="text-center">{product.components_count}</td>
                      <td className="text-center">{product.revisions_count}</td>
                      <td>{formatDate(product.updated_at)}</td>
                      <td className="text-end">
                        {product.status === "active" && (
                          <Button
                            variant="link"
                            size="sm"
                            className="text-danger text-decoration-none"
                            onClick={() => void handleArchive(product)}
                          >
                            Архивировать
                          </Button>
                        )}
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

      <Modal show={showCreate} onHide={closeCreate} centered>
        <Form onSubmit={handleCreate}>
          <Modal.Header closeButton>
            <Modal.Title>Новое изделие</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {formError && <Alert variant="danger">{formError}</Alert>}
            <Row className="g-3">
              <Col xs={12} md={6}>
                <Form.Label>Код</Form.Label>
                <Form.Control
                  value={form.code}
                  onChange={(event) =>
                    setForm({ ...form, code: event.target.value })
                  }
                  required
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Наименование</Form.Label>
                <Form.Control
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Изготовитель</Form.Label>
                <Form.Control
                  value={form.manufacturer ?? ""}
                  onChange={(event) =>
                    setForm({ ...form, manufacturer: event.target.value })
                  }
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Обозначение ТУ</Form.Label>
                <Form.Control
                  value={form.tu_code ?? ""}
                  onChange={(event) =>
                    setForm({ ...form, tu_code: event.target.value })
                  }
                />
              </Col>
              <Col xs={12}>
                <Form.Label>Описание</Form.Label>
                <Form.Control
                  as="textarea"
                  rows={3}
                  value={form.description ?? ""}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                />
              </Col>
            </Row>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={closeCreate}>
              Отмена
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Сохранение..." : "Создать"}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </>
  );
}

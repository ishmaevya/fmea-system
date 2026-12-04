import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Modal,
  Row,
  Tab,
  Table,
  Tabs,
} from "react-bootstrap";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  deleteAttachment,
  listAttachments,
  uploadAttachment,
} from "../api/attachments";
import {
  archiveProduct,
  createProductComponent,
  createProductVariant,
  getProduct,
  listProductComponents,
  listProductVariants,
} from "../api/catalog";
import { getErrorMessage } from "../api/errors";
import { createRevision, listRevisions } from "../api/revisions";
import type {
  Attachment,
  Component,
  Criticality,
  Product,
  ProductVariant,
  Revision,
  RevisionCreateInput,
} from "../api/types";
import { RoleGate } from "../auth/RoleGate";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { ErrorPanel, LoadingPanel } from "../components/PageStates";
import {
  CriticalityBadge,
  ProductStatusBadge,
  RevisionStatusBadge,
} from "../components/StatusBadges";
import { formatBytes, formatDate } from "../utils/format";
import "./ProductPage.css";

interface VariantForm {
  code: string;
  name: string;
  is_default: boolean;
}

interface ComponentForm {
  code: string;
  name: string;
  component_type: string;
  criticality: Criticality;
  parent: string;
}

const emptyVariantForm: VariantForm = {
  code: "",
  name: "",
  is_default: false,
};

const emptyComponentForm: ComponentForm = {
  code: "",
  name: "",
  component_type: "",
  criticality: "medium",
  parent: "",
};

export function ProductPage() {
  const { productId: rawProductId } = useParams();
  const productId = Number(rawProductId);
  const navigate = useNavigate();

  const [product, setProduct] = useState<Product | null>(null);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [components, setComponents] = useState<Component[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [showVariant, setShowVariant] = useState(false);
  const [variantForm, setVariantForm] = useState<VariantForm>(emptyVariantForm);
  const [variantError, setVariantError] = useState("");
  const [variantSaving, setVariantSaving] = useState(false);

  const [showComponent, setShowComponent] = useState(false);
  const [componentForm, setComponentForm] =
    useState<ComponentForm>(emptyComponentForm);
  const [componentError, setComponentError] = useState("");
  const [componentSaving, setComponentSaving] = useState(false);

  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const [attachmentSaving, setAttachmentSaving] = useState(false);

  const [showRevision, setShowRevision] = useState(false);
  const [revisionForm, setRevisionForm] = useState<RevisionCreateInput>({
    product: productId,
    variant: null,
    version: "",
    change_reason: "",
    based_on: null,
  });
  const [revisionError, setRevisionError] = useState("");
  const [revisionSaving, setRevisionSaving] = useState(false);

  useEffect(() => {
    if (!Number.isInteger(productId) || productId <= 0) {
      setError("Некорректный идентификатор изделия");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    Promise.all([
      getProduct(productId),
      listProductVariants(productId),
      listProductComponents(productId),
      listRevisions({ product: productId }),
      listAttachments({ product: productId }),
    ])
      .then(([productData, variantsData, componentsData, revisionsData, attachmentsData]) => {
        if (!cancelled) {
          setProduct(productData);
          setVariants(variantsData.results);
          setComponents(componentsData.results);
          setRevisions(revisionsData.results);
          setAttachments(attachmentsData.results);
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
  }, [productId, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const handleArchive = async () => {
    if (!product || !window.confirm(`Архивировать изделие ${product.code}?`)) {
      return;
    }
    try {
      await archiveProduct(product.id);
      reload();
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  };

  const openVariant = () => {
    setVariantForm(emptyVariantForm);
    setVariantError("");
    setShowVariant(true);
  };

  const handleVariantCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setVariantSaving(true);
    setVariantError("");

    try {
      await createProductVariant(productId, {
        code: variantForm.code.trim(),
        name: variantForm.name.trim(),
        is_default: variantForm.is_default,
      });
      setShowVariant(false);
      reload();
    } catch (cause) {
      setVariantError(getErrorMessage(cause));
    } finally {
      setVariantSaving(false);
    }
  };

  const openComponent = () => {
    setComponentForm(emptyComponentForm);
    setComponentError("");
    setShowComponent(true);
  };

  const handleComponentCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setComponentSaving(true);
    setComponentError("");

    try {
      await createProductComponent(productId, {
        code: componentForm.code.trim(),
        name: componentForm.name.trim(),
        component_type: componentForm.component_type.trim(),
        criticality: componentForm.criticality,
        parent: componentForm.parent ? Number(componentForm.parent) : null,
      });
      setShowComponent(false);
      reload();
    } catch (cause) {
      setComponentError(getErrorMessage(cause));
    } finally {
      setComponentSaving(false);
    }
  };

  const openRevision = () => {
    setRevisionForm({
      product: productId,
      variant: null,
      version: "",
      change_reason: "",
      based_on: null,
    });
    setRevisionError("");
    setShowRevision(true);
  };

  const handleRevisionCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRevisionSaving(true);
    setRevisionError("");

    try {
      const created = await createRevision({
        product: productId,
        version: revisionForm.version?.trim() || undefined,
        change_reason: revisionForm.change_reason?.trim() || undefined,
        variant: revisionForm.variant || null,
        based_on: revisionForm.based_on || null,
      });
      setShowRevision(false);
      navigate(`/revisions/${created.id}`);
    } catch (cause) {
      setRevisionError(getErrorMessage(cause));
    } finally {
      setRevisionSaving(false);
    }
  };

  const handleAttachmentUpload = async () => {
    if (!attachmentFile) {
      setAttachmentError("Выберите файл");
      return;
    }

    setAttachmentSaving(true);
    setAttachmentError("");

    try {
      await uploadAttachment(attachmentFile, { product: productId });
      setAttachmentFile(null);
      reload();
    } catch (cause) {
      setAttachmentError(getErrorMessage(cause));
    } finally {
      setAttachmentSaving(false);
    }
  };

  const handleAttachmentDelete = async (attachment: Attachment) => {
    if (!window.confirm(`Удалить вложение ${attachment.original_name}?`)) {
      return;
    }
    try {
      await deleteAttachment(attachment.id);
      reload();
    } catch (cause) {
      setAttachmentError(getErrorMessage(cause));
    }
  };

  if (loading && !product) {
    return <LoadingPanel label="Загрузка изделия..." />;
  }

  if (error) {
    return <ErrorPanel message={error} onRetry={reload} />;
  }

  if (!product) {
    return <Alert variant="warning">Изделие не найдено.</Alert>;
  }

  const parentCodes = new Map(components.map((item) => [item.id, item.code]));

  return (
    <div className="product-page">
      <Breadcrumbs
        items={[
          { label: "Главная", path: "/" },
          { label: "Изделия", path: "/products" },
          { label: `${product.code} — ${product.name}` },
        ]}
      />
      <div className="d-flex justify-content-between align-items-start mb-4">
        <div>
          <h1 className="page-title">
            {product.code} — {product.name}
          </h1>
          <div className="d-flex align-items-center gap-2">
            <ProductStatusBadge status={product.status} />
            <span className="page-subtitle">
              Создано: {formatDate(product.created_at)}
            </span>
          </div>
        </div>
        <RoleGate roles={["quality", "admin"]}>
          {product.status === "active" && (
            <Button
              className="fmea-button fmea-button-danger"
              onClick={() => void handleArchive()}
            >
              Архивировать
            </Button>
          )}
        </RoleGate>
      </div>

      <Tabs defaultActiveKey="overview" className="mb-4">
        <Tab eventKey="overview" title="Обзор">
          <Card className="detail-card mt-3">
            <Card.Body className="detail-info">
              <Row className="g-3">
                <Col md={6}>
                  <div className="text-secondary small">Изготовитель</div>
                  <div>{product.manufacturer || "—"}</div>
                </Col>
                <Col md={6}>
                  <div className="text-secondary small">Обозначение ТУ</div>
                  <div>{product.tu_code || "—"}</div>
                </Col>
                <Col xs={12}>
                  <div className="text-secondary small">Описание</div>
                  <div>{product.description || "—"}</div>
                </Col>
                <Col xs={12} md={4}>
                  <div className="text-secondary small">Исполнения</div>
                  <div>{product.variants_count}</div>
                </Col>
                <Col xs={12} md={4}>
                  <div className="text-secondary small">Компоненты</div>
                  <div>{product.components_count}</div>
                </Col>
                <Col xs={12} md={4}>
                  <div className="text-secondary small">Ревизии</div>
                  <div>{product.revisions_count}</div>
                </Col>
              </Row>
            </Card.Body>
          </Card>
        </Tab>

        <Tab eventKey="variants" title={`Исполнения (${variants.length})`}>
          <div className="d-flex justify-content-end mt-3 mb-2">
            <Button size="sm" onClick={openVariant}>
              Добавить исполнение
            </Button>
          </div>
          <Card className="border-0 shadow-sm">
            <Table responsive hover className="mb-0 align-middle">
              <thead>
                <tr>
                  <th>Код</th>
                  <th>Наименование</th>
                  <th>По умолчанию</th>
                  <th className="text-center">Компоненты</th>
                  <th>Создано</th>
                </tr>
              </thead>
              <tbody>
                {variants.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-secondary py-4">
                      Исполнения не добавлены
                    </td>
                  </tr>
                )}
                {variants.map((variant) => (
                  <tr key={variant.id}>
                    <td>{variant.code}</td>
                    <td>{variant.name}</td>
                    <td>{variant.is_default ? "Да" : "Нет"}</td>
                    <td className="text-center">{variant.components_count}</td>
                    <td>{formatDate(variant.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </Tab>

        <Tab eventKey="components" title={`Компоненты (${components.length})`}>
          <div className="d-flex justify-content-end mt-3 mb-2">
            <Button size="sm" onClick={openComponent}>
              Добавить компонент
            </Button>
          </div>
          <Card className="border-0 shadow-sm">
            <Table responsive hover className="mb-0 align-middle">
              <thead>
                <tr>
                  <th>Код</th>
                  <th>Наименование</th>
                  <th>Тип</th>
                  <th>Критичность</th>
                  <th>Родитель</th>
                  <th>Активен</th>
                </tr>
              </thead>
              <tbody>
                {components.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-secondary py-4">
                      Компоненты не добавлены
                    </td>
                  </tr>
                )}
                {components.map((component) => (
                  <tr key={component.id}>
                    <td>{component.code}</td>
                    <td>{component.name}</td>
                    <td>{component.component_type || "—"}</td>
                    <td>
                      <CriticalityBadge criticality={component.criticality} />
                    </td>
                    <td>
                      {component.parent
                        ? (parentCodes.get(component.parent) ?? `ID ${component.parent}`)
                        : "—"}
                    </td>
                    <td>{component.is_active ? "Да" : "Нет"}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </Tab>

        <Tab eventKey="revisions" title={`Ревизии (${revisions.length})`}>
          <div className="d-flex justify-content-end mt-3 mb-2">
            <RoleGate roles={["engineer", "quality", "admin"]}>
              {product.status === "active" && (
                <Button size="sm" onClick={openRevision}>
                  Новая ревизия
                </Button>
              )}
            </RoleGate>
          </div>
          <Card className="border-0 shadow-sm">
            <Table responsive hover className="mb-0 align-middle">
              <thead>
                <tr>
                  <th>Версия</th>
                  <th>Исполнение</th>
                  <th>Статус</th>
                  <th className="text-center">Пункты</th>
                  <th className="text-center">Связи</th>
                  <th>Создана</th>
                </tr>
              </thead>
              <tbody>
                {revisions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-secondary py-4">
                      Ревизии не созданы
                    </td>
                  </tr>
                )}
                {revisions.map((revision) => (
                  <tr key={revision.id}>
                    <td>
                      <Link to={`/revisions/${revision.id}`}>
                        {revision.version}
                      </Link>
                    </td>
                    <td>{revision.variant_code ?? "Без исполнения"}</td>
                    <td>
                      <RevisionStatusBadge status={revision.status} />
                    </td>
                    <td className="text-center">{revision.items_count}</td>
                    <td className="text-center">{revision.dependencies_count}</td>
                    <td>{formatDate(revision.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </Tab>

        <Tab eventKey="attachments" title={`Вложения (${attachments.length})`}>
          <Card className="border-0 shadow-sm mt-3 mb-3">
            <Card.Body>
              {attachmentError && <Alert variant="danger">{attachmentError}</Alert>}
              <Row className="g-2 align-items-end">
                <Col xs={12} md={8}>
                  <Form.Label htmlFor="attachment-file">Файл</Form.Label>
                  <Form.Control
                    id="attachment-file"
                    type="file"
                    accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"
                    onChange={(event) =>
                      setAttachmentFile(
                        (event.currentTarget as HTMLInputElement).files?.[0] ??
                          null,
                      )
                    }
                  />
                </Col>
                <Col xs={12} md={4}>
                  <Button
                    className="w-100"
                    disabled={attachmentSaving || !attachmentFile}
                    onClick={() => void handleAttachmentUpload()}
                  >
                    {attachmentSaving ? "Загрузка..." : "Загрузить"}
                  </Button>
                </Col>
              </Row>
            </Card.Body>
          </Card>

          <Card className="border-0 shadow-sm">
            <Table responsive hover className="mb-0 align-middle">
              <thead>
                <tr>
                  <th>Имя файла</th>
                  <th>Размер</th>
                  <th>Загрузил</th>
                  <th>Дата</th>
                  <th className="text-end">Действия</th>
                </tr>
              </thead>
              <tbody>
                {attachments.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-secondary py-4">
                      Вложений нет
                    </td>
                  </tr>
                )}
                {attachments.map((attachment) => (
                  <tr key={attachment.id}>
                    <td>{attachment.original_name}</td>
                    <td>{formatBytes(attachment.size)}</td>
                    <td>{attachment.uploaded_by_email}</td>
                    <td>{formatDate(attachment.created_at)}</td>
                    <td className="text-end">
                      {attachment.download_url ? (
                        <Button
                          as="a"
                          variant="link"
                          size="sm"
                          href={attachment.download_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Скачать
                        </Button>
                      ) : (
                        <span className="text-secondary small">Нет ссылки</span>
                      )}
                      <Button
                        variant="link"
                        size="sm"
                        className="text-danger text-decoration-none"
                        onClick={() => void handleAttachmentDelete(attachment)}
                      >
                        Удалить
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </Tab>
      </Tabs>

      <Modal show={showVariant} onHide={() => setShowVariant(false)} centered>
        <Form onSubmit={handleVariantCreate}>
          <Modal.Header closeButton>
            <Modal.Title>Новое исполнение</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {variantError && <Alert variant="danger">{variantError}</Alert>}
            <Form.Group className="mb-3">
              <Form.Label>Код</Form.Label>
              <Form.Control
                value={variantForm.code}
                onChange={(event) =>
                  setVariantForm({ ...variantForm, code: event.target.value })
                }
                required
              />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Наименование</Form.Label>
              <Form.Control
                value={variantForm.name}
                onChange={(event) =>
                  setVariantForm({ ...variantForm, name: event.target.value })
                }
                required
              />
            </Form.Group>
            <Form.Check
              type="checkbox"
              label="Исполнение по умолчанию"
              checked={variantForm.is_default}
              onChange={(event) =>
                setVariantForm({
                  ...variantForm,
                  is_default: event.target.checked,
                })
              }
            />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowVariant(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={variantSaving}>
              {variantSaving ? "Сохранение..." : "Создать"}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <Modal
        show={showComponent}
        onHide={() => setShowComponent(false)}
        centered
      >
        <Form onSubmit={handleComponentCreate}>
          <Modal.Header closeButton>
            <Modal.Title>Новый компонент</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {componentError && <Alert variant="danger">{componentError}</Alert>}
            <Row className="g-3">
              <Col xs={12} md={6}>
                <Form.Label>Код</Form.Label>
                <Form.Control
                  value={componentForm.code}
                  onChange={(event) =>
                    setComponentForm({
                      ...componentForm,
                      code: event.target.value,
                    })
                  }
                  required
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Наименование</Form.Label>
                <Form.Control
                  value={componentForm.name}
                  onChange={(event) =>
                    setComponentForm({
                      ...componentForm,
                      name: event.target.value,
                    })
                  }
                  required
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Тип</Form.Label>
                <Form.Control
                  value={componentForm.component_type}
                  onChange={(event) =>
                    setComponentForm({
                      ...componentForm,
                      component_type: event.target.value,
                    })
                  }
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Критичность</Form.Label>
                <Form.Select
                  value={componentForm.criticality}
                  onChange={(event) =>
                    setComponentForm({
                      ...componentForm,
                      criticality: event.target.value as Criticality,
                    })
                  }
                >
                  <option value="low">Низкая</option>
                  <option value="medium">Средняя</option>
                  <option value="high">Высокая</option>
                  <option value="critical">Критическая</option>
                </Form.Select>
              </Col>
              <Col xs={12}>
                <Form.Label>Родительский узел</Form.Label>
                <Form.Select
                  value={componentForm.parent}
                  onChange={(event) =>
                    setComponentForm({
                      ...componentForm,
                      parent: event.target.value,
                    })
                  }
                >
                  <option value="">Без родителя</option>
                  {components.map((component) => (
                    <option key={component.id} value={component.id}>
                      {component.code} — {component.name}
                    </option>
                  ))}
                </Form.Select>
              </Col>
            </Row>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowComponent(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={componentSaving}>
              {componentSaving ? "Сохранение..." : "Создать"}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <Modal show={showRevision} onHide={() => setShowRevision(false)} centered>
        <Form onSubmit={handleRevisionCreate}>
          <Modal.Header closeButton>
            <Modal.Title>Новая ревизия</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {revisionError && <Alert variant="danger">{revisionError}</Alert>}
            <Row className="g-3">
              <Col xs={12} md={6}>
                <Form.Label>Версия</Form.Label>
                <Form.Control
                  value={revisionForm.version ?? ""}
                  onChange={(event) =>
                    setRevisionForm({
                      ...revisionForm,
                      version: event.target.value,
                    })
                  }
                  placeholder="Например, 1.1"
                />
              </Col>
              <Col xs={12} md={6}>
                <Form.Label>Исполнение</Form.Label>
                <Form.Select
                  value={revisionForm.variant ?? ""}
                  onChange={(event) =>
                    setRevisionForm({
                      ...revisionForm,
                      variant: event.target.value ? Number(event.target.value) : null,
                    })
                  }
                >
                  <option value="">Без исполнения</option>
                  {variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>
                      {variant.code} — {variant.name}
                    </option>
                  ))}
                </Form.Select>
              </Col>
              <Col xs={12}>
                <Form.Label>Причина изменения</Form.Label>
                <Form.Control
                  as="textarea"
                  rows={3}
                  value={revisionForm.change_reason ?? ""}
                  onChange={(event) =>
                    setRevisionForm({
                      ...revisionForm,
                      change_reason: event.target.value,
                    })
                  }
                />
              </Col>
              <Col xs={12}>
                <Form.Label>Основана на ревизии</Form.Label>
                <Form.Select
                  value={revisionForm.based_on ?? ""}
                  onChange={(event) =>
                    setRevisionForm({
                      ...revisionForm,
                      based_on: event.target.value ? Number(event.target.value) : null,
                    })
                  }
                >
                  <option value="">Новая с нуля</option>
                  {revisions.map((revision) => (
                    <option key={revision.id} value={revision.id}>
                      {revision.version} — {revision.status}
                    </option>
                  ))}
                </Form.Select>
              </Col>
            </Row>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowRevision(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={revisionSaving}>
              {revisionSaving ? "Создание..." : "Создать"}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </div>
  );
}

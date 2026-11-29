import { Col, Container, Row } from "react-bootstrap";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { HealthBadge } from "../components/HealthBadge";
import "./HomePage.css";

const roleLabels = {
  engineer: "Инженер-конструктор",
  quality: "Менеджер по качеству",
  admin: "Администратор",
} as const;

const backendFeatures = [
  "Каталог изделий, исполнений и компонентов",
  "Версионные FMEA-ревизии и workflow",
  "Пункты FMEA, RPN, приоритеты и фильтры",
  "Граф связей и массовое сохранение",
  "Вложения через MinIO",
  "LLM-заглушка с подтверждением инженером",
  "Отчёты и экспорт XLSX",
  "Журнал аудита для администратора",
];

const frontendSteps = [
  { label: "Страницы входа и каталога", done: true },
  { label: "Карточка изделия и список ревизий", done: true },
  { label: "FMEA-таблица и массовое редактирование", done: true },
  { label: "Граф зависимостей", done: true },
  { label: "Вложения и LLM-подсказки", done: true },
  { label: "Отчёты и экспорт XLSX", done: true },
  { label: "Аудит для администратора", done: false },
];

export function HomePage() {
  const { user } = useAuth();

  return (
    <>
      <div className="home-page">
        <Container className="text-center">
          <div className="home-health">
            <HealthBadge />
          </div>
          <h1 className="home-title">FMEA System</h1>
          <p className="home-subtitle">
            Анализ видов и последствий отказов медицинских изделий
          </p>
          <Link to="/products">
            <button className="home-button">Открыть каталог</button>
          </Link>
          {user && (
            <div className="home-user">
              {user.email} · {roleLabels[user.role]}
            </div>
          )}
        </Container>
      </div>

      <Container className="py-4">
        <Row className="g-4">
          <Col md={6}>
            <div className="panel-gray h-100">
              <h2 className="home-section-title">Реализовано в backend</h2>
              <ul className="home-list">
                {backendFeatures.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </div>
          </Col>
          <Col md={6}>
            <div className="panel-gray h-100">
              <h2 className="home-section-title">План frontend</h2>
              <ul className="home-list">
                {frontendSteps.map((step) => (
                  <li key={step.label} className="home-step">
                    <span>{step.label}</span>
                    <span
                      className={
                        step.done ? "home-step-done" : "home-step-todo"
                      }
                    >
                      {step.done ? "ГОТОВО" : "В ПЛАНЕ"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Col>
        </Row>
      </Container>
    </>
  );
}

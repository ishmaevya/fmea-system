import { Col, Container, Row } from "react-bootstrap";
import { Link } from "react-router-dom";
import "./HomePage.css";

const backendFeatures = [
  "Каталог изделий, исполнений и компонентов",
  "Версионные FMEA-ревизии и workflow-согласование",
  "Пункты FMEA, RPN, приоритеты и фильтры",
  "Связи компонентов и граф зависимостей",
  "Вложения и изображения изделий",
  "RAG-поиск по реальным инцидентам FDA MAUDE",
  "Применение локальных LLM-предложений с подтверждением инженером",
  "Отчёты и экспорт XLSX",
  "Журнал аудита для администратора",
];

const frontendFeatures = [
  { label: "Страницы входа и каталога", done: true },
  { label: "Карточка изделия, изображения и список ревизий", done: true },
  { label: "FMEA-таблица и массовое редактирование", done: true },
  { label: "Граф зависимостей", done: true },
  { label: "Вложения и ассистент анализа отказов (WebLLM)", done: true },
  { label: "RAG-контекст FDA MAUDE и предложения с подтверждением", done: true },
  { label: "Отчёты и экспорт XLSX", done: true },
  { label: "Аудит для администратора", done: true },
];

export function HomePage() {
  return (
    <>
      <div className="home-page">
        <Container className="text-center">
          <h1 className="home-title">FMEA System</h1>
          <p className="home-subtitle">
            Анализ видов и последствий отказов медицинских изделий
          </p>
          <Link to="/products">
            <button className="home-button">Открыть каталог</button>
          </Link>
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
              <h2 className="home-section-title">Реализовано во frontend</h2>
              <ul className="home-list">
                {frontendFeatures.map((step) => (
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

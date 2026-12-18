import { Container } from "react-bootstrap";
import { Link } from "react-router-dom";
import "./HomePage.css";

export function HomePage() {
  return (
    <div className="home-page">
      <Container className="text-center">
        <h1 className="home-title">Система анализа отказов медизделий</h1>
        <p className="home-subtitle">
          Анализ видов и последствий отказов медицинских изделий
        </p>
        <Link to="/products">
          <button className="home-button">Открыть каталог</button>
        </Link>
      </Container>
    </div>
  );
}

import { Spinner } from "react-bootstrap";
import "./PageStates.css";

interface LoadingPanelProps {
  label?: string;
}

export function LoadingPanel({ label = "Загрузка..." }: LoadingPanelProps) {
  return (
    <div className="loading-panel">
      <Spinner animation="border" size="sm" />
      <span>{label}</span>
    </div>
  );
}

interface ErrorPanelProps {
  message: string;
  onRetry?: () => void;
}

export function ErrorPanel({ message, onRetry }: ErrorPanelProps) {
  return (
    <div className="error-panel">
      <div className="error-panel-title">Ошибка запроса</div>
      <p>{message}</p>
      {onRetry && (
        <button className="fmea-button fmea-button-danger" onClick={onRetry}>
          Повторить
        </button>
      )}
    </div>
  );
}

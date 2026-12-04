import { useEffect, useState } from "react";
import { Spinner } from "react-bootstrap";
import { fetchHealth, type HealthResponse } from "../api/health";
import "./HealthBadge.css";

type HealthState =
  | { kind: "loading" }
  | { kind: "ok"; data: HealthResponse }
  | { kind: "error"; message: string };

export function HealthBadge() {
  const [state, setState] = useState<HealthState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;

    fetchHealth()
      .then((data) => {
        if (!cancelled) {
          setState({ kind: "ok", data });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error ? error.message : "Неизвестная ошибка",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (state.kind === "loading") {
    return (
      <span className="health-badge health-loading">
        <Spinner animation="border" size="sm" />
        Проверка API
      </span>
    );
  }

  if (state.kind === "error") {
    return <span className="health-badge health-error">API недоступен</span>;
  }

  return (
    <span
      className={`health-badge ${
        state.data.status === "ok" ? "health-ok" : "health-warn"
      }`}
    >
      API: {state.data.status} · v{state.data.version}
    </span>
  );
}

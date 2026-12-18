import { Container, Dropdown, Nav, Navbar } from "react-bootstrap";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { RoleGate } from "../auth/RoleGate";
import type { Role } from "../api/types";
import { Breadcrumbs } from "./Breadcrumbs";
import "./AppLayout.css";

const roleLabels: Record<Role, string> = {
  engineer: "Инженер-конструктор",
  quality: "Менеджер по качеству",
  admin: "Администратор",
};

const routeLabels: Record<string, string> = {
  "/login": "Вход",
  "/products": "Изделия",
  "/revisions": "Ревизии",
  "/reports": "Отчёты",
  "/audit": "Аудит",
  "/test-llm": "Тест LLM",
};

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const currentLabel =
    routeLabels[location.pathname] ??
    location.pathname.split("/").filter(Boolean).join(" / ");

  const breadcrumbItems =
    location.pathname === "/" ? [] : [{ label: currentLabel }];

  const showLayoutBreadcrumbs =
    breadcrumbItems.length > 0 &&
    !/^\/(products|revisions)\/\d+(\/graph|\/report)?$/.test(
      location.pathname,
    );

  return (
    <div className="min-vh-100 d-flex flex-column">
      <Navbar className="main-navbar" expand="lg">
        <Container>
          <div className="navbar-row">
            <Link to="/" className="home-icon" title="На главную">
              <span className="home-symbol">⌂</span>
            </Link>
            <span className="navbar-title">Система анализа отказов медизделий</span>
            <Navbar.Collapse id="main-nav" className="navbar-collapse">
              <Nav className="main-nav-links">
                <Nav.Link as={Link} to="/products">
                  Изделия
                </Nav.Link>
                <Nav.Link as={Link} to="/revisions">
                  Ревизии
                </Nav.Link>
                <Nav.Link as={Link} to="/reports">
                  Отчёты
                </Nav.Link>
                <RoleGate roles={["engineer", "quality", "admin"]}>
                  <Nav.Link as={Link} to="/test-llm">
                    Тест LLM
                  </Nav.Link>
                </RoleGate>
                <RoleGate roles={["admin"]}>
                  <Nav.Link as={Link} to="/audit">
                    Аудит
                  </Nav.Link>
                </RoleGate>
              </Nav>
            </Navbar.Collapse>
            <div className="navbar-actions">
              {user && (
                <Dropdown align="end">
                  <Dropdown.Toggle
                    variant="outline-light"
                    size="sm"
                    id="user-menu"
                  >
                    <span className="navbar-user-label">
                      {user.email} · {roleLabels[user.role]}
                    </span>
                  </Dropdown.Toggle>
                  <Dropdown.Menu>
                    <Dropdown.ItemText>
                      {user.position || "Должность не указана"}
                    </Dropdown.ItemText>
                    <Dropdown.Divider />
                    <Dropdown.Item onClick={handleLogout}>Выйти</Dropdown.Item>
                  </Dropdown.Menu>
                </Dropdown>
              )}
            </div>
            <Navbar.Toggle aria-controls="main-nav" />
          </div>
        </Container>
      </Navbar>

      <Container className="py-4 flex-grow-1 app-content">
        {showLayoutBreadcrumbs && <Breadcrumbs items={breadcrumbItems} />}
        <Outlet />
      </Container>
    </div>
  );
}

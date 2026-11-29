import { Container, Dropdown, Nav, Navbar } from "react-bootstrap";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { RoleGate } from "../auth/RoleGate";
import type { Role } from "../api/types";
import { Breadcrumbs } from "./Breadcrumbs";
import { HealthBadge } from "./HealthBadge";
import "./AppLayout.css";

const roleLabels: Record<Role, string> = {
  engineer: "Инженер-конструктор",
  quality: "Менеджер по качеству",
  admin: "Администратор",
};

const routeLabels: Record<string, string> = {
  "/": "Главная",
  "/login": "Вход",
  "/products": "Изделия",
  "/revisions": "Ревизии",
  "/reports": "Отчёты",
  "/audit": "Аудит",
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
    location.pathname === "/"
      ? [{ label: "Главная" }]
      : [
          { label: "Главная", path: "/" },
          { label: currentLabel },
        ];

  const showLayoutBreadcrumbs =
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
            <Navbar.Brand as={Link} to="/" className="navbar-title">
              FMEA System
            </Navbar.Brand>
            <div className="navbar-actions">
              <HealthBadge />
              {user && (
                <Dropdown align="end">
                  <Dropdown.Toggle
                    variant="outline-light"
                    size="sm"
                    id="user-menu"
                  >
                    {user.email} · {roleLabels[user.role]}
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
          </div>
          <Navbar.Toggle aria-controls="main-nav" />
          <Navbar.Collapse id="main-nav">
            <Nav className="main-nav-links">
              <Nav.Link as={Link} to="/">
                Главная
              </Nav.Link>
              <Nav.Link as={Link} to="/products">
                Изделия
              </Nav.Link>
              <Nav.Link as={Link} to="/revisions">
                Ревизии
              </Nav.Link>
              <Nav.Link as={Link} to="/reports">
                Отчёты
              </Nav.Link>
              <RoleGate roles={["admin"]}>
                <Nav.Link as={Link} to="/audit">
                  Аудит
                </Nav.Link>
              </RoleGate>
            </Nav>
          </Navbar.Collapse>
        </Container>
      </Navbar>

      <Container className="py-4 flex-grow-1 app-content">
        {showLayoutBreadcrumbs && <Breadcrumbs items={breadcrumbItems} />}
        <Outlet />
      </Container>
    </div>
  );
}

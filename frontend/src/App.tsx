import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthProvider";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./components/AppLayout";
import { LoadingPanel } from "./components/PageStates";
import { AuditPage } from "./pages/AuditPage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { RevisionPage } from "./pages/RevisionPage";
import { RevisionReportPage } from "./pages/RevisionReportPage";
import { RevisionsPage } from "./pages/RevisionsPage";

const RevisionGraphPage = lazy(async () => {
  const module = await import("./pages/RevisionGraphPage");
  return { default: module.RevisionGraphPage };
});

const TestLLMPage = lazy(async () => {
  const module = await import("./pages/TestLLMPage");
  return { default: module.TestLLMPage };
});

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<LoadingPanel label="Загрузка страницы..." />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/products" element={<ProductsPage />} />
                <Route path="/products/:productId" element={<ProductPage />} />
                <Route path="/revisions" element={<RevisionsPage />} />
                <Route
                  path="/revisions/:revisionId"
                  element={<RevisionPage />}
                />
                <Route
                  path="/revisions/:revisionId/graph"
                  element={<RevisionGraphPage />}
                />
                <Route path="/reports" element={<ReportsPage />} />
                <Route
                  path="/revisions/:revisionId/report"
                  element={<RevisionReportPage />}
                />
                <Route path="/test-llm" element={<TestLLMPage />} />
                <Route path="/audit" element={<AuditPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}

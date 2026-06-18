import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { LoginPage } from "./pages/Login.js";
import { EnrollPage } from "./pages/Enroll.js";
import { DashboardPage } from "./pages/Dashboard.js";
import { OAuthCallback } from "./pages/OAuthCallback.js";
import { getUser } from "./api.js";
import "./styles.css";

function RequireAuth({ children }: { children: React.ReactNode }) {
  return getUser() ? <>{children}</> : <Navigate to="/login" replace />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/oauth" element={<OAuthCallback />} />
        <Route
          path="/enroll"
          element={
            <RequireAuth>
              <EnrollPage />
            </RequireAuth>
          }
        />
        <Route
          path="/dashboard/:meetingId?"
          element={
            <RequireAuth>
              <DashboardPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);

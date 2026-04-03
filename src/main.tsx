import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "@fontsource-variable/inter";
import "@fontsource-variable/playfair-display";
import "./style.css";
import App from "./App";
import TuningWizard from "./components/TuningWizard";
import RobotDialog from "./components/RobotDialog";
import ErrorBoundary from "./components/ErrorBoundary";
import { HashRedirect } from "./components/Redirects";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <Routes>
            <Route path="/:sessionId" element={<App />}>
              <Route path="tuning" element={<TuningWizard />} />
              <Route path="robot" element={<RobotDialog />} />
            </Route>
            <Route path="/" element={<HashRedirect />} />
          </Routes>
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
}

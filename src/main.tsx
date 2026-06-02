import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/orbit/AppErrorBoundary";
import { setupGlobalErrorLogging } from "./lib/logger";
import "./i18n"; // inicializa i18next antes do render — lazy-load por idioma/namespace
import "./index.css";

setupGlobalErrorLogging();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);

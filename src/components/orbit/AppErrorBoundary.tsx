import React from "react";
import { logEvent, sanitizeLogMessage } from "@/lib/logger";

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    logEvent("error", "react.error_boundary", {
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
    });
  }

  override render() {
    if (!this.state.error) return this.props.children;

    return (
      <div style={{
        width: "100vw",
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--app-bg-base, var(--bg-base))",
        color: "var(--text-primary)",
        fontFamily: "var(--app-font-family)",
        padding: 24,
      }}>
        <div style={{
          width: "min(560px, 100%)",
          border: "1px solid rgba(255,59,48,0.38)",
          borderRadius: 8,
          background: "var(--app-bg-surface, var(--bg-surface))",
          padding: 22,
          boxShadow: "0 20px 60px rgba(0,0,0,0.36)",
        }}>
          <div style={{
            color: "var(--critical)",
            fontSize: 11,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
          }}>
            Frontend fault captured
          </div>
          <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.6, color: "var(--text-secondary)" }}>
            {sanitizeLogMessage(this.state.error.message)}
          </div>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            style={{
              marginTop: 18,
              height: 34,
              padding: "0 14px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--app-bg-elevated, var(--bg-elevated))",
              color: "var(--text-primary)",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 9,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            Return to app
          </button>
        </div>
      </div>
    );
  }
}

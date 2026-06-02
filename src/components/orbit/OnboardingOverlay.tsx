import React from "react";

interface OnboardingOverlayProps {
  onDone: () => void;
}

export function OnboardingOverlay({ onDone }: OnboardingOverlayProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Initial setup"
      className="animate-fade-in-up"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        background: "rgba(0,0,0,0.54)",
        backdropFilter: "blur(3px)",
        fontFamily: "var(--app-font-family)",
      }}
    >
      <div style={{
        width: "min(560px, 100%)",
        border: "1px solid var(--border-active)",
        borderRadius: 8,
        background: "var(--app-bg-surface, var(--bg-surface))",
        boxShadow: "0 28px 80px rgba(0,0,0,0.52)",
        overflow: "hidden",
      }}>
        <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--border)" }}>
          <div style={{
            color: "var(--accent-orange)",
            fontSize: 11,
            letterSpacing: "0.22em",
            textTransform: "uppercase",
          }}>
            Authorized operations
          </div>
          <div style={{ marginTop: 8, color: "var(--text-secondary)", fontSize: 10, lineHeight: 1.7, letterSpacing: "0.06em" }}>
            Use ORBIT only for assets where you have explicit authorization. Keep the authorization note attached to every scan.
          </div>
        </div>
        <div style={{ padding: "16px 20px", display: "grid", gap: 10 }}>
          {[
            "Review the generated execution plan before starting.",
            "Keep rate limits conservative for production targets.",
            "Export evidence and reports before clearing a completed run.",
          ].map(item => (
            <div key={item} style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--text-secondary)", fontSize: 9.5 }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--accent-teal)", boxShadow: "0 0 8px var(--accent-teal)" }} />
              <span>{item}</span>
            </div>
          ))}
        </div>
        <div style={{ padding: "14px 20px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onDone}
            style={{
              height: 34,
              padding: "0 16px",
              borderRadius: 100,
              border: "none",
              background: "var(--accent-orange)",
              color: "#fff",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 9,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

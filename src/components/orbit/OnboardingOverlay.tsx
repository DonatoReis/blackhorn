import React from "react";
import { useTranslation } from "react-i18next";

interface OnboardingOverlayProps {
  onDone: () => void;
}

export function OnboardingOverlay({ onDone }: OnboardingOverlayProps) {
  const { t } = useTranslation("common");
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("onboarding.welcome")}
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
            {t("onboarding.welcome")}
          </div>
          <div style={{ marginTop: 4, color: "var(--text-muted)", fontSize: 8, letterSpacing: "0.16em", textTransform: "uppercase" }}>
            {t("onboarding.subtitle")}
          </div>
        </div>
        <div style={{ padding: "16px 20px", display: "grid", gap: 14 }}>
          {[
            { title: t("onboarding.step1_title"), desc: t("onboarding.step1_desc") },
            { title: t("onboarding.step2_title"), desc: t("onboarding.step2_desc") },
            { title: t("onboarding.step3_title"), desc: t("onboarding.step3_desc") },
          ].map(item => (
            <div key={item.title} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--accent-teal)", boxShadow: "0 0 8px var(--accent-teal)", marginTop: 5, flexShrink: 0 }} />
              <div>
                <div style={{ color: "var(--text-primary)", fontSize: 9.5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{item.title}</div>
                <div style={{ marginTop: 3, color: "var(--text-secondary)", fontSize: 9, lineHeight: 1.6 }}>{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ padding: "10px 20px", background: "rgba(230,92,0,0.05)", borderTop: "1px solid rgba(230,92,0,0.18)", borderBottom: "1px solid var(--border)" }}>
          <div style={{ color: "var(--accent-orange)", fontSize: 8, letterSpacing: "0.14em" }}>
            {t("onboarding.legalNotice")}
          </div>
        </div>
        <div style={{ padding: "14px 20px", display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button
            type="button"
            onClick={onDone}
            style={{
              height: 32,
              padding: "0 14px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-muted)",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 8,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
            }}
          >
            {t("onboarding.skip")}
          </button>
          <button
            type="button"
            onClick={onDone}
            style={{
              height: 32,
              padding: "0 16px",
              borderRadius: 4,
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
            {t("onboarding.getStarted")}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listDnsResolvers } from "./dnsClient";
import { DnsEmptyState } from "./components/DnsEmptyState";
import { DnsErrorState } from "./components/DnsErrorState";
import { DnsQueryCard } from "./components/DnsQueryCard";
import { DnsResultsTable } from "./components/DnsResultsTable";
import { useDnsScan } from "./hooks/useDnsScan";

export function DnsPage() {
  const { t } = useTranslation("dns");
  const {
    mode,
    setMode,
    domain,
    setDomain,
    queries,
    setQueries,
    state,
    execute,
    setQuickDomain,
  } = useDnsScan();
  const [resolverCount, setResolverCount] = useState(20);

  useEffect(() => {
    let active = true;
    void listDnsResolvers()
      .then(resolvers => {
        if (active && resolvers.length > 0) setResolverCount(resolvers.length);
      })
      .catch(() => {
        if (active) setResolverCount(20);
      });
    return () => { active = false; };
  }, []);

  return (
    <div
      className="dot-grid app-screen-surface"
      style={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        padding: "28px 30px 36px",
      }}
    >
      <div style={{
        width: "min(1180px, 100%)",
        margin: "0 auto",
        display: "grid",
        gap: 18,
      }}>
        <header style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) auto",
          gap: 14,
          alignItems: "end",
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{
              color: "var(--accent-orange)",
              fontSize: 9,
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              marginBottom: 8,
            }}>
              {t("header.eyebrow")}
            </div>
            <h1 style={{
              color: "var(--text-primary)",
              fontSize: 26,
              lineHeight: 1.1,
              fontWeight: 700,
              letterSpacing: 0,
              margin: 0,
            }}>
              {t("header.title")}
            </h1>
            <p style={{
              margin: "8px 0 0",
              color: "var(--text-secondary)",
              fontSize: 11,
              letterSpacing: "0.04em",
            }}>
              {t("header.subtitle")}
            </p>
          </div>
          <div style={{
            border: "1px solid var(--border)",
            borderRadius: 999,
            background: "var(--app-bg-surface, var(--bg-surface))",
            color: "var(--text-secondary)",
            padding: "8px 11px",
            fontSize: 8,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            whiteSpace: "nowrap",
          }}>
            {t("header.resolverCount", { count: resolverCount })}
          </div>
        </header>

        <DnsQueryCard
          mode={mode}
          domain={domain}
          queries={queries}
          status={state.status}
          onModeChange={setMode}
          onDomainChange={setDomain}
          onQueriesChange={setQueries}
          onQuickDomain={setQuickDomain}
          onExecute={execute}
        />

        {state.status === "empty" && <DnsEmptyState />}
        {state.status === "loading" && <DnsEmptyState loading />}
        {state.status === "error" && <DnsErrorState message={state.error || ""} />}
        {state.status === "success" && state.result && <DnsResultsTable result={state.result} />}
      </div>
    </div>
  );
}

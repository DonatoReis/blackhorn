import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RecentScan } from "@/store/recentScans";
import type { AppSettings } from "@/store/settings";

type Screen = "target" | "plan" | "progress" | "findings" | "report" | "tools" | "recent";

interface CommandPaletteProps {
  open: boolean;
  currentScreen: Screen;
  hasActiveScan: boolean;
  recentScans: RecentScan[];
  shortcuts: AppSettings["shortcuts"];
  onClose: () => void;
  onNavigate: (screen: Screen) => void;
  onSettings: () => void;
  onCancelScan: () => void;
  onUseRecent: (scan: RecentScan) => void;
}

interface Command {
  id: string;
  label: string;
  meta: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

function scoreCommand(command: Command, query: string) {
  const haystack = `${command.label} ${command.meta}`.toLowerCase();
  const needle = query.toLowerCase().trim();
  if (!needle) return 1;
  if (haystack.includes(needle)) return 3;
  return needle.split(/\s+/).every(part => haystack.includes(part)) ? 2 : 0;
}

export function CommandPalette({
  open,
  currentScreen,
  hasActiveScan,
  recentScans,
  shortcuts,
  onClose,
  onNavigate,
  onSettings,
  onCancelScan,
  onUseRecent,
}: CommandPaletteProps) {
  const { t } = useTranslation("common");
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo<Command[]>(() => [
    {
      id: "target",
      label: t("commandPalette.target"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.target,
      run: () => onNavigate("target"),
    },
    {
      id: "progress",
      label: t("commandPalette.progress"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.progress,
      disabled: !hasActiveScan,
      run: () => onNavigate("progress"),
    },
    {
      id: "findings",
      label: t("commandPalette.findings"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.findings,
      disabled: !hasActiveScan,
      run: () => onNavigate("findings"),
    },
    {
      id: "report",
      label: t("commandPalette.report"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.report,
      disabled: !hasActiveScan,
      run: () => onNavigate("report"),
    },
    {
      id: "tools",
      label: t("commandPalette.tools"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.tools,
      run: () => onNavigate("tools"),
    },
    {
      id: "recent",
      label: t("commandPalette.recent"),
      meta: t("commandPalette.navigation"),
      shortcut: shortcuts.recent,
      run: () => onNavigate("recent"),
    },
    {
      id: "settings",
      label: t("commandPalette.settings"),
      meta: t("commandPalette.commands"),
      shortcut: shortcuts.settings,
      run: onSettings,
    },
    {
      id: "cancel",
      label: t("actions.cancel"),
      meta: t("commandPalette.commands"),
      disabled: !hasActiveScan || currentScreen === "target",
      run: onCancelScan,
    },
    ...recentScans.map((scan) => ({
      id: `recent-${scan.scanId}`,
      label: `${t("commandPalette.recent")}: ${scan.target}`,
      meta: `${scan.profile} · ${scan.status}`,
      run: () => onUseRecent(scan),
    })),
  ], [t, currentScreen, hasActiveScan, onCancelScan, onNavigate, onSettings, onUseRecent, recentScans, shortcuts]);

  const filtered = useMemo(() => commands
    .map(command => ({ command, score: scoreCommand(command, query) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.command)
    .slice(0, 9), [commands, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSelectedIdx(0);
      return;
    }
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    setSelectedIdx(idx => Math.min(idx, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  if (!open) return null;

  function run(command: Command | undefined) {
    if (!command || command.disabled) return;
    command.run();
    onClose();
  }

  return (
    <>
      <button
        type="button"
        aria-label={t("commandPalette.placeholder")}
        onClick={onClose}
        style={{ position: "fixed", inset: 0, zIndex: 70, border: "none", background: "rgba(0,0,0,0.42)" }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("commandPalette.placeholder")}
        className="animate-fade-in-up"
        style={{
          position: "fixed",
          top: "12vh",
          left: "50%",
          transform: "translateX(-50%)",
          width: "min(680px, calc(100vw - 32px))",
          zIndex: 71,
          border: "1px solid var(--border-active)",
          borderRadius: 8,
          background: "var(--app-bg-surface, var(--bg-surface))",
          boxShadow: "0 28px 80px rgba(0,0,0,0.55)",
          overflow: "hidden",
          fontFamily: "var(--app-font-family)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid var(--border)", padding: "10px 12px", gap: 10 }}>
          <span style={{ color: "var(--accent-teal)", fontSize: 12 }}>⌘</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelectedIdx(idx => Math.min(Math.max(0, filtered.length - 1), idx + 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelectedIdx(idx => Math.max(0, idx - 1));
              }
              if (event.key === "Enter") {
                event.preventDefault();
                run(filtered[selectedIdx]);
              }
            }}
            placeholder={t("commandPalette.placeholder")}
            spellCheck={false}
            style={{
              flex: 1,
              height: 34,
              border: "none",
              outline: "none",
              background: "transparent",
              color: "var(--text-primary)",
              fontSize: 13,
              letterSpacing: "0.04em",
            }}
          />
          <span style={{ color: "var(--text-muted)", fontSize: 8, letterSpacing: "0.12em" }}>
            {shortcuts.commandPalette}
          </span>
        </div>

        <div style={{ maxHeight: "min(420px, 58vh)", overflowY: "auto", padding: 6 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 18, color: "var(--text-muted)", fontSize: 10, letterSpacing: "0.12em" }}>
              {t("commandPalette.noResults").toUpperCase()}
            </div>
          ) : filtered.map((command, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={command.id}
                type="button"
                disabled={command.disabled}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => run(command)}
                style={{
                  width: "100%",
                  minHeight: 42,
                  border: "1px solid transparent",
                  borderRadius: 6,
                  background: active ? "var(--app-bg-elevated, var(--bg-elevated))" : "transparent",
                  color: command.disabled ? "var(--text-muted)" : "var(--text-primary)",
                  cursor: command.disabled ? "not-allowed" : "pointer",
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 10px",
                  textAlign: "left",
                  fontFamily: "inherit",
                  opacity: command.disabled ? 0.45 : 1,
                }}
              >
                <span style={{ minWidth: 0 }}>
                  <span style={{
                    display: "block",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 10,
                    letterSpacing: "0.08em",
                  }}>
                    {command.label}
                  </span>
                  <span style={{
                    display: "block",
                    marginTop: 2,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 8,
                    color: "var(--text-muted)",
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                  }}>
                    {command.meta}
                  </span>
                </span>
                {command.shortcut && (
                  <span style={{
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    padding: "3px 6px",
                    color: "var(--text-secondary)",
                    fontSize: 7,
                    letterSpacing: "0.1em",
                  }}>
                    {command.shortcut}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

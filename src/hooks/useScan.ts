import { useEffect, useCallback } from "react";
import { formatTauriError, orbit, onScanEvent, type Asset, type Finding, type TargetInput } from "@/lib/tauri";
import { useScanStore, type ModuleState as StoreModuleState } from "@/store/scan";

const EVENT_RECONCILE_MS = 650;
const EVENT_STORE_FLUSH_MS = 150;
const FALLBACK_RECONCILE_ACTIVE_MS = 10_000;
const FALLBACK_RECONCILE_IDLE_MS = 30_000;
const FALLBACK_RECONCILE_HIDDEN_MS = 60_000;
const SNAPSHOT_RECONCILE_LIMITS = { findingsLimit: 250, assetsLimit: 800 } as const;
const MAX_PENDING_FINDINGS = 500;
const MAX_PENDING_ASSETS = 800;
const MAX_PENDING_OUTPUTS = 200;

function isTerminalScanStatus(status: string) {
  return status === "completed" || status === "failed" || status === "cancelled";
}

export function useScan(scanId: string | null) {
  useEffect(() => {
    if (!scanId) return;
    const activeScanId = scanId;
    // Captura o getState do store — acessa sempre o estado atual sem criar
    // dependência do effect no objeto `store` (que muta a cada setState)
    const getStore = useScanStore.getState;

    const unlisten: Array<() => void> = [];
    let cancelled = false;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    let fallbackEnabled = true;
    let fallbackInterval = FALLBACK_RECONCILE_ACTIVE_MS;
    let reconcileTimer: ReturnType<typeof setTimeout> | undefined;
    let storeFlushTimer: ReturnType<typeof setTimeout> | undefined;
    const pendingFindings: Finding[] = [];
    const pendingAssets: Asset[] = [];
    const pendingOutputs: Array<{ module_id: string; preview: string }> = [];
    let reconciling = false;
    let reconcileAgain = false;

    function keepUnlisten(fn: () => void) {
      if (cancelled) {
        fn();
        return;
      }
      unlisten.push(fn);
    }

    function clearFallback() {
      if (!fallback) return;
      clearTimeout(fallback);
      fallback = undefined;
    }

    function stopFallback() {
      fallbackEnabled = false;
      clearFallback();
    }

    function flushStoreEvents() {
      if (cancelled) return;
      if (storeFlushTimer) {
        clearTimeout(storeFlushTimer);
        storeFlushTimer = undefined;
      }
      if (pendingFindings.length > 0) {
        getStore().addFindings(pendingFindings.splice(0));
      }
      if (pendingAssets.length > 0) {
        getStore().addAssets(pendingAssets.splice(0));
      }
      if (pendingOutputs.length > 0) {
        getStore().addOutputs(pendingOutputs.splice(0));
      }
    }

    function scheduleStoreFlush(delay = document.hidden ? 1_000 : EVENT_STORE_FLUSH_MS) {
      if (cancelled || storeFlushTimer) return;
      storeFlushTimer = setTimeout(flushStoreEvents, delay);
    }

    function scheduleFallback(delay = document.hidden ? FALLBACK_RECONCILE_HIDDEN_MS : fallbackInterval) {
      if (cancelled) {
        reconciling = false;
        clearFallback();
        return;
      }
      if (!fallbackEnabled) {
        clearFallback();
        return;
      }
      clearFallback();
      fallback = setTimeout(() => {
        fallback = undefined;
        if (cancelled || !fallbackEnabled) return;
        scheduleReconcile(0);
        scheduleFallback();
      }, delay);
    }

    function setFallbackInterval(nextInterval: number) {
      const wasDisabled = !fallbackEnabled;
      if (fallbackInterval === nextInterval) {
        fallbackEnabled = true;
        if (wasDisabled && !fallback) {
          scheduleFallback();
        }
        return;
      }
      fallbackInterval = nextInterval;
      fallbackEnabled = true;
      if (fallback) {
        scheduleFallback();
      }
    }

    function setFallbackForScanStatus(status: string) {
      if (isTerminalScanStatus(status)) {
        stopFallback();
        return;
      }
      setFallbackInterval(status === "paused" ? FALLBACK_RECONCILE_IDLE_MS : FALLBACK_RECONCILE_ACTIVE_MS);
    }

    function handleVisibilityChange() {
      if (!document.hidden) {
        flushStoreEvents();
        scheduleReconcile(0);
        if (fallbackEnabled) scheduleFallback(0);
      } else if (fallback && fallbackEnabled) {
        scheduleFallback(FALLBACK_RECONCILE_HIDDEN_MS);
      }
    }

    async function reconcile() {
      if (reconciling) {
        reconcileAgain = true;
        return;
      }
      reconciling = true;
      try {
        const snapshot = await orbit.getScanSnapshot(activeScanId, SNAPSHOT_RECONCILE_LIMITS);

        if (cancelled) return;

        if (snapshot.summary) {
          getStore().setSummary(snapshot.summary);
          setFallbackForScanStatus(snapshot.summary.status);
        }
        snapshot.jobs?.forEach((job) => getStore().setModuleFromJob(job));
        getStore().addFindings(snapshot.findings ?? []);
        getStore().addAssets(snapshot.assets ?? []);
      } catch (err) {
        if (!cancelled) {
          getStore().setError(formatTauriError(err));
        }
      } finally {
        reconciling = false;
        if (reconcileAgain && !cancelled) {
          reconcileAgain = false;
          scheduleReconcile(EVENT_RECONCILE_MS);
        }
      }
    }

    function scheduleReconcile(delay = EVENT_RECONCILE_MS) {
      if (cancelled || reconcileTimer) return;
      reconcileTimer = setTimeout(() => {
        reconcileTimer = undefined;
        void reconcile();
      }, delay);
    }

    void (async () => {
      try {
        keepUnlisten(
          await onScanEvent("scan:plan_ready", (plan) => {
            if (plan.scan_id === activeScanId) {
              getStore().setPlan(plan);
              scheduleReconcile();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_started", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setModuleStarted(e.module_id, e.module_name, e.stage);
              scheduleReconcile();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_completed", (e) => {
            if (e.scan_id === activeScanId) {
              const eventStatus = e.status === "queued" ? "pending" : e.status;
              const viewStatus: StoreModuleState["status"] | undefined =
                eventStatus === "pending" ||
                eventStatus === "running" ||
                eventStatus === "completed" ||
                eventStatus === "failed" ||
                eventStatus === "timed_out" ||
                eventStatus === "skipped"
                  ? eventStatus
                  : undefined;
              const extra = {
                ...(e.stderr_preview == null ? {} : { stderr_preview: e.stderr_preview }),
                ...(e.stdout_preview == null ? {} : { stdout_preview: e.stdout_preview }),
                ...(e.resolved_binary == null ? {} : { resolved_binary: e.resolved_binary }),
                ...(e.stdin_count == null ? {} : { stdin_lines_count: e.stdin_count }),
                ...(e.skip_reason == null ? {} : { skip_reason: e.skip_reason }),
                ...(e.exit_code == null ? {} : { exit_code: e.exit_code }),
                ...(viewStatus ? { status: viewStatus } : {}),
                ...(e.command_preview == null ? {} : { command_preview: e.command_preview }),
                ...(e.process_id == null ? {} : { process_id: e.process_id }),
              };
              getStore().setModuleCompleted(e.module_id, e.outputs_count, e.timed_out, e.skipped, e.duration_ms, e.stage, extra);
              scheduleReconcile(250);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_skipped", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setModuleSkipped(e.module_id, e.module_name, e.reason, e.stage);
              scheduleReconcile();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:metrics", (e) => {
            if (e.scan_id === activeScanId) getStore().setMetrics(e.metrics);
          })
        );
        keepUnlisten(
          await onScanEvent("scan:finding", (e) => {
            if (e.scan_id === activeScanId) {
              pendingFindings.push(e.finding);
              if (pendingFindings.length >= MAX_PENDING_FINDINGS) flushStoreEvents();
              else scheduleStoreFlush();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:asset", (e) => {
            if (e.scan_id === activeScanId) {
              pendingAssets.push(e.asset);
              if (pendingAssets.length >= MAX_PENDING_ASSETS) flushStoreEvents();
              else scheduleStoreFlush();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:output", (e) => {
            if (e.scan_id === activeScanId) {
              pendingOutputs.push({ module_id: e.module_id, preview: e.preview });
              if (pendingOutputs.length >= MAX_PENDING_OUTPUTS) flushStoreEvents();
              else scheduleStoreFlush();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:plan_updated", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().addNewModules(e.new_modules);
              scheduleReconcile();
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_retry_started", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setModuleStarted(e.module_id, e.module_name);
              setFallbackInterval(FALLBACK_RECONCILE_ACTIVE_MS);
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_retry_completed", (e) => {
            if (e.scan_id === activeScanId) {
              if (e.error) {
                const current = getStore().moduleStates[e.module_id];
                getStore().setModuleCompleted(e.module_id, current?.outputs_count ?? 0, false, false, undefined, current?.stage, {
                  status: "failed",
                  error_message: e.error,
                });
              }
              setFallbackInterval(FALLBACK_RECONCILE_IDLE_MS);
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:module_retry_failed", (e) => {
            if (e.scan_id === activeScanId) {
              const current = getStore().moduleStates[e.module_id];
              getStore().setModuleCompleted(e.module_id, current?.outputs_count ?? 0, false, false, undefined, current?.stage, {
                status: "failed",
                error_message: e.error,
              });
              setFallbackInterval(FALLBACK_RECONCILE_IDLE_MS);
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:completed", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setSummary(e.summary);
              if (e.metrics) getStore().setMetrics(e.metrics);
              flushStoreEvents();
              stopFallback();
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:failed", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setError(e.error);
              stopFallback();
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:paused", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setStatus("paused");
              setFallbackInterval(FALLBACK_RECONCILE_IDLE_MS);
              scheduleReconcile(0);
            }
          })
        );
        keepUnlisten(
          await onScanEvent("scan:resumed", (e) => {
            if (e.scan_id === activeScanId) {
              getStore().setStatus("running");
              setFallbackInterval(FALLBACK_RECONCILE_ACTIVE_MS);
              scheduleReconcile(0);
            }
          })
        );
        if (cancelled) return;
        await reconcile();
        if (cancelled) return;
        scheduleFallback(fallbackInterval);
        document.addEventListener("visibilitychange", handleVisibilityChange);
      } catch (err) {
        if (!cancelled) {
          getStore().setError(formatTauriError(err));
        }
      }
    })();

    return () => {
      cancelled = true;
      clearFallback();
      if (reconcileTimer) clearTimeout(reconcileTimer);
      if (storeFlushTimer) clearTimeout(storeFlushTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      unlisten.forEach((fn) => fn());
    };
  }, [scanId]);

  const startScan = useCallback(
    async (input: TargetInput, disabledModules?: string[]) => {
      useScanStore.getState().reset();
      const plan = await orbit.analyzeTarget(input);
      useScanStore.getState().setActiveScan(plan.scan_id);
      useScanStore.getState().setPlan(plan);
      if (!plan.requires_approval) {
        await orbit.startScan(plan.scan_id, { disabledModules: disabledModules ?? [] });
        useScanStore.getState().setStatus("running");
      }
      return plan;
    },
    []
  );

  const approveScan = useCallback(async () => {
    if (!scanId) return;
    await orbit.approveScan(scanId);
    useScanStore.getState().setStatus("running");
  }, [scanId]);

  const cancelScan = useCallback(async () => {
    if (!scanId) return;
    await orbit.cancelScan(scanId);
    useScanStore.getState().setStatus("cancelled");
  }, [scanId]);

  const pauseScan = useCallback(async () => {
    if (!scanId) return;
    await orbit.pauseScan(scanId);
    useScanStore.getState().setStatus("paused");
  }, [scanId]);

  const resumeScan = useCallback(async () => {
    if (!scanId) return;
    await orbit.resumeScan(scanId);
    useScanStore.getState().setStatus("running");
  }, [scanId]);

  return {
    startScan,
    approveScan,
    cancelScan,
    pauseScan,
    resumeScan,
  };
}

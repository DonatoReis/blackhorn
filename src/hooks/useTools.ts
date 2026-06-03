import { useState, useEffect, useCallback, useRef } from "react";
import { formatTauriError, orbit, onScanEvent, type ToolInfo } from "@/lib/tauri";

export function useTools() {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [downloading, setDownloading] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressBufferRef = useRef<Record<string, number>>({});
  const progressFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushProgress = useCallback(() => {
    if (progressFlushTimerRef.current) {
      clearTimeout(progressFlushTimerRef.current);
      progressFlushTimerRef.current = null;
    }
    const buffered = progressBufferRef.current;
    progressBufferRef.current = {};
    if (!mountedRef.current || Object.keys(buffered).length === 0) return;
    setDownloading((prev) => ({ ...prev, ...buffered }));
  }, []);

  const queueProgress = useCallback((toolId: string, progress: number) => {
    progressBufferRef.current[toolId] = progress;
    if (progressFlushTimerRef.current) return;
    progressFlushTimerRef.current = setTimeout(flushProgress, 120);
  }, [flushProgress]);

  const refresh = useCallback(async () => {
    if (!mountedRef.current) return;
    const requestSeq = ++refreshSeqRef.current;
    setLoading(true);
    try {
      const result = await orbit.checkTools();
      if (mountedRef.current && requestSeq === refreshSeqRef.current) {
        setTools(result);
        setRegistryError(null);
      }
    } catch (err) {
      if (mountedRef.current && requestSeq === refreshSeqRef.current) {
        setTools([]);
        setRegistryError(formatTauriError(err));
      }
    } finally {
      if (mountedRef.current && requestSeq === refreshSeqRef.current) setLoading(false);
    }
  }, []);

  const scheduleRefresh = useCallback((delayMs = 250) => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh();
    }, delayMs);
  }, [refresh]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    const unlisten: Array<() => void> = [];
    let cancelled = false;

    function keepUnlisten(fn: () => void) {
      if (cancelled) {
        fn();
        return;
      }
      unlisten.push(fn);
    }

    void (async () => {
      try {
        keepUnlisten(await onScanEvent("tool:download_progress", (e) => {
          if (!mountedRef.current) return;
          queueProgress(e.tool_id, e.progress);
          // limpa erro anterior quando começa nova tentativa
          setErrors((prev) => {
            if (!(e.tool_id in prev)) return prev;
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
        }));
        keepUnlisten(await onScanEvent("tool:download_complete", (e) => {
          if (!mountedRef.current) return;
          delete progressBufferRef.current[e.tool_id];
          setDownloading((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          setErrors((prev) => {
            if (!(e.tool_id in prev)) return prev;
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          scheduleRefresh();
        }));
        keepUnlisten(await onScanEvent("tool:download_error", (e) => {
          if (!mountedRef.current) return;
          delete progressBufferRef.current[e.tool_id];
          setDownloading((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          setErrors((prev) => ({ ...prev, [e.tool_id]: e.error }));
          scheduleRefresh();
        }));
      } catch {
        // Eventos indisponíveis enquanto o core inicializa; o refresh manual continua funcionando.
      }
    })();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      progressBufferRef.current = {};
      if (progressFlushTimerRef.current) {
        clearTimeout(progressFlushTimerRef.current);
        progressFlushTimerRef.current = null;
      }
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      unlisten.forEach((fn) => fn());
    };
  }, [flushProgress, queueProgress, refresh, scheduleRefresh]);

  const downloadTools = useCallback(async (toolIds: string[]) => {
    if (toolIds.length === 0) return;
    // limpa erros dos tools que vão ser instalados
    setErrors((prev) => {
      const next = { ...prev };
      toolIds.forEach((id) => delete next[id]);
      return next;
    });
    await orbit.downloadTools(toolIds);
  }, []);

  const missingTools = tools.filter((t) => t.status === "missing");
  const allReady = tools.length > 0 && missingTools.length === 0;

  return { tools, downloading, errors, registryError, loading, allReady, missingTools, downloadTools, refresh };
}

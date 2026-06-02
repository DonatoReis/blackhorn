import { useState, useEffect, useCallback, useRef } from "react";
import { formatTauriError, orbit, onScanEvent, type ToolInfo } from "@/lib/tauri";

export function useTools() {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [downloading, setDownloading] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    if (!mountedRef.current) return;
    setLoading(true);
    try {
      const result = await orbit.checkTools();
      if (mountedRef.current) {
        setTools(result);
        setRegistryError(null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setTools([]);
        setRegistryError(formatTauriError(err));
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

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
          setDownloading((prev) => ({ ...prev, [e.tool_id]: e.progress }));
          // limpa erro anterior quando começa nova tentativa
          setErrors((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
        }));
        keepUnlisten(await onScanEvent("tool:download_complete", (e) => {
          setDownloading((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          setErrors((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          void refresh();
        }));
        keepUnlisten(await onScanEvent("tool:download_error", (e) => {
          setDownloading((prev) => {
            const next = { ...prev };
            delete next[e.tool_id];
            return next;
          });
          setErrors((prev) => ({ ...prev, [e.tool_id]: e.error }));
          void refresh();
        }));
      } catch {
        // Eventos indisponíveis enquanto o core inicializa; o refresh manual continua funcionando.
      }
    })();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      unlisten.forEach((fn) => fn());
    };
  }, [refresh]);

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

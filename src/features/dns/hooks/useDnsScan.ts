import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatTauriError } from "../../../lib/tauri";
import { runDnsBenchmark, runDnsScanUdp, runDnsUdpDot } from "../dnsClient";
import type { DnsMode, DnsResponse, DnsRunStatus, DnsValidationErrorKey } from "../types";
import { normalizeDomainInput } from "../utils";

interface DnsState {
  status: DnsRunStatus;
  result: DnsResponse | null;
  error: string | null;
}

const DNS_VALIDATION_ERROR_KEYS: ReadonlySet<DnsValidationErrorKey> = new Set([
  "validation.empty",
  "validation.invalidUrl",
  "validation.removeCredentials",
  "validation.ipUnsupported",
  "validation.tooLong",
  "validation.missingDot",
  "validation.emptyLabel",
  "validation.labelTooLong",
  "validation.labelHyphen",
  "validation.invalidCharacters",
]);

export function useDnsScan() {
  const { t } = useTranslation("dns");
  const [mode, setMode] = useState<DnsMode>("udp_scan");
  const [domain, setDomain] = useState("");
  const [queries, setQueries] = useState(5);
  const [state, setState] = useState<DnsState>({ status: "empty", result: null, error: null });
  const requestIdRef = useRef(0);

  useEffect(() => () => {
    requestIdRef.current += 1;
  }, []);

  function setQuickDomain(value: string) {
    setDomain(value);
    setState(current => current.status === "error" ? { status: "empty", result: null, error: null } : current);
  }

  async function execute() {
    if (state.status === "loading") return;
    const normalized = normalizeDomainInput(domain);
    if (normalized.errorKey) {
      setState({ status: "error", result: null, error: t(normalized.errorKey) });
      return;
    }

    setDomain(normalized.domain);
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState({ status: "loading", result: state.result, error: null });

    try {
      const input = {
        domain: normalized.domain,
        recordType: "A" as const,
        timeoutMs: 3000,
        queries,
      };
      const result = mode === "performance"
        ? await runDnsBenchmark(input)
        : mode === "udp_dot"
          ? await runDnsUdpDot(input)
          : await runDnsScanUdp(input);
      if (requestIdRef.current !== requestId) return;
      setState({ status: "success", result, error: null });
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      setState({ status: "error", result: null, error: formatDnsError(err, t) });
    }
  }

  return {
    mode,
    setMode,
    domain,
    setDomain,
    queries,
    setQueries,
    state,
    execute,
    setQuickDomain,
  };
}

function formatDnsError(err: unknown, t: (key: string) => string) {
  const message = formatTauriError(err);
  if (/decoding response body|body decode|invalid json|eof while parsing/i.test(message)) {
    return t("error.backendInvalidFormat");
  }
  const validationKey = extractValidationErrorKey(message);
  if (validationKey) return t(validationKey);
  const errorType = knownErrorType(message);
  if (errorType) return t(`error.types.${errorType}`);
  return message;
}

function extractValidationErrorKey(message: string): DnsValidationErrorKey | null {
  const match = message.match(
    /validation\.(?:empty|invalidUrl|removeCredentials|ipUnsupported|tooLong|missingDot|emptyLabel|labelTooLong|labelHyphen|invalidCharacters)/
  );
  if (!match) return null;
  const key = match[0] as DnsValidationErrorKey;
  return DNS_VALIDATION_ERROR_KEYS.has(key) ? key : null;
}

function knownErrorType(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("timeout")) return "timeout";
  if (normalized.includes("tls")) return "tls_error";
  if (normalized.includes("parse")) return "parse_error";
  if (normalized.includes("unsupported")) return "unsupported";
  if (normalized.includes("no_response")) return "no_response";
  if (normalized.includes("network")) return "network_error";
  return null;
}

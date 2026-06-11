type DecisionAction = "executed" | "skipped" | "failed";

export interface ModuleOutcomeInput {
  id: string;
  name?: string;
  status: "pending" | "running" | "completed" | "failed" | "timed_out" | "skipped";
  outputs_count: number;
  duration_ms?: number;
  skip_reason?: string;
  error_message?: string;
  stderr_preview?: string;
  stdout_preview?: string;
  resolved_binary?: string;
  stdin_lines_count?: number;
  command_preview?: string;
  exit_code?: number;
}

export type ModuleOutcomeCode =
  | "running"
  | "pending"
  | "skipped"
  | "timeout"
  | "failed"
  | "runtimeIssue"
  | "dependencyMissing"
  | "wrapperMismatch"
  | "evidence"
  | "validEmpty"
  | "notApplicable"
  | "noInput"
  | "parserGap";

export interface ClassifiedModuleOutcome {
  code: ModuleOutcomeCode;
  statusKey: string;
  outcomeKey: string;
  reasonKey: string;
  actionKey: string | null;
  confidence: number;
  retryable: boolean;
  parserGap: boolean;
  decisionAction: DecisionAction;
  decisionReason: string;
  reasonText?: string | undefined;
}

const VALID_EMPTY_REASON_BY_MODULE: Record<string, string> = {
  "web.corsy": "emptyCors",
  "web.dalfox": "emptyDalfox",
  "web.httpx_validate": "emptyHttpx",
  "web.katana": "emptyCrawler",
  "web.kxss": "emptyReflection",
  "web.nuclei": "emptyNuclei",
  "web.openredirect": "emptyHeuristic",
  "web.ssti": "emptyHeuristic",
  "web.verbtamper": "emptyHeuristic",
  "web.jwtaudit": "emptyHeuristic",
  "recon.takeover": "emptyTakeover",
};

const NOT_APPLICABLE_REASON_BY_MODULE: Record<string, string> = {
  "web.graphql": "emptyGraphql",
};

function operationalText(mod: ModuleOutcomeInput): string {
  return [
    mod.error_message,
    mod.skip_reason,
    mod.stderr_preview,
    mod.stdout_preview,
    mod.command_preview,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

function hasToolPreview(mod: ModuleOutcomeInput): boolean {
  return Boolean(
    mod.stdout_preview ||
      mod.stderr_preview ||
      mod.error_message ||
      mod.command_preview ||
      mod.resolved_binary,
  );
}

function isKnownEmptyPayload(value?: string): boolean {
  if (value == null) {
    return false;
  }
  const normalized = value.trim().replace(/\s+/g, "");
  return normalized === "[]" || normalized === "[{}]" || normalized === "{}";
}

function failedOutcome(mod: ModuleOutcomeInput): ClassifiedModuleOutcome {
  const text = operationalText(mod);

  if (
    text.includes('binary "timeout" couldn') ||
    text.includes("timeout\" couldn't be found") ||
    text.includes("timeout couldn't be found")
  ) {
    return {
      code: "dependencyMissing",
      statusKey: "failed",
      outcomeKey: "dependencyMissing",
      reasonKey: "dependencyMissing",
      actionKey: "installCoreutils",
      confidence: 35,
      retryable: true,
      parserGap: false,
      decisionAction: "failed",
      decisionReason: "dependency missing: external timeout binary was unavailable",
      reasonText: mod.error_message || mod.stderr_preview,
    };
  }

  if (text.includes("unrecognized arguments") || text.includes("unknown option")) {
    return {
      code: "wrapperMismatch",
      statusKey: "failed",
      outcomeKey: "wrapperMismatch",
      reasonKey: "wrapperMismatch",
      actionKey: "reviewArguments",
      confidence: 35,
      retryable: true,
      parserGap: false,
      decisionAction: "failed",
      decisionReason: "wrapper mismatch: tool rejected generated arguments",
      reasonText: mod.error_message || mod.stderr_preview,
    };
  }

  if (
    text.includes("python") &&
    (text.includes("module") || text.includes("runtime") || text.includes("no module named"))
  ) {
    return {
      code: "runtimeIssue",
      statusKey: "failed",
      outcomeKey: "runtimeIssue",
      reasonKey: "runtimeIssue",
      actionKey: "fixPythonRuntime",
      confidence: 35,
      retryable: true,
      parserGap: false,
      decisionAction: "failed",
      decisionReason: "runtime issue: python environment rejected the module",
      reasonText: mod.error_message || mod.stderr_preview,
    };
  }

  return {
    code: "failed",
    statusKey: "failed",
    outcomeKey: "failed",
    reasonKey: "failed",
    actionKey: "openLogs",
    confidence: 35,
    retryable: true,
    parserGap: false,
    decisionAction: "failed",
    decisionReason: "execution failed",
    reasonText: mod.error_message || mod.stderr_preview,
  };
}

function completedWithoutOutputs(mod: ModuleOutcomeInput): ClassifiedModuleOutcome {
  const text = operationalText(mod);

  if ((mod.stdin_lines_count ?? 0) === 0 && !hasToolPreview(mod)) {
    return {
      code: "noInput",
      statusKey: "noInput",
      outcomeKey: "noInput",
      reasonKey: "noInput",
      actionKey: null,
      confidence: 70,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "no input: module had no candidate records to test",
    };
  }

  if (mod.id === "web.wpscan" && text.includes("does not seem to be running wordpress")) {
    return {
      code: "notApplicable",
      statusKey: "notApplicable",
      outcomeKey: "notApplicable",
      reasonKey: "notWordPress",
      actionKey: null,
      confidence: 76,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "not applicable: target does not appear to run WordPress",
    };
  }

  const notApplicableReason = NOT_APPLICABLE_REASON_BY_MODULE[mod.id];
  if (notApplicableReason) {
    return {
      code: "notApplicable",
      statusKey: "notApplicable",
      outcomeKey: "notApplicable",
      reasonKey: notApplicableReason,
      actionKey: null,
      confidence: 76,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "not applicable: module preconditions were not observed",
    };
  }

  const validEmptyReason = VALID_EMPTY_REASON_BY_MODULE[mod.id];
  if (validEmptyReason || text.includes("no misconfigurations found") || isKnownEmptyPayload(mod.stdout_preview)) {
    return {
      code: "validEmpty",
      statusKey: "noFindings",
      outcomeKey: "validEmpty",
      reasonKey: validEmptyReason ?? "validEmpty",
      actionKey: null,
      confidence: 76,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "no actionable evidence: module executed without normalized findings",
    };
  }

  return {
    code: "parserGap",
    statusKey: "parserGap",
    outcomeKey: "parserGap",
    reasonKey: "parserGap",
    actionKey: "noNormalizedOutput",
    confidence: 56,
    retryable: true,
    parserGap: true,
    decisionAction: "executed",
    decisionReason: "parser gap: tool output was not normalized",
  };
}

export function classifyModuleOutcome(mod: ModuleOutcomeInput): ClassifiedModuleOutcome {
  if (mod.status === "running") {
    return {
      code: "running",
      statusKey: "running",
      outcomeKey: "running",
      reasonKey: "running",
      actionKey: null,
      confidence: 72,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "module is still running",
    };
  }

  if (mod.status === "pending") {
    return {
      code: "pending",
      statusKey: "pending",
      outcomeKey: "pending",
      reasonKey: "pending",
      actionKey: null,
      confidence: 64,
      retryable: false,
      parserGap: false,
      decisionAction: "skipped",
      decisionReason: "module is queued",
    };
  }

  if (mod.status === "skipped") {
    return {
      code: "skipped",
      statusKey: "skipped",
      outcomeKey: "skipped",
      reasonKey: "skipped",
      actionKey: mod.skip_reason?.includes("not installed") ? "installMissingTool" : null,
      confidence: 42,
      retryable: true,
      parserGap: false,
      decisionAction: "skipped",
      decisionReason: mod.skip_reason ? `skipped: ${mod.skip_reason}` : "module skipped",
      reasonText: mod.skip_reason,
    };
  }

  if (mod.status === "timed_out") {
    const highVolumeTimeout = (mod.stdin_lines_count ?? 0) >= 50 || (mod.duration_ms ?? 0) >= 300_000;
    return {
      code: "timeout",
      statusKey: "timedOut",
      outcomeKey: "timeout",
      reasonKey: "timeout",
      actionKey: highVolumeTimeout ? "narrowTimeoutScope" : "increaseTimeout",
      confidence: 30,
      retryable: true,
      parserGap: false,
      decisionAction: "failed",
      decisionReason: "timeout: module exceeded its configured runtime budget",
    };
  }

  if (mod.status === "failed") {
    return failedOutcome(mod);
  }

  if ((mod.outputs_count ?? 0) > 0) {
    return {
      code: "evidence",
      statusKey: "completed",
      outcomeKey: "evidence",
      reasonKey: "outputsStored",
      actionKey: null,
      confidence: 88,
      retryable: false,
      parserGap: false,
      decisionAction: "executed",
      decisionReason: "evidence: module produced normalized outputs",
    };
  }

  return completedWithoutOutputs(mod);
}

export function isParserGapDecisionReason(reason: string): boolean {
  return reason.toLowerCase().startsWith("parser gap:");
}

export function redactOperationalText(value?: string): string | undefined {
  if (!value) {
    return value;
  }

  return value
    .replace(/\/Users\/[^/\s'"]+/g, "~")
    .replace(/\/var\/folders\/[^\s'"]+/g, "[macos-temp]")
    .replace(/\/private\/var\/folders\/[^\s'"]+/g, "[macos-temp]");
}

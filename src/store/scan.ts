import { create } from "zustand";
import type {
  Finding,
  Asset,
  ScanPlanPreview,
  ScanSummary,
  ScanJob,
  ScanStatus,
  ScanMetrics,
  Decision,
  FindingStatus,
} from "@/lib/tauri";

const MAX_FINDINGS_IN_MEMORY = 1000;
const MAX_ASSETS_IN_MEMORY = 1500;
const MAX_RECENT_OUTPUTS = 100;
const MAX_DECISIONS_IN_MEMORY = 500;
const MAX_NEW_MODULES_ADDED = 100;

export interface ModuleState {
  id: string;
  name: string;
  status: "pending" | "running" | "completed" | "failed" | "timed_out" | "skipped";
  outputs_count: number;
  duration_ms?: number;
  started_at?: string;
  completed_at?: string;
  stage?: number;
  skip_reason?: string;
  error_message?: string;
  stderr_preview?: string;
  stdout_preview?: string;
  resolved_binary?: string;
  stdin_lines_count?: number;
  command_preview?: string;
  process_id?: number;
  exit_code?: number;
}

interface ScanStore {
  activeScanId: string | null;
  status: ScanStatus | "idle";
  plan: ScanPlanPreview | null;
  summary: ScanSummary | null;
  findings: Finding[];
  assets: Asset[];
  moduleStates: Record<string, ModuleState>;
  recentOutputs: Array<{ module_id: string; preview: string; ts: number }>;
  newModulesAdded: string[];
  error: string | null;
  metrics: ScanMetrics | null;
  decisions: Decision[];
  findingKeys: Record<string, true>;
  assetKeys: Record<string, true>;

  setActiveScan: (scanId: string | null) => void;
  setStatus: (status: ScanStore["status"]) => void;
  setPlan: (plan: ScanPlanPreview) => void;
  setSummary: (summary: ScanSummary) => void;
  addFinding: (finding: Finding) => void;
  addFindings: (findings: Finding[]) => void;
  updateFindingStatus: (id: string, status: FindingStatus) => void;
  addAsset: (asset: Asset) => void;
  addAssets: (assets: Asset[]) => void;
  setModuleStarted: (moduleId: string, moduleName: string, stage?: number) => void;
  setModuleCompleted: (
    moduleId: string,
    outputsCount: number,
    timedOut: boolean,
    skipped?: boolean,
    durationMs?: number,
    stage?: number,
    extra?: Partial<ModuleState>
  ) => void;
  setModuleSkipped: (moduleId: string, moduleName: string, reason: string, stage: number) => void;
  setModuleFromJob: (job: ScanJob) => void;
  addOutput: (moduleId: string, preview: string) => void;
  addOutputs: (outputs: Array<{ module_id: string; preview: string }>) => void;
  addNewModules: (modules: string[]) => void;
  setError: (error: string) => void;
  setMetrics: (m: ScanMetrics) => void;
  reset: () => void;
}

function createInitialState() {
  return {
    activeScanId: null,
    status: "idle" as const,
    plan: null,
    summary: null,
    findings: [],
    assets: [],
    moduleStates: {},
    recentOutputs: [],
    newModulesAdded: [],
    error: null,
    metrics: null,
    decisions: [] as Decision[],
    findingKeys: {} as Record<string, true>,
    assetKeys: {} as Record<string, true>,
  };
}

const initialState = createInitialState();

function findingKey(finding: Finding) {
  return finding.id || `${finding.module_id}:${finding.asset_value}:${finding.title}`;
}

function findingKeysFrom(findings: Finding[]) {
  const keys: Record<string, true> = {};
  for (const finding of findings) {
    keys[findingKey(finding)] = true;
  }
  return keys;
}

function assetKey(asset: Asset) {
  return asset.id || `${asset.type}:${asset.value}`;
}

function assetKeysFrom(assets: Asset[]) {
  const keys: Record<string, true> = {};
  for (const asset of assets) {
    keys[assetKey(asset)] = true;
  }
  return keys;
}

function appendBoundedAsset(assets: Asset[], asset: Asset) {
  const next = [...assets, asset];
  return next.length > MAX_ASSETS_IN_MEMORY ? next.slice(-MAX_ASSETS_IN_MEMORY) : next;
}

function boundDecisions(decisions: Decision[]) {
  return decisions.length > MAX_DECISIONS_IN_MEMORY
    ? decisions.slice(-MAX_DECISIONS_IN_MEMORY)
    : decisions;
}

function boundMetrics(metrics: ScanMetrics) {
  const decisions = boundDecisions(metrics.decisions);
  return decisions === metrics.decisions ? metrics : { ...metrics, decisions };
}

function optionalModuleField<K extends keyof ModuleState>(
  key: K,
  value: ModuleState[K] | undefined
): Partial<ModuleState> {
  return value === undefined ? {} : { [key]: value } as Partial<ModuleState>;
}

function insertFindingByRisk(findings: Finding[], finding: Finding) {
  let lo = 0;
  let hi = findings.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((findings[mid]?.risk_score ?? Number.NEGATIVE_INFINITY) >= finding.risk_score) lo = mid + 1;
    else hi = mid;
  }
  return [...findings.slice(0, lo), finding, ...findings.slice(lo)].slice(0, MAX_FINDINGS_IN_MEMORY);
}

export const useScanStore = create<ScanStore>((set) => ({
  ...initialState,

  setActiveScan: (scanId) => set({ activeScanId: scanId, error: null }),
  setStatus: (status) => set({ status }),
  setPlan: (plan) => set({ plan, status: plan.requires_approval ? "awaiting_approval" : "planning", error: null }),
  setSummary: (summary) => set(() => ({
    summary,
    status: summary.status,
    ...(summary.status === "failed" ? {} : { error: null }),
  })),

  addFinding: (finding) =>
    set((s) => {
      const key = findingKey(finding);
      if (s.findingKeys[key]) return s;
      const findings = insertFindingByRisk(s.findings, finding);
      const trimmed = findings.length !== s.findings.length + 1;
      return {
        findingKeys: trimmed ? findingKeysFrom(findings) : { ...s.findingKeys, [key]: true },
        findings,
      };
    }),

  addFindings: (findings) =>
    set((s) => {
      if (findings.length === 0) return s;
      const findingKeys = { ...s.findingKeys };
      const nextFindings: Finding[] = [];
      for (const finding of findings) {
        const key = findingKey(finding);
        if (findingKeys[key]) continue;
        findingKeys[key] = true;
        nextFindings.push(finding);
      }
      if (nextFindings.length === 0) return s;
      const boundedFindings = [...s.findings, ...nextFindings]
        .sort((a, b) => b.risk_score - a.risk_score)
        .slice(0, MAX_FINDINGS_IN_MEMORY);
      if (boundedFindings.length !== s.findings.length + nextFindings.length) {
        return {
          findingKeys: findingKeysFrom(boundedFindings),
          findings: boundedFindings,
        };
      }
      return {
        findingKeys,
        findings: boundedFindings,
      };
    }),

  updateFindingStatus: (id, status) =>
    set((s) => ({
      findings: s.findings.map((finding) =>
        finding.id === id ? { ...finding, status } : finding
      ),
    })),

  addAsset: (asset) =>
    set((s) => {
      const key = assetKey(asset);
      if (s.assetKeys[key]) return s;
      const assets = appendBoundedAsset(s.assets, asset);
      const trimmed = assets.length !== s.assets.length + 1;
      return {
        assetKeys: trimmed ? assetKeysFrom(assets) : { ...s.assetKeys, [key]: true },
        assets,
      };
    }),

  addAssets: (incomingAssets) =>
    set((s) => {
      if (incomingAssets.length === 0) return s;
      let assetKeys = { ...s.assetKeys };
      const nextAssets: Asset[] = [];
      for (const asset of incomingAssets) {
        const key = assetKey(asset);
        if (assetKeys[key]) continue;
        assetKeys[key] = true;
        nextAssets.push(asset);
      }
      if (nextAssets.length === 0) return s;
      const assets = [...s.assets, ...nextAssets].slice(-MAX_ASSETS_IN_MEMORY);
      if (assets.length !== s.assets.length + nextAssets.length) {
        assetKeys = assetKeysFrom(assets);
      }
      return { assetKeys, assets };
    }),

  setModuleStarted: (moduleId, moduleName, stage) =>
    set((s) => {
      const prev = s.moduleStates[moduleId];
      return {
        error: null,
        moduleStates: {
          ...s.moduleStates,
          [moduleId]: {
          id: moduleId,
          name: moduleName,
          status: "running",
          outputs_count: 0,
          started_at: new Date().toISOString(),
            ...optionalModuleField("stage", stage ?? prev?.stage),
          },
        },
      };
    }),

  setModuleCompleted: (moduleId, outputsCount, timedOut, skipped = false, durationMs, stage, extra?) =>
    set((s) => {
      const nextStatus = extra?.status ?? (skipped ? "skipped" : timedOut ? "timed_out" : "completed");
      return {
        moduleStates: {
          ...s.moduleStates,
          [moduleId]: {
            ...s.moduleStates[moduleId],
            ...(extra ?? {}),
            id: moduleId,
            name: s.moduleStates[moduleId]?.name ?? moduleId,
            status: nextStatus,
            outputs_count: outputsCount,
            completed_at: new Date().toISOString(),
            ...optionalModuleField("duration_ms", durationMs),
            ...optionalModuleField("stage", stage ?? s.moduleStates[moduleId]?.stage),
          },
        },
      };
    }),

  setModuleSkipped: (moduleId, moduleName, reason, stage) =>
    set((s) => ({
      moduleStates: {
        ...s.moduleStates,
        [moduleId]: {
          id: moduleId,
          name: moduleName,
          status: "skipped",
          outputs_count: 0,
          duration_ms: 0,
          completed_at: new Date().toISOString(),
          skip_reason: reason,
          stage,
        },
      },
      decisions: boundDecisions([
        ...s.decisions,
        {
          timestamp: new Date().toISOString(),
          module_id: moduleId,
          module_name: moduleName,
          action: "skipped" as const,
          reason,
          confidence: reason ? 70 : 45,
          duration_ms: 0,
          outputs: 0,
          stage,
        },
      ]),
    })),

  setMetrics: (m) => {
    const metrics = boundMetrics(m);
    return set({ metrics, decisions: metrics.decisions });
  },

  setModuleFromJob: (job) =>
    set((s) => {
      const status = job.status === "queued" ? "pending" : job.status;
      const prev = s.moduleStates[job.module_id];
      if (
        prev?.status === status &&
        prev.outputs_count === job.outputs_count &&
        prev.name === job.module_name &&
        prev.duration_ms === job.duration_ms &&
        prev.started_at === job.started_at &&
        prev.completed_at === job.completed_at &&
        prev.skip_reason === job.skip_reason &&
        prev.error_message === job.error_message &&
        prev.stderr_preview === job.stderr_preview &&
        prev.stdout_preview === job.stdout_preview &&
        prev.resolved_binary === job.resolved_binary &&
        prev.stdin_lines_count === job.stdin_lines_count &&
        prev.command_preview === job.command_preview &&
        prev.process_id === job.process_id &&
        prev.exit_code === job.exit_code
      ) {
        return s;
      }
      return {
        moduleStates: {
          ...s.moduleStates,
          [job.module_id]: {
            id: job.module_id,
            name: job.module_name,
            status,
            outputs_count: job.outputs_count,
            ...optionalModuleField("duration_ms", job.duration_ms ?? prev?.duration_ms),
            ...optionalModuleField("started_at", job.started_at ?? prev?.started_at),
            ...optionalModuleField("completed_at", job.completed_at ?? prev?.completed_at),
            ...optionalModuleField("stage", prev?.stage),
            ...optionalModuleField("skip_reason", job.skip_reason ?? prev?.skip_reason),
            ...optionalModuleField("error_message", job.error_message ?? prev?.error_message),
            ...optionalModuleField("stderr_preview", job.stderr_preview ?? prev?.stderr_preview),
            ...optionalModuleField("stdout_preview", job.stdout_preview ?? prev?.stdout_preview),
            ...optionalModuleField("resolved_binary", job.resolved_binary ?? prev?.resolved_binary),
            ...optionalModuleField("stdin_lines_count", job.stdin_lines_count ?? prev?.stdin_lines_count),
            ...optionalModuleField("command_preview", job.command_preview ?? prev?.command_preview),
            ...optionalModuleField("process_id", job.process_id ?? prev?.process_id),
            ...optionalModuleField("exit_code", job.exit_code ?? prev?.exit_code),
          },
        },
      };
    }),

  addOutput: (module_id, preview) =>
    set((s) => ({
      recentOutputs: [
        { module_id, preview, ts: Date.now() },
        ...s.recentOutputs.slice(0, MAX_RECENT_OUTPUTS - 1),
      ],
    })),

  addOutputs: (outputs) =>
    set((s) => {
      if (outputs.length === 0) return s;
      const now = Date.now();
      const entries = outputs
        .slice()
        .reverse()
        .map(({ module_id, preview }, index) => ({ module_id, preview, ts: now - index }));
      return {
        recentOutputs: [...entries, ...s.recentOutputs].slice(0, MAX_RECENT_OUTPUTS),
      };
    }),

  addNewModules: (modules) =>
    set((s) => ({
      newModulesAdded: Array.from(new Set([...s.newModulesAdded, ...modules])).slice(-MAX_NEW_MODULES_ADDED),
    })),

  setError: (error) => set({ error, status: "failed" }),

  reset: () => set(createInitialState()),
}));

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const NORMAL_PARSE_P95_MS = 75;
const NORMAL_PAYLOAD_MAX_BYTES = 2_000_000;

function finding(index) {
  const severity = ["critical", "high", "medium", "low", "info"][index % 5];
  return {
    id: `finding-${index}`,
    title: `Synthetic ${severity} finding ${index}`,
    description: "Representative BLACKHORN finding payload with enough text to model normal IPC JSON cost.",
    severity,
    risk_score: Math.max(0, 10 - (index % 10) * 0.73),
    confidence: index % 3 === 0 ? "high" : index % 3 === 1 ? "medium" : "low",
    asset_value: `https://app${index % 50}.example.com/path/${index}`,
    asset_type: "url",
    cve_ids: index % 7 === 0 ? "[\"CVE-2026-0001\"]" : "[]",
    cwe_ids: index % 5 === 0 ? "[\"CWE-79\"]" : "[]",
    status: "open",
    remediation: "Validate exposure, reproduce safely, then patch or disable the vulnerable behavior.",
    references: "[\"https://blackhorn.app/reference\"]",
    tags: "[\"synthetic\",\"benchmark\"]",
    metadata: JSON.stringify({
      risk_score: {
        total: 7.4,
        band: "high",
        explanation: "Synthetic benchmark risk explanation.",
        factors: [
          { name: "severity", value: 7.5, impact: "baseline", explanation: "Severity baseline." },
          { name: "confidence", value: 1, impact: "neutral", explanation: "Confidence neutral." },
        ],
      },
    }),
    found_at: "2026-06-03T00:00:00Z",
    module_id: "web.nuclei",
    evidence_count: index % 4,
  };
}

function asset(index) {
  return {
    id: `asset-${index}`,
    scan_id: "scan-bench",
    type: index % 2 === 0 ? "url" : "subdomain",
    value: `https://app${index}.example.com`,
    properties: "{}",
    criticality: 1 + (index % 3),
    in_scope: true,
    first_seen: "2026-06-03T00:00:00Z",
    last_seen: "2026-06-03T00:00:00Z",
  };
}

function snapshot(findingsCount, assetsCount) {
  return {
    summary: { scan_id: "scan-bench", status: "running", findings_count: findingsCount, assets_found: assetsCount },
    jobs: Array.from({ length: 29 }, (_, index) => ({
      id: `job-${index}`,
      module_id: `module-${index}`,
      module_name: `module ${index}`,
      status: index % 3 === 0 ? "completed" : "running",
      outputs_count: index * 3,
    })),
    findings: Array.from({ length: findingsCount }, (_, index) => finding(index)),
    assets: Array.from({ length: assetsCount }, (_, index) => asset(index)),
    errors: {},
  };
}

function measure(name, payload, iterations = 80) {
  const encoded = JSON.stringify(payload);
  const bytes = Buffer.byteLength(encoded);
  const parseDurations = [];
  const stringifyDurations = [];
  for (let i = 0; i < iterations; i++) {
    let start = performance.now();
    const json = JSON.stringify(payload);
    stringifyDurations.push(performance.now() - start);
    start = performance.now();
    const parsed = JSON.parse(json);
    parseDurations.push(performance.now() - start);
    if (!parsed) throw new Error("JSON parse returned empty payload");
  }
  parseDurations.sort((a, b) => a - b);
  stringifyDurations.sort((a, b) => a - b);
  return {
    name,
    bytes,
    parse_p95_ms: percentile(parseDurations, 0.95),
    stringify_p95_ms: percentile(stringifyDurations, 0.95),
  };
}

function percentile(values, q) {
  return Number(values[Math.floor((values.length - 1) * q)].toFixed(3));
}

const normalSnapshot = measure("get_scan_snapshot default", snapshot(250, 800));
const normalFindings = measure("get_findings default page", Array.from({ length: 1000 }, (_, index) => finding(index)));
const stressFindings = measure("get_findings max page stress", Array.from({ length: 5000 }, (_, index) => finding(index)), 20);
const results = [normalSnapshot, normalFindings, stressFindings];

for (const result of [normalSnapshot, normalFindings]) {
  assert.ok(result.bytes <= NORMAL_PAYLOAD_MAX_BYTES, `${result.name} payload ${result.bytes} exceeds ${NORMAL_PAYLOAD_MAX_BYTES}`);
  assert.ok(result.parse_p95_ms <= NORMAL_PARSE_P95_MS, `${result.name} parse p95 ${result.parse_p95_ms}ms exceeds ${NORMAL_PARSE_P95_MS}ms`);
}

console.log(JSON.stringify({
  normal_parse_budget_ms: NORMAL_PARSE_P95_MS,
  normal_payload_budget_bytes: NORMAL_PAYLOAD_MAX_BYTES,
  raw_ipc_required_for_default_paths: false,
  stress_path_advisory: stressFindings.parse_p95_ms > NORMAL_PARSE_P95_MS || stressFindings.bytes > NORMAL_PAYLOAD_MAX_BYTES
    ? "Max-size pages exceed normal budget; keep pagination defaults and revisit raw IPC only if real traces use max pages frequently."
    : "Stress page stayed under normal budget.",
  results,
}, null, 2));

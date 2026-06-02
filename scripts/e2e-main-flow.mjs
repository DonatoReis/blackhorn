import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const fixturePath = new URL("../tests/fixtures/main-flow.scan.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));

function assertFixtureFlow(data) {
  assert.equal(data.target, data.plan.target_value, "target must match plan target");
  assert.ok(data.plan.scan_id, "plan requires scan_id");
  assert.ok(data.plan.modules.length >= 3, "main flow needs multiple modules");
  assert.ok(data.plan.stages.flat().includes("web.httpx"), "plan should reach web probing");
  assert.ok(data.events.length > 0, "scan progress needs events");
  assert.ok(data.assets.length > 0, "scan should produce assets");
  assert.ok(data.summary.status === "completed", "report flow requires completed summary");
  assert.equal(data.summary.assets_found, data.assets.length, "summary/assets mismatch");
  assert.equal(data.summary.findings_count, data.findings.length, "summary/findings mismatch");
}

async function requestJson(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  assert.ok(response.ok, `${init?.method ?? "GET"} ${url} failed: ${text}`);
  return data;
}

async function runLive(baseUrl) {
  const health = await requestJson(`${baseUrl}/health`);
  assert.equal(health.status, "ok", "core health must be ok");
  const plan = await requestJson(`${baseUrl}/api/v1/scans/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      raw_input: fixture.target,
      project_id: "",
      profile: "passive",
      authorization_note: "automated e2e smoke using authorized fixture target",
    }),
  });
  assert.ok(plan.scan_id, "live analyze should return scan_id");
  assert.equal(plan.target_value, fixture.target, "live plan target mismatch");
  assert.ok(Array.isArray(plan.modules), "live plan should include modules");
}

assertFixtureFlow(fixture);

const liveUrl = process.env.ORBIT_CORE_URL;
if (liveUrl) {
  await runLive(liveUrl.replace(/\/$/, ""));
}

console.log(`E2E main flow fixture OK${liveUrl ? " + live analyze OK" : ""}`);

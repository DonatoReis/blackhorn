import { spawn } from "node:child_process";
import { rm, stat } from "node:fs/promises";

const root = new URL("../orbit-core/", import.meta.url);
const profile = new URL("cmd/orbit-core/default.pgo", root);
const testBinary = new URL("planner.test", root);

const args = [
  "test",
  "-run",
  "^$",
  "-bench=BenchmarkBuildPlan|BenchmarkPlanCacheHit",
  "-benchtime=2s",
  `-cpuprofile=${profile.pathname}`,
  "./internal/planner",
];

const child = spawn("go", args, {
  cwd: root.pathname,
  stdio: "inherit",
  shell: process.platform === "win32",
});

child.on("exit", async (code, signal) => {
  try {
    await rm(testBinary, { force: true });
  } catch {
    // best-effort cleanup only
  }
  if (signal) {
    console.error(`go test terminated by ${signal}`);
    process.exit(1);
  }
  if (code !== 0) process.exit(code ?? 1);
  const info = await stat(profile);
  if (info.size === 0) {
    console.error("PGO profile was not generated.");
    process.exit(1);
  }
});

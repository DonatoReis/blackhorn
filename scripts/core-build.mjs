import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const packageJson = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const args = process.argv.slice(2);
const linux = args.includes("--linux");
const output = linux
  ? "../src-tauri/binaries/orbit-core-x86_64-unknown-linux-gnu"
  : "../src-tauri/binaries/orbit-core-aarch64-apple-darwin";

const env = {
  ...process.env,
  ...(linux ? { GOOS: "linux", GOARCH: "amd64" } : {}),
};

const child = spawn("go", [
  "build",
  "-ldflags",
  `-X main.version=${packageJson.version}`,
  "-o",
  output,
  "./cmd/orbit-core",
], {
  cwd: new URL("orbit-core", root),
  env,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`orbit-core build terminated by ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});

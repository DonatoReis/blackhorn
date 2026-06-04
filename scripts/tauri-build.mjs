import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const signedIndex = args.indexOf("--signed");
const signedBuild = signedIndex !== -1;
if (signedIndex !== -1) args.splice(signedIndex, 1);

const hasConfigOverride = args.some((arg, index) =>
  arg === "--config" || arg.startsWith("--config=") || args[index - 1] === "--config"
);
const hasSigningKey = Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY);
const updateEndpoint = process.env.BLACKHORN_UPDATE_ENDPOINT?.trim();
const allowInsecureUpdate = process.env.BLACKHORN_ALLOW_INSECURE_UPDATE === "1";
const buildArgs = ["build", ...args];

function assertUpdateEndpoint(value) {
  if (!value) {
    console.error("Signed updater build requires BLACKHORN_UPDATE_ENDPOINT.");
    process.exit(1);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    console.error("BLACKHORN_UPDATE_ENDPOINT must be a valid URL.");
    process.exit(1);
  }
  if (parsed.protocol !== "https:" && !allowInsecureUpdate) {
    console.error("BLACKHORN_UPDATE_ENDPOINT must use HTTPS. Set BLACKHORN_ALLOW_INSECURE_UPDATE=1 only for local upgrade tests.");
    process.exit(1);
  }
}

if (signedBuild && !hasSigningKey) {
  console.error("Signed updater build requires TAURI_SIGNING_PRIVATE_KEY.");
  process.exit(1);
}

if (signedBuild) {
  assertUpdateEndpoint(updateEndpoint);
}

if (signedBuild && !hasConfigOverride) {
  buildArgs.push("--config", JSON.stringify({
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        endpoints: [updateEndpoint],
        dangerousInsecureTransportProtocol: allowInsecureUpdate,
      },
    },
  }));
}

if (!signedBuild && !hasSigningKey && !hasConfigOverride) {
  buildArgs.push("--config", JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
}

const childEnv = { ...process.env };
// Tauri command pruning currently links reliably with unwind on macOS release builds.
childEnv.CARGO_PROFILE_RELEASE_PANIC ??= "unwind";

const child = spawn("tauri", buildArgs, {
  env: childEnv,
  stdio: "inherit",
  shell: process.platform === "win32",
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`tauri build terminated by ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});

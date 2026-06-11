import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

function fixture(overrides) {
  return {
    id: "web.generic",
    name: "generic",
    status: "completed",
    outputs_count: 0,
    duration_ms: 100,
    timed_out: false,
    ...overrides,
  };
}

const tempDir = await mkdtemp(join(tmpdir(), "blackhorn-module-outcome-"));
const outfile = join(tempDir, "moduleOutcome.mjs");

try {
  await esbuild.build({
    entryPoints: [join(ROOT, "src/lib/moduleOutcome.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    logLevel: "silent",
  });

  const { classifyModuleOutcome, isParserGapDecisionReason, redactOperationalText } =
    await import(pathToFileURL(outfile).href);

  const cases = [
    {
      name: "wpscan not wordpress is not applicable",
      input: fixture({
        id: "web.wpscan",
        stdout_preview: '{"scan_aborted":"The remote website is up, but does not seem to be running WordPress."}',
      }),
      code: "notApplicable",
      retryable: false,
      parserGap: false,
    },
    {
      name: "corsy no misconfigurations is valid empty",
      input: fixture({
        id: "web.corsy",
        stdout_preview: "No misconfigurations found.",
      }),
      code: "validEmpty",
      retryable: false,
      parserGap: false,
    },
    {
      name: "paramspider rejected args is wrapper mismatch",
      input: fixture({
        id: "web.paramspider",
        status: "failed",
        error_message: "python3.14 -m paramspider.main: error: unrecognized arguments: --exclude-sources waybackmachine",
      }),
      code: "wrapperMismatch",
      retryable: true,
      parserGap: false,
    },
    {
      name: "testssl missing timeout is dependency missing",
      input: fixture({
        id: "web.testssl",
        status: "failed",
        error_message: 'Fatal error: You specified a connect or openssl timeout but the binary "timeout" couldn\'t be found',
      }),
      code: "dependencyMissing",
      retryable: true,
      parserGap: false,
    },
    {
      name: "timed out module remains timeout",
      input: fixture({
        id: "scan.naabu",
        status: "timed_out",
      }),
      code: "timeout",
      retryable: true,
      parserGap: false,
    },
    {
      name: "zero-input completed module is no input, not valid empty",
      input: fixture({
        id: "web.jwtaudit",
        stdin_lines_count: 0,
      }),
      code: "noInput",
      retryable: false,
      parserGap: false,
    },
    {
      name: "unknown textual output without normalized records is parser gap",
      input: fixture({
        id: "web.unknown",
        stdout_preview: "tool produced unexpected output that the parser does not understand",
      }),
      code: "parserGap",
      retryable: true,
      parserGap: true,
    },
  ];

  for (const item of cases) {
    const outcome = classifyModuleOutcome(item.input);
    assert.equal(outcome.code, item.code, item.name);
    assert.equal(outcome.retryable, item.retryable, `${item.name}: retryable`);
    assert.equal(outcome.parserGap, item.parserGap, `${item.name}: parserGap`);
  }

  const highVolumeTimeout = classifyModuleOutcome(fixture({
    id: "scan.naabu",
    status: "timed_out",
    duration_ms: 510_000,
    stdin_lines_count: 96,
  }));
  assert.equal(highVolumeTimeout.actionKey, "narrowTimeoutScope", "high-volume timeout should suggest narrowing scope");

  assert.equal(
    isParserGapDecisionReason("parser gap: tool output was not normalized"),
    true,
    "parser gap decision reason must be detected",
  );
  assert.equal(
    isParserGapDecisionReason("no actionable evidence: module executed without normalized findings"),
    false,
    "valid empty decision reason must not be a parser gap",
  );
  assert.equal(
    redactOperationalText("/Users/alice/.blackhorn/tools/nuclei -list /var/folders/x/tmp.txt"),
    "~/.blackhorn/tools/nuclei -list [macos-temp]",
    "operational text must redact local user and macOS temp paths",
  );

  console.log(`module outcome contracts OK (${cases.length} fixtures)`);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

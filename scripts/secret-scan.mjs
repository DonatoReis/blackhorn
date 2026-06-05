import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

const SKIP_PATH_PREFIXES = [
  "dist/",
  "node_modules/",
  "release-artifacts/",
  "src-tauri/target/",
];

const SKIP_PATHS = new Set([
  "tools/corsy",
  "tools/simplerecon",
  "tools/waybackurls",
]);

const HIGH_CONFIDENCE_RULES = [
  { id: "cloudflare-r2-api-token", pattern: /cfat_[A-Za-z0-9_-]{30,}/g },
  { id: "aws-access-key", pattern: /AKIA[0-9A-Z]{16}/g },
  { id: "private-key", pattern: /-----BEGIN (?:RSA |DSA |EC |OPENSSH |)PRIVATE KEY-----/g },
  { id: "github-token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/g },
  { id: "github-fine-grained-token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { id: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { id: "openai-token", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g },
  { id: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: "url-credentials", pattern: /\bhttps?:\/\/[^/\s:@]+:[^/\s@]+@/g },
];

const GENERIC_ASSIGNMENT_RULE = {
  id: "generic-secret-assignment",
  pattern:
    /\b(password|secret|token|api[_-]?key|private[_-]?key|access[_-]?key)\b[\w\s.-]{0,40}[:=]\s*["'`]([^"'`\n]{20,})["'`]/gi,
};

const ALLOWLIST = [
  {
    path: "orbit-core/internal/process/runner_test.go",
    rule: "github-token",
    reason: "redaction fixture",
  },
  {
    path: "orbit-core/internal/process/runner_test.go",
    rule: "github-fine-grained-token",
    reason: "redaction fixture",
  },
];

function normalizePath(path) {
  return path.split("\\").join("/");
}

function trackedFiles() {
  const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: ROOT,
  });
  return output
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map(normalizePath)
    .filter((path) => !SKIP_PATHS.has(path))
    .filter((path) => !SKIP_PATH_PREFIXES.some((prefix) => path.startsWith(prefix)));
}

async function readTextFile(path) {
  const full = join(ROOT, path);
  const info = await stat(full);
  if (!info.isFile() || info.size > MAX_TEXT_BYTES) return null;
  const text = await readFile(full, "utf8");
  if (text.includes("\0")) return null;
  return text;
}

function isAllowlisted(finding) {
  return ALLOWLIST.some((entry) => entry.path === finding.file && entry.rule === finding.rule);
}

function lineNumber(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function redactLine(line, secret) {
  return line.replaceAll(secret, "[redacted]").trim();
}

function isBenignGenericValue(value, file) {
  const normalized = value.toLowerCase();
  return (
    file.endsWith("_test.go") ||
    normalized.includes("${{") ||
    normalized.includes("${") ||
    normalized.includes("...") ||
    normalized.includes("[redacted]") ||
    normalized.includes("example") ||
    normalized.includes("fixture") ||
    normalized.includes("fake") ||
    normalized.includes("dummy") ||
    normalized.includes("test") ||
    normalized.includes("secret-value") ||
    normalized.includes("plain-secret") ||
    normalized.includes("header-secret") ||
    normalized.includes("stdout-secret") ||
    normalized.includes("stderr-secret") ||
    normalized.includes("flag-secret")
  );
}

function scanText(file, text) {
  const findings = [];
  const lines = text.split(/\r?\n/);

  for (const rule of HIGH_CONFIDENCE_RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      const secret = match[0];
      const line = lineNumber(text, match.index || 0);
      const finding = {
        file,
        line,
        rule: rule.id,
        snippet: redactLine(lines[line - 1] || "", secret),
      };
      if (!isAllowlisted(finding)) findings.push(finding);
    }
  }

  for (const match of text.matchAll(GENERIC_ASSIGNMENT_RULE.pattern)) {
    const secret = match[2];
    if (isBenignGenericValue(secret, file)) continue;
    const line = lineNumber(text, match.index || 0);
    findings.push({
      file,
      line,
      rule: GENERIC_ASSIGNMENT_RULE.id,
      snippet: redactLine(lines[line - 1] || "", secret),
    });
  }

  return findings;
}

const findings = [];
const files = trackedFiles();
for (const file of files) {
  const text = await readTextFile(file);
  if (text === null) continue;
  findings.push(...scanText(file, text));
}

if (findings.length > 0) {
  console.error("Potential secrets found in versionable files:");
  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line} [${finding.rule}] ${finding.snippet}`);
  }
  process.exit(1);
}

console.log(`Secret scan OK (${files.length} versionable paths checked)`);

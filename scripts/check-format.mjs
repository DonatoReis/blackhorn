import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const INCLUDE = new Set([".ts", ".tsx", ".js", ".mjs", ".css", ".json", ".md", ".yml", ".yaml"]);
const SKIP = new Set([
  "node_modules",
  "dist",
  "target",
  ".git",
  "src-tauri/target",
  "src-tauri/gen",
  "tools",
  "orbit-core",
]);
const failures = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    const rel = relative(ROOT, path);
    if (entry.isDirectory()) {
      if ([...SKIP].some(skip => rel === skip || rel.startsWith(`${skip}/`))) continue;
      await walk(path);
      continue;
    }
    const ext = entry.name.slice(entry.name.lastIndexOf("."));
    if (!INCLUDE.has(ext)) continue;
    const text = await readFile(path, "utf8");
    const lines = text.split(/\n/);
    lines.forEach((line, index) => {
      if (/[ \t]$/.test(line)) failures.push(`${rel}:${index + 1} trailing whitespace`);
      if (/\t/.test(line) && !rel.endsWith(".md")) failures.push(`${rel}:${index + 1} tab character`);
    });
    if (!text.endsWith("\n")) failures.push(`${rel}: missing final newline`);
  }
}

await walk(ROOT);

if (failures.length) {
  console.error(failures.slice(0, 80).join("\n"));
  if (failures.length > 80) console.error(`... ${failures.length - 80} more`);
  process.exit(1);
}

console.log("Format check OK");

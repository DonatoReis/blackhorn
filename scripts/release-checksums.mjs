import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { assertAllowedReleaseArtifactName } from "./release-artifact-policy.mjs";

const outputName = "sha256.txt";
const inputDir = resolve(process.argv[2] || "release-artifacts");

async function fileEntries(dir) {
  const entries = await readdir(dir);
  const files = [];
  for (const entry of entries) {
    if (entry === outputName || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    const info = await stat(path);
    if (info.isFile()) {
      assertAllowedReleaseArtifactName(entry, "checksum artifact");
      files.push({ name: entry, path });
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

const files = await fileEntries(inputDir);
if (files.length === 0) {
  console.error(`No release files found in ${inputDir}`);
  process.exit(1);
}

const lines = [];
for (const file of files) {
  const bytes = await readFile(file.path);
  const digest = createHash("sha256").update(bytes).digest("hex");
  lines.push(`${digest}  ${file.name}`);
}

const outputPath = join(inputDir, outputName);
await writeFile(outputPath, `${lines.join("\n")}\n`);
console.log(outputPath);

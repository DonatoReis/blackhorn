import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const signaturePath = new URL("../src-tauri/target/release/bundle/macos/BLACKHORN.app.tar.gz.sig", import.meta.url);
const outputPath = new URL("../release-notes/latest.json", import.meta.url);
const artifactUrl = process.env.BLACKHORN_UPDATE_ARTIFACT_URL?.trim();
const allowInsecureUpdate = process.env.BLACKHORN_ALLOW_INSECURE_UPDATE === "1";

if (!artifactUrl) {
  console.error("BLACKHORN_UPDATE_ARTIFACT_URL is required.");
  process.exit(1);
}

let parsedArtifactUrl;
try {
  parsedArtifactUrl = new URL(artifactUrl);
} catch {
  console.error("BLACKHORN_UPDATE_ARTIFACT_URL must be a valid URL.");
  process.exit(1);
}

if (parsedArtifactUrl.protocol !== "https:" && !allowInsecureUpdate) {
  console.error("BLACKHORN_UPDATE_ARTIFACT_URL must use HTTPS. Set BLACKHORN_ALLOW_INSECURE_UPDATE=1 only for local upgrade tests.");
  process.exit(1);
}

const signature = (await readFile(signaturePath, "utf8")).trim();
const manifest = {
  version: pkg.version,
  notes: `BLACKHORN ${pkg.version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "darwin-aarch64": {
      url: parsedArtifactUrl.toString(),
      signature
    }
  }
};

await mkdir(dirname(outputPath.pathname), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(outputPath.pathname);

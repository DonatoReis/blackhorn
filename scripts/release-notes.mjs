import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const outputUrl = new URL(`../release-notes/BLACKHORN-${pkg.version}.md`, import.meta.url);
const manifestExampleUrl = new URL(`../release-notes/update-manifest.example.json`, import.meta.url);

function localDate(timeZone = "America/Sao_Paulo") {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const date = localDate();

const notes = `# BLACKHORN ${pkg.version}

Date: ${date}

## Highlights

- Desktop app build and core health verification.
- Scan workflow, findings, tools, reports, settings and visualization improvements.
- Data Matrix, Orbital Map, Asset Radar and Observability updates.

## Verification

- npm run build
- npm run core:test
- cargo check --manifest-path src-tauri/Cargo.toml
- TAURI_SIGNING_PRIVATE_KEY="..." BLACKHORN_UPDATE_ENDPOINT="https://updates.blackhorn.app/{{target}}/{{arch}}/{{current_version}}" npm run app:build:signed -- --bundles app
`;

await mkdir(dirname(outputUrl.pathname), { recursive: true });
await writeFile(outputUrl, notes);
await writeFile(manifestExampleUrl, JSON.stringify({
  version: pkg.version,
  notes: `BLACKHORN ${pkg.version}`,
  pub_date: `${date}T00:00:00Z`,
  platforms: {
    "darwin-aarch64": {
      url: "https://releases.example.com/blackhorn/BLACKHORN.app.tar.gz",
      signature: "BASE64_MINISIGN_SIGNATURE"
    }
  }
}, null, 2) + "\n");
console.log(outputUrl.pathname);

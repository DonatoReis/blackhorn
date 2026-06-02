import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const signaturePath = new URL("../src-tauri/target/release/bundle/macos/ORBIT.app.tar.gz.sig", import.meta.url);
const outputPath = new URL("../release-notes/latest.json", import.meta.url);

const signature = (await readFile(signaturePath, "utf8")).trim();
const manifest = {
  version: pkg.version,
  notes: `ORBIT ${pkg.version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "darwin-aarch64": {
      url: "http://127.0.0.1:52834/updates/download/ORBIT.app.tar.gz",
      signature
    }
  }
};

await mkdir(dirname(outputPath.pathname), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(outputPath.pathname);

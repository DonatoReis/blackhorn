const FIXED_RELEASE_ARTIFACTS = new Set([
  "BLACKHORN.app.tar.gz",
  "BLACKHORN.app.tar.gz.sig",
  "latest.json",
  "sha256.txt",
]);

const DMG_ARTIFACT_PATTERN = /^BLACKHORN_\d+\.\d+\.\d+(?:-[A-Za-z0-9._-]+)?_aarch64\.dmg$/;
const SAFE_ARTIFACT_PATTERN = /^[A-Za-z0-9._-]+$/;

export function isAllowedReleaseArtifactName(fileName) {
  if (!SAFE_ARTIFACT_PATTERN.test(fileName)) return false;
  if (FIXED_RELEASE_ARTIFACTS.has(fileName)) return true;
  return DMG_ARTIFACT_PATTERN.test(fileName);
}

export function assertAllowedReleaseArtifactName(fileName, label = "release artifact") {
  if (!isAllowedReleaseArtifactName(fileName)) {
    throw new Error(
      `${label} ${JSON.stringify(fileName)} is not an allowed BLACKHORN release artifact`
    );
  }
  return fileName;
}

export function releaseArtifactContentType(fileName) {
  assertAllowedReleaseArtifactName(fileName);

  if (fileName === "latest.json") return "application/json";
  if (fileName === "sha256.txt" || fileName.endsWith(".sig")) {
    return "text/plain; charset=utf-8";
  }
  if (fileName.endsWith(".dmg")) return "application/x-apple-diskimage";
  if (fileName.endsWith(".tar.gz")) return "application/gzip";

  throw new Error(`No content type configured for ${JSON.stringify(fileName)}`);
}

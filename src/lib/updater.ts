export async function checkForAppUpdate() {
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return "No update available";
  return `Update available: ${update.version}`;
}

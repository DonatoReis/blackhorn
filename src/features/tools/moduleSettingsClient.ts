import { invoke } from "@tauri-apps/api/core";

import {
  arrayFrom,
  normalizeModuleRuntimeSettingsMap,
  normalizeModuleSettingsSchema,
} from "../../lib/tauri-normalizers";
import type { ModuleRuntimeSettings, ModuleSettingsSchema } from "../../lib/tauri";

const MODULE_SETTINGS_SCHEMA_CACHE_MS = 5 * 60 * 1000;

let moduleSettingsSchemaCache: { expiresAt: number; value: ModuleSettingsSchema[] } | null = null;
let moduleSettingsSchemaInflight: Promise<ModuleSettingsSchema[]> | null = null;

export function getModuleSettingsSchema() {
  const now = Date.now();
  if (moduleSettingsSchemaCache && moduleSettingsSchemaCache.expiresAt > now) {
    return Promise.resolve(moduleSettingsSchemaCache.value);
  }
  if (moduleSettingsSchemaInflight) return moduleSettingsSchemaInflight;

  moduleSettingsSchemaInflight = invoke<unknown>("get_module_settings_schema")
    .then((items) => arrayFrom(items).map(normalizeModuleSettingsSchema).filter((schema) => schema.module_id))
    .then((value) => {
      moduleSettingsSchemaCache = {
        value,
        expiresAt: Date.now() + MODULE_SETTINGS_SCHEMA_CACHE_MS,
      };
      return value;
    })
    .finally(() => {
      moduleSettingsSchemaInflight = null;
    });
  return moduleSettingsSchemaInflight;
}

export function getModuleSettings() {
  return invoke<unknown>("get_module_settings").then(normalizeModuleRuntimeSettingsMap);
}

export function setModuleSettings(
  moduleId: string,
  settings: ModuleRuntimeSettings,
  clearSecrets: string[] = []
) {
  return invoke<void>("set_module_settings", {
    moduleId,
    options: settings.options,
    secrets: settings.secrets,
    clearSecrets,
  });
}

export function getModuleTimeouts() {
  return invoke<Record<string, number>>("get_module_timeouts");
}

export function setModuleTimeout(moduleId: string, timeoutSec: number) {
  return invoke<void>("set_module_timeout", { moduleId, timeoutSec });
}

export function setModuleTimeouts(timeouts: Record<string, number>) {
  return invoke<void>("set_module_timeouts", { timeouts });
}

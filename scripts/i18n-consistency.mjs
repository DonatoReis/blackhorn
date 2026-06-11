import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LOCALES_DIR = join(ROOT, "src/i18n/locales");
const REFERENCE_LOCALE = "en";

function flattenKeys(value, prefix = "") {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, child]) => {
      const next = prefix ? `${prefix}.${key}` : key;
      return flattenKeys(child, next);
    });
  }
  return [prefix];
}

function flattenValues(value, prefix = "", output = new Map()) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      const next = prefix ? `${prefix}.${key}` : key;
      flattenValues(child, next, output);
    }
    return output;
  }
  output.set(prefix, value);
  return output;
}

function interpolationPlaceholders(value) {
  if (typeof value !== "string") {
    return new Set();
  }

  const placeholders = new Set();
  const interpolationPattern = /{{\s*([^},\s]+)[^}]*}}/g;
  for (const match of value.matchAll(interpolationPattern)) {
    placeholders.add(match[1]);
  }
  return placeholders;
}

async function readLocaleNamespace(locale, namespace) {
  const path = join(LOCALES_DIR, locale, `${namespace}.json`);
  const json = JSON.parse(await readFile(path, "utf8"));
  return {
    keys: new Set(flattenKeys(json).filter(Boolean)),
    values: flattenValues(json),
  };
}

function diffKeys(reference, candidate) {
  return {
    missing: [...reference].filter((key) => !candidate.has(key)).sort(),
    extra: [...candidate].filter((key) => !reference.has(key)).sort(),
  };
}

const locales = (await readdir(LOCALES_DIR, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

assert.ok(locales.includes(REFERENCE_LOCALE), "reference i18n locale must exist");

const namespaces = (await readdir(join(LOCALES_DIR, REFERENCE_LOCALE)))
  .filter((file) => file.endsWith(".json"))
  .map((file) => file.replace(/\.json$/, ""))
  .sort();

for (const locale of locales) {
  const localeFiles = (await readdir(join(LOCALES_DIR, locale)))
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.replace(/\.json$/, ""))
    .sort();
  assert.deepEqual(localeFiles, namespaces, `${locale} namespaces must match ${REFERENCE_LOCALE}`);
}

for (const namespace of namespaces) {
  const referenceKeys = await readLocaleNamespace(REFERENCE_LOCALE, namespace);
  for (const locale of locales.filter((item) => item !== REFERENCE_LOCALE)) {
    const localeKeys = await readLocaleNamespace(locale, namespace);
    const { missing, extra } = diffKeys(referenceKeys.keys, localeKeys.keys);
    assert.deepEqual(missing, [], `${locale}/${namespace}.json is missing i18n keys`);
    assert.deepEqual(extra, [], `${locale}/${namespace}.json has extra i18n keys`);

    for (const key of [...referenceKeys.keys].sort()) {
      const referencePlaceholders = interpolationPlaceholders(referenceKeys.values.get(key));
      const localePlaceholders = interpolationPlaceholders(localeKeys.values.get(key));
      const placeholderDiff = diffKeys(referencePlaceholders, localePlaceholders);
      assert.deepEqual(
        placeholderDiff.missing,
        [],
        `${locale}/${namespace}.json key "${key}" is missing interpolation placeholders`,
      );
      assert.deepEqual(
        placeholderDiff.extra,
        [],
        `${locale}/${namespace}.json key "${key}" has extra interpolation placeholders`,
      );
    }
  }
}

console.log(`i18n consistency OK (${locales.length} locales, ${namespaces.length} namespaces)`);

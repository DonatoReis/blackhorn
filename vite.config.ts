import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);
const packageJson = require("./package.json") as { version: string };

const noDeprecation = process.noDeprecation;
process.noDeprecation = true;
const { default: tailwindcss } = await import("@tailwindcss/vite");
if (noDeprecation === undefined) {
  delete process.noDeprecation;
} else {
  process.noDeprecation = noDeprecation;
}

const reactCompiler = await babel({ presets: [reactCompilerPreset()] });

export default defineConfig({
  plugins: [
    ...react(),
    reactCompiler,
    ...tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/orbit-core/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari15",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: false,
    cssCodeSplit: true,
  },
});

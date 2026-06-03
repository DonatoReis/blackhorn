import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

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

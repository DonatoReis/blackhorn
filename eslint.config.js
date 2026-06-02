import tseslint from "typescript-eslint";

export default tseslint.config({
  ignores: [
    "dist/**",
    "node_modules/**",
    "src-tauri/**",
    "orbit-core/**",
    "tools/**",
  ],
}, {
  files: ["src/**/*.{ts,tsx}", "vite.config.ts"],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      projectService: true,
      tsconfigRootDir: import.meta.dirname,
    },
  },
  plugins: {
    "@typescript-eslint": tseslint.plugin,
  },
  rules: {
    "@typescript-eslint/no-floating-promises": "error",
  },
});

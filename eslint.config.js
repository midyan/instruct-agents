import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "test/fixtures/**",
      "**/claude-launcher.mjs",
      "**/jev-acp-shim.mjs",
      "**/map-decision.mjs",
      "**/shim-security.mjs",
      "test/runner/file-store-lease-child.ts",
      "scripts/ci/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
);

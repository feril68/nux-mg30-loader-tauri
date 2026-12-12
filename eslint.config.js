import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      ".svelte-kit/",
      "build/",
      "dist/",
      "coverage/",
      "test-results/",
      "playwright-report/",
      "src-tauri/target/",
      "src-tauri/gen/",
      ".shots/",
      ".dsh-acl-recovery/",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs.recommended,

  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },

  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: [".svelte"],
      },
      globals: { ...globals.browser },
    },
  },

  // Build scripts and config files run in Node.
  {
    files: ["*.config.{js,ts}", "scripts/**/*.{js,mjs,ts}", "e2e/**/*.ts"],
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  prettier,
);

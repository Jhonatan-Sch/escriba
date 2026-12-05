import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  { ignores: ["dist", "src-tauri", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // El núcleo debe ser independiente de plataforma y de UI.
    files: ["src/core/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tauri-apps/*"],
              message: "src/core no puede depender de Tauri; usa la interfaz Platform.",
            },
            {
              group: ["react", "react/*", "react-dom", "react-dom/*"],
              message: "src/core no puede depender de React.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);

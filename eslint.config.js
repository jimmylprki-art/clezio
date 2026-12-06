import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

export default [
  { ignores: ["dist", "graphify-out", ".opencode", "node_modules", "android", "ios", "functions", "public"] },
  js.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  reactRefresh.configs.vite,
  {
    files: ["**/*.{js,jsx}"],
    // `jsx-uses-vars` é o que faz o no-unused-vars enxergar <Componente />.
    plugins: { react },
    languageOptions: {
      ecmaVersion: "latest",
      globals: { ...globals.browser, ...globals.node, __APP_BUILD__: "readonly" },
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: "module",
      },
    },
    rules: {
      "react/jsx-uses-vars": "error",
      "react/jsx-uses-react": "off",
      "no-unused-vars": ["error", { varsIgnorePattern: "^[A-Z_]", argsIgnorePattern: "^_" }],
    },
  },
];

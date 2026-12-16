import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules", "src/wasm/pkg", "build.mjs"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);

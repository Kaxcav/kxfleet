import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

/** ESLint compartilhado kxfleet — TS strict + regras do React Compiler (Parte 8.5). */
export default tseslint.config(
  ...tseslint.configs.strict,
  ...reactHooks.configs["recommended-latest"],
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  { ignores: ["**/dist/**", "**/gen/**", "**/.expo/**", "**/node_modules/**"] },
);

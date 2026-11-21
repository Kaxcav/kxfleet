import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

/** ESLint compartilhado kxfleet — TS strict + regras do React Compiler (Parte 8.5). */
export default tseslint.config(
  ...tseslint.configs.strict,
  ...reactHooks.configs["recommended-latest"],
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // Convenção: prefixo _ marca argumento/variável intencionalmente não usado.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  { ignores: ["**/dist/**", "**/dist-nuvem/**", "**/gen/**", "**/.expo/**", "**/node_modules/**"] },
);

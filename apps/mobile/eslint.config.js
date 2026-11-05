import base from "config/eslint";

export default [
  ...base,
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b/]",
          message: "Use somente as cores de packages/ui/src/tokens.ts.",
        },
        {
          selector: "Literal[value=/^(?:transparent|white|black|red|green|blue|slate|gray|grey)$/i]",
          message: "Use somente as cores de packages/ui/src/tokens.ts.",
        },
      ],
    },
  },
];

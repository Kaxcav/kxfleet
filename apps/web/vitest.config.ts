import { defineConfig } from "vitest/config";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("../../packages/ui/src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});

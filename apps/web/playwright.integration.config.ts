import { defineConfig, devices } from "@playwright/test";

const webOrigin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:5174";
const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";

export default defineConfig({
  testDir: "./integration",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: webOrigin,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
  projects: [
    { name: "integration-setup", testMatch: /auth\.setup\.ts/ },
    { name: "integration-chromium", dependencies: ["integration-setup"], use: { storageState: "playwright/.auth/integration.json" } },
  ],
  webServer: {
    command: "pnpm dev --host 127.0.0.1 --port 5174",
    url: `${webOrigin}/login`,
    reuseExistingServer: !process.env.CI,
    env: { VITE_API_URL: apiOrigin },
  },
});

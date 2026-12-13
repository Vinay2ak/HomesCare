import { defineConfig } from "@playwright/test";

/**
 * The whole website against the whole backend, both on this computer. Start the backend and its
 * demo data first (see README.md). E2E_CHANNEL=chrome uses the Chrome you already have.
 */
export default defineConfig({
  testDir: "e2e",
  // Reviewers share one queue and one second login step.
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    channel: process.env.E2E_CHANNEL,
    locale: "en-IN",
    actionTimeout: 30_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run start",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    env: { STORAGE_ORIGIN: "http://localhost:9000" },
  },
});

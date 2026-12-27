import { defineConfig } from "@playwright/test";

const env = {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://resume:resume@localhost:5432/resume_test",
  AI_MODE: "sample", INVITE_CODE: "e2e-code", BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e", BETTER_AUTH_URL: "http://localhost:3100",
  E2E: "1", RUNS_PER_DAY: "3", READS_PER_DAY: "30",
};
/* Runs against the production build: npm run build first. */
export default defineConfig({
  testDir: "e2e", timeout: 120_000, workers: 1, reporter: "line",
  use: { baseURL: "http://localhost:3100", viewport: { width: 1280, height: 800 } },
  webServer: [
    { command: "npx next start -p 3100", url: "http://localhost:3100/sign-in", env, timeout: 60_000 },
    { command: "npx tsx src/worker.ts", wait: { stdout: /Worker ready/ }, env, timeout: 60_000 },
  ],
});

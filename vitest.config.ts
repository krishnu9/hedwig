import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["test/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://resume:resume@localhost:5432/resume_test",
      AI_MODE: "sample", BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret", INVITE_CODE: "test",
    },
  },
});

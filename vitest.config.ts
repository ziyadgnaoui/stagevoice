import { defineConfig } from "vitest/config";

// Tests unitaires uniquement (les tests de bout en bout Playwright sont dans e2e/).
export default defineConfig({
  test: { include: ["tests/**/*.test.ts"] },
});

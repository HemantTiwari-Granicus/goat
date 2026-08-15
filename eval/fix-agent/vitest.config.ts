import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // phase5-fallback.mjs runs ten Playwright tickets; the entrypoint subprocess test is real.
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});

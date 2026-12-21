import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/webhook-signature.ts'],
      reporter: ['text', 'json-summary'],
      // Enforced floor (actual 100/94/100/100 on 2026-12-20).
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 80 },
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/webhook-signature.ts'],
      reporter: ['text', 'json-summary'],
      // Enforced floor (actual 100/94/100/100 on 2026-12-20).
      thresholds: { lines: 98, statements: 98, functions: 98, branches: 92 },
    },
  },
});

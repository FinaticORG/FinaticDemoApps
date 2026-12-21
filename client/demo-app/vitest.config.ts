import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests do not load the dev-server plugin.
export default defineConfig({
  test: {
    include: ['*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/**/*.d.ts'],
      reporter: ['text', 'json-summary'],
      // Enforced floor (actual 44/36/53/45 on 2026-12-20; App.tsx is untested). Raise as tests are added.
      thresholds: { statements: 42, branches: 34, functions: 51, lines: 43 },
    },
  },
})

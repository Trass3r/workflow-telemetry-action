// vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    typecheck: {
      tsconfig: './tsconfig.test.json' // Specify your test tsconfig here
    }
  }
})

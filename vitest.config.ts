import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    globals: true,
    environment: 'happy-dom',
    globalSetup: ['tests/global-setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'electron/services/**',
        'electron/utils/**',
        'electron/core/**',
        'electron/ipc/**',
        'src/hooks/**',
        'src/lib/**',
        'src/components/**',
        'src/views/**',
        'src/App.tsx',
        'shared/**'
      ]
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
})

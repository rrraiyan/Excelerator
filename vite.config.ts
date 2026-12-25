import { defineConfig } from 'vitest/config'

export default defineConfig({
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['formualizer'] }, // pre-bundling splits it from its .wasm
  server: { watch: { ignored: ['**/test-files/**'] } },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
})

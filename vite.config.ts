import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

/** What the page may load and where it may connect: only to where it came from. In the page itself, for a host that sends no such rules. */
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'"

/** The licences of all that runs in the page. Vite's own list leaves out what only the worker uses. */
function licenses() {
  type Package = { version: string; license: string; dev?: true; optional?: true }
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, Package> }
  const texts = Object.entries(packages).flatMap(([folder, { version, license, dev, optional }]) => {
    if (!folder || dev || optional) return []
    const name = folder.replace(/.*node_modules\//, '')
    const inside = readdirSync(folder).filter((file) => /^licen[cs]e/i.test(file)).map((file) => `${folder}/${file}`)
    const files = inside.length ? inside : [`licenses/${name}.txt`]
    if (!existsSync(files[0]!)) throw new Error(`${name} has no licence text. Put it in licenses/${name}.txt`)
    return [`${name} ${version} (${license})\n\n${files.map((file) => readFileSync(file, 'utf8').trim()).join('\n\n')}`]
  })
  return `Excelerator uses these packages.\n\n${texts.join(`\n\n${'='.repeat(72)}\n\n`)}\n`
}

export default defineConfig({
  // The built page works in any folder of a site.
  base: './',
  plugins: [
    {
      name: 'policy',
      // The development server puts scripts and styles into the page, which this would stop.
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: licenses() })
      },
    },
  ],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['formualizer'] }, // pre-bundling splits it from its .wasm
  server: { watch: { ignored: ['**/test-files/**'] } },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
})

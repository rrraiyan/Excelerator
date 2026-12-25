// Serves dist/ for the browser tests with the production content security policy on every response.
// A second port allows connections anywhere: a blocked request from a worker is invisible to the tests,
// so only there can they see whether the app tries to make one.
// A third serves it as GitHub Pages does: in a folder, and without a policy of its own.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'"
const open = (text) => text.replace(/connect-src ('|&#39;)self\1/, 'connect-src *')
const OPEN = open(CSP)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }
const dist = fileURLToPath(new URL('../dist', import.meta.url))
// Test-only worker script: never part of the build.
const probe = fileURLToPath(new URL('./e2e/probe-worker.js', import.meta.url))

const FOLDER = '/Excelerator/'
const serve = (policy, port, folder = '/') => createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost') // resolves any ".." inside the root
  const rules = policy && { 'Content-Security-Policy': policy }
  if (!url.pathname.startsWith(folder)) return res.writeHead(404, rules).end()
  const pathname = url.pathname.slice(folder.length - 1)
  const file = pathname === '/__probe__.js' ? probe : join(dist, pathname === '/' ? 'index.html' : pathname)
  try {
    let body = await readFile(file)
    // The page says the policy too, and both hold.
    if (policy === OPEN && file.endsWith('.html')) body = open(String(body))
    res.writeHead(200, { ...rules, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, rules)
    res.end()
  }
}).listen(port, '127.0.0.1')

serve(CSP, 4173)
serve(OPEN, 4174)
serve(undefined, 4175, FOLDER)

// Serves dist/ for the browser tests with the production content security policy on every response.
// A second port allows connections anywhere: a blocked request from a worker is invisible to the tests,
// so only there can they see whether the app tries to make one.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'"
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm' }
const dist = fileURLToPath(new URL('../dist', import.meta.url))
// Test-only worker script: never part of the build.
const probe = fileURLToPath(new URL('./e2e/probe-worker.js', import.meta.url))

const serve = (policy, port) => createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost') // resolves any ".." inside the root
  const file = pathname === '/__probe__.js' ? probe : join(dist, pathname === '/' ? 'index.html' : pathname)
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Security-Policy': policy, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, { 'Content-Security-Policy': policy })
    res.end()
  }
}).listen(port, '127.0.0.1')

serve(CSP, 4173)
serve(CSP.replace("connect-src 'self'", 'connect-src *'), 4174)

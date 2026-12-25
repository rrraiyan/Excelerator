// Writes the café example and what the first page shows of it:
//   npx vite build --ssr tests/fixtures/example.write.ts --outDir node_modules/.example && node node_modules/.example/example.write.js
import { mkdirSync, writeFileSync } from 'node:fs'
import { cafeWorkbook } from './cafe'
import { ask, exampleOf, written } from './example'

const file = cafeWorkbook()
mkdirSync('public', { recursive: true })
writeFileSync('public/cafe.xlsx', file)
writeFileSync('src/ui/example.json', written(await exampleOf(await ask(file))))

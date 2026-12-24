/** Standalone server for self-hosting: serves the built UI and the API from one process. */
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { loadEnvFiles } from '../env.js'
import { handleNodeRequest } from './nodeAdapter.js'

loadEnvFiles()

const DIST = resolve('dist')
const PORT = Number(process.env.PORT ?? 3000)
// Loopback by default: there is no login, so exposing it to a network should be a decision.
const HOST = process.env.HOST ?? '127.0.0.1'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (pathname.startsWith('/api/')) return await handleNodeRequest(req, res)

    const path = join(DIST, normalize(pathname === '/' ? '/index.html' : decodeURIComponent(pathname)))
    if (!path.startsWith(DIST + sep)) return void res.writeHead(404).end()
    const file = await readFile(path).catch(() => null)
    if (!file) return void res.writeHead(404).end('Not found')
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(file)
  } catch (error) {
    console.error('[server]', error)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
}).listen(PORT, HOST, () => console.log(`Private RAG is running at http://${HOST}:${PORT}`))

import { createServer as createHttpServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createServer } from './server'
import type { CommandName } from '../src/mcp/contract'

export async function startHost(profile: string, dispatch: (name: CommandName, args: Record<string, unknown>) => Promise<unknown>) {
  await mkdir(profile, { recursive: true })
  const tokenPath = path.join(profile, 'mcp-token')
  let token: string
  try { token = (await readFile(tokenPath, 'utf8')).trim(); if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid MCP token') }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    token = randomBytes(32).toString('hex')
    await writeFile(tokenPath, token, { mode: 0o600, flag: 'wx' })
  }
  let endpoint = ''
  const http = createHttpServer(async (req, res) => {
    // No browser origins, external hosts, remote interfaces or unauthenticated callers.
    if (req.headers.host !== new URL(endpoint).host || req.headers.origin) { res.writeHead(403).end(); return }
    const actual = Buffer.from(req.headers.authorization || '')
    const expected = Buffer.from(`Bearer ${token}`)
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) { res.writeHead(401).end(); return }
    if (req.url !== '/mcp') { res.writeHead(404).end(); return }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return }
    const server = createServer(dispatch)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 64 * 1024 })
    res.on('close', () => { void transport.close(); void server.close() })
    try { await server.connect(transport); await transport.handleRequest(req, res) }
    catch { if (!res.headersSent) res.writeHead(500).end('MCP request failed'); else res.end() }
  })
  http.requestTimeout = 15000
  http.headersTimeout = 10000
  await new Promise<void>((resolve, reject) => { http.once('error', reject); http.listen(0, '127.0.0.1', resolve) })
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Unable to start local MCP server')
  endpoint = `http://127.0.0.1:${address.port}/mcp`
  const connectionFile = path.join(profile, 'mcp-connection.json')
  await writeFile(connectionFile, JSON.stringify({ url: endpoint, token }, null, 2), { mode: 0o600 })
  return { endpoint, connectionFile, close: () => { http.closeAllConnections(); http.close() } }
}

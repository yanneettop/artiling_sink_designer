import { readFile } from 'node:fs/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './server'

export async function startStdio(connectionFile: string, onClose: () => void = () => {}) {
  const server = createServer(async (name, args) => {
    const client = new Client({ name: 'artiling-sink-designer-stdio', version: '1.1.0' })
    try {
      const { url, token } = JSON.parse(await readFile(connectionFile, 'utf8'))
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/mcp' || typeof token !== 'string') throw new Error('Invalid local connection configuration')
      await client.connect(new StreamableHTTPClientTransport(parsed, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
      const result = await client.callTool({ name, arguments: args })
      if (result.isError) throw new Error((result.content as { text?: string }[]).map(item => item.text ?? '').join('\n'))
      return (result.structuredContent as { result: unknown }).result
    } catch (error) {
      if (/REVISION_CONFLICT|UNSAVED_CHANGES|NOT_FOUND|STORAGE_ERROR/.test(String(error))) throw error
      throw new Error('CONNECTION_ERROR: Open Artiling Sink Designer and check MCP > Connection details. ' + (error instanceof Error ? error.message : 'Local connection failed'))
    } finally { await client.close() }
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)
  server.server.onclose = onClose
  process.stdin.once('end', () => { void server.close().finally(onClose) })
  return server
}

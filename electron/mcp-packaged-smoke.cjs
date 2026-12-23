const { _electron: electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const { writeFile } = require('node:fs/promises')
const path = require('node:path')

async function main() {
  const executable = path.resolve('release/win-unpacked/Artiling Sink Designer.exe')
  const app = await electron.launch({ executablePath: executable })
  let client
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => document.querySelector('#root')?.textContent.length > 100)
    const profile = await app.evaluate(({ app }) => app.getPath('userData'))
    const config = { command: executable,
      args: [path.resolve('release/win-unpacked/resources/mcp/stdio-cli.cjs'), path.join(profile, 'mcp-connection.json')],
      env: { ELECTRON_RUN_AS_NODE: '1' } }
    client = new Client({ name: 'sink-packaged-test', version: '1.0.0' })
    await client.connect(new StdioClientTransport({ ...config, stderr: 'pipe' }))
    expect((await client.listTools()).tools).toHaveLength(7)
    const result = await client.callTool({ name: 'sink_get_current', arguments: {} })
    expect(result.isError).not.toBe(true)
    expect(result.structuredContent.result.units.currency).toBe('GBP')
    await writeFile('release/mcp-clients.json', JSON.stringify({ mcpServers: { artiling_sink_designer: config } }, null, 2))
    await writeFile('release/mcp-codex.toml', `[mcp_servers.artiling_sink_designer]\ncommand = ${JSON.stringify(config.command)}\nargs = ${JSON.stringify(config.args)}\n\n[mcp_servers.artiling_sink_designer.env]\nELECTRON_RUN_AS_NODE = "1"\n`)
    console.log('Packaged MCP passed: bundled runtime, seven tools and live read. Client configurations generated without tokens.')
  } finally {
    if (client) await client.close()
    const timer = setTimeout(() => app.process().kill(), 5000)
    await app.close().catch(() => {})
    clearTimeout(timer)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

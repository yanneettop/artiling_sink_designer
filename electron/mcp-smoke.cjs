const { _electron: electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

async function main() {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'artiling-mcp-'))
  let app, http, stdio
  try {
    app = await electron.launch({ args: ['.', '--smoke-test'], env: { ...process.env, ARTILING_TEST_USER_DATA: profile } })
    const page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'Start a sink design.' })).toBeVisible()
    const { url, token } = JSON.parse(await readFile(path.join(profile, 'mcp-connection.json'), 'utf8'))
    expect((await fetch(url, { method: 'POST' })).status).toBe(401)
    expect((await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: 'https://example.com' } })).status).toBe(403)
    http = new Client({ name: 'sink-http-test', version: '1.0.0' })
    await http.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
    expect((await http.listTools()).tools).toHaveLength(7)
    expect((await http.readResource({ uri: 'sink://design-fields' })).contents[0].text).toContain('overallWidth')
    const call = async (client, name, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      if (result.isError) throw new Error(JSON.stringify(result.content))
      return result.structuredContent.result
    }
    let current = await call(http, 'sink_get_current')
    current = await call(http, 'sink_create', { expectedRevision: current.revision, patch: { overallWidth: 1000, clientName: 'MCP smoke client' } })
    await expect(page.getByRole('heading', { name: 'Start a sink design.' })).toHaveCount(0)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('artiling-sink-draft-v1')).overallWidth)).toBe(1000)
    const preview = await call(http, 'sink_evaluate', { patch: { overallWidth: 1200 } })
    expect(preview.design.overallWidth).toBe(1200)
    expect((await call(http, 'sink_get_current')).design.overallWidth).toBe(1000)
    expect((await http.callTool({ name: 'sink_update', arguments: { expectedRevision: 'stale', patch: { overallWidth: 700 } } })).isError).toBe(true)
    expect((await http.callTool({ name: 'sink_update', arguments: { expectedRevision: current.revision, patch: { id: 'replace' } } })).isError).toBe(true)
    // Both clients use the same local app, with no second renderer or shared-profile writes.
    stdio = new Client({ name: 'sink-stdio-test', version: '1.0.0' })
    const transport = new StdioClientTransport({ command: require('electron'), args: [path.resolve('mcp-dist/stdio-cli.cjs'), path.join(profile, 'mcp-connection.json')],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stderr: 'pipe' })
    transport.stderr?.on('data', data => process.stderr.write(data))
    await stdio.connect(transport)
    expect((await stdio.listTools()).tools).toHaveLength(7)
    current = await call(stdio, 'sink_get_current')
    expect(current.design.overallWidth).toBe(1000)
    current = await call(stdio, 'sink_update', { expectedRevision: current.revision, patch: { overallWidth: 1100, wallToWall: true, upstandEnabled: true, sideUpstandsEnabled: true, backUpstandHeight: 300 } })
    expect(current.design.wallToWall).toBe(true)
    expect(current.clientSummary).toContain('rear, left and right upstands')
    await call(stdio, 'sink_save', { expectedRevision: current.revision })
    await expect(page.getByRole('button', { name: 'Saved designs (1)' })).toBeVisible()
    expect((await call(http, 'sink_list_saved')).designs[0].overallWidth).toBe(1100)
    // A user edit invalidates the assistant's revision.
    current = await call(http, 'sink_get_current')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await http.callTool({ name: 'sink_update', arguments: { expectedRevision: current.revision, patch: { overallWidth: 700 } } })).isError).toBe(true)
    console.log('MCP smoke passed: HTTP + stdio, auth, browser-origin rejection, schema resource, live create/update/save, preview, stale revision, UI changes.')
  } finally {
    if (stdio) await stdio.close()
    if (http) await http.close()
    if (app) { const timer = setTimeout(() => app.process().kill(), 5000); await app.close().catch(() => {}); clearTimeout(timer) }
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

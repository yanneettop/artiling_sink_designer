const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const source = path.resolve(__dirname, '../release/mcp-clients.json')
const entry = JSON.parse(fs.readFileSync(source, 'utf8')).mcpServers.artiling_sink_designer
for (const file of [entry.command, ...entry.args]) {
  if (!fs.existsSync(file)) throw new Error(`Missing connector file: ${file}`)
}
const destination = path.join(os.homedir(), 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json')
fs.mkdirSync(path.dirname(destination), { recursive: true })
const existing = fs.existsSync(destination) ? fs.readFileSync(destination, 'utf8') : '{}'
const config = JSON.parse(existing.replace(/^\uFEFF/, ''))
const backup = `${destination}.sink-designer-${Date.now()}.bak`
if (fs.existsSync(destination)) fs.copyFileSync(destination, backup)
config.mcpServers = { ...config.mcpServers, artiling_sink_designer: entry }
fs.writeFileSync(destination, JSON.stringify(config, null, 2) + '\n')
console.log(`Claude Desktop configured. Existing MCP connections preserved. Backup: ${backup}`)

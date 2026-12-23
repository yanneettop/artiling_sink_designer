import { startStdio } from './stdio'
const connectionFile = process.argv[2]
if (!connectionFile) {
  console.error('Usage: Sink Designer MCP <mcp-connection.json>')
  process.exitCode = 1
} else {
  startStdio(connectionFile).catch(error => { console.error(error.message); process.exitCode = 1 })
}

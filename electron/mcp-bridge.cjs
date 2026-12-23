const { randomUUID } = require('node:crypto')

function installBridge(ipcMain, BrowserWindow, origin) {
  const pending = new Map()
  const ready = new Set()
  const trusted = event => event.senderFrame?.url === `${origin}/` && BrowserWindow.fromWebContents(event.sender)
  ipcMain.on('sink-mcp:ready', event => { if (trusted(event)) ready.add(event.sender.id) })
  ipcMain.on('sink-mcp:reply', (event, reply) => {
    if (!trusted(event) || !reply || typeof reply.id !== 'string') return
    const entry = pending.get(reply.id)
    if (!entry || entry.senderId !== event.sender.id) return
    pending.delete(reply.id); clearTimeout(entry.timer)
    if (typeof reply.error === 'string') entry.reject(new Error(reply.error))
    else entry.resolve(reply.value)
  })
  return (name, args) => new Promise((resolve, reject) => {
    const win = BrowserWindow.getAllWindows().find(win => ready.has(win.webContents.id) && win.webContents.getURL() === `${origin}/`)
    if (!win) return reject(new Error('APP_NOT_READY: Wait for Sink Designer to finish loading, then retry.'))
    const id = randomUUID()
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('APP_TIMEOUT: The app did not respond. Check its window before retrying.')) }, 10000)
    pending.set(id, { senderId: win.webContents.id, resolve, reject, timer })
    win.webContents.send('sink-mcp:request', { id, name, args })
  })
}
module.exports = { installBridge }

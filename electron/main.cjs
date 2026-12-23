const { app, BrowserWindow, Menu, dialog, net, protocol, session, ipcMain, clipboard } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// A client that drops ELECTRON_RUN_AS_NODE would start this GUI entry point.
// Exit before taking the desktop lock or notifying an already open window.
const isConnectorLaunch = argv => argv.slice(1).some(arg => path.win32.basename(arg).toLowerCase() === 'stdio-cli.cjs')
if (isConnectorLaunch(process.argv)) {
  app.exit(1)
  return
}

const smokeTest = !app.isPackaged && process.argv.includes('--smoke-test')
if (smokeTest && process.env.ARTILING_TEST_USER_DATA) app.setPath('userData', process.env.ARTILING_TEST_USER_DATA)


const ORIGIN = 'artiling://designer'
const root = path.join(__dirname, '..', 'dist')
protocol.registerSchemesAsPrivileged([{ scheme: 'artiling', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-src 'none'"

function createWindow() {
  const win = new BrowserWindow({
    title: 'Artiling Sink Designer', width: 1500, height: 980, minWidth: 1000, minHeight: 700,
    backgroundColor: '#fdfdfb', show: false,
    icon: path.join(__dirname, '..', 'public', 'icons', 'artiling-icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, preload: path.join(__dirname, 'preload.cjs') },
  })
  win.once('ready-to-show', () => { if (!smokeTest) win.show() })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => { if (url !== `${ORIGIN}/`) event.preventDefault() })
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  win.webContents.on('did-fail-load', (_event, code, description) => {
    if (code !== -3) dialog.showErrorBox('Unable to open Sink Designer', description)
  })
  win.loadURL(`${ORIGIN}/`)
  return win
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_event, argv) => {
    if (isConnectorLaunch(argv)) return
    const win = BrowserWindow.getAllWindows()[0]
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() }
  })
  app.whenReady().then(async () => {
    let mcp
    let mcpError
    try {
      const dispatch = require('./mcp-bridge.cjs').installBridge(ipcMain, BrowserWindow, ORIGIN)
      mcp = await require('../mcp-dist/host.cjs').startHost(app.getPath('userData'), dispatch)
      app.once('before-quit', () => mcp.close())
    } catch (error) { mcpError = error.message }
    protocol.handle('artiling', request => {
      const url = new URL(request.url)
      if (url.host !== 'designer') return new Response('Not found', { status: 404 })
      let filename
      try { filename = decodeURIComponent(url.pathname) } catch { return new Response('Bad request', { status: 400 }) }
      const target = path.resolve(root, `.${filename === '/' ? '/index.html' : filename}`)
      const relative = path.relative(root, target)
      if (relative.startsWith('..') || path.isAbsolute(relative)) return new Response('Forbidden', { status: 403 })
      return net.fetch(pathToFileURL(target).href)
    })
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
    }))
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
      callback(permission === 'clipboard-sanitized-write' && contents.getURL() === `${ORIGIN}/`)
    })
    session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
      return permission === 'clipboard-sanitized-write' && requestingOrigin === ORIGIN
    })
    session.defaultSession.on('will-download', (_event, item) => {
      if (!smokeTest) item.setSaveDialogOptions({ title: 'Export drawing', defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())) })
      item.once('done', (_downloadEvent, state) => {
        if (state === 'interrupted') dialog.showErrorBox('Export failed', 'The file could not be saved. Please try exporting again.')
      })
    })
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'File', submenu: [{ role: 'quit' }] },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
      { label: 'MCP', submenu: [{ label: 'Connection details', click: async () => {
        if (!mcp) return dialog.showMessageBox({ type: 'error', title: 'Sink Designer MCP', message: 'MCP could not start', detail: mcpError || 'Restart the application and try again.' })
        const cli = app.isPackaged ? path.join(process.resourcesPath, 'mcp', 'stdio-cli.cjs') : path.join(app.getAppPath(), 'mcp-dist', 'stdio-cli.cjs')
        const config = { mcpServers: { artiling_sink_designer: { command: process.execPath,
          args: [cli, mcp.connectionFile], env: { ELECTRON_RUN_AS_NODE: '1' } } } }
        const result = await dialog.showMessageBox({ type: 'info', title: 'Sink Designer MCP', message: 'MCP is ready for Codex and Claude Desktop',
          detail: `Keep Sink Designer open while using its tools.\nLocal endpoint: ${mcp.endpoint}\n\nThe connection is authenticated and available only on this computer.\nCopy the stdio configuration for your assistant.`, buttons: ['Copy configuration', 'Close'], defaultId: 1 })
        if (result.response === 0) clipboard.writeText(JSON.stringify(config, null, 2))
      } }] },
      { label: 'Help', submenu: [{ label: 'About Sink Designer', click: () => dialog.showMessageBox({ type: 'info', title: 'Artiling Sink Designer', message: `Artiling Sink Designer ${app.getVersion()}`, detail: 'Bespoke porcelain sink design and pricing.\nDesigns are saved locally on this computer.' }) }] },
    ]))
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  }).catch(error => { dialog.showErrorBox('Sink Designer', error.message); app.quit() })
}
app.on('window-all-closed', () => app.quit())

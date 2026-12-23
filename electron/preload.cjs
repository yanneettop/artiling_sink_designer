const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('sinkMcp', {
  onRequest: handler => {
    const listener = (_event, request) => handler(request)
    ipcRenderer.on('sink-mcp:request', listener)
    ipcRenderer.send('sink-mcp:ready')
    return () => ipcRenderer.removeListener('sink-mcp:request', listener)
  },
  respond: reply => ipcRenderer.send('sink-mcp:reply', reply),
})

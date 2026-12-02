const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Ponte mínima e explícita entre o renderer e o processo principal.
// Nada de Node no renderer: só estas duas funções.
contextBridge.exposeInMainWorld('ssp', {
  metrics: () => ipcRenderer.invoke('metrics'),
  profile: () => ipcRenderer.invoke('profile'),
  listSources: (types) => ipcRenderer.invoke('list-sources', types),
  setSource: (id) => ipcRenderer.invoke('set-source', id),
  getRoom: () => ipcRenderer.invoke('get-room'),
  setRoom: (code) => ipcRenderer.invoke('set-room', code),
  copyText: (t) => ipcRenderer.invoke('copy-text', t),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  applyUpdate: (assetUrl) => ipcRenderer.invoke('apply-update', assetUrl),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, d) => cb(d)),
  closeApp: () => ipcRenderer.send('close-app'),

  // ---- arquivos: o renderer nunca toca em fs ----
  files: {
    pick: (kind) => ipcRenderer.invoke('files-pick', kind),
    list: (caminhos) => ipcRenderer.invoke('files-list', caminhos),
    chunk: (p, offset, len) => ipcRenderer.invoke('file-chunk', { path: p, offset, len }),
    chunkClose: (p) => ipcRenderer.invoke('file-chunk-close', p),
    open: (id, rel) => ipcRenderer.invoke('file-open', { id, rel }),
    write: (id, data) => ipcRenderer.invoke('file-write', { id, data }),
    finish: (id) => ipcRenderer.invoke('file-finish', { id }),
    cancel: (id) => ipcRenderer.invoke('file-cancel', { id }),
    recvDir: () => ipcRenderer.invoke('recv-dir'),
    reveal: (alvo) => ipcRenderer.invoke('files-reveal', alvo),
    saveRecording: (nome, bytes, perguntar) => ipcRenderer.invoke(perguntar === false ? 'save-recording-quiet' : 'save-recording', { nome, bytes }),
    // caminho real de um File vindo de arrastar-e-soltar
    pathOf: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch (e) { return ''; } }
  }
});
// MHM Plan — safe bridge between the page and the desktop shell (no Node in the page)
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mhmDesktop', {
  http: (req) => ipcRenderer.invoke('mhm:http', req),
  chooseFolder: () => ipcRenderer.invoke('mhm:chooseFolder'),
  writeFile: (dir, name, text, b64) => ipcRenderer.invoke('mhm:writeFile', { dir, name, text, b64 }),
  readFile: (dir, name) => ipcRenderer.invoke('mhm:readFile', { dir, name }),
  listDir: (dir) => ipcRenderer.invoke('mhm:listDir', { dir }),
  openExternal: (url) => ipcRenderer.invoke('mhm:open', url),
});

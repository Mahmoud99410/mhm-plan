// MHM Plan — Windows / desktop shell (Electron)
const { app, BrowserWindow, shell, Menu, protocol, net, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const WWW = path.join(__dirname, 'www');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420, minHeight: 560,
    title: 'MHM Plan', backgroundColor: '#0f172a', autoHideMenuBar: true,
    icon: path.join(WWW, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  win.loadURL('app://local/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
      const file = path.normalize(path.join(WWW, rel || 'index.html'));
      if (!file.startsWith(WWW)) return new Response('forbidden', { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    });
    // network for cloud sync (no CORS in the main process)
    ipcMain.handle('mhm:http', async (_e, r) => {
      try {
        if (!/^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|google\.com|anthropic\.com)\//i.test(r.url)) return { status: 0, error: 'blocked host' };
        const res = await net.fetch(r.url, { method: r.method || 'GET', headers: r.headers || {}, body: r.body == null ? undefined : r.body });
        return { status: res.status, text: await res.text() };
      } catch (err) { return { status: 0, error: String(err && err.message || err) }; }
    });
    ipcMain.handle('mhm:chooseFolder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
    const safe = (dir, name) => { const f = path.join(dir, path.basename(String(name))); return f; };
    ipcMain.handle('mhm:writeFile', async (_e, { dir, name, text, b64 }) => { try { fs.mkdirSync(dir, { recursive: true }); const f = safe(dir, name); if (b64) fs.writeFileSync(f, Buffer.from(b64, 'base64')); else fs.writeFileSync(f, text, 'utf8'); return { ok: true, path: f }; } catch (err) { return { ok: false, error: String(err.message || err) }; } });
    ipcMain.handle('mhm:readFile', async (_e, { dir, name }) => { try { return { ok: true, text: fs.readFileSync(safe(dir, name), 'utf8') }; } catch (err) { return { ok: false, error: String(err.message || err) }; } });
    ipcMain.handle('mhm:listDir', async (_e, { dir }) => { try { return { ok: true, files: fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(n => ({ name: n, mtime: fs.statSync(path.join(dir, n)).mtimeMs })) }; } catch (err) { return { ok: false, error: String(err.message || err) }; } });
    ipcMain.handle('mhm:open', async (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}

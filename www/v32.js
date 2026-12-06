// MHM Plan 3.2 — phone ↔ PC sync (Google Drive / shared folder), AI room pack, AI furnishing,
// furniture scan from a photo (+ AR measure), materials list per room
(function (root) {
  'use strict';
  const A = () => root.AppCtx;
  const t = k => root.t(k);
  const G = () => root.Geom;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (q, el) => (el || document).querySelector(q), $$ = (q, el) => [...(el || document).querySelectorAll(q)];
  const num = v => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : 0; };
  const fmt = (v, d) => G().fmtNum(v, d == null ? 2 : d);
  const cap = () => root.Capacitor && root.Capacitor.Plugins;
  const native = () => !!(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform());

  // =====================================================================
  // network without CORS: native HTTP on the phone, main process on the PC
  async function http(method, url, headers, body) {
    headers = headers || {};
    const CH = cap() && cap().CapacitorHttp;
    if (native() && CH) {
      const r = await CH.request({ url, method, headers, data: body == null ? undefined : body, responseType: 'text' });
      return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
    }
    if (root.mhmDesktop) { const r = await root.mhmDesktop.http({ url, method, headers, body }); if (r.error) throw new Error(r.error); return r; }
    const r = await fetch(url, { method, headers, body }); return { status: r.status, text: await r.text() };
  }
  const jparse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const form = o => Object.keys(o).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(o[k])).join('&');
  const openUrl = u => { if (root.mhmDesktop) root.mhmDesktop.openExternal(u); else { const B = cap() && cap().Browser; if (B) B.open({ url: u }); else window.open(u, '_blank'); } };

  // =====================================================================
  // ☁ SYNC
  const SY = () => { const L = A().LS, s = L.get('sync', null) || {}; return Object.assign({ mode: 'off', auto: true, hash: {}, fileIds: {} }, s); };
  const saveSY = s => A().LS.set('sync', s);
  // content fingerprint (ignores the "updated" time stamp, which changes on every open)
  function hashOf(p) { const o = Object.assign({}, p, { updated: 0 }); const s = JSON.stringify(o); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }

  // ---- Google Drive (OAuth device flow; scope drive.file = only files this app created) ----
  const GD = {
    async token(s) {
      if (!s.refresh) throw new Error(t('syncNotConnected'));
      if (s.access && s.exp > Date.now() + 60000) return s.access;
      const r = await http('POST', 'https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ client_id: s.clientId, client_secret: s.clientSecret || '', refresh_token: s.refresh, grant_type: 'refresh_token' }));
      const j = jparse(r.text) || {}; if (!j.access_token) throw new Error('Google: ' + (j.error_description || j.error || r.status));
      s.access = j.access_token; s.exp = Date.now() + (j.expires_in || 3600) * 1000; saveSY(s); return s.access;
    },
    async api(s, method, url, body, ctype) {
      const tok = await this.token(s), h = { Authorization: 'Bearer ' + tok }; if (ctype) h['Content-Type'] = ctype;
      const r = await http(method, url, h, body); if (r.status >= 400) { const j = jparse(r.text); throw new Error('Drive ' + r.status + ': ' + ((j && j.error && j.error.message) || r.text.slice(0, 120))); }
      return r.text;
    },
    async folder(s) {
      if (s.folderId) return s.folderId;
      const q = encodeURIComponent("name='MHM Plan Sync' and mimeType='application/vnd.google-apps.folder' and trashed=false");
      const j = jparse(await this.api(s, 'GET', 'https://www.googleapis.com/drive/v3/files?q=' + q + '&fields=files(id)&spaces=drive'));
      if (j && j.files && j.files.length) s.folderId = j.files[0].id;
      else s.folderId = jparse(await this.api(s, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', JSON.stringify({ name: 'MHM Plan Sync', mimeType: 'application/vnd.google-apps.folder' }), 'application/json')).id;
      saveSY(s); return s.folderId;
    },
    async list(s) {
      const f = await this.folder(s), q = encodeURIComponent(`'${f}' in parents and trashed=false`);
      const j = jparse(await this.api(s, 'GET', 'https://www.googleapis.com/drive/v3/files?q=' + q + '&pageSize=1000&fields=files(id,name,appProperties)&spaces=drive')) || {};
      return (j.files || []).filter(x => /\.json$/.test(x.name)).map(x => ({ id: x.name.replace(/\.json$/, ''), ref: x.id, hash: (x.appProperties || {}).hash || '', updated: +((x.appProperties || {}).updated || 0) }));
    },
    async get(s, it) { return jparse(await this.api(s, 'GET', 'https://www.googleapis.com/drive/v3/files/' + it.ref + '?alt=media')); },
    async put(s, p, h, ref) {
      const f = await this.folder(s), B = 'mhm' + Date.now().toString(36);
      const meta = { name: p.id + '.json', appProperties: { hash: h, updated: String(p.updated || Date.now()), pname: String(p.name || '').slice(0, 60) } };
      if (!ref) meta.parents = [f];
      const body = `--${B}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${B}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(p)}\r\n--${B}--`;
      const url = ref ? 'https://www.googleapis.com/upload/drive/v3/files/' + ref + '?uploadType=multipart' : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
      await this.api(s, ref ? 'PATCH' : 'POST', url, body, 'multipart/related; boundary=' + B);
    },
  };
  // ---- a folder on the PC (inside Google Drive for desktop, pCloud Drive, OneDrive, Dropbox, a USB disk …) ----
  const FD = {
    async list(s) {
      const r = await root.mhmDesktop.listDir(s.folder); if (!r.ok) throw new Error(r.error);
      const out = [];
      for (const f of r.files) { if (!/^[\w-]+\.json$/.test(f.name)) continue; const x = await root.mhmDesktop.readFile(s.folder, f.name); const p = x.ok && jparse(x.text); if (p && p.id && p.rooms) out.push({ id: p.id, ref: f.name, hash: hashOf(p), updated: p.updated || 0, data: p }); }
      return out;
    },
    async get(s, it) { return it.data; },
    async put(s, p) { const r = await root.mhmDesktop.writeFile(s.folder, p.id + '.json', JSON.stringify(p)); if (!r.ok) throw new Error(r.error); },
  };
  const backend = s => s.mode === 'gdrive' ? GD : s.mode === 'folder' && root.mhmDesktop ? FD : null;

  let busy = false;
  async function syncAll(quiet) {
    const s = SY(), B = backend(s); if (!B || busy) return null;
    busy = true; setBadge('⟳');
    const C = A(), LS = C.LS, idx = C.index, rep = { up: 0, down: 0, conflict: 0 };
    try {
      if (C.P) LS.set('p.' + C.P.id, C.P); // flush the open project
      const remote = await B.list(s), seen = new Set();
      for (const R of remote) {
        seen.add(R.id);
        const L = LS.get('p.' + R.id, null), base = s.hash[R.id], lh = L ? hashOf(L) : null;
        const remoteChanged = R.hash !== base, localChanged = L && lh !== base;
        if (!L || (remoteChanged && !localChanged)) { // take theirs
          const p = await B.get(s, R); if (!p || !p.rooms) continue;
          storeLocal(p); s.hash[R.id] = hashOf(p); rep.down++;
        } else if (localChanged && !remoteChanged) { await B.put(s, L, lh, R.ref); s.hash[R.id] = lh; rep.up++; }
        else if (localChanged && remoteChanged) {
          if (lh === R.hash) { s.hash[R.id] = lh; continue; }
          const p = await B.get(s, R); if (!p || !p.rooms) continue;
          const copy = Object.assign(C.clone(L), { id: C.uid(), name: (L.name || '') + ' — ' + t('syncConflict') + ' ' + new Date().toLocaleString() });
          storeLocal(copy); storeLocal(p); s.hash[R.id] = hashOf(p);
          const ch = hashOf(copy); await B.put(s, copy, ch, null); s.hash[copy.id] = ch; rep.conflict++;
        }
      }
      for (const it of idx.slice()) {
        if (seen.has(it.id)) continue; const L = LS.get('p.' + it.id, null); if (!L) continue;
        const lh = hashOf(L); if (s.hash[it.id] === lh) continue; // was synced and deleted on the other side → leave the local copy alone
        await B.put(s, L, lh, null); s.hash[it.id] = lh; rep.up++;
      }
      s.last = Date.now(); s.lastErr = ''; saveSY(s);
      LS.set('index', idx);
      if (C.P && (rep.down || rep.conflict)) { const cur = LS.get('p.' + C.P.id, null); if (cur && hashOf(cur) !== hashOf(C.P)) { C.loadProject(C.P.id); } C.renderAll(); }
      if (!quiet || rep.down || rep.conflict) C.toast('☁ ' + t('syncDone') + ' · ↑' + rep.up + ' ↓' + rep.down + (rep.conflict ? ' · ⚠ ' + rep.conflict + ' ' + t('syncConflict') : ''), 3500);
      setBadge(''); return rep;
    } catch (e) {
      s.lastErr = String(e.message || e); saveSY(s); setBadge('!');
      if (!quiet) C.toast('☁ ' + t('syncFail') + ': ' + s.lastErr, 5000); return null;
    } finally { busy = false; }
  }
  function storeLocal(p) {
    const C = A(), LS = C.LS, idx = C.index; p = C.migrate(p); LS.set('p.' + p.id, p);
    const i = idx.findIndex(x => x.id === p.id), row = { id: p.id, name: p.name, updated: p.updated, status: p.status, client: p.client && p.client.name };
    if (i >= 0) idx[i] = Object.assign(idx[i], row); else idx.push(row);
  }
  // push the open project shortly after each change
  let pushT = 0;
  async function pushCurrent() {
    const s = SY(), B = backend(s), C = A(); if (!B || !s.auto || busy || !C.P) return;
    const p = C.P, h = hashOf(p); if (s.hash[p.id] === h) return;
    busy = true; setBadge('⟳');
    try { const remote = await B.list(s), R = remote.find(x => x.id === p.id);
      if (R && R.hash !== s.hash[p.id] && R.hash !== h) { busy = false; return syncAll(true); } // changed on the other device too → full sync
      await B.put(s, p, h, R && R.ref); s.hash[p.id] = h; s.last = Date.now(); s.lastErr = ''; saveSY(s); setBadge(''); }
    catch (e) { s.lastErr = String(e.message || e); saveSY(s); setBadge('!'); }
    finally { busy = false; }
  }
  root.addEventListener('mhm:saved', () => { clearTimeout(pushT); pushT = setTimeout(pushCurrent, 8000); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => syncAll(true), 800); });
  setTimeout(() => { try { const A2 = cap() && cap().App; if (A2 && A2.addListener) A2.addListener('resume', () => setTimeout(() => syncAll(true), 800)); } catch (e) { /* */ } syncAll(true); }, 5000);
  function setBadge(x) { const b = document.getElementById('syncBadge'); if (b) { b.textContent = x ? '☁' + x : '☁'; b.classList.toggle('bad', x === '!'); b.classList.toggle('spin', x === '⟳'); } }

  function syncSheet() {
    const C = A(), s = SY();
    const status = s.mode === 'off' ? t('syncOff') : (s.mode === 'gdrive' ? 'Google Drive' : '🗂 ' + esc(s.folder || '')) + (s.last ? ' · ' + t('syncLast') + ': ' + new Date(s.last).toLocaleString() : '') + (s.lastErr ? ` <span class="bad">· ${esc(s.lastErr)}</span>` : '');
    C.sheet('☁ ' + t('syncT'), `<p class="muted small">${t('syncIntro')}</p>
      <div class="box"><p><b>${t('syncStatus')}:</b> ${status}</p>
        ${s.mode !== 'off' ? `<div class="row"><button class="btn pri" id="syNow">⟳ ${t('syncNow')}</button><label class="sw"><input type="checkbox" id="syAuto" ${s.auto ? 'checked' : ''}><span>${t('syncAuto')}</span></label><span class="grow"></span><button class="btn danger" id="syOff">✕ ${t('syncDisconnect')}</button></div>` : ''}</div>
      <details class="box" ${s.mode === 'off' || s.mode === 'gdrive' ? 'open' : ''}><summary><b>🟢 Google Drive</b> — ${t('syncGdHint')}</summary>
        <ol class="small steps">${['syncG1', 'syncG2', 'syncG3', 'syncG4'].map(k => `<li>${t(k)}</li>`).join('')}</ol>
        <label class="fld"><span>Client ID</span><input id="syCid" value="${esc(s.clientId || '')}" placeholder="xxxx.apps.googleusercontent.com" autocomplete="off"></label>
        <label class="fld"><span>Client secret</span><input id="sySec" type="password" value="${esc(s.clientSecret || '')}" autocomplete="off"></label>
        <div class="row"><button class="btn pri" id="syG">🔗 ${t('syncConnect')}</button><button class="btn" id="syCon">☁ console.cloud.google.com</button></div><div id="syCode"></div></details>
      ${root.mhmDesktop ? `<details class="box" ${s.mode === 'folder' ? 'open' : ''}><summary><b>🗂 ${t('syncFolderT')}</b></summary><p class="muted small">${t('syncFolderHint')}</p>
        <div class="row"><button class="btn pri" id="syF">📂 ${t('chooseFolder')}</button></div></details>` : ''}
      <div class="box"><h4>📤 ${t('sendNow')}</h4><p class="muted small">${t('sendNowHint')}</p><div class="row"><button class="btn" id="sySend">📤 ${t('sendProject')}</button></div></div>`, (b, close) => {
      const now = $('#syNow', b); if (now) now.onclick = async () => { now.disabled = true; await syncAll(false); close(); syncSheet(); };
      const au = $('#syAuto', b); if (au) au.onchange = () => { const x = SY(); x.auto = au.checked; saveSY(x); };
      const off = $('#syOff', b); if (off) off.onclick = () => { if (!confirm(t('syncDisconnect') + '?')) return; saveSY({ mode: 'off', clientId: s.clientId, clientSecret: s.clientSecret }); close(); C.toast('✓'); };
      $('#syCon', b).onclick = () => openUrl('https://console.cloud.google.com/apis/credentials');
      $('#syG', b).onclick = async () => {
        const cid = $('#syCid', b).value.trim(), sec = $('#sySec', b).value.trim(); if (!/apps\.googleusercontent\.com$/.test(cid)) { C.toast(t('syncBadId')); return; }
        const box = $('#syCode', b); box.innerHTML = '<p class="muted">⏳</p>';
        try {
          const r = await http('POST', 'https://oauth2.googleapis.com/device/code', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ client_id: cid, scope: 'https://www.googleapis.com/auth/drive.file' }));
          const j = jparse(r.text) || {}; if (!j.device_code) throw new Error(j.error_description || j.error || ('HTTP ' + r.status));
          box.innerHTML = `<div class="codebox"><p>${t('syncEnterCode')}</p><b class="bigcode">${esc(j.user_code)}</b><p><button class="btn pri" id="syOpen">🌐 ${esc(j.verification_url)}</button> <button class="btn" id="syCopy">⧉</button></p><p class="muted small">⏳ ${t('syncWaiting')}</p></div>`;
          $('#syOpen', b).onclick = () => openUrl(j.verification_url);
          $('#syCopy', b).onclick = () => { try { navigator.clipboard.writeText(j.user_code); C.toast('✓'); } catch (e) { /* */ } };
          const end = Date.now() + (j.expires_in || 900) * 1000; let wait = (j.interval || 5) * 1000;
          while (Date.now() < end && document.body.contains(box)) {
            await new Promise(res => setTimeout(res, wait));
            const q = await http('POST', 'https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ client_id: cid, client_secret: sec, device_code: j.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }));
            const k = jparse(q.text) || {};
            if (k.access_token) {
              const x = { mode: 'gdrive', auto: true, clientId: cid, clientSecret: sec, access: k.access_token, refresh: k.refresh_token, exp: Date.now() + (k.expires_in || 3600) * 1000, hash: {}, fileIds: {} };
              saveSY(x); close(); C.toast('✓ Google Drive'); await syncAll(false); return;
            }
            if (k.error === 'slow_down') wait += 3000; else if (k.error && k.error !== 'authorization_pending') throw new Error(k.error_description || k.error);
          }
        } catch (e) { box.innerHTML = `<p class="bad">✕ ${esc(e.message || e)}</p>`; }
      };
      const f = $('#syF', b); if (f) f.onclick = async () => { const dir = await root.mhmDesktop.chooseFolder(); if (!dir) return; saveSY({ mode: 'folder', folder: dir, auto: true, hash: {}, clientId: s.clientId, clientSecret: s.clientSecret }); close(); await syncAll(false); };
      $('#sySend', b).onclick = () => { const p = C.P; C.manualSave(true); C.shareFile(new Blob([JSON.stringify(p)], { type: 'application/json' }), (p.name || 'project') + '.mhmplan.json', 'application/json').catch(e => C.toast(String(e.message || e))); };
    }, { wide: true });
  }

  // =====================================================================
  // 📁 where project files are saved — a folder the user picks (any folder on the phone, SD card, USB, Drive; any folder on the PC)
  const SP = () => Object.assign({ mode: 'none', auto: true, sub: 'MHM Plan' }, A().LS.get('savePath', {}) || {});
  const saveSP = v => A().LS.set('savePath', v);
  const spLabel = v => { v = v || SP(); return v.mode === 'tree' ? '📂 ' + (v.label || v.uri) : v.mode === 'folder' ? '🗂 ' + v.folder : v.mode === 'phone' ? '📱 ' + (v.dir === 'EXTERNAL_STORAGE' ? 'Download' : 'Documents') + '/' + v.sub : ''; };
  const safeName = n => String(n || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'project';
  async function writeToSavePath(name, data, mime, v) {
    v = v || SP(); const isB = data instanceof Blob;
    if (v.mode === 'tree') { const F = cap() && cap().Folder; if (!F) throw new Error('Folder plugin'); const arg = { uri: v.uri, name, mime: mime || 'application/json' }; if (isB) arg.base64 = await b64(data); else arg.text = data; await F.write(arg); return spLabel(v) + '/' + name; }
    if (v.mode === 'folder') { const r = isB ? await root.mhmDesktop.writeFile(v.folder, name, '', await b64(data)) : await root.mhmDesktop.writeFile(v.folder, name, data); if (!r.ok) throw new Error(r.error); return r.path; }
    if (v.mode === 'phone') { const FS = cap() && cap().Filesystem; await FS.writeFile(Object.assign({ path: v.sub + '/' + name, directory: v.dir || 'DOCUMENTS', recursive: true }, isB ? { data: await b64(data) } : { data, encoding: 'utf8' })); return spLabel(v) + '/' + name; }
    throw new Error(t('spNone'));
  }
  const b64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  async function saveProjectTo(p, quiet) {
    try { const where = await writeToSavePath(safeName(p.name) + '.mhmplan.json', JSON.stringify(p)); if (!quiet) A().toast('✓ ' + t('savedTo') + ': ' + where, 4000); const v = SP(); v.last = Date.now(); v.err = ''; saveSP(v); return true; }
    catch (e) { const v = SP(); v.err = String(e.message || e); saveSP(v); if (!quiet) A().toast('✕ ' + v.err, 5000); return false; }
  }
  let spT = 0;
  root.addEventListener('mhm:saved', () => { const v = SP(); if (v.mode === 'none' || !v.auto) return; clearTimeout(spT); spT = setTimeout(() => { const C = A(); if (C.P) saveProjectTo(C.P, true); }, 4000); });
  // ---- choose a file name and where it goes (share/save · my folder · pick a folder now) ----
  const EXT = { pdf: '.pdf', png: '.png', html: '.html', json: '.json', md: '.md', zip: '.zip' }, MIME = { pdf: 'application/pdf', png: 'image/png', html: 'text/html', json: 'application/json', md: 'text/markdown', zip: 'application/zip' };
  function destHtml(name) {
    const my = SP().mode !== 'none', canPick = (native() && cap() && cap().Folder) || !!root.mhmDesktop, last = A().LS.get('exportDest', 'share');
    const cur = last === 'my' && !my ? 'share' : last === 'pick' && !canPick ? 'share' : last;
    return `<div class="destbox"><label class="fld"><span>✏ ${t('fileName')}</span><input id="dxName" value="${esc(name)}"></label>
      <div class="fld"><span>📍 ${t('saveWhere')}</span><div class="seg wrapseg">
        <button data-dx="share" class="${cur === 'share' ? 'on' : ''}">📲 ${t(native() ? 'dxShare' : 'dxDownload')}</button>
        ${my ? `<button data-dx="my" class="${cur === 'my' ? 'on' : ''}">📁 ${t('spMyFolder')}</button>` : ''}
        ${canPick ? `<button data-dx="pick" class="${cur === 'pick' ? 'on' : ''}">📂 ${t('dxPick')}</button>` : ''}
      </div>${my ? `<small class="muted" id="dxMyL" ${cur === 'my' ? '' : 'hidden'}>${esc(spLabel())}</small>` : ''}</div></div>`;
  }
  function bindDest(b) {
    let dest = $('[data-dx].on', b) ? $('[data-dx].on', b).dataset.dx : 'share';
    $$('[data-dx]', b).forEach(x => x.onclick = () => { dest = x.dataset.dx; $$('[data-dx]', b).forEach(y => y.classList.toggle('on', y === x)); const l = $('#dxMyL', b); if (l) l.hidden = dest !== 'my'; A().LS.set('exportDest', dest); });
    return {
      name: () => safeName($('#dxName', b).value),
      async save(blob, fileName, mime) {
        const C = A();
        if (dest === 'share') return C.saveOrShare(blob, fileName, mime);
        let v = SP();
        if (dest === 'pick') {
          if (native()) { try { const r = await cap().Folder.pick(); v = { mode: 'tree', uri: r.uri, label: r.name || r.path }; } catch (e) { if (!/cancel/i.test(String(e.message || e))) C.toast(String(e.message || e)); return; } }
          else { const d = await root.mhmDesktop.chooseFolder(); if (!d) return; v = { mode: 'folder', folder: d }; }
        }
        try { const w = await writeToSavePath(fileName, blob, mime, v); C.toast('✓ ' + t('savedTo') + ': ' + w, 4500); }
        catch (e) { C.toast('✕ ' + (e.message || e) + ' → ' + t('dxShare'), 4000); C.saveOrShare(blob, fileName, mime); }
      },
    };
  }
  // export: pick the format, the file name and the place
  function exportDialog(o) {
    const C = A(); let fk = A().LS.get('exportFmt', o.formats[0]); if (!o.formats.includes(fk)) fk = o.formats[0]; const x = {};
    C.sheet('📤 ' + t('exportT'), `<div class="fld"><span>📄 ${t('fileType')}</span><div class="seg">${o.formats.map(k => `<button data-ef="${k}" class="${k === fk ? 'on' : ''}">${{ pdf: '📄 PDF', png: '🖼 ' + t('fmtImage'), html: '🌐 HTML' }[k] || k}</button>`).join('')}</div></div>
      <p class="muted small" id="efHint">${t('ef_' + fk)}</p>
      ${o.extra ? `<label class="sw" id="efX" ${fk === 'png' ? '' : 'hidden'}><input type="checkbox" id="efXc"><span>${o.extra.label}</span></label>` : ''}
      ${destHtml(o.name)}
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="efGo">💾 ${t('saveBtn')}</button></div>`, (b, close) => {
      const D = bindDest(b);
      $$('[data-ef]', b).forEach(y => y.onclick = () => { fk = y.dataset.ef; A().LS.set('exportFmt', fk); $$('[data-ef]', b).forEach(z => z.classList.toggle('on', z === y)); $('#efHint', b).textContent = t('ef_' + fk); const e = $('#efX', b); if (e) e.hidden = fk !== 'png'; });
      $('#efGo', b).onclick = async () => {
        const g = $('#efGo', b); g.disabled = true; g.textContent = '⏳';
        try { if (o.extra) x[o.extra.key] = $('#efXc', b).checked; const blob = await o.build(fk, x); const nm = D.name() + EXT[fk]; close(); await D.save(blob, nm, MIME[fk]); }
        catch (e) { C.toast('✕ ' + (e.message || e)); g.disabled = false; g.textContent = '💾 ' + t('saveBtn'); }
      };
    });
  }
  // ---- versions: every manual save, every project open and every 10 minutes of work keep a copy you can go back to ----
  const IDB = () => new Promise((res, rej) => { const q = indexedDB.open('mhm-versions', 1); q.onupgradeneeded = () => q.result.createObjectStore('v', { keyPath: 'k' }); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  async function vList(pid) { const db = await IDB(); return new Promise(res => { const out = [], tx = db.transaction('v').objectStore('v').openCursor(); tx.onsuccess = e => { const c = e.target.result; if (!c) { res(out.sort((a, b) => b.t - a.t)); return; } if (c.value.pid === pid) out.push(c.value); c.continue(); }; tx.onerror = () => res(out); }); }
  async function vPut(v) { const db = await IDB(); return new Promise(res => { const tx = db.transaction('v', 'readwrite'); tx.objectStore('v').put(v); tx.oncomplete = () => res(true); tx.onerror = () => res(false); }); }
  async function vDel(k) { const db = await IDB(); return new Promise(res => { const tx = db.transaction('v', 'readwrite'); tx.objectStore('v').delete(k); tx.oncomplete = () => res(true); tx.onerror = () => res(false); }); }
  let lastSnap = 0, lastHash = '';
  async function snapshot(kind) {
    try { const C = A(), P = C.P; if (!P) return; const data = JSON.stringify(P), h = hashOf(P); if (h === lastHash && kind !== 'manual' && kind !== 'before') return; lastHash = h; lastSnap = Date.now();
      await vPut({ k: P.id + ':' + Date.now(), pid: P.id, t: Date.now(), kind, name: P.name, rooms: P.rooms.length, data });
      const L = await vList(P.id), keep = { manual: 20, auto: 12, open: 6, before: 6 }, seen = {};
      for (const v of L) { seen[v.kind] = (seen[v.kind] || 0) + 1; if (seen[v.kind] > (keep[v.kind] || 10)) await vDel(v.k); }
    } catch (e) { /* storage not available */ }
  }
  root.addEventListener('mhm:saved', () => { if (Date.now() - lastSnap > 10 * 60000) snapshot('auto'); });
  setTimeout(() => snapshot('open'), 2500);
  async function versionsSheet() {
    const C = A(), P = C.P, L = await vList(P.id), last = C.LS.get('save.' + P.id, null);
    C.sheet('📜 ' + t('versionsT') + ' — ' + esc(P.name), `<p class="muted small">${t('versionsIntro')}</p>
      ${last ? `<button class="dest best" id="vLast"><span>↩</span><div><b>${t('backToSave')}</b><small>${t('backToSaveHint')}</small></div></button>` : ''}
      <table class="res"><tbody>${L.map((v, i) => `<tr><td>${{ manual: '💾', auto: '⏱', open: '📂', before: '🛟' }[v.kind] || '•'} <b>${new Date(v.t).toLocaleString()}</b><br><small class="muted">${t('vk_' + v.kind)} · ${v.rooms} ${t('rooms')} · ${Math.round(v.data.length / 1024)} KB</small></td><td><button class="tb pri" data-vr="${i}">↩ ${t('restoreW')}</button></td></tr>`).join('') || `<tr><td class="muted">—</td></tr>`}</tbody></table>`, (b, close) => {
      const restore = async data => { await snapshot('before'); const p = C.migrate(JSON.parse(typeof data === 'string' ? data : JSON.stringify(data))); p.id = P.id; C.LS.set('p.' + p.id, p); C.loadProject(p.id); C.LS.set('save.' + p.id, p); C.setClean(); C.renderAll(); close(); C.toast('↩ ' + t('restored'), 3000); };
      const lb = $('#vLast', b); if (lb) lb.onclick = () => { if (confirm(t('backToSave') + '?')) restore(last); };
      $$('[data-vr]', b).forEach(x => x.onclick = () => { if (confirm(t('restoreW') + ' — ' + new Date(L[+x.dataset.vr].t).toLocaleString() + '?')) restore(L[+x.dataset.vr].data); });
    }, { wide: true });
  }
  // ---- after a file comes in: show what the app read from it (boards, metal, hangers, tiles, thicknesses…) ----
  // fill what an outside file left out, so every calculation works — and tell the user what was completed
  function validateImport(rooms) {
    const fx = [], C = A();
    for (const r of rooms) {
      const nm = r.name || '';
      if (!r.height || r.height < 150) { r.height = r.height || 280; fx.push(nm + ': ' + t('height') + ' → ' + r.height); }
      const H = r.ceiling && r.ceiling.hung;
      if (H && H.on) { if (!(H.gap > 0)) { H.gap = 20; fx.push(nm + ': ' + t('hungGap') + ' → 20'); } if (!r.slabH) { r.slabH = r.height + H.gap; fx.push(nm + ': ' + t('slabH') + ' → ' + r.slabH); } }
      if (r.ceiling && r.ceiling.design !== 'none') { if (!(r.ceiling.width > 0)) { r.ceiling.width = 60; fx.push(nm + ': ' + t('width') + ' 60'); } if (!(r.ceiling.drop > 0)) { r.ceiling.drop = 20; fx.push(nm + ': ' + t('drop') + ' 20'); } }
      const st = r.lights && r.lights.strip; if (st && st.on && !(st.offset > 0)) { st.offset = 15; fx.push(nm + ': ' + t('coveT') + ' · offset 15'); }
      for (const o of r.openings || []) { if (o.bottom == null) o.bottom = o.kind === 'door' ? 0 : 100; if (o.height != null && o.height + o.bottom > r.height) fx.push(nm + ': ⚠ ' + t(o.kind) + ' ' + o.width + '×' + o.height + ' > ' + t('netH')); }
      // a curtain/accordion item in front of a wardrobe becomes the wardrobe's own door
      for (const f of (r.furniture || []).slice()) {
        if (!['wardrobe', 'bookshelf', 'tvUnit', 'builtin'].includes(f.type)) continue; f.opt = f.opt || {};
        if (!f.opt.mat && /جبس|gyps/i.test(f.name || '')) { f.opt.mat = 'gypsum'; fx.push(f.name + ': ' + t('mat_gypsum')); }
        const door = (r.furniture || []).find(c => c !== f && c.type === 'curtain' && Math.abs((c.w || 0) - f.w) < 15 && Math.hypot(c.x - f.x, c.y - f.y) < f.d + 25);
        if (door) { f.opt.doorType = /أكورديون|accordion/i.test(door.name || '') ? 'accordion' : 'curtain'; r.furniture.splice(r.furniture.indexOf(door), 1); fx.push(f.name + ': ' + t('doorsType') + ' → ' + t('doorType_' + f.opt.doorType)); }
      }
    }
    return fx;
  }
  function aiPlanHtml(ap) {
    if (!ap || typeof ap !== 'object') return '';
    const L = (a) => Array.isArray(a) ? a : [];
    return `<details class="mcard aiplan" open><summary><b>🤖 ${t('aiPlanT')}</b></summary>${ap.summary ? `<p class="small">${esc(ap.summary)}</p>` : ''}
      ${L(ap.steps).length ? `<h4>${t('aiSteps')}</h4><ol class="small steps">${L(ap.steps).map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
      ${L(ap.materials).length ? `<h4>${t('aiMaterials')}</h4><table class="res"><tbody>${L(ap.materials).map(m => `<tr><td>${esc(m.item || '')}${m.note ? `<br><small class="muted">${esc(m.note)}</small>` : ''}</td><td class="num"><b>${esc(m.qty == null ? '' : m.qty)}</b> ${esc(m.unit || '')}</td><td class="num small" dir="ltr">${esc(m.size || '')}</td></tr>`).join('')}</tbody></table>` : ''}
      ${L(ap.notes).length ? `<h4>⚠ ${t('aiNotesT')}</h4><ul class="small">${L(ap.notes).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</details>`;
  }
  function importSummary(rooms) {
    const C = A(), P = C.P, g = P.calc.gypsum, Pr = root.Pro;
    if (rooms.some(r => (r.ceiling && (r.ceiling.design !== 'none' || (r.ceiling.hung && r.ceiling.hung.on))) || (r.lights && r.lights.strip && r.lights.strip.on) || (r.ceilItems || []).length || (r.furniture || []).some(f => f.opt && f.opt.mat === 'gypsum'))) { P.calc.gypsum.on = true; C.saveProject(); }
    const fixes = validateImport(rooms); if (fixes.length) C.saveProject();
    const cmp = (mine, ai) => ai == null ? '' : `<small class="${Math.abs(ai - mine) <= Math.max(1, mine * 0.1) ? 'ok' : 'bad'}"> · 🤖 ${ai}</small>`;
    const rows = rooms.filter(r => !r.outdoor).map(r => { const AT = r.aiTakeoff || {};
      const po = Object.assign({ L: g.boardL || 240, W: g.boardW || 120 }, r.pro || {}), b = Pr.boards(r, po), m = Pr.metal(r, Object.assign({}, po, { boards: b.total, boardPlan: b }));
      const A2 = Math.abs(G().signedArea(r.corners)) / 1e4, fl = r.floor || { L: 60, W: 60 }, tiles = Math.ceil(A2 * 1e4 * 1.05 / ((fl.L || 60) * (fl.W || 60)));
      const H = r.ceiling && r.ceiling.hung, built = (r.furniture || []).filter(f => !f.hidden && ['wardrobe', 'bookshelf', 'tvUnit', 'builtin'].includes(f.type));
      const bi = built.map(f => { const B = Pr.builtTakeoff(f, { L: g.boardL || 240, W: g.boardW || 120, roomH: r.height }); const FA = f.aiTakeoff || {}; return esc(f.name) + ': ' + (B.gyp ? t('mat_gypsum') + ' ' + (f.opt.T || 10) + ' cm · <b>' + B.boards + '</b> ' + t('gypsumW') + cmp(B.boards, FA.gypsumBoards) + ' · ' + B.trackBars + ' ' + t('trackW') + ' · ' + B.studBars + ' ' + t('studW') + ' · ' + B.beadBars + ' ' + t('cornerBead') : t('mat_wood') + ' ' + ((g.builtIn || {}).woodT || 18) + ' mm') + (B.shelves ? ' · ' + B.shelves + ' ' + t('shelvesW') : ''); });
      return `<div class="mcard"><h4>🚪 ${esc(r.name)} — ${fmt(A2, 2)} m²</h4><table class="res"><tbody>
        <tr><td>${t('height')}</td><td class="num">${H && H.on ? `${fmt(r.slabH, 0)} − ${fmt(H.gap, 0)} = <b>${fmt(r.height, 0)}</b>` : fmt(r.height, 0)} cm</td></tr>
        <tr><td>${t('ceilDesign')}</td><td class="num">${t('cd_' + ((r.ceiling && r.ceiling.design) || 'none'))}${(r.ceilItems || []).length ? ' + ' + r.ceilItems.length + ' ' + t('tablosW') : ''}</td></tr>
        <tr><td>${t('gypsumBoards')}</td><td class="num"><b>${b.total + (m.cove.boards || 0)}</b> × ${po.L}×${po.W} · ${g.thick || 12.5} mm${cmp(b.total + (m.cove.boards || 0), AT.gypsumBoards)}</td></tr>
        <tr><td>${t('mtOmega')}</td><td class="num"><b>${m.lines.find(l => l.key === 'mtOmega').bars}</b> × ${m.o.bar}${cmp(m.lines.find(l => l.key === 'mtOmega').bars, AT.omegaBars)}</td></tr>
        ${m.two ? `<tr><td>${t('mtMain')}</td><td class="num"><b>${m.lines.find(l => l.key === 'mtMain').bars}</b> × ${m.o.bar}</td></tr>` : ''}
        <tr><td>${t('cchTotal')}</td><td class="num"><b>${m.cch.total}</b> × ${m.cch.bar} (${m.cch.hBars} + ${m.cch.wallBars})${cmp(m.cch.total, AT.cchBars)}</td></tr>
        <tr><td>${t('mtHangers')}</td><td class="num"><b>${m.cch.hangers}</b> × ${fmt(m.cch.hangL, 0)} cm${cmp(m.cch.hangers, AT.hangers)}</td></tr>
        ${m.cove.len ? `<tr><td>💡 ${t('coveT')}</td><td class="num"><b>${m.cove.boards}</b> ${t('gypsumW')} · ${m.cove.trackBars} ${t('trackW')} · ${m.cove.studBars} ${t('studW')} (${fmt(m.cove.len / 100, 1)} m)</td></tr>` : ''}
        ${m.track.len ? `<tr><td>${t('trackT')}</td><td class="num"><b>${m.track.bars}</b> × ${m.track.bar}</td></tr>` : ''}
        <tr><td>${t('floorTiles')}</td><td class="num"><b>${tiles}</b> × ${fl.L}×${fl.W}${cmp(tiles, AT.floorTiles)}</td></tr>
        <tr><td>${t('openingsW')}</td><td class="num">${(r.openings || []).length} · ${t('sockets')} ${(r.sockets || []).length}</td></tr>
        <tr><td>${t('furniture')}</td><td class="num">${(r.furniture || []).length}</td></tr>
        ${bi.length ? `<tr><td colspan="2"><small>🧱 ${bi.join('<br>')}</small></td></tr>` : ''}</tbody></table>${aiPlanHtml(r.aiPlan)}</div>`; }).join('');
    const anyAI = rooms.some(r => r.aiTakeoff || (r.furniture || []).some(f => f.aiTakeoff));
    C.sheet('📋 ' + t('importReadT'), `<p class="muted small">${t('importReadIntro')}</p>${anyAI ? `<p class="tipbox">🤖 ${t('aiCmpHint')}</p>` : ''}${fixes.length ? `<details class="mcard"><summary><b>🛠 ${t('autoFixedT')} (${fixes.length})</b></summary><ul class="small">${fixes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}${rows}<div class="row end"><button class="btn pri" data-close>✓</button></div>`, null, { wide: true });
  }
  // ---- importing a project file (e.g. designed in another chat): new project, or merge into the open one keeping chosen furniture ----
  function importSheet(raw, asNew) {
    const C = A(), P = C.P, imp = C.migrate(C.clone(raw)), rooms = imp.rooms || [];
    if (!P || !P.rooms.length || !rooms.length) { asNew(); return; }
    const match = ir => (P.rooms.find(r => r.id === ir.id) || P.rooms.find(r => r.name === ir.name) || {}).id || 'new';
    const st = rooms.map(ir => ({ to: match(ir), shape: true, take: Object.fromEntries((ir.furniture || []).map(f => [f.id, true])), keep: {} }));
    C.sheet('📥 ' + t('importT'), '<div id="imB"></div>', (b, close) => {
      const draw = () => {
        $('#imB', b).innerHTML = `<p class="muted small">${t('importIntro')}</p>
          <button class="dest best" id="imNew"><span>📁</span><div><b>${t('importNew')}</b><small>${esc(imp.name || '')} · ${rooms.length} ${t('rooms')}</small></div></button>
          <h4>🔄 ${t('importMerge')} — ${esc(P.name)}</h4>
          ${rooms.map((ir, i) => { const S2 = st[i], tr = S2.to !== 'new' && P.rooms.find(r => r.id === S2.to);
            return `<div class="mcard"><div class="row"><b>📄 ${esc(ir.name)}</b><span class="grow"></span>→ <select data-imto="${i}"><option value="new">＋ ${t('newRoomW')}</option>${P.rooms.map(r => `<option value="${r.id}" ${S2.to === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
              ${tr ? `<label class="sw"><input type="checkbox" data-imshape="${i}" ${S2.shape ? 'checked' : ''}><span>${t('importShape')}</span></label>` : ''}
              <p class="small"><b>${t('importTake')}</b></p><div class="optchips">${(ir.furniture || []).map(f => `<label class="optchip"><input type="checkbox" data-imtake="${i}|${f.id}" ${S2.take[f.id] ? 'checked' : ''}><span>${esc(f.name)}</span></label>`).join('') || '<small class="muted">—</small>'}</div>
              ${tr ? `<p class="small"><b>${t('importKeep')}</b></p><div class="optchips">${(tr.furniture || []).map(f => `<label class="optchip"><input type="checkbox" data-imkeep="${i}|${f.id}" ${S2.keep[f.id] ? 'checked' : ''}><span>${esc(f.name)}</span></label>`).join('') || '<small class="muted">—</small>'}</div>` : ''}</div>`; }).join('')}
          <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="imGo">✓ ${t('importApply')}</button></div>`;
        $('#imNew', b).onclick = () => { close(); asNew(); };
        $$('[data-imto]', b).forEach(x => x.onchange = () => { st[+x.dataset.imto].to = x.value; st[+x.dataset.imto].keep = {}; draw(); });
        $$('[data-imshape]', b).forEach(x => x.onchange = () => { st[+x.dataset.imshape].shape = x.checked; });
        $$('[data-imtake]', b).forEach(x => x.onchange = () => { const [i, id] = x.dataset.imtake.split('|'); st[+i].take[id] = x.checked; });
        $$('[data-imkeep]', b).forEach(x => x.onchange = () => { const [i, id] = x.dataset.imkeep.split('|'); st[+i].keep[id] = x.checked; });
        $('#imGo', b).onclick = () => {
          let added = 0;
          C.commit(() => {
            rooms.forEach((ir, i) => {
              const S2 = st[i], taken = (ir.furniture || []).filter(f => S2.take[f.id]).map(f => Object.assign(C.clone(f), { id: C.uid() }));
              if (S2.to === 'new') { const nr = Object.assign(C.clone(ir), { id: C.uid(), furniture: taken }); P.rooms.push(nr); added += taken.length; return; }
              const tr = P.rooms.find(r => r.id === S2.to); if (!tr) return;
              if (S2.shape) ['corners', 'labels', 'height', 'slabH', 'wallT', 'openings', 'ceiling', 'ceilItems', 'ledLines', 'lights', 'wallColor', 'floor', 'type'].forEach(k => { if (ir[k] !== undefined) tr[k] = C.clone(ir[k]); });
              if (S2.shape && (ir.sockets || []).length) tr.sockets = C.clone(ir.sockets);
              tr.furniture = (tr.furniture || []).filter(f => S2.keep[f.id]).concat(taken); added += taken.length;
            });
          });
          close(); C.toast('✓ ' + t('imported') + ' · ' + added + ' ' + t('itemsAdded'), 3500); C.go('plan'); setTimeout(() => importSummary(rooms.map((ir, i) => st[i].to === 'new' ? P.rooms[P.rooms.length - 1] : P.rooms.find(r => r.id === st[i].to)).filter(Boolean)), 400);
        };
      };
      draw();
    }, { wide: true });
  }
  function savePathSheet() {
    const C = A(), v = SP(), canTree = native() && cap() && cap().Folder, canDesk = !!root.mhmDesktop;
    C.sheet('📁 ' + t('spT'), `<p class="muted small">${t('spIntro')}</p>
      <div class="box"><p><b>${t('spCurrent')}:</b> ${v.mode === 'none' ? t('spNone') : esc(spLabel(v))}${v.last ? `<br><small class="muted">${t('syncLast')}: ${new Date(v.last).toLocaleString()}</small>` : ''}${v.err ? `<br><small class="bad">${esc(v.err)}</small>` : ''}</p>
        ${v.mode !== 'none' ? `<label class="sw"><input type="checkbox" id="spAuto" ${v.auto ? 'checked' : ''}><span><b>${t('spAuto')}</b><br><small class="muted">${t('spAutoHint')}</small></span></label>
        <div class="row"><button class="btn pri" id="spNow">💾 ${t('spSaveNow')}</button><button class="btn" id="spAll">📦 ${t('spSaveAll')}</button><span class="grow"></span><button class="btn danger" id="spOff">✕ ${t('spStop')}</button></div>` : ''}</div>
      <div class="dest-grid">
        ${canTree ? `<button class="dest" id="spTree"><span>📂</span><b>${t('spPickAny')}</b><small>${t('spPickAnyHint')}</small></button>` : ''}
        ${canDesk ? `<button class="dest" id="spDesk"><span>🗂</span><b>${t('chooseFolder')}</b><small>${t('bkFolderHint')}</small></button>` : ''}
        ${native() ? `<button class="dest" id="spDocs"><span>📱</span><b>Documents/MHM Plan</b><small>${t('bkDocs')}</small></button>` : ''}
        ${!canTree && !canDesk && !native() ? `<p class="muted">${t('spWebNote')}</p>` : ''}
      </div>`, (b, close) => {
      const set = nv => { saveSP(Object.assign({ auto: true, sub: 'MHM Plan' }, nv)); close(); saveProjectTo(C.P, false).then(() => savePathSheet()); };
      const tr = $('#spTree', b); if (tr) tr.onclick = async () => { try { const r = await cap().Folder.pick(); set({ mode: 'tree', uri: r.uri, label: r.name || r.path }); } catch (e) { if (!/cancel/i.test(String(e.message || e))) C.toast(String(e.message || e)); } };
      const dk = $('#spDesk', b); if (dk) dk.onclick = async () => { const d = await root.mhmDesktop.chooseFolder(); if (d) set({ mode: 'folder', folder: d }); };
      const dc = $('#spDocs', b); if (dc) dc.onclick = () => set({ mode: 'phone', dir: 'DOCUMENTS', sub: 'MHM Plan' });
      const au = $('#spAuto', b); if (au) au.onchange = () => { const x = SP(); x.auto = au.checked; saveSP(x); };
      const nw = $('#spNow', b); if (nw) nw.onclick = () => saveProjectTo(C.P, false);
      const al = $('#spAll', b); if (al) al.onclick = async () => { let n = 0; for (const it of C.index) { const p = it.id === C.P.id ? C.P : C.LS.get('p.' + it.id, null); if (p && await saveProjectTo(p, true)) n++; } C.toast('✓ ' + n + ' ' + t('projects') + ' → ' + spLabel(), 4000); };
      const of = $('#spOff', b); if (of) of.onclick = () => { saveSP({ mode: 'none' }); close(); C.toast('✓'); };
    }, { wide: true });
  }

  // =====================================================================
  // 🤖 AI room pack: everything an AI needs to understand the room (plan image + exact measurements)
  function roomSpec(r) {
    const W = G().walls(r), C = A();
    const ops = (r.openings || []).map(o => ({ kind: o.kind, wall: W[o.wall] ? W[o.wall].code : '?', fromWallStart_cm: Math.round(o.right), width_cm: Math.round(o.width), height_cm: Math.round(o.height || 0), sill_cm: Math.round(o.bottom || 0) }));
    const furn = (r.furniture || []).map(f => ({ type: f.type, name: f.name, w_cm: Math.round(f.w), d_cm: Math.round(f.d), h_cm: Math.round(f.h), x_cm: Math.round(f.x), y_cm: Math.round(f.y), rotation_deg: Math.round(f.rot || 0), elevation_cm: Math.round(f.z || 0), againstWall: f.wall != null && W[f.wall] ? W[f.wall].code : null }));
    return {
      name: r.name, type: C.typeLabel ? C.typeLabel(r.type) : r.type, height_cm: r.height, floorArea_m2: +(Math.abs(G().signedArea(r.corners)) / 1e4).toFixed(2), perimeter_m: +(G().perimeter(r.corners) / 100).toFixed(2),
      corners_cm: r.corners.map((p, i) => ({ code: String.fromCharCode(65 + i), x: Math.round(p.x), y: Math.round(p.y) })),
      walls: W.map(w => ({ code: w.code, length_cm: Math.round(w.length), from: w.code[0], to: w.code[w.code.length - 1] })),
      openings: ops, furniture: furn, wallColor: r.wallColor || null, floor: r.floor ? { tile_cm: r.floor.L + '×' + r.floor.W, color: r.floor.color || null } : null,
      ceilingDesign: r.ceiling && r.ceiling.design || null,
    };
  }
  function houseSpec(rooms) { const P = A().P; return { app: 'MHM Plan', project: P.name, units: 'cm (x right, y up; corners counter-clockwise)', rooms: rooms.map(roomSpec) }; }
  function promptText(spec, scope) {
    const ar = root.I18n.lang === 'ar';
    const lines = [];
    lines.push(ar ? `# مخطط ${scope === 'house' ? 'المنزل' : 'الغرفة'} — ${spec.project}` : `# ${scope === 'house' ? 'House' : 'Room'} plan — ${spec.project}`);
    lines.push(ar ? 'كل القياسات بالسنتيمتر. الإحداثيات: x لليمين و y للأعلى، والزوايا بعكس عقارب الساعة. الجدار AB يبدأ من الزاوية A إلى B.' : 'All measurements in cm. Coordinates: x right, y up, corners counter-clockwise. Wall AB runs from corner A to B.');
    for (const r of spec.rooms) {
      lines.push('', `## ${r.name} (${r.type}) — ${r.floorArea_m2} m² · ${ar ? 'الارتفاع' : 'height'} ${r.height_cm} cm`);
      lines.push((ar ? 'الزوايا: ' : 'Corners: ') + r.corners_cm.map(c => `${c.code}(${c.x},${c.y})`).join(' '));
      lines.push((ar ? 'الجدران: ' : 'Walls: ') + r.walls.map(w => `${w.code}=${w.length_cm}`).join(', '));
      if (r.openings.length) lines.push((ar ? 'الفتحات: ' : 'Openings: ') + r.openings.map(o => `${o.kind} ${ar ? 'على' : 'on'} ${o.wall} ${ar ? 'يبدأ بعد' : 'starting'} ${o.fromWallStart_cm} ${ar ? 'من بداية الجدار' : 'from wall start'}, ${o.width_cm}×${o.height_cm}${o.sill_cm ? (ar ? ' جلسة ' : ' sill ') + o.sill_cm : ''}`).join(' · '));
      if (r.furniture.length) lines.push((ar ? 'الأثاث الحالي: ' : 'Existing furniture: ') + r.furniture.map(f => `${f.name} ${f.w_cm}×${f.d_cm}×${f.h_cm} @(${f.x_cm},${f.y_cm}) ${f.rotation_deg}°`).join(' · '));
    }
    lines.push('', ar ? '## المطلوب\nصمّم فرش وديكور هذا المكان بأفضل استغلال للمساحة: اقترح قطع الأثاث بمقاساتها ومكان كل قطعة (الجدار والمسافة من بداية الجدار)، الألوان والخامات، الإضاءة، والستائر والإكسسوارات، مع ترك ممرات حركة لا تقل عن 80 سم وعدم سد الأبواب والشبابيك.\nإذا أعدت ملفاً: عدّل project.mhmplan.json حسب AI-GUIDE.md وأرجعه كاملاً بصيغة JSON — التطبيق يحسب الألواح والحديد والحمالات والبلاط بنفسه.'
      : '## Task\nDesign the furniture and decor for this space with the best use of space: propose each piece with its size and position (wall and distance from the wall start), colours and materials, lighting, curtains and accessories. Keep walkways ≥ 80 cm and never block doors or windows.\nIf you return a file: edit project.mhmplan.json following AI-GUIDE.md and return the whole JSON — the app recalculates boards, metal, hangers and tiles itself.');
    return lines.join('\n');
  }
  function planWithDims(rooms, w, h) {
    const R = root.Report, c = R.planCanvas(rooms, w, h, A().S.unit, t), ctx = c.getContext('2d');
    ctx.fillStyle = '#0f766e'; ctx.font = 'bold 26px system-ui, Tahoma, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('MHM Plan · cm', 16, 12); return c;
  }
  // how an outside AI must write a project file so this app reads everything back (and keeps it)
  const FORMAT_GUIDE = {
    note: 'MHM Plan project format. Keep every field you do not change. Units: cm. Coordinates: x right, y up (plan), corners counter-clockwise.',
    room: { height: 'clear height under the gypsum ceiling', slabH: 'concrete slab height (when ceiling.hung.on)', ceiling: '{ design: none|frame|cove|..., width, drop, hung: { on, gap } } — gap = slab to gypsum', pro: '{ L, W board size cm, dir 0|1, stagger, fewJoints, omegaDir para|perp, omegaW face cm, furGap, mainGap, hangGap, system omega|twoLevel, cchBar, trackBar, hangL, hangNearWall }', floor: '{ pattern, L, W, color }', cladding: '{ on, walls:[bool per wall], pattern, color, panelL, panelW, from, to }' },
    furniture: '{ type, name, w, d, h, z, x, y, rot, color, hidden, opt }. Built-ins (type wardrobe|bookshelf|tvUnit|builtin) opt: { mat: wood|gypsum, T side thickness cm, sections, secKinds "hang,shelves,drawers,hang2,hangShelves,drawersHang,drawersShelves,open,tv", shelves, shelfMat wood|gypsum|glass, drawers, doorType hinged|sliding|accordion|curtain|none, doors, led, ledShelves, ledColor warm|neutral|cool }',
    sockets: '{ kind socket|socket2|switch|switch2|tvPoint|netPoint|acPoint|usb|heaterPoint|ovenPoint|washerPoint|power3, wall index, right cm from wall start, z height, gangs, ctrl:[spots|hidden|profile|magnetic|chandelier|ceilingLight|wallLight|fan|outdoorLight|heater|bell|other], swType normal|twoWay|dimmer|smart, outlets, usbA, usbC, plug uk|schuko|universal|us, outdoor, note, load W, dedicated }',
  };
  // full brief for an outside AI: what to write so the app understands what is installed, and the installation rules the app follows
  function aiGuide() {
    const C = A(), g = C.P.calc.gypsum, D = (root.Ceil && root.Ceil.DESIGNS || []).join(', '), TB = (root.Ceil && root.Ceil.TABLOS || []).join(', ');
    return `# MHM Plan — guide for AI (read before editing the project)
هذا الملف يشرح للذكاء الاصطناعي كيف يكتب ملف المشروع حتى يفهمه تطبيق MHM Plan ويحسب منه كل شيء.

## 1. What to return
- Return the WHOLE project file (project.mhmplan.json) as JSON. Keep every id and every field you do not change. Units: cm. Plan coordinates: x right, y up; room corners counter-clockwise; walls are corner i → corner i+1 (codes A→B, B→C…).
- Do NOT write quantities into the model. Describe WHAT is built (geometry + options below); the app computes boards, metal, hangers, tiles itself from the drawing.
- Optional: you may add your own estimate as \`aiTakeoff\` (see §6). The app compares it with its own calculation and shows the differences — the app's numbers are used.

## 2. Room
\`{ id, name, type, height, slabH, corners:[{x,y}], labels, openings:[{kind:"door|window|opening", wall, right, width, height, bottom, top}], floor:{pattern,L,W,color}, wallColor, ceilColor, cladding, lights, ceiling, ceilItems, ledLines, furniture, sockets, pro }\`
- height = CLEAR height under the gypsum ceiling. If there is a suspended ceiling: \`ceiling.hung = { on: true, gap }\` (gap = concrete slab to gypsum) and \`slabH = height + gap\`.
- openings.right = distance from the wall start (cm); bottom = sill height; height + bottom must be ≤ height.

## 3. Gypsum ceiling
- \`ceiling = { design, width, drop, hung }\` — design one of: ${D}. width = band width of the frame, drop = how far the band hangs below the ceiling.
- Floating panels (tablo): \`ceilItems: [{ id, shape, x, y, w, d, drop, thick, rot, led:{on}, spots:{n} }]\` — shape one of: ${TB}.
- Hidden light: \`lights.strip = { on, offset, color, profile: "cove" }\`. With design "none" the app builds a small dropped profile along the walls: soffit = offset (from wall) + drop 12 + lip 6 hiding the LED. With a frame design the LED sits behind the lip of the frame.
- LED profile lines cut into the gypsum: \`ledLines: [{ pts:[{x,y}], closed, color, width }]\`.
- Spots: \`lights.spots = { on, mode: count|grid|corners, count, size, color, shape }\`. Magnetic: \`lights.magnetic = { on, layout: perimeter|lines|drawn, offset, lines, mount }\`.

## 4. Installation rules the app applies (so your design should respect them)
- Boards ${g.boardL || 240}×${g.boardW || 120} cm, ${g.thick || 12.5} mm. Settings per room in \`pro\`: \`{ L, W, dir 0|1, stagger, fewJoints, omegaDir "para"|"perp", omegaW, furGap, mainGap, hangGap, system "omega"|"twoLevel", cchBar, trackBar, hangL, hangNearWall }\`.
- Every joint between two boards falls on the CENTRE of an omega (half the omega face carries each board). Omega spacing ≤ furGap (30–60 cm).
- Hangers every hangGap (≈ 80–120 cm) along the omega/main runners; hanger length = drop + 10 cm, cut from C-channel bars (${(g.cch && g.cch.bar) || 300} cm). C-channel also runs around the whole wall perimeter.
- A line longer than one bar is a full bar + an added piece (spliced).
- Curved edges of designs use track.

## 5. Built-in units (wardrobe, shelves, TV unit, niche) — furniture with opt
\`{ type: "wardrobe|bookshelf|tvUnit|builtin", name, w, d, h, x, y, rot, wall, along, opt: { mat: "gypsum"|"wood", T: 10, sections, secKinds: "hang,shelves,drawers,hang2,hangShelves,drawersHang,drawersShelves,open,tv", shelves, shelfMat: "wood"|"gypsum"|"glass", drawers, doorType: "hinged|sliding|accordion|curtain|none", doors, led, ledShelves, ledColor } }\`
- Gypsum units are built like drywall partitions: every side/divider = U-track at floor + top, C-studs at the front edge and against the wall, TWO boards (left + right) + a front strip, corner bead on both front corners. The wall is the back. If the unit is lower than the ceiling it gets a gypsum top. Gypsum shelves are small frames; wood/glass shelves sit on metal angles.
- Put the door on the unit itself (opt.doorType), not as a separate curtain item.

## 6. Optional estimate for comparison
\`"aiTakeoff": { "gypsumBoards": n, "omegaBars": n, "cchBars": n, "hangers": n, "trackBars": n, "studBars": n, "cornerBead": n, "floorTiles": n }\` on a room, or on a built-in furniture item (\`{ gypsumBoards, trackBars, studBars, cornerBead }\`).

## 7. Tell the installer what you designed (shown in the app and printed on the execution sheets)
On every room add \`aiPlan\`:
\`"aiPlan": { "summary": "what was designed and why (1–3 sentences)", "steps": ["installation steps in order, with the key measurements"], "materials": [{ "item": "…", "qty": n, "unit": "pc|bar|m|m2|box", "size": "e.g. 240×120×12.5 mm / 300 cm", "note": "where it goes" }], "notes": ["important site notes: levels, heights, what to check before closing the ceiling"] }\`
Write it in the user's language (Arabic). Base every quantity on the exact measurements of the room. The app shows your list next to its own take-off so both can be checked.

## 8. Electrical points
\`sockets: [{ kind, wall, right, z, gangs, ctrl:[spots|hidden|profile|magnetic|chandelier|ceilingLight|wallLight|fan|outdoorLight|heater|bell|other], swType, outlets, usbA, usbC, plug, outdoor, note, load, dedicated }]\`
`;
  }
  // what goes into the AI file (the user picks)
  const PACK_DEF = { furn: true, openings: true, ceiling: true, finishes: true, prompt: true };
  const packOpt = () => Object.assign({}, PACK_DEF, A().LS.get('aiPackOpt', {}) || {});
  function filtered(rooms, o) {
    const C = A();
    return rooms.map(r => { const x = C.clone(r);
      if (!o.furn) x.furniture = [];
      if (!o.openings) x.openings = [];
      if (!o.ceiling) { x.ceiling = Object.assign({}, x.ceiling, { design: 'none' }); x.ceilItems = []; x.lights = Object.assign({}, x.lights, { spots: Object.assign({}, x.lights && x.lights.spots, { on: false }), strip: Object.assign({}, x.lights && x.lights.strip, { on: false }) }); }
      if (!o.finishes) { delete x.wallColor; delete x.floor; }
      return x; });
  }
  function fullPrompt(spec, scope, o) {
    let p = promptText(spec, scope);
    if (!o.prompt) p = p.replace(/\n## (المطلوب|Task)[\s\S]*$/, '');
    if (!o.furn) p += root.I18n.lang === 'ar' ? '\n\n(المكان فارغ من الأثاث.)' : '\n\n(The space is empty — no furniture yet.)';
    return p;
  }
  // build one file of the pack → { blob, name, mime }
  async function packBlob(scope, fmtK, r, o) {
    const C = A(), P = C.P, rooms = filtered(scope === 'house' ? P.rooms : [r], o), spec = houseSpec(rooms);
    if (!o.ceiling) spec.rooms.forEach(x => { delete x.ceilingDesign; });
    const PT = () => fullPrompt(spec, scope, o);
    const base = (scope === 'house' ? P.name : r.name) + ' - AI', rtl = root.I18n.lang === 'ar';
    if (fmtK === 'json') return { blob: new Blob([JSON.stringify(Object.assign({ instructions: PT(), appFormat: FORMAT_GUIDE }, spec), null, 1)], { type: 'application/json' }), name: base + '.json', mime: 'application/json' };
    if (fmtK === 'md') return { blob: new Blob([PT() + '\n\n' + aiGuide() + '\n\n```json\n' + JSON.stringify(spec) + '\n```\n'], { type: 'text/markdown' }), name: base + '.md', mime: 'text/markdown' };
    if (fmtK === 'png') {
      const plan = planWithDims(rooms, 2000, 1500), lines = PT().split('\n'), H = 1500 + 40 + lines.length * 34, c = document.createElement('canvas'); c.width = 2000; c.height = H; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 2000, H); x.drawImage(plan, 0, 0); x.fillStyle = '#0f172a'; x.direction = rtl ? 'rtl' : 'ltr'; x.textAlign = rtl ? 'right' : 'left'; x.textBaseline = 'top';
      lines.forEach((ln, i) => { x.font = (ln.startsWith('#') ? 'bold 28px ' : '24px ') + 'system-ui, Tahoma, sans-serif'; x.fillText(ln.replace(/^#+\s*/, ''), rtl ? 1970 : 30, 1530 + i * 34, 1940); });
      const blob = await new Promise(res => c.toBlob(res, 'image/png')); return { blob, name: base + '.png', mime: 'image/png' };
    }
    const doc = new root.Report.Doc(rtl, base, 'MHM Plan');
    doc.heading('🤖 ' + (scope === 'house' ? P.name : r.name), 1);
    doc.image(planWithDims(rooms, 1100, 820), 1100, 820);
    for (const sp of spec.rooms) {
      doc.heading(sp.name + ' — ' + sp.floorArea_m2 + ' m² · H ' + sp.height_cm, 2);
      doc.table([{ label: t('wall'), w: 1 }, { label: t('length') + ' (cm)', w: 1, num: 1 }], sp.walls.map(w => [w.code, w.length_cm]));
      if (sp.openings.length) doc.table([{ label: t('item'), w: 1.2 }, { label: t('wall'), w: 0.8, num: 1 }, { label: t('fromRight'), w: 1, num: 1 }, { label: 'W×H', w: 1, num: 1 }, { label: t('sillH'), w: 1, num: 1 }], sp.openings.map(q => [t(q.kind), q.wall, q.fromWallStart_cm, q.width_cm + '×' + q.height_cm, q.sill_cm]));
      if (sp.furniture.length) doc.table([{ label: t('item'), w: 2 }, { label: 'W×D×H', w: 1.4, num: 1 }, { label: 'x , y', w: 1.2, num: 1 }, { label: '°', w: 0.6, num: 1 }], sp.furniture.map(f => [f.name, f.w_cm + '×' + f.d_cm + '×' + f.h_cm, f.x_cm + ' , ' + f.y_cm, f.rotation_deg]));
    }
    { doc.newPage(); doc.heading('📝 ' + t(o.prompt ? 'aiPrompt' : 'measurementsT'), 2); PT().split('\n').forEach(ln => doc.text(ln, { size: 18 })); }
    doc.finish(t);
    const blob = root.Report.output(doc, fmtK === 'html' ? 'html' : 'pdf', base, rtl);
    return { blob, name: base + (fmtK === 'html' ? '.html' : '.pdf'), mime: fmtK === 'html' ? 'text/html' : 'application/pdf' };
  }
  async function packFile(scope, fmtK, r, D) {
    const C = A(), o = packOpt();
    if (fmtK === 'copy') { const spec = houseSpec(filtered(scope === 'house' ? C.P.rooms : [r], o)); try { await navigator.clipboard.writeText(fullPrompt(spec, scope, o)); C.toast('✓ ' + t('copied')); } catch (e) { C.toast('✕'); } return; }
    if (fmtK === 'guide') { try { await navigator.clipboard.writeText(aiGuide()); C.toast('✓ ' + t('copied'), 2500); } catch (e) { /* */ } return D ? D.save(new Blob([aiGuide()], { type: 'text/markdown' }), 'AI-GUIDE.md', 'text/markdown') : null; }
    if (fmtK === 'zip') {
      const files = []; for (const k of ['png', 'pdf', 'json']) { const f = await packBlob(scope, k, r, o); files.push({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) }); }
      const base = (scope === 'house' ? C.P.name : r.name) + ' - AI';
      files.push({ name: (root.I18n.lang === 'ar' ? 'اقرأني' : 'README') + '.txt', data: new TextEncoder().encode(t('zipReadme')) });
      files.push({ name: 'AI-GUIDE.md', data: new TextEncoder().encode(aiGuide()) });
      files.push({ name: 'project.mhmplan.json', data: new TextEncoder().encode(JSON.stringify(scope === 'house' ? C.P : Object.assign({}, C.P, { rooms: [r] }), null, 1)) });
      const nm = D ? D.name() : base; files.forEach(f => { f.name = f.name.replace(base, nm); });
      return D ? D.save(zip(files), nm + '.zip', 'application/zip') : C.saveOrShare(zip(files), base + '.zip', 'application/zip');
    }
    const f = await packBlob(scope, fmtK, r, o); if (D) { const ext = f.name.slice(f.name.lastIndexOf('.')); return D.save(f.blob, D.name() + ext, f.mime); } return C.saveOrShare(f.blob, f.name, f.mime);
  }
  // tiny ZIP writer (stored, no compression) — enough for a few files
  const CRC = (() => { const tb = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; tb[n] = c >>> 0; } return d => { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = tb[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }; })();
  function zip(files) {
    const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
    const now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    for (const f of files) {
      const nm = enc.encode(f.name), crc = CRC(f.data), sz = f.data.length, h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
      h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
      c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cen.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + sz;
    }
    const cl = cen.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cl, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(cen, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }
  function aiPackSheet(r) {
    const C = A(); let scope = r ? 'room' : 'house'; const o = packOpt();
    const opt = (k, icon) => `<label class="optchip"><input type="checkbox" data-po2="${k}" ${o[k] ? 'checked' : ''}><span>${icon} ${t('pk_' + k)}</span></label>`;
    C.sheet('🤖 ' + t('aiPackT'), `<p class="muted small">${t('aiPackIntro')}</p>
      <div class="seg">${r ? `<button data-sc="room" class="on">🚪 ${esc(r.name)}</button>` : ''}<button data-sc="house" class="${r ? '' : 'on'}">🏠 ${t('wholeHouse')}</button></div>
      <h4>☑ ${t('pkInclude')}</h4><div class="optchips"><label class="optchip fixed"><input type="checkbox" checked disabled><span>📐 ${t('pk_dims')}</span></label>${opt('openings', '🚪')}${opt('furn', '🛋')}${opt('ceiling', '💡')}${opt('finishes', '🎨')}${opt('prompt', '📝')}</div>
      ${destHtml((scope === 'house' ? C.P.name : r.name) + ' - AI')}
      <button class="dest best" data-pk="zip"><span>📦</span><div><b>${t('pkZip')}</b><small>${t('pkZipSub')}</small></div><em>⭐ ${t('recommended')}</em></button>
      <div class="dest-grid">
        <button class="dest" data-pk="png"><span>🖼</span><b>${t('fmtImage')}</b><small>PNG · ${t('planPlusDims')}</small></button>
        <button class="dest" data-pk="pdf"><span>📄</span><b>PDF</b><small>${t('planPlusTables')}</small></button>
        <button class="dest" data-pk="json"><span>{ }</span><b>JSON</b><small>${t('forAIexact')}</small></button>
        <button class="dest" data-pk="html"><span>🌐</span><b>HTML</b><small>${t('openAnywhere')}</small></button>
        <button class="dest" data-pk="md"><span>📝</span><b>Markdown</b><small>${t('textPrompt')}</small></button>
        <button class="dest" data-pk="copy"><span>⧉</span><b>${t('copyPrompt')}</b><small>ChatGPT · Claude · Gemini</small></button>
        <button class="dest" data-pk="guide"><span>📘</span><b>${t('aiGuideT')}</b><small>${t('aiGuideSub')}</small></button>
      </div><p class="tipbox">💡 ${t('aiPackTip')}</p>`, (b) => {
      $$('[data-sc]', b).forEach(x => x.onclick = () => { scope = x.dataset.sc; $$('[data-sc]', b).forEach(y => y.classList.toggle('on', y === x)); });
      $$('[data-po2]', b).forEach(x => x.onchange = () => { const v = packOpt(); v[x.dataset.po2] = x.checked; C.LS.set('aiPackOpt', v); });
      const D = bindDest(b);
      $$('[data-sc]', b).forEach(x => x.addEventListener('click', () => { const n = $('#dxName', b); if (n && /- AI$/.test(n.value)) n.value = (scope === 'house' ? C.P.name : r.name) + ' - AI'; }));
      $$('[data-pk]', b).forEach(x => x.onclick = async () => { x.disabled = true; try { await packFile(scope, x.dataset.pk, r, D); } catch (e) { C.toast('✕ ' + (e.message || e)); } x.disabled = false; });
    }, { wide: true });
  }

  // =====================================================================
  // 🛋 AI furnishing inside the app: Claude proposes, the app checks every piece fits, the user picks
  const STYLES = ['modern', 'classic', 'minimal', 'luxury', 'scandi', 'industrial', 'arabic'];
  async function aiFurnish(r, o) {
    const C = A(), PR = C.FURN_PRESETS.filter(p => !/^stairs|entranceSteps/.test(p[0])), spec = roomSpec(r);
    const cat = PR.map(p => `${p[0]} (${p[1]}×${p[2]}×${p[3]}${p[5] ? ', z ' + p[5] : ''})`).join('; ');
    const plan = planWithDims([o.keep ? r : Object.assign(C.clone(r), { furniture: [] })], 1200, 900);
    const txt = await root.ProUI.ai([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: plan.toDataURL('image/jpeg', 0.85).split(',')[1] } }, { type: 'text', text:
`You are an interior designer. Furnish this room. Room data (cm, x right / y up):
${JSON.stringify(Object.assign({}, spec, o.keep ? {} : { furniture: [] }))}
Style: ${o.style}. ${o.decor ? 'Include decor (rug, plants, curtains on windows, art/accessories).' : 'Furniture only.'} ${o.notes ? 'User notes: ' + o.notes : ''}
${o.keep ? 'Keep the existing furniture; only add what is missing.' : 'The room is empty.'}
Use ONLY these item types (default W×D×H cm; you may change sizes): ${cat}.
Rules: never block doors (keep 90 cm in front) or windows; walkways ≥ 80 cm; beds/sofas/wardrobes/desks/TV units go with their back against a wall; nothing outside the walls; no overlaps.
Return ONLY JSON:
{"summary":"2 sentences in ${root.I18n.lang === 'ar' ? 'Arabic' : 'English'}","items":[{"type":"...","name":"short name in ${root.I18n.lang === 'ar' ? 'Arabic' : 'English'}","w":cm,"d":cm,"h":cm,"color":"#rrggbb","wall":"AB" or null,"along":cm from wall start (for wall items),"gap":cm from wall,"x":cm,"y":cm,"rot":deg (free items),"why":"short reason"}],"tips":["short tips about colours, lighting, materials"]}` }], 4000);
    const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON'); const j = JSON.parse(m[0]);
    return Object.assign(j, { items: placeItems(r, j.items || [], o.keep) });
  }
  // validate each proposal: inside the room, not on other furniture, against the right wall
  function placeItems(r, items, keep) {
    const C = A(), W = G().walls(r), D = root.Draw, tmp = { corners: r.corners, furniture: keep ? (r.furniture || []).slice() : [] };
    const inside = f => D.furnCorners(f).every(p => G().pointInPoly(p, G().offsetPoly(r.corners, 0.5)));
    const solid = f => !(f.z > 0) && !['rug', 'curtain'].includes(f.type), free = f => !solid(f) || !tmp.furniture.some(o => solid(o) && C.quadsOverlap(D.furnCorners(f), D.furnCorners(o)));
    const PR = C.FURN_PRESETS, out = [];
    for (const it of items.slice(0, 30)) {
      const pre = PR.find(p => p[0] === it.type); if (!pre) continue;
      const f = { id: C.uid(), type: it.type, name: it.name || t('f_' + it.type), w: num(it.w) || pre[1], d: num(it.d) || pre[2], h: num(it.h) || pre[3], z: pre[5] || 0, color: /^#[0-9a-f]{6}$/i.test(it.color || '') ? it.color : pre[4], photo: '', opt: Object.assign({}, C.FURN_OPT_DEF[it.type] || {}), why: it.why || '' };
      let ok = false; const wi = W.findIndex(w => w.code === String(it.wall || '').toUpperCase());
      if (wi >= 0) {
        const along = Math.max(0, Math.min(W[wi].length - f.w, num(it.along))), gap = Math.max(0, num(it.gap));
        for (const da of [0, 10, -10, 20, -20, 40, -40, 60, -60]) { const a = Math.max(0, Math.min(W[wi].length - f.w, along + da)), p = C.wallPlace(r, wi, f.w, f.d, gap, a, false); Object.assign(f, p, { wall: wi, along: a, gap }); if (inside(f) && free(f)) { ok = true; break; } }
      } else if (isFinite(+it.x) && isFinite(+it.y)) { Object.assign(f, { x: num(it.x), y: num(it.y), rot: num(it.rot) }); ok = inside(f) && free(f); }
      if (!ok) { // find a place ourselves: along the walls (longest first, away from doors), then anywhere
        f.moved = true; delete f.wall;
        const doorAt = (wi, a0, a1) => (r.openings || []).some(op => op.kind === 'door' && op.wall === wi && a0 < op.right + op.width + 40 && a1 > op.right - 40);
        const order = W.map((x, i) => i).sort((i, j) => W[j].length - W[i].length);
        outer: for (const wi of order) for (let a = 0; a <= W[wi].length - f.w; a += 10) { if (doorAt(wi, a, a + f.w)) continue; const p = C.wallPlace(r, wi, f.w, f.d, 1, a, false); Object.assign(f, p, { wall: wi, along: a, gap: 1 }); if (inside(f) && free(f)) { ok = true; break outer; } }
        if (!ok) { delete f.wall; const fr = root.Lights.frame(r); outer2: for (let v = fr.v0 + f.d / 2 + 2; v <= fr.v1 - f.d / 2; v += 10) for (let u = fr.u0 + f.w / 2 + 2; u <= fr.u1 - f.w / 2; u += 10) { const c = fr.toW(u, v); Object.assign(f, { x: G().r2(c.x), y: G().r2(c.y), rot: 0 }); if (inside(f) && free(f)) { ok = true; break outer2; } } }
      }
      f.ok = ok; if (ok) tmp.furniture.push(f); out.push(f);
    }
    return out;
  }
  function furnishSheet(r) {
    const C = A();
    if (!C.S.apiKey) { C.sheet('🛋 ' + t('aiFurnishT'), `<p>${t('sketchNeedsAI')}</p><div class="row"><button class="btn pri" data-a="aiSheet">🤖 ${t('aiEnable')}</button></div>`); return; }
    const o = { style: 'modern', decor: true, keep: (r.furniture || []).length > 0, notes: '' }; let res = null;
    C.sheet('🛋 ' + t('aiFurnishT') + ' — ' + r.name, '<div id="afB"></div>', (b) => {
      const draw = () => {
        const prev = res ? (() => { const tr = Object.assign(C.clone(r), { furniture: (o.keep ? r.furniture : []).concat(res.items.filter(f => f.ok && f.use !== false)) }); return planWithDims([tr], 1000, 760).toDataURL('image/jpeg', 0.85); })() : '';
        $('#afB', b).innerHTML = `<p class="muted small">${t('aiFurnishIntro')}</p>
          <div class="chips">${STYLES.map(k => `<button class="chip ${o.style === k ? 'on' : ''}" data-st="${k}">${t('sty_' + k)}</button>`).join('')}</div>
          <label class="sw"><input type="checkbox" id="afDec" ${o.decor ? 'checked' : ''}><span>${t('withDecor')}</span></label>
          <label class="sw"><input type="checkbox" id="afKeep" ${o.keep ? 'checked' : ''}><span>${t('keepFurn')}</span></label>
          <label class="fld"><span>${t('aiNotes')}</span><input id="afN" value="${esc(o.notes)}" placeholder="${t('aiNotesPh')}"></label>
          <div class="row"><button class="btn pri" id="afGo">✨ ${res ? t('tryAgain') : t('suggestFurn')}</button></div>
          ${res ? `<div class="ai-res"><p class="calcinfo">${esc(res.summary || '')}</p><img class="prev" src="${prev}">
            <table class="res"><tbody>${res.items.map((f, i) => `<tr class="${f.ok ? '' : 'dim'}"><td><input type="checkbox" data-use="${i}" ${f.ok && f.use !== false ? 'checked' : ''} ${f.ok ? '' : 'disabled'}></td><td><b>${esc(f.name)}</b><br><small class="muted">${esc(f.why)}${f.moved && f.ok ? ' · ' + t('aiMoved') : ''}${f.ok ? '' : ' · ⚠ ' + t('aiNoFit')}</small></td><td class="num" dir="ltr">${Math.round(f.w)}×${Math.round(f.d)}×${Math.round(f.h)}</td><td><span class="dot" style="background:${f.color}"></span></td></tr>`).join('')}</tbody></table>
            ${(res.tips || []).length ? `<h4>💡 ${t('aiTips')}</h4><ul class="small">${res.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
            <div class="row end"><button class="btn pri" id="afApply">✓ ${t('applySel')}</button></div></div>` : ''}`;
        $$('[data-st]', b).forEach(x => x.onclick = () => { o.style = x.dataset.st; draw(); });
        $('#afDec', b).onchange = e => { o.decor = e.target.checked; }; $('#afKeep', b).onchange = e => { o.keep = e.target.checked; }; $('#afN', b).oninput = e => { o.notes = e.target.value; };
        $$('[data-use]', b).forEach(x => x.onchange = () => { res.items[+x.dataset.use].use = x.checked; draw(); });
        $('#afGo', b).onclick = async () => { const g = $('#afGo', b); g.disabled = true; g.textContent = '⏳ ' + t('aiWorking'); try { res = await aiFurnish(r, o); } catch (e) { C.toast('🤖 ' + (e.message || e), 5000); } draw(); };
        const ap = $('#afApply', b); if (ap) ap.onclick = () => {
          const add = res.items.filter(f => f.ok && f.use !== false).map(f => { const n = Object.assign({}, f); ['ok', 'use', 'why', 'moved'].forEach(k => delete n[k]); return n; });
          C.commit(() => { if (!o.keep) r.furniture = []; r.furniture.push(...add); }); C.toast('✓ ' + add.length + ' ' + t('itemsAdded')); res = null; draw();
        };
      };
      draw();
    }, { wide: true });
  }

  // =====================================================================
  // 📷 furniture from a photo: AI recognises the piece, sizes typed or measured with AR
  async function aiIdentify(canvas) {
    const C = A(), types = C.FURN_PRESETS.map(p => p[0]).filter(x => !/^stairs|entranceSteps|tree|palm|cypress|bush|flowerBed/.test(x)).join(', ');
    const s = Math.min(1, 1400 / Math.max(canvas.width, canvas.height)), c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    const txt = await root.ProUI.ai([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] } }, { type: 'text', text:
`Identify the main piece of furniture in this photo. Return ONLY JSON: {"type": one of [${types}] (closest), "name": short name in ${root.I18n.lang === 'ar' ? 'Arabic' : 'English'}, "doors": n, "doorType": "hinged"|"sliding"|"none", "drawers": n, "shelves": n, "mirror": bool, "color": "#rrggbb" main colour, "material": short, "style": short, "estW": cm, "estH": cm, "estD": cm (rough guess from proportions), "notes": short description of the design}` }], 1200);
    const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON'); return JSON.parse(m[0]);
  }
  function scanFurnSheet(r) {
    const C = A();
    if (!C.S.apiKey) { C.sheet('📷 ' + t('scanFurnT'), `<p>${t('sketchNeedsAI')}</p><div class="row"><button class="btn pri" data-a="aiSheet">🤖 ${t('aiEnable')}</button></div>`); return; }
    C.pickPhoto('camera').then(async canvas => {
      C.toast('🤖 ' + t('aiWorking'));
      let j; try { j = await aiIdentify(canvas); } catch (e) { C.toast('🤖 ' + (e.message || e), 5000); return; }
      const pre = C.FURN_PRESETS.find(p => p[0] === j.type) || ['custom', 100, 50, 100, '#8b5e3c', 0];
      const v = { w: num(j.estW) || pre[1], h: num(j.estH) || pre[3], d: num(j.estD) || pre[2] }, thumb = C.thumb(canvas, 320);
      const arOk = native() && cap() && cap().ArScan;
      C.sheet('📷 ' + t('scanFurnT'), `<div class="scanres"><img src="${thumb}"><div><b>${esc(j.name || t('f_' + j.type))}</b><p class="small muted">${esc([j.material, j.style].filter(Boolean).join(' · '))}</p>
          <p class="small">${j.doors ? '🚪 ' + j.doors + ' ' + t('doorsWord') + ' (' + esc(j.doorType || '') + ') · ' : ''}${j.drawers ? '🗄 ' + j.drawers + ' ' + t('drawersW') + ' · ' : ''}${j.shelves ? '▤ ' + j.shelves + ' · ' : ''}${j.mirror ? '🪞' : ''}</p><p class="small muted">${esc(j.notes || '')}</p></div></div>
        <p class="muted small">${t('scanSizesHint')}</p>
        <div class="g3x">${C.numField(t('widthW') + ' (cm)', Math.round(v.w), 'id="sfW"')}${C.numField(t('itemH') + ' (cm)', Math.round(v.h), 'id="sfH"')}${C.numField(t('depthD') + ' (cm)', Math.round(v.d), 'id="sfD"')}</div>
        ${arOk ? `<div class="row"><button class="btn" id="sfAR">📡 ${t('arMeasure')}</button></div>` : `<p class="muted small">📡 ${t('arMeasureNA')}</p>`}
        <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="sfOk">➕ ${t('addToRoom')}</button></div>`, (b, close) => {
        const ar = $('#sfAR', b); if (ar) ar.onclick = async () => { try { const m = await cap().ArScan.measure({ lang: root.I18n.lang }); if (m.w) $('#sfW', b).value = Math.round(m.w * 100); if (m.h) $('#sfH', b).value = Math.round(m.h * 100); if (m.d) $('#sfD', b).value = Math.round(m.d * 100); } catch (e) { if (!/cancel/i.test(String(e.message || e))) C.toast(String(e.message || e)); } };
        $('#sfOk', b).onclick = () => {
          const w = num($('#sfW', b).value), h = num($('#sfH', b).value), d = num($('#sfD', b).value); if (!(w > 0 && h > 0 && d > 0)) { C.toast(t('invalid')); return; }
          const type = pre[0], opt = Object.assign({}, C.FURN_OPT_DEF[type] || {});
          if ('doors' in opt && j.doors != null) opt.doors = Math.max(0, Math.round(num(j.doors))); if ('drawers' in opt && j.drawers != null) opt.drawers = Math.max(0, Math.round(num(j.drawers)));
          if ('doorType' in opt && ['hinged', 'sliding'].includes(j.doorType)) opt.doorType = j.doorType; if ('mirror' in opt && j.mirror != null) opt.mirror = !!j.mirror; if ('shelves' in opt && j.shelves) opt.shelves = Math.round(num(j.shelves));
          const p = C.freeSpot(r, w, d, { type });
          const f = Object.assign({ id: C.uid(), type, name: j.name || t('f_' + type), w, d, h, z: pre[5] || 0, color: /^#[0-9a-f]{6}$/i.test(j.color || '') ? j.color : pre[4], photo: thumb, opt }, p);
          close(); C.commit(() => { r.furniture.push(f); }); C.toast('✓ ' + f.name); setTimeout(() => C.furnSheet(r, r.furniture.find(q => q.id === f.id)), 250);
        };
      }, { wide: true });
    }).catch(() => {});
  }

  // =====================================================================
  // 🧾 materials list of one room (editable) → PDF / HTML / share
  function materialsSheet(r) {
    const C = A(), P = C.P, res = root.Quant.compute(Object.assign({}, P, { rooms: [r] }));
    const SECS = ['tiles', 'gypsum', 'cladding', 'paint', 'ceramic', 'lighting', 'electric', 'plaster', 'blocks', 'labor'];
    r.matList = r.matList || {};
    let rows = res.lines.filter(l => l.unit !== 'money' && !(l.kind === 'lab' && P.calc.view === 'mat')).map(l => ({ id: l.section + ':' + l.key + ':' + (l.note || ''), section: l.section, name: t(l.key) + (l.note ? ' (' + l.note + ')' : ''), qty: l.qty, unit: t('u_' + l.unit), price: l.price || 0 }));
    const saved = r.matList; rows = rows.map(x => Object.assign(x, saved.edits && saved.edits[x.id] || {})).filter(x => !(saved.hidden || []).includes(x.id)).concat(saved.extra || []);
    const store = () => { const edits = {}; rows.filter(x => !x.extra).forEach(x => { edits[x.id] = { qty: x.qty, price: x.price, name: x.name }; }); C.commit(() => { r.matList = { edits, hidden: saved.hidden || [], extra: rows.filter(x => x.extra) }; }); };
    C.sheet('🧾 ' + t('matListT') + ' — ' + r.name, '<div id="mlB"></div>', (b) => {
      const draw = () => {
        const tot = rows.reduce((s, x) => s + num(x.qty) * num(x.price), 0);
        $('#mlB', b).innerHTML = `<p class="muted small">${t('matListIntro')}</p>
          <table class="res edit"><colgroup><col><col style="width:64px"><col style="width:54px"><col style="width:62px"><col style="width:34px"></colgroup><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('unit')}</th><th>${t('price')}</th><th></th></tr></thead><tbody>
          ${SECS.concat(['other']).map(sec => { const ls = rows.filter(x => (x.section || 'other') === sec); if (!ls.length) return ''; return `<tr class="sec"><td colspan="5">${t(sec)}</td></tr>` + ls.map(x => { const i = rows.indexOf(x); return `<tr><td><input data-mf="name" data-i="${i}" value="${esc(x.name)}"></td><td><input data-mf="qty" data-i="${i}" inputmode="decimal" value="${fmt(x.qty, 2)}" class="num"></td><td><input data-mf="unit" data-i="${i}" value="${esc(x.unit)}" class="unit"></td><td><input data-mf="price" data-i="${i}" inputmode="decimal" value="${x.price || ''}" class="num"></td><td><button class="tb" data-mdel="${i}">✕</button></td></tr>`; }).join(''); }).join('')}
          </tbody>${tot ? `<tfoot><tr><td colspan="3">${t('total')}</td><td class="num" colspan="2">${C.money(tot)}</td></tr></tfoot>` : ''}</table>
          <div class="row"><button class="btn" id="mlAdd">➕ ${t('addItem')}</button><button class="btn" id="mlReset">↺ ${t('resetCalc')}</button><span class="grow"></span></div>
          <div class="row"><button class="btn pri" id="mlPdf">📄 PDF</button><button class="btn" id="mlHtml">🌐 HTML</button><button class="btn" id="mlTxt">⧉ ${t('copyText')}</button></div>`;
        $$('[data-mf]', b).forEach(x => x.onchange = () => { const row = rows[+x.dataset.i], k = x.dataset.mf; row[k] = k === 'qty' || k === 'price' ? num(x.value) : x.value; store(); draw(); });
        $$('[data-mdel]', b).forEach(x => x.onclick = () => { const row = rows[+x.dataset.mdel]; if (!row.extra) saved.hidden = (saved.hidden || []).concat([row.id]); rows.splice(+x.dataset.mdel, 1); store(); draw(); });
        $('#mlAdd', b).onclick = () => { rows.push({ id: C.uid(), extra: true, section: 'other', name: '', qty: 1, unit: t('u_pc'), price: 0 }); store(); draw(); const ins = $$('[data-mf="name"]', b); if (ins.length) ins[ins.length - 1].focus(); };
        $('#mlReset', b).onclick = () => { if (!confirm(t('resetCalc') + '?')) return; C.commit(() => { r.matList = {}; }); C.sheet && b.closest('.sheet-wrap') && b.closest('.sheet-wrap').remove(); materialsSheet(r); };
        const out = fk => {
          const rtl = root.I18n.lang === 'ar', doc = new root.Report.Doc(rtl, r.name + ' — ' + t('matListT'), (C.S.biz && C.S.biz.name) || 'MHM Plan');
          doc.heading('🧾 ' + t('matListT') + ' — ' + r.name, 1);
          doc.text(P.name + ' · ' + new Date().toLocaleDateString() + ' · ' + fmt(Math.abs(G().signedArea(r.corners)) / 1e4, 2) + ' m²', { size: 18, color: '#64748b', after: 8 });
          const withP = rows.some(x => x.price > 0), cols = [{ label: t('item'), w: 4 }, { label: t('qty'), w: 1.2, num: 1 }, { label: t('unit'), w: 1.2, num: 1 }].concat(withP ? [{ label: t('cost'), w: 1.4, num: 1 }] : []);
          const body = []; SECS.concat(['other']).forEach(sec => { const ls = rows.filter(x => (x.section || 'other') === sec); if (!ls.length) return; body.push({ sec: t(sec) }); ls.forEach(x => body.push([x.name, fmt(x.qty, 2), x.unit].concat(withP ? [x.price ? C.money(num(x.qty) * x.price) : ''] : []))); });
          doc.table(cols, body, withP && tot ? { foot: [t('total'), '', ''].concat([C.money(tot)]) } : {});
          doc.finish(t); const blob = root.Report.output(doc, fk, r.name, rtl);
          C.saveOrShare(blob, r.name + ' - ' + t('matListT') + (fk === 'html' ? '.html' : '.pdf'), fk === 'html' ? 'text/html' : 'application/pdf');
        };
        $('#mlPdf', b).onclick = () => out('pdf'); $('#mlHtml', b).onclick = () => out('html');
        $('#mlTxt', b).onclick = () => { const s = r.name + '\n' + rows.map(x => `• ${x.name}: ${fmt(x.qty, 2)} ${x.unit}`).join('\n'); try { navigator.clipboard.writeText(s); C.toast('✓ ' + t('copied')); } catch (e) { /* */ } };
      };
      draw();
    }, { wide: true });
  }

  // =====================================================================
  function after() {
    const C = A(); if (!C) return;
    if (C.tab === 'rooms' && C.roomView) {
      const pg = document.getElementById('page-rooms'), bar = pg && pg.querySelector('#proRoomBar'); if (!bar || pg.querySelector('#v32Bar')) return;
      bar.insertAdjacentHTML('afterend', `<div class="quickgrid" id="v32Bar">
        <button class="qk" data-a="aiFurnish"><span>🛋</span>${t('aiFurnishT')}</button>
        <button class="qk" data-a="scanFurn"><span>📷</span>${t('scanFurnT')}</button>
        <button class="qk" data-a="aiPack"><span>🤖</span>${t('aiPackShort')}</button>
        <button class="qk" data-a="matList"><span>🧾</span>${t('matListT')}</button></div>`);
    }
    const sv = document.getElementById('saveBtn'); if (sv && !document.getElementById('syncBadge')) {
      const b = document.createElement('button'); b.id = 'syncBadge'; b.className = 'icon sync-badge' + (SY().mode === 'off' ? ' off' : ''); b.textContent = '☁'; b.title = t('syncT'); b.onclick = () => syncSheet(); sv.parentNode.insertBefore(b, sv);
    }
  }
  function action(act) {
    const C = A(), r = C.roomView && C.room(C.roomView);
    switch (act) {
      case 'syncSheet': syncSheet(); break;
      case 'savePath': savePathSheet(); break;
      case 'versions': versionsSheet(); break;
      case 'aiPack': aiPackSheet(r || null); break;
      case 'aiPackHouse': aiPackSheet(null); break;
      case 'aiFurnish': if (r) furnishSheet(r); break;
      case 'scanFurn': if (r) scanFurnSheet(r); break;
      case 'matList': if (r) materialsSheet(r); break;
      default: return false;
    }
    return true;
  }
  let pend = 0;
  const watch = () => { const el = document.getElementById('page-rooms'); if (el) new MutationObserver(() => { cancelAnimationFrame(pend); pend = requestAnimationFrame(() => { try { after(); } catch (e) { console.error(e); } }); }).observe(el, { childList: true, subtree: true }); setTimeout(after, 500); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  root.V32 = { aiPlanHtml, aiGuide, importSummary, snapshot, versionsSheet, importSheet, exportDialog, savePathSheet, writeToSavePath, spLabel: () => (SP().mode === 'none' ? '' : spLabel()), zip, packBlob, action, after, syncAll, syncSheet, aiPackSheet, furnishSheet, materialsSheet, scanFurnSheet, roomSpec, promptText, hashOf, placeItems };
})(window);

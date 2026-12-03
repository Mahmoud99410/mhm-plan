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
    lines.push('', ar ? '## المطلوب\nصمّم فرش وديكور هذا المكان بأفضل استغلال للمساحة: اقترح قطع الأثاث بمقاساتها ومكان كل قطعة (الجدار والمسافة من بداية الجدار)، الألوان والخامات، الإضاءة، والستائر والإكسسوارات، مع ترك ممرات حركة لا تقل عن 80 سم وعدم سد الأبواب والشبابيك.'
      : '## Task\nDesign the furniture and decor for this space with the best use of space: propose each piece with its size and position (wall and distance from the wall start), colours and materials, lighting, curtains and accessories. Keep walkways ≥ 80 cm and never block doors or windows.');
    return lines.join('\n');
  }
  function planWithDims(rooms, w, h) {
    const R = root.Report, c = R.planCanvas(rooms, w, h, A().S.unit, t), ctx = c.getContext('2d');
    ctx.fillStyle = '#0f766e'; ctx.font = 'bold 26px system-ui, Tahoma, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('MHM Plan · cm', 16, 12); return c;
  }
  async function packFile(scope, fmtK, r) {
    const C = A(), P = C.P, rooms = scope === 'house' ? P.rooms : [r], spec = houseSpec(rooms), prompt = promptText(spec, scope);
    const base = (scope === 'house' ? P.name : r.name) + ' - AI', rtl = root.I18n.lang === 'ar';
    if (fmtK === 'json') return C.saveOrShare(new Blob([JSON.stringify(Object.assign({ instructions: prompt }, spec), null, 1)], { type: 'application/json' }), base + '.json', 'application/json');
    if (fmtK === 'md') return C.saveOrShare(new Blob([prompt + '\n\n```json\n' + JSON.stringify(spec) + '\n```\n'], { type: 'text/markdown' }), base + '.md', 'text/markdown');
    if (fmtK === 'copy') { try { await navigator.clipboard.writeText(prompt); C.toast('✓ ' + t('copied')); } catch (e) { C.toast('✕'); } return; }
    const plan = planWithDims(rooms, 2000, 1500);
    if (fmtK === 'png') {
      // plan + measurement sheet in one tall picture
      const lines = prompt.split('\n'), H = 1500 + 40 + lines.length * 34, c = document.createElement('canvas'); c.width = 2000; c.height = H; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 2000, H); x.drawImage(plan, 0, 0); x.fillStyle = '#0f172a'; x.font = '24px system-ui, Tahoma, sans-serif'; x.direction = rtl ? 'rtl' : 'ltr'; x.textAlign = rtl ? 'right' : 'left'; x.textBaseline = 'top';
      lines.forEach((ln, i) => { x.font = (ln.startsWith('#') ? 'bold 28px ' : '24px ') + 'system-ui, Tahoma, sans-serif'; x.fillText(ln.replace(/^#+\s*/, ''), rtl ? 1970 : 30, 1530 + i * 34, 1940); });
      return new Promise(res => c.toBlob(bl => { C.saveOrShare(bl, base + '.png', 'image/png'); res(); }, 'image/png'));
    }
    const doc = new root.Report.Doc(rtl, base, 'MHM Plan');
    doc.heading('🤖 ' + (scope === 'house' ? P.name : r.name), 1);
    doc.image(planWithDims(rooms, 1100, 820), 1100, 820);
    for (const s of spec.rooms) {
      doc.heading(s.name + ' — ' + s.floorArea_m2 + ' m² · H ' + s.height_cm, 2);
      doc.table([{ label: t('wall'), w: 1 }, { label: t('length') + ' (cm)', w: 1, num: 1 }], s.walls.map(w => [w.code, w.length_cm]));
      if (s.openings.length) doc.table([{ label: t('item'), w: 1.2 }, { label: t('wall'), w: 0.8, num: 1 }, { label: t('fromRight'), w: 1, num: 1 }, { label: 'W×H', w: 1, num: 1 }, { label: t('sillH'), w: 1, num: 1 }], s.openings.map(o => [t(o.kind), o.wall, o.fromWallStart_cm, o.width_cm + '×' + o.height_cm, o.sill_cm]));
      if (s.furniture.length) doc.table([{ label: t('item'), w: 2 }, { label: 'W×D×H', w: 1.4, num: 1 }, { label: 'x , y', w: 1.2, num: 1 }, { label: '°', w: 0.6, num: 1 }], s.furniture.map(f => [f.name, f.w_cm + '×' + f.d_cm + '×' + f.h_cm, f.x_cm + ' , ' + f.y_cm, f.rotation_deg]));
    }
    doc.newPage(); doc.heading('📝 ' + t('aiPrompt'), 2); prompt.split('\n').forEach(ln => doc.text(ln, { size: 18 }));
    doc.finish(t);
    const blob = root.Report.output(doc, fmtK === 'html' ? 'html' : 'pdf', base, rtl);
    return C.saveOrShare(blob, base + (fmtK === 'html' ? '.html' : '.pdf'), fmtK === 'html' ? 'text/html' : 'application/pdf');
  }
  function aiPackSheet(r) {
    const C = A(); let scope = r ? 'room' : 'house';
    C.sheet('🤖 ' + t('aiPackT'), `<p class="muted small">${t('aiPackIntro')}</p>
      <div class="seg">${r ? `<button data-sc="room" class="on">🚪 ${esc(r.name)}</button>` : ''}<button data-sc="house" class="${r ? '' : 'on'}">🏠 ${t('wholeHouse')}</button></div>
      <div class="dest-grid">
        <button class="dest" data-pk="png"><span>🖼</span><b>${t('fmtImage')}</b><small>PNG · ${t('planPlusDims')}</small></button>
        <button class="dest" data-pk="pdf"><span>📄</span><b>PDF</b><small>${t('planPlusTables')}</small></button>
        <button class="dest" data-pk="html"><span>🌐</span><b>HTML</b><small>${t('openAnywhere')}</small></button>
        <button class="dest" data-pk="json"><span>{ }</span><b>JSON</b><small>${t('forAIexact')}</small></button>
        <button class="dest" data-pk="md"><span>📝</span><b>Markdown</b><small>${t('textPrompt')}</small></button>
        <button class="dest" data-pk="copy"><span>⧉</span><b>${t('copyPrompt')}</b><small>ChatGPT · Claude · Gemini</small></button>
      </div><p class="muted small">${t('aiPackTip')}</p>`, (b) => {
      $$('[data-sc]', b).forEach(x => x.onclick = () => { scope = x.dataset.sc; $$('[data-sc]', b).forEach(y => y.classList.toggle('on', y === x)); });
      $$('[data-pk]', b).forEach(x => x.onclick = async () => { x.disabled = true; try { await packFile(scope, x.dataset.pk, r); } catch (e) { C.toast('✕ ' + (e.message || e)); } x.disabled = false; });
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
  root.V32 = { action, after, syncAll, syncSheet, aiPackSheet, furnishSheet, materialsSheet, scanFurnSheet, roomSpec, promptText, hashOf, placeItems };
})(window);

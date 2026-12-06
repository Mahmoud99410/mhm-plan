// MHM Plan — main application UI
(function () {
  'use strict';
  const G = window.Geom, Q = window.Quant, D = window.Draw;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------------- native helpers ----------------
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = name => { try { return (Cap && ((Cap.Plugins && Cap.Plugins[name]) || (Cap.registerPlugin ? Cap.registerPlugin(name) : null))) || null; } catch (e) { return null; } };
  const Filesystem = plugin('Filesystem'), Share = plugin('Share'), Camera = plugin('Camera');

  // ---------------- settings & storage ----------------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('mhmplan.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('mhmplan.' + k, JSON.stringify(v)); } catch (e) { toast('Storage error'); } },
    del(k) { try { localStorage.removeItem('mhmplan.' + k); } catch (e) { /* ignore */ } },
  };
  const S = Object.assign({ lang: 'ar', theme: 'system', inputMode: 'auto', unit: 'cm', grid: 5, defH: 300, defT: 15, currency: 'JOD',
    colColor: '#f59e0b', colMode: 'uniform', colSize: 40, winW: 120, winH: 130, winSill: 100, doorW: 90, doorH: 210, types: [], calcDefaults: null }, LS.get('settings', {}));
  S.library = Object.assign({ tiles: [], ceramics: [], boards: [], cladding: [], furniture: [], designs: [], veneers: [], gypsum: [] }, S.library || {});
  const darkMQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const themeEff = () => S.theme === 'system' ? (darkMQ && !darkMQ.matches ? 'light' : 'dark') : S.theme;
  const BUILTIN_TYPES = ['room', 'bedroom', 'master', 'kids', 'living', 'guest', 'hall', 'dining', 'kitchen', 'bath', 'office', 'corridor', 'storage', 'laundry', 'balcony', 'garage', 'stairs', 'entrance', 'garden', 'terrace', 'yard', 'other'];
  const OUTDOOR_TYPES = ['entrance', 'garden', 'terrace', 'yard'];
  function typeLabel(id) { if (BUILTIN_TYPES.includes(id)) return t('t_' + id); const c = (S.types || []).find(x => x.id === id); return c ? c.name : (id || ''); }
  function typeOptions(selId) { return BUILTIN_TYPES.map(x => ({ id: x, name: t('t_' + x) })).concat(S.types || []).map(o => `<option value="${esc(o.id)}" ${o.id === selId ? 'selected' : ''}>${esc(o.name)}</option>`).join(''); }
  I18n.set(S.lang);

  function newProject(name) {
    return {
      id: uid(), name: name || t('untitled'), created: Date.now(), updated: Date.now(), nextLabel: 0, rooms: [], calc: S.calcDefaults ? deepMerge(Q.defaults(), clone(S.calcDefaults)) : Q.defaults(),
      v3: { roomId: '', walls: true, windows: true, doors: true, columns: true, furniture: true, lights: true, ceiling: false, labels: true },
      pdf: { summary: true, house: true, roomPlans: true, room3d: true, house3d: true, elev: true, allElev: false, openTable: true, qty: true, cost: true, vOut: true, vTop: false, vIn: true, vCeil: true, tPaint: true, tLight: true, tGyp: true, tFurn: true, tSock: true,
        windows: true, doors: true, columns: true, labels: true, rooms: {} },
    };
  }
  function migrate(p) {
    const d = newProject(p.name);
    p.calc = deepMerge(d.calc, p.calc || {}); p.v3 = Object.assign(d.v3, p.v3 || {}); p.pdf = Object.assign(d.pdf, p.pdf || {});
    p.rooms = p.rooms || []; p.rooms.forEach(r => ensureRoom(r));
    if (p.nextLabel == null) p.nextLabel = p.rooms.reduce((s, r) => s + r.corners.length, 0);
    return p;
  }
  function deepMerge(base, over) {
    for (const k of Object.keys(over || {})) {
      if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && base[k] && typeof base[k] === 'object' && k !== 'sel') base[k] = deepMerge(base[k], over[k]);
      else base[k] = over[k];
    }
    return base;
  }
  let index = LS.get('index', []);
  let P = null;
  function loadProject(id) {
    const p = LS.get('p.' + id, null);
    P = p ? migrate(p) : null;
    if (!P) { P = newProject(); index.unshift({ id: P.id, name: P.name, updated: P.updated }); }
    LS.set('current', P.id); saveProject();
    undoStack = []; redoStack = []; sel = null; planFit = true;
    if (!LS.get('save.' + P.id, null)) LS.set('save.' + P.id, P); // the last copy the user saved on purpose
    dirty = false; updSaveBtn();
  }
  // ---- explicit save: everything is kept automatically, but "save" marks a version you can go back to ----
  let dirty = false;
  function updSaveBtn() { const b = document.getElementById('saveBtn'); if (b) { b.classList.toggle('dirty', dirty); b.title = dirty ? t('unsaved') : t('savedOk'); } }
  function markDirty() { if (!dirty) { dirty = true; updSaveBtn(); } }
  function manualSave(quiet) { saveProject(); LS.set('save.' + P.id, P); dirty = false; updSaveBtn(); if (window.V32) window.V32.snapshot('manual'); if (!quiet) toast('💾 ' + t('savedOk')); }
  function discardChanges() { const s0 = LS.get('save.' + P.id, null); if (s0) { LS.set('p.' + P.id, s0); P = migrate(s0); } dirty = false; updSaveBtn(); renderAll(); }
  // Android back: close what's open first, step back through the app, ask before leaving
  let lastBack = 0;
  function onBack() {
    const wraps = $$('.sheet-wrap'); if (wraps.length) { const w = wraps[wraps.length - 1], x = w.querySelector('.sheet-h [data-close]'); if (x) x.click(); else w.remove(); return; }
    if (mode === 'draw') { mode = 'select'; drawPts = []; preview = null; drawKind = 'room'; renderPlanUI(); drawPlan(); return; }
    if (tab === 'rooms' && roomView) { roomView = null; renderAll(); return; }
    if (tab === 'carp' && carpView) { carpView = null; renderCarp(); return; }
    if (tab !== 'plan') { go('plan'); return; }
    const exit = () => { try { window.Capacitor.Plugins.App.exitApp(); } catch (e) { /* web */ } };
    if (!dirty && Date.now() - lastBack < 2000) { exit(); return; }
    lastBack = Date.now();
    if (!dirty) { sheet('🚪 ' + t('exitApp'), `<p>${t('exitQ')}</p><p class="muted small">${t('pressBackAgain')}</p><div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn danger" id="exYes">${t('exitBtn')}</button></div>`, (b) => { $('#exYes', b).onclick = exit; }); return; }
    sheet('💾 ' + t('unsaved'), `<p>${t('unsavedQ')}</p><div class="col">
      <button class="btn pri" id="exSave">💾 ${t('saveExit')}</button><button class="btn danger" id="exDrop">✕ ${t('exitNoSave')}</button><button class="btn" data-close>${t('cancel')}</button></div>`, (b, close) => {
      $('#exSave', b).onclick = () => { manualSave(true); close(); exit(); };
      $('#exDrop', b).onclick = () => { if (!confirm(t('exitNoSaveQ'))) return; discardChanges(); close(); exit(); };
    });
  }
  let saveTimer = 0;
  function saveProject() {
    P.updated = Date.now();
    const it = index.find(x => x.id === P.id); if (it) { it.name = P.name; it.updated = P.updated; it.status = P.status; it.client = P.client && P.client.name; } else index.unshift({ id: P.id, name: P.name, updated: P.updated });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { LS.set('p.' + P.id, P); LS.set('index', index); try { window.dispatchEvent(new CustomEvent('mhm:saved', { detail: P.id })); } catch (e) { /* */ } }, 150);
  }

  // ---------------- history ----------------
  let undoStack = [], redoStack = [];
  const snap = () => JSON.stringify({ rooms: P.rooms, nextLabel: P.nextLabel });
  const warnKey = () => { try { return P.rooms.map(r => r.lights && r.lights.spots && r.lights.spots.on ? r.name + ':' + window.Lights.check(r).map(w => w.code + w.key).join(',') : '').join('|'); } catch (e) { return ''; } };
  function commit(fn) {
    if (P.locked) { toast('🔒 ' + t('lockedMsg')); renderAll(); return; }
    const w0 = warnKey(); undoStack.push(snap()); if (undoStack.length > 100) undoStack.shift(); redoStack = []; fn(); saveProject(); markDirty(); renderAll();
    const w1 = warnKey(); if (w1 !== w0) { const bad = P.rooms.map(r => [r, r.lights && r.lights.spots && r.lights.spots.on ? window.Lights.check(r) : []]).filter(([, w]) => w.length); if (bad.length) toast('⚠ ' + bad.map(([r, w]) => r.name + ': ' + w.length + ' ' + t('spotWarnShort')).join(' · '), 4500); }
  }
  function undo() { if (!undoStack.length) return; redoStack.push(snap()); Object.assign(P, JSON.parse(undoStack.pop())); fixSel(); saveProject(); renderAll(); }
  function redo() { if (!redoStack.length) return; undoStack.push(snap()); Object.assign(P, JSON.parse(redoStack.pop())); fixSel(); saveProject(); renderAll(); }
  function fixSel() { if (sel && !room(sel)) sel = null; }
  const room = id => P.rooms.find(r => r.id === id);
  // "A" → A,B,C… ; "C1" → C1,C2,C3… ; "7" → 7,8,9…
  function seqLabels(start, n) {
    const m = String(start).match(/^(.*?)(\d+)$/);
    if (m) return Array.from({ length: n }, (_, i) => m[1] + (+m[2] + i));
    const base = String(start).toUpperCase(); let k = 0; for (const ch of base) { if (ch < 'A' || ch > 'Z') { k = -1; break; } k = k * 26 + (ch.charCodeAt(0) - 64); }
    if (k > 0) return Array.from({ length: n }, (_, i) => G.letter(k - 1 + i));
    return Array.from({ length: n }, (_, i) => start + (i + 1));
  }

  // ---------------- units ----------------
  const parse = s => G.parseLen(s, S.inputMode);
  function showVal(cm) {
    if (!isFinite(cm)) return '';
    if (S.inputMode === 'm') return G.fmtNum(cm / 100, 4);
    const s = G.fmtNum(cm, 2);
    if (S.inputMode === 'auto' && s.includes('.') && cm < 30) return s + 'cm';
    return s;
  }
  function hint(cm) { return isFinite(cm) ? '= ' + G.fmtNum(cm, 2) + ' ' + t('cm') + ' = ' + G.fmtNum(cm / 100, 3) + ' ' + t('m') : ''; }
  const fmtL = cm => G.fmtLen(cm, S.unit);
  const money = v => G.fmtNum(v, 2) + ' ' + S.currency;

  // length field html. attrs: data-* string
  function lenField(label, value, attrs, extra) {
    extra = extra || {};
    return `<label class="fld ${extra.cls || ''}"><span>${label}${extra.code ? ` <b class="code">${esc(extra.code)}</b>` : ''}</span>
      <input class="len" inputmode="decimal" autocomplete="off" ${attrs} value="${esc(showVal(value))}" placeholder="${esc(extra.ph || '')}">
      <small class="hint">${isFinite(value) ? hint(value) : (extra.ph ? '' : '')}</small></label>`;
  }
  function numField(label, value, attrs, extra) {
    extra = extra || {};
    return `<label class="fld ${extra.cls || ''}"><span>${label}</span><input type="number" inputmode="decimal" step="any" ${attrs} value="${esc(value)}"></label>`;
  }
  // live conversion hints for every .len input
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.classList && el.classList.contains('len')) {
      const h = el.parentElement.querySelector('.hint'); const v = parse(el.value);
      if (h) { h.textContent = el.value.trim() ? (isFinite(v) ? hint(v) : t('invalid')) : ''; h.classList.toggle('bad', !!el.value.trim() && !isFinite(v)); }
    }
  });

  // ---------------- UI shell ----------------
  let tab = 'plan';
  let sel = null; // selected room id
  let roomView = null; // rooms tab: room id in detail
  function applyChrome() {
    document.documentElement.lang = I18n.lang; document.documentElement.dir = I18n.rtl ? 'rtl' : 'ltr';
    document.body.className = 'theme-' + themeEff();
    $('#projName').textContent = P.name;
    $$('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); const l = b.querySelector('.tl'); if (l) l.textContent = t(b.dataset.label); });
    $$('.page').forEach(p => p.classList.toggle('on', p.id === 'page-' + tab));
    $('#langBtn').textContent = I18n.lang === 'ar' ? 'EN' : 'ع';
  }
  function renderAll() {
    applyChrome();
    if (tab === 'plan') renderPlanUI();
    if (tab === 'rooms') renderRooms();
    if (tab === '3d') render3D(false);
    if (tab === 'qty') renderQty();
    if (tab === 'report') renderReport();
    if (tab === 'carp') renderCarp();
    if (window.ProUI) window.ProUI.after();
  }
  function go(tb) { tab = tb; renderAll(); if (tb === 'plan') requestAnimationFrame(() => { resizePlan(); drawPlan(); }); }

  let toastT = 0;
  function toast(msg, ms) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms || 2600); }

  // bottom sheet / dialog
  function sheet(title, html, onMount, opts) {
    opts = opts || {};
    const wrap = document.createElement('div'); wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet ${opts.wide ? 'wide' : ''}"><div class="sheet-h"><b>${esc(title)}</b><button class="x" data-close>✕</button></div><div class="sheet-b">${html}</div></div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); if (opts.onClose) opts.onClose(); };
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    if (onMount) onMount($('.sheet-b', wrap), close);
    return close;
  }
  function ask(title, label, value, cb, isLen) {
    sheet(title, `${isLen ? lenField(label, value, 'id="askIn"') : `<label class="fld"><span>${esc(label)}</span><input id="askIn" value="${esc(value)}"></label>`}
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="askOk">${t('ok')}</button></div>`, (b, close) => {
      const inp = $('#askIn', b); inp.focus(); inp.select && inp.select();
      const ok = () => { const v = isLen ? parse(inp.value) : inp.value.trim(); if (isLen && !(v > 0)) { toast(t('invalid')); return; } close(); cb(v); };
      $('#askOk', b).onclick = ok; inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    });
  }

  // ---------------- PLAN (2D canvas) ----------------
  const cv = () => $('#planCanvas');
  let view = { scale: 1, ox: 0, oy: 0 }, planFit = true, cw = 0, ch = 0, dpr = 1;
  let mode = 'select', drawPts = [], preview = null, snapOn = true, dimsOn = true, tapAdd = true;
  let hits = [];
  const pal = () => D.PAL[themeEff()] || D.PAL.dark;

  function resizePlan() {
    const c = cv(); if (!c) return; const r = c.parentElement.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1; cw = r.width; ch = r.height;
    c.width = Math.max(1, Math.round(cw * dpr)); c.height = Math.max(1, Math.round(ch * dpr)); c.style.width = cw + 'px'; c.style.height = ch + 'px';
    if (planFit) { fit(); planFit = false; }
  }
  function fit() { view = D.fitView(P.rooms.length ? P.rooms : [{ corners: G.rectCorners(500, 400), wallT: 0 }], cw, ch, 60); }
  function drawPlan() {
    const c = cv(); if (!c || tab !== 'plan') return;
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    D.drawGrid(ctx, view, cw, ch, pal(), S.grid);
    hits = []; drawHits = []; labelHits = []; opHits = [];
    let opCodes = null; if (selOp) { const rr = room(selOp.roomId), op = rr && rr.openings.find(o => o.id === selOp.id); if (op) opCodes = codesFor(rr, op); else selOp = null; }
    D.drawRooms(ctx, view, P.rooms, { pal: pal(), selectedId: sel, dims: dimsOn, unit: S.unit, hit: hits, handles: mode === 'select',
      colColor: S.colColor, colMode: S.colMode, colSize: S.colSize, labelHit: labelHits, imgCache, selFurn, lights: lightsOn || ceilView, ceilingView: ceilView, selOp, opCodes, opHit: opHits, selTablo });
    if (mode !== 'draw') return;
    const p = pal();
    if (drawPts.length) {
      ctx.strokeStyle = p.wallSel; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.beginPath();
      drawPts.forEach((q, i) => { const s = D.toS(view, q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      if (preview) { const s = D.toS(view, preview); ctx.lineTo(s.x, s.y); }
      ctx.stroke();
      if (drawPts.length >= 3 && !preview) { const a = D.toS(view, drawPts[drawPts.length - 1]), b = D.toS(view, drawPts[0]); ctx.setLineDash([6, 6]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); }
      for (let i = 1; i < drawPts.length; i++) { const box = segLabel(ctx, drawPts[i - 1], drawPts[i]); if (box) drawHits.push({ seg: i, box }); }
      if (preview) segLabel(ctx, drawPts[drawPts.length - 1], preview, true);
      drawPts.forEach((q, i) => {
        const s = D.toS(view, q), col = S.colMode === 'distinct' ? D.COLS[(P.nextLabel + i) % D.COLS.length] : S.colColor;
        ctx.fillStyle = col; ctx.fillRect(s.x - 12, s.y - 12, 24, 24); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(s.x - 12, s.y - 12, 24, 24);
        ctx.fillStyle = '#111827'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(G.letter(P.nextLabel + i), s.x, s.y + 0.5);
        if (i === 0 && drawPts.length >= 3) { ctx.beginPath(); ctx.arc(s.x, s.y, 20, 0, 7); ctx.strokeStyle = p.label; ctx.lineWidth = 2.5; ctx.stroke(); }
      });
    } else if (preview) { const s = D.toS(view, preview); ctx.fillStyle = S.colColor; ctx.fillRect(s.x - 10, s.y - 10, 20, 20); }
  }
  let selTablo = null;
  let drawHits = [], labelHits = [], selFurn = null, lightsOn = true, ceilView = false, selOp = null, opHits = [];
  function segLabel(ctx, a, b, live) {
    const L = G.dist(a, b); if (L < 1) return null;
    const s = D.toS(view, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
    return D.pill(ctx, (live ? '' : '✎ ') + fmtL(L) + (live ? '  ∠' + ang + '°' : ''), s.x, s.y - 16, '#111827', pal().dim, 'bold 13px system-ui');
  }

  const DIRS = [['↖', 135], ['↑', 90], ['↗', 45], ['←', 180], ['', null], ['→', 0], ['↙', 225], ['↓', 270], ['↘', 315]];
  function renderPlanUI() {
    $('#planTools').classList.toggle('wrap', mode === 'draw');
    $('#planTools').innerHTML = mode === 'draw' ? `
      <div class="drawbar">
        <div class="row nomg"><button class="tb" data-a="cancelDraw">✕ ${t('cancel')}</button><button class="tb" data-a="undoPt" ${drawPts.length ? '' : 'disabled'}>↶</button><button class="tb ${tapAdd ? 'on' : ''}" data-a="tapAdd">👆 ${t('tapAdd')}</button>
          <span class="grow"></span>${drawKind === 'mag' ? `<b class="ledtag">🧲 ${t('magDraw')}</b>` : drawKind === 'led' ? `<b class="ledtag">💡 ${t('ledLineDraw')}</b>` : drawKind === 'gyp' ? `<b class="ledtag">🔲 ${t('gypDraw')}</b>` : ''}<button class="tb pri" data-a="finishDraw" ${drawPts.length >= (drawKind === 'led' || drawKind === 'mag' ? 2 : 3) ? '' : 'disabled'}>✓ ${t('finish')}</button></div>
        <div class="row nomg"><label class="fld nomg seglen"><input class="len" id="segLen" inputmode="decimal" placeholder="${t('nextLen')}"><small class="hint"></small></label>
          <div class="dpad" dir="ltr">${DIRS.map(([s, a]) => a == null ? '<span class="dc">⌖</span>' : `<button class="tb" data-dir="${a}">${s}</button>`).join('')}</div></div>
        ${(drawKind === 'gyp' || drawKind === 'led' || drawKind === 'mag') && !drawPts.length ? (() => { const rr = room(sel) || P.rooms[0]; if (!rr) return ''; const W = G.walls(rr); return `<div class="row nomg startrow"><span class="small"><b>${t('startPoint')}</b> (${esc(rr.name)})</span>
          <label class="fld nomg"><span class="small">${t('fromWallX')} ${W[W.length - 1].code}</span><input class="len" id="gsU" inputmode="decimal" value="60"></label>
          <label class="fld nomg"><span class="small">${t('fromWallX')} ${W[0].code}</span><input class="len" id="gsV" inputmode="decimal" value="60"></label>
          <button class="tb pri" data-a="gypStart">⌖ ${t('setStart')}</button></div>`; })() : ''}
      </div>` : `
      <button class="tb pri" data-a="newRoom">＋ ${t('addRoom')}</button>
      <button class="tb" data-a="startDraw">✎ ${t('draw')}</button>
      <button class="tb" data-a="scan">📷 ${t('fromPhoto')}</button>
      <button class="tb" data-a="arScan">📡 ${t('arScanShort')}</button>
      <button class="tb" data-a="planSnap" ${P.rooms.length ? '' : 'disabled'}>📷</button>
      <button class="tb" data-a="undo" ${undoStack.length ? '' : 'disabled'}>↶</button>
      <button class="tb" data-a="redo" ${redoStack.length ? '' : 'disabled'}>↷</button>
      <button class="tb" data-a="fit">⤢</button>
      <button class="tb ${snapOn ? 'on' : ''}" data-a="snap">🧲</button>
      <button class="tb ${dimsOn ? 'on' : ''}" data-a="dims">📏</button>
      <button class="tb ${lightsOn ? 'on' : ''}" data-a="lightsL">💡</button>
      <button class="tb ${ceilView ? 'on' : ''}" data-a="ceilView">⬜ ${t('ceilingViewShort')}</button>
      ${ceilView ? `<button class="tb pri" data-a="gypDraw">✎🔲 ${t('gypDraw')}</button><button class="tb" data-a="gypLib">📚 ${t('gypLib')}</button><button class="tb pri" data-a="ledDraw">✎💡 ${t('ledLineDraw')}</button>` : ''}`;
    $('#planHint').textContent = mode === 'draw' ? t('drawHint2') : t('selectHint2');
    const r = sel && room(sel);
    const so = selOp && room(selOp.roomId), sop = so && so.openings.find(o => o.id === selOp.id);
    if (sop && mode === 'select') {
      const c = codesFor(so, sop), st = S.grid || 5;
      $('#selPanel').innerHTML = `<div class="selbar opbar"><b>${c.name}</b><span>${G.fmtNum(sop.width)}×${G.fmtNum(sop.height)} · ↑${G.fmtNum(sop.top)} ↓${G.fmtNum(sop.bottom)}</span><span class="grow"></span><button class="tb" data-a="opClose">✕</button>
        <div class="oprow"><button class="tb" data-a="opNudge" data-d="-${st}">◀ ${c.right} −${st}</button><button class="tb opv" data-a="opSet" data-k="right">${c.right} = <b>${G.fmtNum(sop.right, 1)}</b></button>
        <button class="tb opv" data-a="opSet" data-k="width">↔ <b>${G.fmtNum(sop.width, 1)}</b></button><button class="tb opv" data-a="opSet" data-k="left">${c.left} = <b>${G.fmtNum(sop.left, 1)}</b></button>
        <button class="tb" data-a="opNudge" data-d="${st}">${c.right} +${st} ▶</button></div>
        <div class="oprow"><button class="tb" data-a="opSet" data-k="bottom">↓ ${t('fromFloorShort')} ${G.fmtNum(sop.bottom, 1)}</button><button class="tb" data-a="opSet" data-k="height">↕ ${G.fmtNum(sop.height, 1)}</button><button class="tb" data-a="opFull">✎ ${t('allDetails')}</button><button class="tb danger" data-a="opDel">🗑</button></div></div>`;
      requestAnimationFrame(() => { resizePlan(); drawPlan(); }); return;
    }
    $('#selPanel').innerHTML = r && mode === 'select' ? `<div class="selbar"><b>${esc(r.name)}</b><span>${typeLabel(r.type)} · ${G.fmtNum(G.area(r.corners) / 10000)} m² · ↕ ${fmtL(r.height)}</span>
      <span class="grow"></span>${ceilView ? `<button class="tb pri" data-a="addTabloPlan">🔲 ${t('addTablo')}</button><button class="tb pri" data-a="gypDraw">✎🔲 ${t('gypDraw')}</button><button class="tb" data-a="gypLib">📚 ${t('gypLib')}</button><button class="tb pri" data-a="ledDraw">✎💡 ${t('ledLineDraw')}</button>` : `<button class="tb pri" data-a="addFurnPlan">🛋 ${t('addFurnShort')}</button>`}<button class="tb" data-a="addSockPlan">🔌</button><button class="tb" data-a="roomDetails">☰ ${t('details')}</button><button class="tb" data-a="room3d">🧊 3D</button><button class="tb danger" data-a="delRoom">🗑</button></div>` : '';
    requestAnimationFrame(() => { resizePlan(); drawPlan(); });
  }

  // ---- hit tests (world coords) ----
  function opQuad(r, op) {
    const w = G.walls(r)[op.wall]; if (!w) return null;
    const u = { x: (w.b.x - w.a.x) / w.length, y: (w.b.y - w.a.y) / w.length }, n = G.outward(w.a, w.b), t0 = r.wallT || 0;
    const p0 = { x: w.a.x + u.x * op.right, y: w.a.y + u.y * op.right }, p1 = { x: p0.x + u.x * op.width, y: p0.y + u.y * op.width };
    const pad = 12 / view.scale;
    return [{ x: p0.x - n.x * pad, y: p0.y - n.y * pad }, { x: p1.x - n.x * pad, y: p1.y - n.y * pad }, { x: p1.x + n.x * (t0 + pad), y: p1.y + n.y * (t0 + pad) }, { x: p0.x + n.x * (t0 + pad), y: p0.y + n.y * (t0 + pad) }];
  }
  function hitOpening(w) {
    for (const r of [...P.rooms].reverse()) for (const op of r.openings) { const q = opQuad(r, op); if (q && G.pointInPoly(w, q)) return { r, op }; }
    return null;
  }
  function hitWall(w) {
    const tol = 14 / view.scale;
    let best = null;
    for (const r of [...P.rooms].reverse()) G.walls(r).forEach((wl, i) => {
      const u = { x: (wl.b.x - wl.a.x) / wl.length, y: (wl.b.y - wl.a.y) / wl.length }, n = G.outward(wl.a, wl.b);
      const dx = w.x - wl.a.x, dy = w.y - wl.a.y, along = dx * u.x + dy * u.y, across = dx * n.x + dy * n.y;
      if (along < 0 || along > wl.length) return;
      if (across < -tol || across > (r.wallT || 0) + tol) return;
      const d = Math.abs(across - (r.wallT || 0) / 2);
      if (!best || d < best.d) best = { r, wall: i, d, along };
    });
    return best;
  }

  // pointer handling
  const ptrs = new Map(); let gesture = null;
  function local(e) { const r = cv().getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function snapPoint(w, from, skipIdx) {
    const R = 16 / view.scale;
    for (const r of P.rooms) for (const c of r.corners) if (G.dist(w, c) < R) return { p: { x: c.x, y: c.y } };
    if (!snapOn) return { p: { x: G.r2(w.x), y: G.r2(w.y) } };
    if (from) {
      const p = G.snapFrom(from, w, S.grid, true);
      // also align with the first point so closing is exact
      if (drawPts.length >= 2 && skipIdx == null) { const f = drawPts[0]; if (Math.abs(p.x - f.x) * view.scale < 10) p.x = f.x; if (Math.abs(p.y - f.y) * view.scale < 10) p.y = f.y; }
      return { p };
    }
    return { p: G.snapGrid(w, S.grid) };
  }
  const inBox = (s, b) => s.x >= b.x - 6 && s.x <= b.x + b.w + 6 && s.y >= b.y - 6 && s.y <= b.y + b.h + 6;
  function onDown(e) {
    cv().setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, local(e));
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: Object.assign({}, view) }; preview = null; drawPlan(); return; }
    if (ptrs.size > 2) return;
    const s = local(e), w = D.toW(view, s);
    if (P.locked) { gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false, tech: w }; return; } // technician mode: look, measure, no edits
    if (mode === 'draw') {
      // 1) yellow length label → edit that side
      const dh = drawHits.find(h => inBox(s, h.box));
      if (dh) { gesture = { type: 'segTap', seg: dh.seg, s }; return; }
      // 2) existing point → drag it (tap on first point closes)
      const k = drawPts.findIndex(q => { const qs = D.toS(view, q); return Math.hypot(qs.x - s.x, qs.y - s.y) < 22; });
      if (k >= 0) { gesture = { type: 'dpoint', k, s, moved: false, orig: Object.assign({}, drawPts[k]) }; return; }
      // 3) empty space → place a new point (drag to aim before releasing)
      if (!tapAdd) { gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false }; return; }
      gesture = { type: 'place', s }; preview = snapPoint(w, drawPts[drawPts.length - 1]).p; drawPlan(); return;
    }
    const r = sel && room(sel);
    if (r) {
      const k = r.corners.findIndex(c => { const cs = D.toS(view, c); return Math.hypot(cs.x - s.x, cs.y - s.y) < 20; });
      if (k >= 0) { gesture = { type: 'corner', k, s, before: snap(), moved: false }; return; }
    }
    const oh = opHits.find(b => inBox(s, b.box));
    if (oh) { gesture = { type: 'opDim', k: oh.k, s }; return; }
    const h = hits.find(b => inBox(s, b.box));
    if (h) { gesture = { type: 'dimTap', h, s }; return; }
    const lh = labelHits.find(q => Math.hypot(q.x - s.x, q.y - s.y) < 14);
    if (lh) { gesture = { type: 'labelTap', lh, s }; return; }
    if (ceilView) for (const rr of P.rooms) for (const ln of rr.ledLines || []) {
      const n = ln.pts.length, segs = ln.closed ? n : n - 1;
      for (let i = 0; i < segs; i++) { const a = D.toS(view, ln.pts[i]), b2 = D.toS(view, ln.pts[(i + 1) % n]); const dx = b2.x - a.x, dy = b2.y - a.y, L2 = dx * dx + dy * dy || 1; let tt = ((s.x - a.x) * dx + (s.y - a.y) * dy) / L2; tt = Math.max(0, Math.min(1, tt)); if (Math.hypot(s.x - a.x - tt * dx, s.y - a.y - tt * dy) < 12) { gesture = { type: 'ledTap', r: rr, ln, s }; return; } }
    }
    if (ceilView) for (const rr of [...P.rooms].reverse()) {
      const it = [...(rr.ceilItems || [])].reverse().find(q => G.pointInPoly(w, window.Ceil.tabloOutline(q).outer));
      if (it) { selTablo = it.id; sel = rr.id; gesture = { type: 'tablo', s, r: rr, it, w0: w, ox: it.x, oy: it.y, before: snap(), moved: false }; drawPlan(); return; }
    }
    for (const rr of ceilView ? [] : [...P.rooms].reverse()) {
      const under = [...(rr.furniture || [])].reverse().filter(f => G.pointInPoly(w, D.furnCorners(f)));
      const f = under.find(f => f.id === selFurn) || under[0];
      // first tap only selects; a piece moves only when it is already selected (no accidental moves while panning)
      if (f && f.id !== selFurn) { selFurn = f.id; sel = rr.id; gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false, selOnly: true }; drawPlan(); toast('✋ ' + esc(f.name) + ' — ' + t('dragToMove'), 1600); return; }
      if (f) { sel = rr.id; gesture = { type: 'furn', s, r: rr, f, w0: w, ox: f.x, oy: f.y, before: snap(), moved: false }; drawPlan(); return; }
    }
    selFurn = null;
    const ho = hitOpening(w);
    if (ho) { sel = ho.r.id; const wl = G.walls(ho.r)[ho.op.wall]; const u = { x: (wl.b.x - wl.a.x) / wl.length, y: (wl.b.y - wl.a.y) / wl.length };
      gesture = { type: 'op', s, r: ho.r, op: ho.op, grab: ((w.x - wl.a.x) * u.x + (w.y - wl.a.y) * u.y) - ho.op.right, before: snap(), moved: false }; return; }
    const hw = hitWall(w);
    if (hw) { gesture = { type: 'wallTap', s, hw }; return; }
    const hitRoom = [...P.rooms].reverse().find(rr => G.pointInPoly(w, rr.corners));
    if (hitRoom) {
      if (sel !== hitRoom.id) { sel = hitRoom.id; renderPlanUI(); gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false }; return; } // first tap selects; dragging a selected room moves it
      gesture = { type: 'room', s, w0: w, orig: clone(hitRoom.corners), origF: (hitRoom.furniture || []).map(f => ({ x: f.x, y: f.y })), origT: (hitRoom.ceilItems || []).map(it => ({ x: it.x, y: it.y })), origL: (hitRoom.ledLines || []).map(l => clone(l.pts)), before: snap(), moved: false }; renderPlanUI(); return;
    }
    gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false };
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId)) { if (mode === 'draw' && e.pointerType === 'mouse' && drawPts.length) { preview = snapPoint(D.toW(view, local(e)), drawPts[drawPts.length - 1]).p; drawPlan(); } return; }
    ptrs.set(e.pointerId, local(e));
    if (!gesture) return;
    if (gesture.type === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = d / (gesture.d || 1), v0 = gesture.v, sc = Math.max(0.02, Math.min(20, v0.scale * k)), wm = D.toW(v0, gesture.m);
      view = { scale: sc, ox: m.x - wm.x * sc, oy: m.y + wm.y * sc }; drawPlan(); return;
    }
    const s = local(e), w = D.toW(view, s);
    const moved = Math.hypot(s.x - gesture.s.x, s.y - gesture.s.y) > 8;
    if (moved) gesture.moved = true;
    const g = gesture;
    if (g.type === 'place') { preview = snapPoint(w, drawPts[drawPts.length - 1]).p; drawPlan(); }
    else if (g.type === 'dpoint' && g.moved) { const prev = drawPts[g.k - 1]; drawPts[g.k] = snapPoint(w, prev, g.k).p; drawPlan(); }
    else if (g.type === 'pan') { view = { scale: view.scale, ox: g.v.ox + s.x - g.s.x, oy: g.v.oy + s.y - g.s.y }; drawPlan(); }
    else if (g.type === 'room' && g.moved) {
      const r = room(sel); let dx = w.x - g.w0.x, dy = w.y - g.w0.y;
      if (snapOn) { dx = Math.round(dx / S.grid) * S.grid; dy = Math.round(dy / S.grid) * S.grid; }
      r.corners = g.orig.map(p => ({ x: G.r2(p.x + dx), y: G.r2(p.y + dy) }));
      (r.furniture || []).forEach((f, i) => { const o = g.origF[i]; if (o) { f.x = G.r2(o.x + dx); f.y = G.r2(o.y + dy); } });
      (r.ceilItems || []).forEach((it, i) => { const o = g.origT[i]; if (o) { it.x = G.r2(o.x + dx); it.y = G.r2(o.y + dy); } });
      (r.ledLines || []).forEach((l, i) => { const o = g.origL[i]; if (o) l.pts = o.map(p => ({ x: G.r2(p.x + dx), y: G.r2(p.y + dy) })); });
      drawPlan();
    } else if (g.type === 'corner' && g.moved) {
      const r = room(sel), n = r.corners.length; const p = snapPoint(w).p;
      for (const nb of [r.corners[(g.k + n - 1) % n], r.corners[(g.k + 1) % n]]) { if (Math.abs(p.x - nb.x) * view.scale < 10) p.x = nb.x; if (Math.abs(p.y - nb.y) * view.scale < 10) p.y = nb.y; }
      r.corners[g.k] = p; drawPlan();
    } else if (g.type === 'tablo' && g.moved) {
      let dx = w.x - g.w0.x, dy = w.y - g.w0.y; if (snapOn) { dx = Math.round(dx / S.grid) * S.grid; dy = Math.round(dy / S.grid) * S.grid; }
      const c = clampTablo(g.r, g.it, g.ox + dx, g.oy + dy); g.it.x = c.x; g.it.y = c.y; drawPlan();
    } else if (g.type === 'furn' && g.moved) {
      let dx = w.x - g.w0.x, dy = w.y - g.w0.y; if (snapOn) { dx = Math.round(dx / S.grid) * S.grid; dy = Math.round(dy / S.grid) * S.grid; }
      const c = clampFurn(g.r, g.f, g.ox + dx, g.oy + dy); g.f.x = c.x; g.f.y = c.y; drawPlan();
    } else if (g.type === 'op' && g.moved) {
      const wl = G.walls(g.r)[g.op.wall], u = { x: (wl.b.x - wl.a.x) / wl.length, y: (wl.b.y - wl.a.y) / wl.length };
      let right = (w.x - wl.a.x) * u.x + (w.y - wl.a.y) * u.y - g.grab;
      if (snapOn) right = Math.round(right / S.grid) * S.grid;
      right = Math.max(0, Math.min(wl.length - g.op.width, right));
      g.op.right = G.r2(right); g.op.left = G.r2(wl.length - right - g.op.width); if (g.op.auto) { delete g.op.auto.right; delete g.op.auto.left; }
      drawPlan(); showOpTip(g.r, g.op);
    }
  }
  function showOpTip(r, op) {
    const c = codesFor(r, op);
    $('#planHint').textContent = `${c.name}:  ${c.right} = ${G.fmtNum(op.right, 1)}  ·  ${c.left} = ${G.fmtNum(op.left, 1)}`;
  }
  function onUp(e) {
    ptrs.delete(e.pointerId);
    if (!gesture) return;
    const g = gesture;
    if (g.type === 'pinch') { if (ptrs.size === 0) gesture = null; return; }
    gesture = null;
    if (g.type === 'place' && preview) {
      const p = preview; preview = null;
      const last = drawPts[drawPts.length - 1];
      if (drawPts.length >= 3 && G.dist(p, drawPts[0]) * view.scale < 22) { finishDraw(true); return; }
      if (!last || G.dist(last, p) >= 1) drawPts.push(p);
      renderPlanUI();
    } else if (g.type === 'dpoint') {
      if (!g.moved) { if (g.k === 0 && drawPts.length >= 3) { finishDraw(); return; } segSheet(g.k); }
      else renderPlanUI();
    } else if (g.type === 'segTap') segSheet(g.seg);
    else if (g.type === 'pan' && !g.moved && g.tech) { if (window.ProUI) window.ProUI.techTap(g.tech, view); }
    else if (g.type === 'pan' && !g.moved && g.selOnly) renderPlanUI();
    else if (g.type === 'pan' && !g.moved) { if ((sel || selOp) && mode === 'select') { sel = null; selOp = null; renderPlanUI(); } }
    else if (g.type === 'room') { if (g.moved) { pushBefore(g.before); saveProject(); } renderPlanUI(); }
    else if (g.type === 'corner') {
      if (g.moved) { const r = room(sel); if (G.signedArea(r.corners) < 0) { r.corners = JSON.parse(g.before).rooms.find(x => x.id === sel).corners; toast(t('invalid')); } else { pushBefore(g.before); saveProject(); } }
      renderPlanUI();
    } else if (g.type === 'dimTap') {
      const r = room(g.h.roomId), w = G.walls(r)[g.h.wall]; sel = r.id;
      ask(t('wall') + ' ' + w.code, t('editLen'), w.length, v => commit(() => { r.corners = G.setWallLength(r.corners, g.h.wall, v); }), true);
      renderPlanUI();
    } else if (g.type === 'op') {
      selOp = { roomId: g.r.id, id: g.op.id }; selFurn = null;
      if (g.moved) { pushBefore(g.before); saveProject(); toast(t('moveOp')); }
      renderPlanUI();
    } else if (g.type === 'opDim') { opSetValue(g.k);
    } else if (g.type === 'ledTap') { ledLineSheet(g.r, g.ln);
    } else if (g.type === 'tablo') {
      if (g.moved) { pushBefore(g.before); saveProject(); renderPlanUI(); } else tabloSheet(g.r, g.it);
    } else if (g.type === 'furn') {
      if (g.moved) { bindWall(g.r, g.f); pushBefore(g.before); saveProject(); renderPlanUI(); } else furnSheet(g.r, g.f);
    } else if (g.type === 'labelTap') {
      const r = room(g.lh.roomId); sel = r.id;
      ask(t('cornerLabel'), t('cornerLabel'), r.labels[g.lh.i], v => { if (!v) return; commit(() => { r.labels[g.lh.i] = v.slice(0, 6); }); });
    } else if (g.type === 'wallTap') { sel = g.hw.r.id; renderPlanUI(); wallSheet(g.hw.r, g.hw.wall, g.hw.along); }
  }
  // edit one distance of the selected opening; the opposite distance follows so the wall still adds up
  function opSetValue(k) {
    const r = room(selOp.roomId), op = r.openings.find(o => o.id === selOp.id), L = G.walls(r)[op.wall].length, c = codesFor(r, op);
    const label = { right: c.right, left: c.left, width: t('opWidth'), height: t('opHeight'), bottom: t('fromFloor') }[k];
    ask(c.name + ' — ' + label, label, op[k], v => {
      if (k === 'right' && v + op.width > L) return toast(t('negative')); if (k === 'left' && v + op.width > L) return toast(t('negative'));
      if (k === 'width' && op.right + v > L) return toast(t('negative')); if ((k === 'height' && op.bottom + v > r.height) || (k === 'bottom' && v + op.height > r.height)) return toast(t('negative'));
      commit(() => {
        if (k === 'right') { op.right = v; op.left = G.r2(L - v - op.width); }
        if (k === 'left') { op.left = v; op.right = G.r2(L - v - op.width); }
        if (k === 'width') { op.width = v; op.left = G.r2(L - op.right - v); }
        if (k === 'height') { op.height = v; op.top = G.r2(r.height - op.bottom - v); }
        if (k === 'bottom') { op.bottom = v; op.top = G.r2(r.height - v - op.height); }
        op.auto = {};
      });
    }, true);
  }
  function pushBefore(before) { undoStack.push(before); redoStack = []; markDirty(); }
  function onWheel(e) {
    e.preventDefault(); const s = local(e), k = Math.exp(-e.deltaY * 0.0015), wm = D.toW(view, s);
    const sc = Math.max(0.02, Math.min(20, view.scale * k)); view = { scale: sc, ox: s.x - wm.x * sc, oy: s.y + wm.y * sc }; drawPlan();
  }

  // wall tapped in the plan → quick actions
  function wallSheet(r, i, along) {
    const w = G.walls(r)[i];
    sheet(r.name + ' — ' + t('wall') + ' ' + w.code, `<p><b>${fmtL(w.length)}</b> × ${fmtL(r.height)}</p>
      <div class="row"><button class="btn pri" data-x="window">${t('addWindow')}</button><button class="btn pri" data-x="door">${t('addDoor')}</button>
      <button class="btn" data-x="sock">🔌 ${t('addSocket')}</button><button class="btn" data-x="len">✎ ${t('editLen')}</button><button class="btn" data-x="elev">▭ ${t('elevation')}</button></div>`, (b, close) => {
      $$('[data-x]', b).forEach(btn => btn.onclick = () => {
        close(); const x = btn.dataset.x;
        if (x === 'elev') elevationSheet(r, i);
        else if (x === 'sock') socketSheet(r, null, i, along);
        else if (x === 'len') ask(t('wall') + ' ' + w.code, t('editLen'), w.length, v => commit(() => { r.corners = G.setWallLength(r.corners, i, v); }), true);
        else openingForm(r, i, x, null, along);
      });
    });
  }

  // edit a drawn side: length + direction (moves all following points)
  function segSheet(k) {
    if (k < 1 || k >= drawPts.length) { if (k === 0) toast(t('selectHint2').split('•')[0]); return; }
    const a = drawPts[k - 1], b0 = drawPts[k];
    let ang = Math.round(Math.atan2(b0.y - a.y, b0.x - a.x) * 180 / Math.PI); if (ang < 0) ang += 360;
    sheet(t('editSeg') + ' ' + G.letter(P.nextLabel + k - 1) + G.letter(P.nextLabel + k), `
      ${lenField(t('length'), G.dist(a, b0), 'id="sgL"')}
      <p class="muted">${t('direction')}</p>
      <div class="dpad big" dir="ltr">${DIRS.map(([s, d]) => d == null ? '<span class="dc">⌖</span>' : `<button class="tb ${d === ang ? 'on' : ''}" data-d="${d}">${s}</button>`).join('')}</div>
      ${numField(t('angleDeg'), ang, 'id="sgA"')}
      <div class="row"><button class="btn danger" id="sgDel">🗑 ${t('delPoint')}</button><span class="grow"></span><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="sgOk">${t('apply')}</button></div>`, (b, close) => {
      $$('[data-d]', b).forEach(btn => btn.onclick = () => { $('#sgA', b).value = btn.dataset.d; $$('[data-d]', b).forEach(x => x.classList.toggle('on', x === btn)); });
      $('#sgDel', b).onclick = () => { drawPts.splice(k, 1); close(); renderPlanUI(); };
      $('#sgOk', b).onclick = () => {
        const L = parse($('#sgL', b).value), A = parseFloat($('#sgA', b).value);
        if (!(L > 0) || !isFinite(A)) { toast(t('invalid')); return; }
        const nb = { x: G.r2(a.x + Math.cos(A * Math.PI / 180) * L), y: G.r2(a.y + Math.sin(A * Math.PI / 180) * L) };
        const dx = nb.x - b0.x, dy = nb.y - b0.y;
        for (let j = k; j < drawPts.length; j++) drawPts[j] = { x: G.r2(drawPts[j].x + dx), y: G.r2(drawPts[j].y + dy) };
        close(); renderPlanUI();
      };
    });
  }

  let drawKind = 'room';
  function finishDraw(closed) {
    if (drawKind === 'mag') {
      if (drawPts.length < 2) { toast(t('tooFew')); return; }
      const pts = drawPts.slice(); mode = 'select'; drawPts = []; preview = null; drawKind = 'room';
      const rr = P.rooms.find(x => G.pointInPoly(pts[0], x.corners)) || (sel && room(sel)) || P.rooms[0];
      if (!rr) { renderPlanUI(); return; }
      ensureRoom(rr); commit(() => { rr.magLines = rr.magLines || []; rr.magLines.push({ id: uid(), pts, closed: !!closed }); rr.lights.magnetic.on = true; rr.lights.magnetic.layout = 'drawn'; sel = rr.id; });
      toast('✓ ' + t('magnetic')); return;
    }
    if (drawKind === 'led') {
      if (drawPts.length < 2) { toast(t('tooFew')); return; }
      const pts = drawPts.slice(); mode = 'select'; drawPts = []; preview = null; drawKind = 'room';
      const rr = P.rooms.find(x => G.pointInPoly(pts[0], x.corners)) || (sel && room(sel)) || P.rooms[0];
      if (!rr) { renderPlanUI(); return; }
      ensureRoom(rr); const ln = { id: uid(), pts, closed: !!closed, color: 'warm', width: 3 };
      commit(() => { rr.ledLines.push(ln); sel = rr.id; });
      ledLineSheet(rr, ln); return;
    }
    if (drawKind === 'gyp') {
      if (drawPts.length < 3) { toast(t('tooFew')); return; }
      const pts = drawPts.slice(); mode = 'select'; drawPts = []; preview = null; drawKind = 'room';
      const rr = P.rooms.find(x => G.pointInPoly(G.centroid(pts), x.corners)) || (sel && room(sel)) || P.rooms[0];
      renderPlanUI(); if (!rr) return; ensureRoom(rr);
      const it = Object.assign(gypItemFromPts(pts), { id: uid(), drop: 25, thick: 10, color: '', led: { on: true, color: 'warm' }, spots: { n: 0 } });
      tabloSheet(rr, null, it); return;
    }
    if (drawPts.length < 3) { toast(t('tooFew')); return; }
    const pts = drawPts.slice(); mode = 'select'; drawPts = []; preview = null;
    renderPlanUI(); roomForm(null, { corners: pts });
  }
  // world polygon (cm) → custom gypsum piece: centre + size + normalised outline
  function startGypDraw() {
    if (!P.rooms.length) { toast(t('noRooms')); return; }
    $$('.sheet-wrap').forEach(w => w.remove());
    if (tab !== 'plan') go('plan');
    mode = 'draw'; drawKind = 'gyp'; drawPts = []; preview = null; ceilView = true; renderPlanUI(); drawPlan(); toast(t('gypDrawHint'));
  }
  function gypItemFromPts(pts) {
    let q = pts.slice(); if (G.signedArea(q) < 0) q.reverse();
    const xs = q.map(p => p.x), ys = q.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = Math.max(1, x1 - x0), d = Math.max(1, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return { shape: 'custom', x: G.r2(cx), y: G.r2(cy), rot: 0, w: G.r2(w), d: G.r2(d), pts: q.map(p => [+((p.x - cx) / w).toFixed(4), +((p.y - cy) / d).toFixed(4)]), hp: [] };
  }
  function ledLineSheet(r, ln) {
    const L = ln.closed ? G.perimeter(ln.pts) : ln.pts.reduce((a, p, i) => i ? a + G.dist(ln.pts[i - 1], p) : 0, 0);
    sheet('💡 ' + t('ledLine'), `<p class="calcinfo">${t('ledLength')}: <b>${G.fmtNum(L / 100)} m</b> · ${ln.closed ? t('closedLine') : t('openLine')}</p>
      <div class="pal">${LIGHT_COLORS.map(([v, c]) => `<button class="swatch ${ln.color === v ? 'on' : ''}" data-llc="${v}" style="background:${c}"></button>`).join('')}</div>
      ${lenField(t('slotWidth'), ln.width || 3, 'id="llW"')}
      <div class="row end"><button class="btn danger" id="llDel">🗑</button><button class="btn pri" id="llOk">${t('save')}</button></div>`, (b, close) => {
      let col = ln.color;
      $$('[data-llc]', b).forEach(x => x.onclick = () => { col = x.dataset.llc; $$('[data-llc]', b).forEach(y => y.classList.toggle('on', y === x)); });
      $('#llDel', b).onclick = () => { close(); commit(() => { r.ledLines = r.ledLines.filter(x => x.id !== ln.id); }); };
      $('#llOk', b).onclick = () => { const w = parse($('#llW', b).value); close(); commit(() => { const x = r.ledLines.find(q => q.id === ln.id); if (x) { x.color = col; if (w > 0) x.width = w; } }); };
    });
  }
  // typed length + arrow direction
  function addSegment(dirDeg) {
    const inp = $('#segLen'); const L = parse(inp.value);
    if (!(L > 0)) { toast(t('typeLenFirst')); inp.focus(); return; }
    if (!drawPts.length) drawPts.push(freeOrigin());
    const last = drawPts[drawPts.length - 1];
    let ang = dirDeg;
    if (ang == null) { if (drawPts.length >= 2) { const p = drawPts[drawPts.length - 2]; ang = Math.atan2(last.y - p.y, last.x - p.x) * 180 / Math.PI + 90; } else ang = 0; }
    const np = { x: G.r2(last.x + Math.cos(ang * Math.PI / 180) * L), y: G.r2(last.y + Math.sin(ang * Math.PI / 180) * L) };
    if (drawPts.length >= 3 && G.dist(np, drawPts[0]) < 1) { finishDraw(); return; }
    drawPts.push(np);
    preview = null; inp.value = ''; renderPlanUI();
    requestAnimationFrame(() => { fitIfOut(np); const i = $('#segLen'); if (i) i.focus(); });
  }
  function fitIfOut(p) { const s = D.toS(view, p); if (s.x < 30 || s.y < 30 || s.x > cw - 30 || s.y > ch - 30) { view = D.fitView([{ corners: drawPts.length >= 2 ? drawPts : [p, { x: p.x + 100, y: p.y + 100 }], wallT: 0 }].concat(P.rooms), cw, ch, 80); drawPlan(); } }
  // place a new room to the right of existing ones
  function freeOrigin() { if (!P.rooms.length) return { x: 0, y: 0 }; const b = D.bounds(P.rooms, 0); return { x: Math.ceil((b.x1 + 150) / 10) * 10, y: Math.round(b.y0 / 10) * 10 }; }

  // Room form: create (shape templates) or from drawn corners
  function roomForm(existing, drawn) {
    const r = existing || { name: t('t_room') + ' ' + (P.rooms.length + 1), type: 'room', height: S.defH, wallT: S.defT };
    let shape = 'rect';
    const seq = [{ len: 400 }, { len: 300 }, { len: 400 }, { len: 300 }];
    const body = () => `
      <label class="fld"><span>${t('roomName')}</span><input id="rfName" value="${esc(r.name)}"></label>
      <label class="fld"><span>${t('roomType')}</span><select id="rfType">${typeOptions(r.type)}</select></label>
      <div class="g2">${lenField(t('height'), r.height, 'id="rfH"')}${lenField(t('wallT'), r.wallT, 'id="rfT"')}</div>
      ${drawn ? '' : `<div class="seg" id="rfShape">${['rect', 'L', 'walls'].map(s => `<button data-s="${s}" class="${s === shape ? 'on' : ''}">${t('s_' + s)}</button>`).join('')}</div>
      <div id="rfShapeBody">${shapeBody()}</div>`}
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="rfOk">${t('save')}</button></div>`;
    const shapeBody = () => shape === 'rect' ? `<div class="g2">${lenField(t('length'), 400, 'id="rfL"')}${lenField(t('width'), 300, 'id="rfW"')}</div>`
      : shape === 'L' ? `<div class="g2">${lenField(t('length'), 500, 'id="rfL"')}${lenField(t('width'), 400, 'id="rfW"')}${lenField(t('notchL'), 200, 'id="rfNL"')}${lenField(t('notchW'), 150, 'id="rfNW"')}</div>`
      : `<p class="muted">${t('wallSeq')}</p><div id="rfSeq">${seq.map((s, i) => `<div class="g3"><b class="code">${G.letter(P.nextLabel + i)}${G.letter(P.nextLabel + (i + 1) % seq.length)}</b>${lenField(t('length'), s.len, `data-i="${i}" class="sl"`)}${numField(t('turn'), s.turn == null ? 90 : s.turn, `data-i="${i}" data-turn`)}</div>`).join('')}</div>
        <div class="row"><button class="btn" id="rfAddW">${t('addWall')}</button><button class="btn" id="rfDelW">−</button><span class="muted" id="rfGap"></span></div>`;
    sheet(existing ? t('edit') : t('addRoom'), body(), (b, close) => {
      const bind = () => {
        $$('#rfShape button', b).forEach(btn => btn.onclick = () => { readSeq(); shape = btn.dataset.s; $$('#rfShape button', b).forEach(x => x.classList.toggle('on', x === btn)); $('#rfShapeBody', b).innerHTML = shapeBody(); bindSeq(); });
        bindSeq();
      };
      const readSeq = () => { $$('#rfSeq .g3', b).forEach((row, i) => { const L = parse($('input.len', row).value); if (L > 0) seq[i].len = L; seq[i].turn = parseFloat($('[data-turn]', row).value); }); };
      const gap = () => { const g = $('#rfGap', b); if (!g) return; readSeq(); const w = G.walkCorners(seq); g.textContent = t('closeGap') + ': ' + fmtL(w.closeGap); g.classList.toggle('bad', w.closeGap > 1); };
      const bindSeq = () => {
        const a = $('#rfAddW', b), d = $('#rfDelW', b);
        if (a) a.onclick = () => { readSeq(); seq.push({ len: 100 }); $('#rfShapeBody', b).innerHTML = shapeBody(); bindSeq(); };
        if (d) d.onclick = () => { readSeq(); if (seq.length > 3) seq.pop(); $('#rfShapeBody', b).innerHTML = shapeBody(); bindSeq(); };
        const s = $('#rfSeq', b); if (s) s.addEventListener('input', gap); gap();
      };
      bind();
      $('#rfOk', b).onclick = () => {
        const type = $('#rfType', b).value, name = $('#rfName', b).value.trim() || typeLabel(type);
        const H = parse($('#rfH', b).value), T = parse($('#rfT', b).value);
        if (!(H > 0) || !(T >= 0)) { toast(t('invalid')); return; }
        let corners;
        const o = freeOrigin();
        if (drawn) corners = drawn.corners;
        else if (shape === 'rect') { const L = parse($('#rfL', b).value), W = parse($('#rfW', b).value); if (!(L > 0 && W > 0)) { toast(t('invalid')); return; } corners = G.rectCorners(L, W, o.x, o.y); }
        else if (shape === 'L') {
          const L = parse($('#rfL', b).value), W = parse($('#rfW', b).value), nl = parse($('#rfNL', b).value), nw = parse($('#rfNW', b).value);
          if (!(L > 0 && W > 0 && nl > 0 && nw > 0 && nl < L && nw < W)) { toast(t('invalid')); return; }
          corners = G.lCorners(L, W, nl, nw, o.x, o.y);
        } else {
          readSeq(); if (seq.some(s => !(s.len > 0))) { toast(t('invalid')); return; }
          const w = G.walkCorners(seq, o.x, o.y); corners = w.corners;
        }
        if (corners.length < 3 || G.area(corners) < 1) { toast(t('tooFew')); return; }
        corners = G.ensureCCW(corners);
        close();
        commit(() => {
          const labels = corners.map((_, i) => G.letter(P.nextLabel + i)); P.nextLabel += corners.length;
          const nr = { id: uid(), name, type, height: H, wallT: T, corners, labels, openings: [], outdoor: OUTDOOR_TYPES.includes(type) };
          if (nr.outdoor) nr.floor = { pattern: type === 'garden' || type === 'yard' ? 'grass' : 'pavers', L: 60, W: 60, color: '#d8cfc4', photo: '' };
          ensureRoom(nr); P.rooms.push(nr); sel = nr.id; planFit = true;
        });
        toast(t('created')); resizePlan(); drawPlan();
      };
    });
  }

  // ---------------- ROOMS tab ----------------
  function orderedOpenings(r, wall) {
    return (r.openings || []).filter(o => o.wall === wall).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'window' ? -1 : 1) || (a.n || 0) - (b.n || 0));
  }
  function codesFor(r, op) {
    const W = G.walls(r)[op.wall];
    const same = orderedOpenings(r, op.wall).filter(o => o.kind === op.kind);
    return G.openingCodes(op.kind, W.code, same.indexOf(op) + 1);
  }
  function renderRooms() {
    const el = $('#page-rooms');
    const r = roomView && room(roomView);
    if (!r) {
      roomView = null;
      el.innerHTML = P.rooms.length ? `<div class="cards">${P.rooms.map(x => {
        const s = Q.roomSummary(x);
        return `<button class="card" data-room="${x.id}"><b>${esc(x.name)}</b><span class="tag">${esc(typeLabel(x.type))}</span>
          <span>${t('net')}: <b>${G.fmtNum(s.net)} m²</b></span><span class="muted">${x.labels.join(' ')} · ${t('openings')}: ${x.openings.length}</span></button>`;
      }).join('')}</div>` : `<p class="empty">${t('noRooms')}</p>`;
      return;
    }
    const s = Q.roomSummary(r), W = G.walls(r);
    el.innerHTML = `
      <div class="row"><button class="btn" data-a="roomsBack">‹ ${t('back')}</button><span class="grow"></span>
        <button class="btn" data-a="roomPdf" data-r="${r.id}">📄 PDF</button><button class="btn" data-a="room3dFrom">🧊 3D</button><button class="btn danger" data-a="delRoomFrom">🗑</button></div>
      <div class="box">
        <label class="fld"><span>${t('roomName')}</span><input data-rf="name" value="${esc(r.name)}"></label>
        <label class="fld"><span>${t('roomType')}</span><select data-rf="type">${typeOptions(r.type)}</select></label>
        <div class="g2">${lenField(t('height'), r.height, 'data-rf="height"')}${lenField(t('wallT'), r.wallT, 'data-rf="wallT"')}</div>
      </div>
      <div class="stats">
        <div><span>${t('net')}</span><b>${G.fmtNum(s.net)} m²</b></div>
        <div><span>${t('gross')}</span><b>${G.fmtNum(s.gross)} m²</b></div>
        <div><span>${t('perimeter')}</span><b>${G.fmtNum(s.perimeter)} m</b></div>
        <div><span>${t('wallsArea')}</span><b>${G.fmtNum(s.wallsNet)} m²</b></div>
        <div><span>${t('volume')}</span><b>${G.fmtNum(s.volume)} m³</b></div>
      </div>
      <details class="box" data-sec="struct" ${secOpen('struct', false)}><summary><b>🧱 ${t('structSec')}</b> · ${W.length} ${t('wallsWord')} · ${r.openings.filter(o => o.kind === 'window').length} ${t('winsWord')} · ${r.openings.filter(o => o.kind === 'door').length} ${t('doorsWord')}</summary>
      ${W.map((w, i) => {
        const ops = orderedOpenings(r, i);
        return `<div class="wall">
          <div class="wall-h"><b class="code big">${w.code}</b><button class="lenbtn" data-a="wallLen" data-w="${i}">${fmtL(w.length)} ✎</button>
            <span class="muted">∠${w.from} ${G.fmtNum(G.cornerAngle(r.corners, i), 1)}°</span><span class="grow"></span>
            <button class="tb" data-a="elev" data-w="${i}">▭ ${t('elevation')}</button></div>
          ${ops.map(op => { const c = codesFor(r, op); return `<div class="op ${op.kind}">
            <b>${c.name}</b><span>${G.fmtNum(op.width)}×${G.fmtNum(op.height)}</span>
            <span class="muted"><b class="code">${c.right}</b> ${G.fmtNum(op.right)} · <b class="code">${c.left}</b> ${G.fmtNum(op.left)} · ↑${G.fmtNum(op.top)} ↓${G.fmtNum(op.bottom)}</span>
            <span class="grow"></span><button class="tb" data-a="editOp" data-op="${op.id}">✎</button><button class="tb danger" data-a="delOp" data-op="${op.id}">🗑</button></div>`; }).join('')}
          <div class="row"><button class="tb" data-a="addOp" data-kind="window" data-w="${i}">${t('addWindow')}</button><button class="tb" data-a="addOp" data-kind="door" data-w="${i}">${t('addDoor')}</button></div>
        </div>`;
      }).join('')}
      <h4>🏛 ${t('cornerLabels')}</h4>
      <p class="muted small">${t('cornerLabelsHint')}</p>
      <div class="lblgrid">${r.labels.map((l, i) => `<label><input data-lbl="${i}" value="${esc(l)}" maxlength="6"></label>`).join('')}</div>
      <div class="row"><button class="tb" data-a="relabel">${t('relabelSeq')}</button></div>
      </details>
      ${roomExtras(r)}`;
  }

  // ---------------- room extras: corner labels, colours, lighting, furniture ----------------
  const PAINTS = [['#ffffff', 'Pure white'], ['#f5f0e6', 'Off white'], ['#efe6d2', 'Ivory'], ['#e8dcc4', 'Beige'], ['#d9c8a9', 'Sand'], ['#c8b79e', 'Latte'],
    ['#d6d3d1', 'Light grey'], ['#a8a29e', 'Warm grey'], ['#78716c', 'Stone'], ['#cbd5e1', 'Cloud blue'], ['#93c5fd', 'Sky'], ['#1e3a8a', 'Navy'],
    ['#bbf7d0', 'Mint'], ['#86efac', 'Pistachio'], ['#3f6212', 'Olive'], ['#fecaca', 'Blush'], ['#f9a8d4', 'Pink'], ['#fde68a', 'Butter'], ['#fdba74', 'Peach'], ['#7c2d12', 'Brick']];
  // per-type options shown in the furniture form (doors, drawers, lamp…)
  const FURN_OPT_DEF = { builtin: { mat: 'gypsum', doorType: 'none', shelves: 4, shelfMat: 'gypsum', led: true }, wardrobe: { doors: 3, doorType: 'hinged', drawers: 0 }, nightstand: { drawers: 2, lamp: false }, dresser: { drawers: 4, mirror: true }, chestDrawers: { drawers: 5 }, bookshelf: { shelves: 5, doors: 0 }, tvUnit: { drawers: 2, doors: 2 }, kitchenBase: { doors: 1, drawers: 0 }, wallCabinet: { doors: 1 } };
  const FURN_PRESETS = [
    // [type, w, d, h, color, z, cat]
    ['bedDouble', 160, 200, 50, '#c4a484', 0, 'bed'], ['bedSingle', 90, 190, 50, '#c4a484', 0, 'bed'], ['wardrobe', 200, 60, 240, '#8b5e3c', 0, 'bed'], ['builtin', 120, 40, 220, '#f2efe9', 0, 'bed'], ['nightstand', 50, 40, 55, '#8b5e3c', 0, 'bed'], ['dresser', 120, 45, 80, '#8b5e3c', 0, 'bed'], ['chestDrawers', 90, 45, 110, '#8b5e3c', 0, 'bed'],
    ['sofa', 220, 90, 85, '#64748b', 0, 'living'], ['armchair', 90, 85, 85, '#64748b', 0, 'living'], ['coffeeTable', 110, 60, 45, '#78350f', 0, 'living'], ['tv', 140, 8, 80, '#0b0f17', 110, 'living'],
    ['tvWall', 300, 30, 260, '#f5f5f4', 0, 'living'], ['tvUnit', 180, 45, 50, '#334155', 0, 'living'], ['bookshelf', 100, 35, 200, '#a16207', 0, 'living'], ['plant', 50, 50, 120, '#15803d', 0, 'living'],
    ['rug', 200, 140, 1, '#9f1239', 0, 'living'], ['curtain', 200, 10, 260, '#e7e5e4', 0, 'living'],
    ['computerDesk', 140, 70, 75, '#57534e', 0, 'office'], ['desk', 120, 60, 75, '#78716c', 0, 'office'], ['officeChair', 60, 60, 110, '#1f2937', 0, 'office'], ['laptop', 35, 25, 2, '#9ca3af', 75, 'office'], ['monitor', 60, 20, 50, '#0b0f17', 75, 'office'],
    ['diningTable', 160, 90, 75, '#a16207', 0, 'dining'], ['chair', 45, 50, 90, '#a16207', 0, 'dining'],
    ['kitchenBase', 60, 60, 90, '#e7e5e4', 0, 'kitchen'], ['wallCabinet', 60, 35, 70, '#e7e5e4', 150, 'kitchen'], ['fridge', 70, 70, 180, '#d4d4d8', 0, 'kitchen'],
    ['bathtub', 170, 75, 55, '#f8fafc', 0, 'bath'], ['toilet', 40, 70, 80, '#f8fafc', 0, 'bath'], ['washbasin', 60, 50, 85, '#f8fafc', 0, 'bath'], ['shower', 90, 90, 210, '#bae6fd', 0, 'bath'],
    ['stairs', 100, 300, 300, '#a8a29e', 0, 'stairs'], ['stairsFloating', 90, 300, 300, '#a8a29e', 0, 'stairs'], ['stairsL', 100, 300, 300, '#a8a29e', 0, 'stairs'], ['stairsU', 100, 300, 300, '#a8a29e', 0, 'stairs'], ['stairsSpiral', 90, 180, 300, '#a8a29e', 0, 'stairs'], ['entranceSteps', 180, 120, 60, '#d6d3d1', 0, 'stairs'],
    ['treeRound', 220, 220, 420, '#4d7c0f', 0, 'outdoor'], ['palm', 260, 260, 480, '#4d7c0f', 0, 'outdoor'], ['cypress', 80, 80, 360, '#365314', 0, 'outdoor'], ['bush', 90, 90, 80, '#4d7c0f', 0, 'outdoor'], ['flowerBed', 200, 60, 40, '#e11d48', 0, 'outdoor'],
    ['rosePot', 50, 50, 70, '#e11d48', 0, 'outdoor'], ['vaseTall', 40, 40, 110, '#e7e5e4', 0, 'outdoor'], ['planter', 120, 40, 90, '#78716c', 0, 'outdoor'], ['gardenLight', 20, 20, 90, '#fde68a', 0, 'outdoor'], ['bench', 150, 55, 80, '#92400e', 0, 'outdoor']];
  const STAIR_PRESET = { stairs: 'straight', stairsFloating: 'floating', stairsL: 'L', stairsU: 'U', stairsSpiral: 'spiral', entranceSteps: 'entrance' };
  const LIGHT_COLORS = [['warm', '#ffc982'], ['neutral', '#fff0d8'], ['cool', '#e4eeff'], ['#ff3b30', '#ff3b30'], ['#ff9500', '#ff9500'], ['#ffd60a', '#ffd60a'], ['#34c759', '#34c759'], ['#00c7be', '#00c7be'], ['#0a84ff', '#0a84ff'], ['#5e5ce6', '#5e5ce6'], ['#bf5af2', '#bf5af2'], ['#ff2d55', '#ff2d55']];
  const CEIL_DESIGNS = window.Ceil.DESIGNS;
  const SOCKETS = ['socket', 'socket2', 'switch', 'switch2', 'tvPoint', 'netPoint', 'acPoint', 'usb', 'heaterPoint', 'ovenPoint', 'washerPoint', 'power3'];
  function ensureRoom(r) {
    r.openings = r.openings || []; r.furniture = r.furniture || []; r.sockets = r.sockets || [];
    if (!r.lights) r.lights = window.Lights.defaults(); else r.lights = deepMerge(window.Lights.defaults(), r.lights);
    if (!r.lights.strip.v3) { if (['recessed', 'flat'].includes(r.lights.strip.profile)) r.lights.strip.profile = 'cove'; r.lights.strip.v3 = true; } // hidden light and engraved profile are now two separate things
    if (!r.wallColor) r.wallColor = '#f5f0e6';
    if (r.paintCode == null) r.paintCode = '';
    r.floor = Object.assign({ pattern: 'plain', L: 60, W: 60, color: '#d8cfc4', photo: '' }, r.floor || {});
    r.ceiling = Object.assign({ design: 'none', width: 60, drop: 20 }, r.ceiling || {});
    r.ceilItems = r.ceilItems || []; r.ledLines = r.ledLines || [];
    r.cladding = Object.assign({ on: false, walls: [], pattern: 'carrara', panelL: 244, panelW: 122, from: 0, to: 0, waste: 10, price: 0, deduct: true, libId: '' }, r.cladding || {});
    if (r.cladding.walls.length !== r.corners.length) r.cladding.walls = r.corners.map((_, i) => !!r.cladding.walls[i]);
    return r;
  }
  const imgMemo = new Map();
  function imgCache(src) {
    if (!src) return null; let im = imgMemo.get(src);
    if (!im) { im = new Image(); im.onload = () => { if (tab === 'plan') drawPlan(); }; im.src = src; imgMemo.set(src, im); }
    return im;
  }
  function thumb(canvas, max) { const s = Math.min(1, (max || 256) / Math.max(canvas.width, canvas.height)); const c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); }
  function avgColor(canvas) {
    const w = canvas.width, h = canvas.height, d = canvas.getContext('2d').getImageData(Math.round(w * 0.3), Math.round(h * 0.3), Math.max(1, Math.round(w * 0.4)), Math.max(1, Math.round(h * 0.4))).data;
    let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 16) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    const hx = v => Math.round(v / n).toString(16).padStart(2, '0'); return '#' + hx(r) + hx(g) + hx(b);
  }
  // photo from camera / gallery → canvas (native plugin on Android, file input elsewhere)
  function pickPhoto(source) {
    if (isNative && Camera) return Camera.getPhoto({ source: source === 'camera' ? 'CAMERA' : 'PHOTOS', resultType: 'base64', quality: 85, width: 1600, height: 1600, correctOrientation: true, saveToGallery: false })
      .then(r => canvasFromSrc('data:image/' + (r.format || 'jpeg') + ';base64,' + r.base64String));
    return new Promise((res, rej) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; if (source === 'camera') inp.setAttribute('capture', 'environment');
      inp.onchange = () => { const f = inp.files[0]; if (f) loadPhoto(f).then(res, rej); else rej(new Error('cancel')); };
      inp.click();
    });
  }

  const secState = {};
  // every section starts closed; once the user opens one it stays open while they work
  const secOpen = (k) => (secState[k] ? 'open' : '');
  document.addEventListener('toggle', e => { const d = e.target; if (d.dataset && d.dataset.sec) secState[d.dataset.sec] = d.open; }, true);
  // how many spots between each pair of corner spots (all walls the same, or per wall)
  // suspended (hung) gypsum ceiling: the clear height of the room = slab height − hanging gap.
  // r.height stays the finished (clear) height used by walls, paint, 3D, lights and elevations; r.slabH keeps the concrete height.
  function setHung(r, on, gap, slab) {
    const S0 = slab || r.slabH || r.height;
    if (on) { r.slabH = G.r2(S0); r.ceiling.hung = { on: true, gap: G.r2(gap) }; setNetHeight(r, S0 - gap); }
    else { r.ceiling.hung = { on: false, gap: G.r2(gap) }; if (r.slabH) setNetHeight(r, r.slabH); delete r.slabH; }
  }
  function setNetHeight(r, h) { r.height = G.r2(h); r.openings.forEach(o => { if (o.height != null && o.bottom != null) o.top = G.r2(Math.max(0, h - o.height - o.bottom)); }); }
  function hungForm(r) {
    const H = r.ceiling.hung || { on: false, gap: 20 }, tall = r.openings.filter(o => o.height + (o.bottom || 0) > r.height + 0.5);
    return `<div class="sub hungbox"><label class="sw"><input type="checkbox" data-hung="on" ${H.on ? 'checked' : ''}><span><b>🏗 ${t('hungOn')}</b><br><small class="muted">${t('hungHint')}</small></span></label>
      ${H.on ? `<div class="g2">${lenField(t('slabH'), r.slabH || r.height, 'data-hung="slab"')}${lenField(t('hungGap'), H.gap, 'data-hung="gap"')}</div>
        <p class="calcinfo">${t('slabH')} <b>${G.fmtNum(r.slabH)}</b> − ${t('hungGap')} <b>${G.fmtNum(H.gap)}</b> = ${t('netH')} <b>${G.fmtNum(r.height)} cm</b>${r.ceiling.design !== 'none' ? ` · ${t('netUnderDesign')} <b>${G.fmtNum(r.height - (r.ceiling.drop || 20))} cm</b>` : ''}</p>
        ${tall.length ? `<p class="warn">⚠ ${t('hungTallOps')}: ${tall.map(o => t(o.kind) + ' ' + G.fmtNum(o.width) + '×' + G.fmtNum(o.height)).join(', ')}</p>` : ''}` : ''}
      <label class="sw"><input type="checkbox" data-hung="few" ${r.pro && r.pro.fewJoints ? 'checked' : ''}><span><b>▦ ${t('fewJoints')}</b><br><small class="muted">${t('fewJointsHint')}</small></span></label></div>`;
  }
  // the user's own saved colours, usable for walls, ceiling, floor and marble/cladding
  function myColors(path, cur) {
    const L = S.myColors || [];
    return `<div class="mycolors"><span class="muted small">🎨 ${t('myColorsT')}:</span>${L.map(x => `<button class="swatch ${x.c === cur ? 'on' : ''}" title="${esc(x.n || x.c)}" data-myc="${path}|${x.c}" style="background:${x.c}"></button>`).join('')}<button class="tb" data-mycadd="${path}" title="${t('addMyColor')}">＋</button>${L.length ? `<button class="tb" data-a="myColorsEdit" title="${t('manage')}">⚙</button>` : ''}</div>`;
  }
  function setPathDeep(obj, path, v) { const k = path.split('.'); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]] = o[k[i]] || {}; o[k[k.length - 1]] = v; }
  function betweenForm(r, sp) {
    const W = G.walls(r), mode = sp.betweenMode || 'all';
    return `<div class="betw"><label class="sw"><input type="checkbox" data-rp="lights.spots.betweenOn" data-type="bool" ${sp.betweenOn ? 'checked' : ''}><span><b>${t('betweenOn')}</b></span></label>
      ${sp.betweenOn ? `<div class="seg" data-rseg="lights.spots.betweenMode">${['all', 'perWall'].map(m => `<button data-v="${m}" class="${mode === m ? 'on' : ''}">${t('bm_' + m)}</button>`).join('')}</div>
      ${mode === 'all' ? `<div class="g2">${numField(t('betweenN'), sp.between || 0, 'data-rp="lights.spots.between" data-type="num"')}</div>` : `<div class="g3x">${W.map((w, i) => numField(w.code + ' · ' + G.fmtNum(w.length), (sp.perWall && sp.perWall[i] != null) ? sp.perWall[i] : (sp.between || 0), `data-pw="${i}"`)).join('')}</div>`}
      <p class="muted small">${t('betweenHint')}</p>` : ''}</div>`;
  }
  function roomExtras(r) {
    ensureRoom(r);
    const L = r.lights, sp = window.Lights.spots(r), st = window.Lights.strip(r), pfl = window.Lights.profile(r), W = G.walls(r);
    const sel = (path, opts, cur) => `<select data-rp="${path}">${opts.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chk = (path, cur, label) => `<label class="sw"><input type="checkbox" data-rp="${path}" data-type="bool" ${cur ? 'checked' : ''}><span>${label}</span></label>`;
    const num = (label, path, cur) => `<label class="fld"><span>${label}</span><input type="number" inputmode="decimal" step="any" data-rp="${path}" data-type="num" value="${esc(cur)}"></label>`;
    const len = (label, path, cur) => `<label class="fld"><span>${label}</span><input class="len" inputmode="decimal" data-rp="${path}" data-type="len" value="${esc(showVal(cur))}"><small class="hint"></small></label>`;
    const colorRow = (which, fld) => `<div class="pal">${LIGHT_COLORS.map(([v, c]) => `<button class="swatch ${L[which][fld || 'color'] === v ? 'on' : ''}" data-lc="${which}|${v}|${fld || 'color'}" style="background:${c}" title="${v.startsWith('#') ? v : t(v + 'Light')}"></button>`).join('')}<input type="color" data-rp="lights.${which}.${fld || 'color'}" data-type="str" value="${esc(L[which][fld || 'color'] && L[which][fld || 'color'][0] === '#' ? L[which][fld || 'color'] : '#ffc982')}"></div>
      <small class="muted">${L[which].color && L[which].color[0] === '#' ? L[which].color : t(L[which].color + 'Light')}</small>`;
    const patGrid = (attr, cur, filter) => `<div class="patgrid">${window.Tex.list().filter(filter || (() => true)).map(p => `<button class="pat ${p.id === cur ? 'on' : ''}" ${attr}="${p.id}"><img src="${window.Tex.preview(p.id)}"><small>${esc(I18n.lang === 'ar' ? p.ar : p.en)}</small></button>`).join('')}</div>`;
    let spInfo = '';
    if (sp.info && sp.info.mode === 'grid') spInfo = `${t('spotsResult')}: <b>${sp.info.count}</b> (${sp.info.rows} × ${sp.info.cols}) · ${t('gapBetween')}: <b>${G.fmtNum(sp.info.gapU, 1)}</b> × <b>${G.fmtNum(sp.info.gapV, 1)}</b> cm · ${t('fromWall')}: <b>${G.fmtNum(sp.info.edgeU, 1)}</b> / <b>${G.fmtNum(sp.info.edgeV, 1)}</b> cm`;
    if (sp.info && sp.info.mode === 'corners') spInfo = `${t('spotsResult')}: <b>${sp.info.count}</b> · ${t('cornerSpots')}: <b>${sp.info.corners}</b> (${t('fromWall')} <b>${G.fmtNum(sp.info.margin)}</b> cm)${sp.info.skipped.length ? ' · ' + t('exceptCorners') + ' ' + sp.info.skipped.join(', ') : ''}${sp.info.gaps ? '<br>' + t('gapBetween') + ': ' + W.map((w, i) => w.code + ' <b>' + G.fmtNum(sp.info.gaps[i], 1) + '</b>').join(' · ') + ' cm' : ''}`;
    if (sp.info && sp.info.mode === 'frame') spInfo = `${t('spotsResult')}: <b>${sp.info.count}</b> · ${t('onGypBand')} · ${t('fromWall')}: <b>${G.fmtNum(sp.info.fromWall, 1)}</b> cm · ${t('gapBetween')} ≈ <b>${G.fmtNum(sp.info.gap, 1)}</b> cm`;
    if (sp.info && sp.info.mode === 'spread') spInfo = `${t('spotsResult')}: <b>${sp.info.count}</b> · ${t('spreadInfo')}`;
    if (sp.info && sp.info.mode === 'perimeter') spInfo = `${t('spotsResult')}: <b>${sp.info.count}</b> · ${t('fromWall')}: <b>${G.fmtNum(sp.info.offset)}</b> cm<br>` + sp.info.walls.map((w, i) => `${W[i].code}: ${t('gapBetween')} <b>${G.fmtNum(w.gap, 1)}</b> · ${t('fromCorner')} <b>${G.fmtNum(w.edge, 1)}</b>`).join(' • ');
    const wU = W[0].code, wV = W[W.length - 1].code; // frame axes run along the first wall (u) and the last wall (v)
    const wd = p => { const n = r.corners.length, sd = (q, A, B) => { const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((q.x - A.x) * dx + (q.y - A.y) * dy) / L2)); return Math.hypot(q.x - A.x - k * dx, q.y - A.y - k * dy); };
      const d = W.map((w, i) => ({ code: w.code, d: sd(p, r.corners[i], r.corners[(i + 1) % n]), ang: Math.atan2(r.corners[(i + 1) % n].y - r.corners[i].y, r.corners[(i + 1) % n].x - r.corners[i].x) })).sort((x, y) => x.d - y.d);
      const f = d[0], s2 = d.find(x => Math.abs(Math.sin(x.ang - f.ang)) > 0.5) || d[1]; return [f, s2].filter(Boolean).map(x => `${x.code} <b>${G.fmtNum(x.d, 1)}</b>`).join(' · '); };
    const allSp = window.Lights.allSpots(r), warns = window.Lights.check(r);
    const spotTable = allSp.length ? `<table class="wt small"><thead><tr><th>${t('code')}</th><th>${t('fromWalls')} (cm)</th></tr></thead><tbody>${allSp.map(p => `<tr class="${warns.some(w => w.code.split('/').includes(p.code)) ? 'warnrow' : ''}"><td><b class="code spotc">${p.code}</b>${p.corner ? ' <small>(' + esc(p.corner) + ')</small>' : ''}</td><td>${wd(p)}</td></tr>`).join('')}</tbody></table>` : '';
    const warnBox = warns.length ? `<div class="warnbox">⚠ <b>${t('spotWarnTitle')}</b><ul>${warns.map(w => `<li><b>${w.code}</b> — ${t(w.key)}${w.v != null ? ' (' + G.fmtNum(w.v, 1) + ' cm)' : ''}</li>`).join('')}</ul></div>` : '';
    const cl = r.cladding;
    let clInfo = '';
    if (cl.on && cl.walls.some(Boolean)) {
      const pa = cl.panelL * cl.panelW;
      const rows = W.map((w, i) => { if (!cl.walls[i]) return ''; const a = Q.wallsArea(r, W.map((_, k) => k === i), cl.from || 0, cl.to || r.height, cl.deduct !== false).area; return `<tr><td><b class="code">${w.code}</b></td><td>${G.fmtNum(a / 10000)} m²</td><td><b>${Math.ceil(a * (1 + cl.waste / 100) / pa - 1e-9)}</b></td></tr>`; }).join('');
      const tot = Q.wallsArea(r, cl.walls, cl.from || 0, cl.to || r.height, cl.deduct !== false).area, n = Math.ceil(tot * (1 + cl.waste / 100) / pa - 1e-9);
      clInfo = `<table class="wt small"><thead><tr><th>${t('wall')}</th><th>${t('area')}</th><th>${t('panels')}</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>${t('total')}</td><td>${G.fmtNum(tot / 10000)} m²</td><td><b>${n}</b>${cl.price ? ' · ' + money(n * cl.price) : ''}</td></tr></tfoot></table>`;
    }
    return `
    <div class="box"><label class="sw"><input type="checkbox" data-rp="outdoor" data-type="bool" ${r.outdoor ? 'checked' : ''}><span>🌳 <b>${t('outdoorArea')}</b></span></label>
      ${r.outdoor ? `<label class="sw"><input type="checkbox" data-rp="fence" data-type="bool" ${r.fence ? 'checked' : ''}><span>${t('lowFence')}</span></label>` : ''}</div>
    <details class="box" data-sec="floor" ${secOpen('floor', false)}><summary><b>🟫 ${t('floorTiles')}</b> <img class="fthumb" src="${r.floor.photo || window.Tex.preview(r.floor.pattern, r.floor.color)}"> ${G.fmtNum(r.floor.L)}×${G.fmtNum(r.floor.W)}</summary>
      ${patGrid('data-fpat', r.floor.photo ? '' : r.floor.pattern)}
      <div class="g2">${len(t('tileL'), 'floor.L', r.floor.L)}${len(t('tileW'), 'floor.W', r.floor.W)}
        <label class="fld"><span>${t('color')} (${t('plainOnly')})</span><input type="color" data-rp="floor.color" data-type="str" value="${esc(r.floor.color)}"></label></div>
      ${myColors('floor.color', r.floor.color)}
      <div class="row"><button class="tb" data-a="floorPhoto">📷 ${t('tileFromPhoto')}</button>${r.floor.photo ? `<button class="tb" data-a="floorPhotoDel">✕ ${t('removePhoto')}</button>` : ''}<button class="tb" data-a="floorAll">⧉ ${t('applyAllRooms')}</button><button class="tb" data-a="floorToQty">∑ ${t('useInQty')}</button></div>
    </details>
    <details class="box" data-sec="colors" ${secOpen('colors')}><summary><b>🎨 ${t('colors')}</b> <span class="swatch-mini" style="background:${esc(r.wallColor)}"></span> <code>${esc(r.wallColor)}</code> ${esc(r.paintCode || '')}</summary>
      <div class="pal">${PAINTS.map(([c, n]) => `<button class="swatch ${c === r.wallColor ? 'on' : ''}" title="${n} ${c}" data-paint="${c}" style="background:${c}"></button>`).join('')}<input type="color" data-rp="wallColor" data-type="str" value="${esc(r.wallColor)}"></div>
      ${myColors('wallColor', r.wallColor)}
      <div class="g2"><label class="fld"><span>${t('colorCode')}</span><input data-rp="wallColor" data-type="hex" value="${esc(r.wallColor)}"></label>
      <label class="fld"><span>${t('paintCode')}</span><input data-rp="paintCode" data-type="str" value="${esc(r.paintCode)}" placeholder="Jotun 1001 / National 7236"></label>
      <label class="fld"><span>${t('ceilColor')}</span><input type="color" data-rp="ceilColor" data-type="str" value="${esc(r.ceilColor || '#ffffff')}"></label></div>
      ${myColors('ceilColor', r.ceilColor)}
    </details>
    <details class="box" data-sec="clad" ${secOpen('clad', cl.on)}><summary><b>🪨 ${t('cladding')}</b> ${cl.on ? '· ' + cl.walls.map((v, i) => v ? W[i].code : '').filter(Boolean).join(' ') : ''}</summary>
      ${chk('cladding.on', cl.on, '<b>' + t('claddingOn') + '</b>')}
      ${cl.on ? `<p class="muted small">${t('claddingWalls')}</p><div class="chips">${W.map((w, i) => `<button class="chip ${cl.walls[i] ? 'on' : ''}" data-clw="${i}">${w.code}</button>`).join('')}<button class="chip" data-clw="all">${t('all')}</button></div>
        ${patGrid('data-clpat', cl.libId ? '' : cl.pattern, p => !p.wood)}
        <label class="fld"><span>${t('clColorT')}</span><input type="color" data-rp="cladding.color" data-type="str" value="${esc(cl.color || '#e8e2d8')}"></label>
        ${myColors('cladding.color', cl.color)}
        ${(S.library.cladding || []).length ? `<div class="chips">${S.library.cladding.map(x => `<button class="chip ${cl.libId === x.id ? 'on' : ''}" data-cllib="${x.id}">${x.photo ? `<img class="fthumb" src="${x.photo}">` : ''}${esc(x.name)}</button>`).join('')}</div>` : ''}
        <div class="row"><button class="tb" data-a="cladPhoto">📷 ${t('claddingFromPhoto')}</button></div>
        <div class="g2">${len(t('panelH'), 'cladding.panelL', cl.panelL)}${len(t('panelW'), 'cladding.panelW', cl.panelW)}${len(t('fromH'), 'cladding.from', cl.from)}${len(t('toH') + ' (0 = ' + t('ceiling') + ')', 'cladding.to', cl.to)}
          ${num(t('waste'), 'cladding.waste', cl.waste)}${num(t('price') + ' / ' + t('u_pc') + ' (' + S.currency + ')', 'cladding.price', cl.price)}</div>
        ${chk('cladding.deduct', cl.deduct !== false, t('deduct'))}
        ${clInfo}` : ''}
    </details>
    <details class="box" data-sec="ceil" ${secOpen('ceil', r.ceiling.design !== 'none' || r.ceilItems.length > 0)}><summary><b>⬜ ${t('gypsumCeiling')}</b> · ${t('cd_' + r.ceiling.design)}${r.ceiling.hung && r.ceiling.hung.on ? ` · 🏗 ↓${G.fmtNum(r.ceiling.hung.gap)} → ${G.fmtNum(r.height)} cm` : ''}</summary>
      ${hungForm(r)}
      <div class="patgrid">${CEIL_DESIGNS.map(d => `<button class="pat ${r.ceiling.design === d ? 'on' : ''}" data-cdes="${d}">${ceilSvg(d)}<small>${t('cd_' + d)}</small></button>`).join('')}</div>
      ${r.ceiling.design !== 'none' ? `<div class="g2">${len(t('designWidth'), 'ceiling.width', r.ceiling.width)}${len(t('designDrop'), 'ceiling.drop', r.ceiling.drop)}</div>
        <p class="calcinfo">${t('extraGypsum')}: <b>${G.fmtNum(Q.designExtra(r) / 10000)} m²</b> · ${t('hiddenHint')}</p>` : ''}
      <h4>🔲 ${t('tablos')}</h4>
      ${r.ceilItems.map((it, k) => `<div class="op"><span class="tbic">${tabloSvg(it.shape, 34, it.shape === 'custom' ? { pts: it.pts, hp: it.hp, ar: it.w / it.d } : null)}</span><b>T${k + 1}</b><span>${t('tb_' + it.shape)} ${G.fmtNum(it.w)}×${G.fmtNum(it.d)}</span><span class="muted">↓${G.fmtNum(it.drop)}${it.led && it.led.on ? ' · LED' : ''}${it.spots && it.spots.n ? ' · ' + it.spots.n + ' ' + t('spotsWord') : ''}</span><span class="grow"></span>
        <button class="tb" data-a="editTablo" data-t="${it.id}">✎</button><button class="tb" data-a="dupTablo" data-t="${it.id}">⧉</button><button class="tb danger" data-a="delTablo" data-t="${it.id}">🗑</button></div>`).join('')}
      <div class="row"><button class="tb pri" data-a="addTablo">＋ ${t('addTablo')}</button><button class="tb pri" data-a="gypDrawRoom">✎📐 ${t('gypDraw')}</button><button class="tb" data-a="gypPhotoRoom">📷 ${t('gypFromPhoto')}</button><button class="tb" data-a="gypLib">📚 ${t('gypLib')}</button></div>
      <p class="muted small">${t('gypToolsHint')}</p>
    </details>
    <details class="box" data-sec="light" ${secOpen('light', L.spots.on || L.strip.on || L.profile.on)}><summary><b>💡 ${t('lighting')}</b> ${sp.pts.length ? `· ${sp.pts.length} ${t('spotsWord')}` : ''} ${st ? `· ${t('hiddenShort')} ${G.fmtNum(st.length / 100)} m` : ''} ${pfl ? `· ${t('profileShort')} ${G.fmtNum(pfl.length / 100)} m` : ''}</summary>
      ${chk('lights.spots.on', L.spots.on, '<b>' + t('spots') + '</b>')}
      ${L.spots.on ? `<p class="muted small">${t('spotsWhere')}</p><div class="seg" data-rseg="lights.spots.where">${['auto', 'room', 'frame', 'recess'].map(m => `<button data-v="${m}" class="${(L.spots.where || 'auto') === m ? 'on' : ''}">${t('sw_' + m)}</button>`).join('')}</div>
      <div class="seg" data-rseg="lights.spots.mode">${['count', 'grid', 'perimeter'].map(m => `<button data-v="${m}" class="${L.spots.mode === m ? 'on' : ''}">${t('sm_' + m)}</button>`).join('')}</div>
      <div class="g2">${L.spots.mode === 'count' ? num(t('spotsHowMany'), 'lights.spots.count', L.spots.count) + `<div>${chk('lights.spots.corners', L.spots.corners, t('spotsCorners'))}</div>` + (L.spots.corners ? len(t('cornerMarginL'), 'lights.spots.cornerMargin', L.spots.cornerMargin) + `<div class="span2"><p class="muted small">${t('cornersMust')}</p><div class="chips">${r.labels.map(lb => { const off = (L.spots.skipCorners || []).includes(lb); return `<button class="chip ${off ? '' : 'on'}" data-skipc="${esc(lb)}">${off ? '✕' : '✓'} ${esc(lb)}</button>`; }).join('')}</div>${betweenForm(r, L.spots)}</div>` : '')
        : L.spots.mode === 'grid' ? num(t('rowsN'), 'lights.spots.rows', L.spots.rows) + num(t('colsN'), 'lights.spots.cols', L.spots.cols) + len(t('marginOpt'), 'lights.spots.margin', L.spots.margin)
        : num(t('perWallN'), 'lights.spots.perWall', L.spots.perWall) + len(t('offsetWall'), 'lights.spots.offset', L.spots.offset)}
        <label class="fld"><span>${t('shapeL')}</span>${sel('lights.spots.shape', [['round', t('round')], ['square', t('square')]], L.spots.shape)}</label>
        ${len(t('spotSize'), 'lights.spots.size', L.spots.size)}</div>
      <p class="muted small">${t('lightColor')}</p>${colorRow('spots')}
      <p class="calcinfo">${spInfo}</p>${warnBox}${spotTable}` : ''}
      ${chk('lights.strip.on', L.strip.on, '<b>' + t('hiddenLight') + '</b>')}
      ${L.strip.on ? `<div class="g2">${len(t('offsetWall'), 'lights.strip.offset', L.strip.offset)}</div>
        <p class="muted small">${t('lightColor')}</p>${colorRow('strip')}
        <p class="muted small">${t('profileShape')}</p>
        <div class="patgrid">${PROFILES.map(k => `<button class="pat prof ${L.strip.profile === k ? 'on' : ''}" data-prof="${k}">${profileSvg(k, r)}<small>${t('p_' + k)}</small></button>`).join('')}</div>
        ${L.strip.profile === 'custom' ? `<div class="row"><button class="tb" data-a="drawProfile">✎ ${t('drawProfile')}</button></div>` : ''}
        <p class="calcinfo">LED: <b>${G.fmtNum(st.length / 100)} m</b> · ${t('profileLen')}: <b>${G.fmtNum(st.profileLength / 100)} m</b></p>` : ''}

    </details>
    <details class="box" data-sec="prof" ${secOpen('prof', L.profile.on || (r.ledLines || []).length > 0)}><summary><b>▬ ${t('engravedProfile')}</b> ${pfl ? `· ${G.fmtNum(pfl.length / 100)} m` : ''}</summary>
      <p class="muted small">${t('hiddenVsProfile')}</p>
      ${chk('lights.profile.on', L.profile.on, '<b>' + t('profileOn') + '</b>')}
      <p class="muted small">${t('profileType')}: <b>${t('pt_' + (L.profile.type || 'trimless16'))}</b></p>
      <div class="patgrid">${Object.keys(window.Ceil.PROFILE_TYPES).map(k => `<button class="pat prof ${(L.profile.type || 'trimless16') === k ? 'on' : ''}" data-ptype="${k}">${ptypeSvg(k)}<small>${t('pt_' + k)}</small></button>`).join('')}</div>
      ${L.profile.on ? `${['line'].includes(window.Ceil.PROFILE_TYPES[L.profile.type || 'trimless16'].place) ? `<div class="seg" data-rseg="lights.profile.where">${['gyp', 'wall'].map(m => `<button data-v="${m}" class="${L.profile.where === m ? 'on' : ''}">${t('pw_' + m)}</button>`).join('')}</div>
        <div class="g2">${L.profile.where === 'gyp' ? len(t('insetFromEdge'), 'lights.profile.inset', L.profile.inset) : len(t('offsetWall'), 'lights.profile.offset', L.profile.offset)}</div>` : `<p class="calcinfo">${t('pp_' + window.Ceil.PROFILE_TYPES[L.profile.type].place)}</p>`}
        <p class="muted small">${t('lightColor')}</p>${colorRow('profile')}` : ''}
      ${pfl ? `<p class="calcinfo">${t('engravedProfile')}: <b>${G.fmtNum(pfl.length / 100)} m</b>${pfl.lines[0] && pfl.lines[0].lines > 1 ? ' · LED <b>' + G.fmtNum(pfl.length * pfl.lines[0].lines / 100) + ' m</b>' : ''}${pfl.lines.some(x => x.src === 'drawn') ? ' · ' + t('inclDrawn') : ''}</p>` : ''}
      <div class="row"><button class="tb pri" data-a="ledDrawRoom">✎ ${t('ledLineDraw')}</button></div>
    </details>
    <details class="box" data-sec="mag" ${secOpen('mag')}><summary><b>🧲 ${t('magnetic')}</b> ${L.magnetic && L.magnetic.on ? '· ' + G.fmtNum((window.Ceil.magneticModules(r).total || 0) / 100) + ' m' : ''}</summary>
      <p class="muted small">${t('magHint')}</p>
      ${chk('lights.magnetic.on', L.magnetic.on, '<b>' + t('magOn') + '</b>')}
      ${L.magnetic.on ? (() => { const mg = L.magnetic, M = window.Ceil.magneticModules(r), cnt = k => M.mods.filter(m => m.kind === k).length, wt = cnt('spot') * mg.spotW + cnt('linear') * mg.linearW + cnt('grille') * mg.grilleW;
        return `<p class="muted small">${t('magLayout')}</p><div class="seg" data-rseg="lights.magnetic.layout">${['perimeter', 'lines', 'drawn'].map(m => `<button data-v="${m}" class="${mg.layout === m ? 'on' : ''}">${t('ml_' + m)}</button>`).join('')}</div>
        <div class="g2">${mg.layout !== 'drawn' ? len(t('offsetWall'), 'lights.magnetic.offset', mg.offset) : ''}${mg.layout === 'lines' ? num(t('magLinesN'), 'lights.magnetic.lines', mg.lines) : ''}</div>
        ${mg.layout === 'drawn' ? `<div class="row"><button class="tb pri" data-a="magDrawRoom">✎ ${t('magDraw')}</button>${(r.magLines || []).length ? `<button class="tb danger" data-a="magClear">🗑 ${(r.magLines || []).length}</button>` : ''}</div>` : ''}
        <p class="muted small">${t('magMount')}</p><div class="seg" data-rseg="lights.magnetic.mount">${['recessed', 'surface', 'suspended'].map(m => `<button data-v="${m}" class="${mg.mount === m ? 'on' : ''}">${t('mm_' + m)}</button>`).join('')}</div>
        <div class="row"><span>${t('trackColor')}</span>${['#111827', '#f8fafc', '#d4af37'].map(c => `<button class="csw ${mg.color === c ? 'on' : ''}" data-magc="${c}" style="background:${c}"></button>`).join('')}</div>
        <p class="muted small">${t('magModules')} (${t('zeroAuto')})</p><div class="g3x">${num(t('mod_spot'), 'lights.magnetic.spots', mg.spots)}${num(t('mod_linear'), 'lights.magnetic.linear', mg.linear)}${num(t('mod_grille'), 'lights.magnetic.grille', mg.grille)}</div>
        <p class="muted small">${t('lightColor')}</p>${colorRow('magnetic', 'lightColor')}
        <p class="calcinfo">${t('magTrack')}: <b>${G.fmtNum(M.total / 100)} m</b> · ${t('mod_spot')} ${cnt('spot')} · ${t('mod_linear')} ${cnt('linear')} · ${t('mod_grille')} ${cnt('grille')} · <b>${G.fmtNum(wt, 0)} W</b> · ${t('mag48')}: ${Math.max(1, Math.ceil(wt / 160))} × 200W</p>`; })() : ''}
    </details>
    <details class="box" data-sec="elec" ${secOpen('elec', r.sockets.length > 0)}><summary><b>🔌 ${t('electric')}</b> ${r.sockets.length ? '· ' + r.sockets.length : ''}</summary>
      ${r.sockets.map(so => `<div class="op"><b class="code elc">${esc(so.code)}</b><span>${t('el_' + so.kind)}${socketSummary(so) ? `<br><small class="muted">${esc(socketSummary(so))}</small>` : ''}</span><span class="muted">${W[so.wall] ? W[so.wall].code : ''} · →${G.fmtNum(so.right)} · ↑${G.fmtNum(so.z)}</span><span class="grow"></span>
        <button class="tb" data-a="editSock" data-s="${so.id}">✎</button><button class="tb danger" data-a="delSock" data-s="${so.id}">🗑</button></div>`).join('')}
      <div class="row"><button class="tb pri" data-a="addSock">＋ ${t('addSocket')}</button></div>
    </details>
    <details class="box" data-sec="furn" ${secOpen('furn', true)}><summary><b>🛋 ${t('furniture')}</b> ${r.furniture.length ? '· ' + r.furniture.length : ''}</summary>
      ${(() => { const bad = r.outdoor && r.openArea ? [] : r.furniture.filter(f => !D.furnCorners(f).every(p => G.pointInPoly(p, G.offsetPoly(r.corners, 2)))); const ov = r.furniture.filter(f => solidFurn(f) && r.furniture.some(o => o.id !== f.id && solidFurn(o) && quadsOverlap(D.furnCorners(f), D.furnCorners(o))));
        return bad.length || ov.length ? `<div class="warnbox">⚠ ${bad.length ? t('furnOutside') + ': <b>' + bad.map(f => esc(f.name)).join('، ') + '</b>' : ''} ${ov.length ? '<br>' + t('furnOverlap') + ': <b>' + ov.map(f => esc(f.name)).join('، ') + '</b>' : ''}<br><button class="tb pri" data-a="fixFurn">🧲 ${t('fixFurn')}</button></div>` : ''; })()}
      ${r.furniture.map(f => `<div class="op ${f.hidden ? 'hiddenf' : ''}"><span class="swatch-mini" style="background:${esc(f.color)}"></span>${f.photo ? `<img class="fthumb" src="${f.photo}">` : ''}<b>${esc(f.name)}</b><span class="muted">${G.fmtNum(f.w)}×${G.fmtNum(f.d)}×${G.fmtNum(f.h)}${f.z ? ' ↑' + G.fmtNum(f.z) : ''}</span><span class="grow"></span>
        <button class="tb ${f.hidden ? 'off' : ''}" data-a="hideFurn" data-f="${f.id}" title="${t('hideShow')}">${f.hidden ? '🙈' : '👁'}</button><button class="tb" data-a="editFurn" data-f="${f.id}">✎</button><button class="tb" data-a="rotFurn" data-f="${f.id}">⟳</button><button class="tb" data-a="dupFurn" data-f="${f.id}">⧉</button><button class="tb danger" data-a="delFurn" data-f="${f.id}">🗑</button></div>`).join('')}
      <div class="row"><button class="tb pri" data-a="addFurn">＋ ${t('addFurniture')}</button></div>
    </details>`;
  }

  // ---- drawings: ceiling designs (plan icons) and light-profile cross sections ----
  // preview drawn from the real geometry on a sample 5 × 3.75 m room
  function autoCeilSvg(d, st) {
    const rm = { corners: G.rectCorners(500, 375), height: 300, ceiling: { design: d, width: 60, drop: 20 }, ceilItems: [], lights: window.Lights.defaults(), openings: [] };
    const k = 68 / 500, X = p => (6 + p.x * k).toFixed(1) + ' ' + (54 - p.y * k).toFixed(1), path = pts => 'M' + pts.map(X).join('L') + 'Z';
    let out = `<rect x="6" y="3" width="68" height="51" ${st}/>`;
    try { const ds = window.Ceil.design(rm);
      for (const sl of ds.slabs) {
        if (sl.beam || !sl.attached) out += `<path d="${path(sl.outer)}" fill="currentColor" opacity=".35" stroke="currentColor" stroke-width="1.5"/>`;
        (sl.holes || []).forEach(h => { out += `<path d="${path(h)}" ${st} stroke-width="2"/>`; });
      }
      for (const g of ds.grooves || []) out += `<path d="M${g.map(X).join('L')}" ${st} stroke-width="1.5"/>`;
    } catch (e) { }
    return out;
  }
  function ceilSvg(d) {
    const st = 'fill="none" stroke="currentColor" stroke-width="3"';
    const body = {
      none: `<rect x="6" y="6" width="68" height="48" ${st}/>`,
      frame: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="18" y="16" width="44" height="28" ${st}/><path d="M6 6 18 16M74 6 62 16M6 54 18 44M74 54 62 44" ${st} stroke-width="1.5"/>`,
      double: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="16" y="14" width="48" height="32" ${st}/><rect x="24" y="20" width="32" height="20" ${st}/>`,
      rect: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="18" y="16" width="44" height="28" ${st}/><rect x="22" y="20" width="36" height="20" ${st} stroke-dasharray="3 2"/>`,
      island: `<rect x="6" y="6" width="68" height="48" ${st} stroke-dasharray="4 3"/><rect x="20" y="16" width="40" height="28" fill="currentColor" opacity=".35" ${st}/>`,
      circle: `<rect x="6" y="6" width="68" height="48" ${st}/><circle cx="40" cy="30" r="17" ${st}/>`,
      grooves: `<rect x="6" y="6" width="68" height="48" ${st}/><path d="M20 10V50M32 10V50M44 10V50M56 10V50" ${st} stroke-width="2"/>`,
      stepped3: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="14" y="12" width="52" height="36" ${st}/><rect x="21" y="18" width="38" height="24" ${st}/><rect x="28" y="23" width="24" height="14" ${st}/>`,
      oval: `<rect x="6" y="6" width="68" height="48" ${st}/><ellipse cx="40" cy="30" rx="26" ry="16" ${st}/>`,
      octagon: `<rect x="6" y="6" width="68" height="48" ${st}/><path d="M28 14H52L62 22V38L52 46H28L18 38V22Z" ${st}/>`,
      coffered: `<rect x="6" y="6" width="68" height="48" ${st}/>${[0, 1, 2].map(i => [0, 1].map(j => `<rect x="${14 + i * 18}" y="${14 + j * 17}" width="14" height="13" ${st} stroke-width="2"/>`).join('')).join('')}`,
      cross: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="14" y="14" width="22" height="13" ${st} stroke-width="2"/><rect x="44" y="14" width="22" height="13" ${st} stroke-width="2"/><rect x="14" y="33" width="22" height="13" ${st} stroke-width="2"/><rect x="44" y="33" width="22" height="13" ${st} stroke-width="2"/>`,
      beams: `<rect x="6" y="6" width="68" height="48" ${st}/><rect x="22" y="6" width="6" height="48" fill="currentColor" opacity=".5"/><rect x="38" y="6" width="6" height="48" fill="currentColor" opacity=".5"/><rect x="54" y="6" width="6" height="48" fill="currentColor" opacity=".5"/>`,
      waves: `<rect x="6" y="6" width="68" height="48" ${st}/><path d="M16 18Q22 12 28 18T40 18T52 18T64 18V42Q58 48 52 42T40 42T28 42T16 42Z" ${st}/>`,
      diagonal: `<rect x="6" y="6" width="68" height="48" ${st}/><path d="M10 40L34 10M22 50L62 10M44 50L70 22" ${st} stroke-width="2"/>`,
    }[d] || autoCeilSvg(d, st);
    return `<svg viewBox="0 0 80 60" width="70">${body}</svg>`;
  }
  // tablo shape preview from its real outline
  const gypLib = () => (S.library.gypsum = S.library.gypsum || []);
  // gypsum design from a photo or drawing: trace the closed shapes, keep the outer one + its inner cut-outs
  function gypsumFromPhoto(onSaved) {
    pickPhoto().then(src => {
      const st = { sens: 0.5, res: null };
      const run = () => {
        const sc = Math.min(1, 700 / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * sc); c.height = Math.round(src.height * sc);
        const x = c.getContext('2d'); x.drawImage(src, 0, 0, c.width, c.height);
        const res = window.Sketch.analyze(x.getImageData(0, 0, c.width, c.height), { sens: st.sens, eps: 0.008, minFrac: 0.002 });
        const big = res.rooms[0]; if (!big) return (st.res = null);
        const [bx0, by0, bx1, by1] = big.box, bw = bx1 - bx0, bh = by1 - by0;
        const inside = res.rooms.slice(1).filter(q => q.box[0] >= bx0 - 2 && q.box[1] >= by0 - 2 && q.box[2] <= bx1 + 2 && q.box[3] <= by1 + 2 && q.area > big.area * 0.02);
        const norm = pts => { let q = pts.map(p => [G.r2((p.x - bx0) / bw - 0.5), G.r2((p.y - by0) / bh - 0.5)]); const a = q.reduce((s2, p, i) => { const n = q[(i + 1) % q.length]; return s2 + p[0] * n[1] - n[0] * p[1]; }, 0); return a < 0 ? q.reverse() : q; };
        st.res = { pts: norm(big.pts), hp: inside.map(q => norm(q.pts)), ar: bw / bh, img: c };
      };
      run();
      sheet(t('gypFromPhoto'), '<div id="gpB"></div>', (b, close) => {
        const draw = () => {
          const r0 = st.res;
          $('#gpB', b).innerHTML = `<div class="g2"><img class="thumb big" src="${thumb(src, 300)}">${r0 ? `<div class="pat on">${tabloSvg('custom', 150, r0)}</div>` : `<p class="bad">${t('gypNone')}</p>`}</div>
            <label class="fld"><span>${t('sensitivity')}</span><input type="range" min="0" max="1" step="0.05" id="gpS" value="${st.sens}"></label>
            <div class="row">${S.apiKey ? `<button class="tb pri" id="gpAI">🤖 ${t('aiReadGyp')}</button>` : `<button class="tb" data-a="aiSheet">🤖 ${t('aiEnable')}</button>`}</div>
            ${r0 ? `<p class="muted small">${t('gypFound')}: 1 + ${r0.hp.length} ${t('gypHoles')}</p>` : ''}
            <label class="fld"><span>${t('designName')}</span><input id="gpN" value="${t('gypDesign')} ${gypLib().length + 1}"></label>
            <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="gpOk" ${r0 ? '' : 'disabled'}>💾 ${t('saveToLib')}</button></div>`;
          $('#gpS', b).onchange = e => { st.sens = +e.target.value; run(); draw(); };
          const gai = $('#gpAI', b); if (gai) gai.onclick = async () => { gai.disabled = true; gai.textContent = '⏳ ' + t('aiWorking'); try { const r2 = await window.ProUI.aiGypsum(src); st.res = Object.assign({ img: null }, r2); draw(); toast('🤖 ✓'); } catch (err) { toast('🤖 ' + (err.message || err)); gai.disabled = false; gai.textContent = '🤖 ' + t('aiReadGyp'); } };
          $('#gpOk', b).onclick = () => { const g = { id: uid(), name: $('#gpN', b).value.trim() || t('gypDesign'), pts: st.res.pts, hp: st.res.hp, ar: G.r2(st.res.ar), photo: thumb(src, 200) }; gypLib().push(g); LS.set('settings', S); close(); toast('💾 ' + g.name); onSaved && onSaved(g); };
        };
        draw();
      }, { wide: true });
    }).catch(() => {});
  }
  function tabloSvg(shape, size, g) {
    const o = window.Ceil.tabloLocal(g ? { shape: 'custom', pts: g.pts, hp: g.hp, w: 100, d: Math.min(100, 100 / (g.ar || 1.5)) } : { shape, w: 100, d: shape === 'round' ? 100 : 66 });
    const path = pts => 'M' + pts.map(p => (p.x + 55).toFixed(1) + ' ' + (p.y + 45).toFixed(1)).join('L') + 'Z';
    return `<svg viewBox="0 0 110 90" width="${size || 60}"><path d="${path(o.outer)}${(o.holes || []).map(h => path(h)).join('')}" fill="currentColor" fill-opacity=".25" fill-rule="evenodd" stroke="currentColor" stroke-width="3"/></svg>`;
  }
  function tabloSheet(r, it, preset) {
    const editing = !!it, c0 = G.centroid(r.corners);
    const cur = it ? clone(it) : preset ? clone(preset) : { id: uid(), shape: 'rect', w: 160, d: 100, x: G.r2(c0.x), y: G.r2(c0.y), rot: 0, drop: 25, thick: 10, color: '', led: { on: true, color: 'warm' }, spots: { n: 0 } };
    const body = () => `<div class="patgrid">${window.Ceil.TABLOS.map(sh => `<button class="pat ${cur.shape === sh ? 'on' : ''}" data-tsh="${sh}">${tabloSvg(sh)}<small>${t('tb_' + sh)}</small></button>`).join('')}
      ${gypLib().map(g => `<button class="pat ${cur.shape === 'custom' && cur.lib === g.id ? 'on' : ''}" data-tcu="${g.id}">${tabloSvg('custom', 60, g)}<small>${esc(g.name)}</small></button>`).join('')}
      <button class="pat add" data-a="gypPhoto">📷<small>${t('gypFromPhoto')}</small></button></div>
      <div class="g2">${lenField(t('length'), cur.w, 'id="tbW"')}${cur.shape === 'round' ? '' : lenField(t('width'), cur.d, 'id="tbD"')}
        ${lenField(t('tabloDrop'), cur.drop, 'id="tbDrop"')}${lenField(t('tabloThick'), cur.thick, 'id="tbTh"')}
        ${numField(t('rotation') + '°', cur.rot || 0, 'id="tbRot"')}${numField(t('spotsInTablo'), (cur.spots && cur.spots.n) || 0, 'id="tbSp"')}</div>
      <label class="sw"><input type="checkbox" id="tbLed" ${cur.led && cur.led.on ? 'checked' : ''}><span>💡 ${t('tabloLed')}</span></label>
      <div class="seg" id="tbLm">${['hidden', 'profile'].map(m => `<button data-lm="${m}" class="${((cur.led && cur.led.mode) || 'hidden') === m ? 'on' : ''}">${m === 'hidden' ? t('hiddenLight') : t('engravedProfile')}</button>`).join('')}</div>
      <div class="pal">${LIGHT_COLORS.map(([v, c]) => `<button class="swatch ${cur.led && cur.led.color === v ? 'on' : ''}" data-tlc="${v}" style="background:${c}"></button>`).join('')}</div>
      <div class="row"><button class="tb" id="tbCenter">⊕ ${t('centerRoom')}</button><span class="muted small">${t('tabloMoveHint')}</span></div>
      <div class="box"><h4>📐 ${t('fitRoom')}</h4><div class="row">${lenField(t('marginWalls'), 60, 'id="tbMg"')}<button class="tb pri" id="tbFit">⤢ ${t('fitApply')}</button></div><p class="muted small">${t('fitHint')}</p></div>
      ${cur.shape === 'custom' && !cur.lib ? `<div class="row"><button class="tb" id="tbSave">💾 ${t('saveToLib')}</button></div>` : ''}
      <div class="row end">${editing ? '<button class="btn danger" id="tbDel">🗑</button>' : ''}<button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="tbOk">${t('save')}</button></div>`;
    sheet(editing ? t('tablos') : t('addTablo'), '<div id="tbB"></div>', (b, close) => {
      const read = () => { const W = parse($('#tbW', b).value), Dd = $('#tbD', b) ? parse($('#tbD', b).value) : W; if (W > 0) cur.w = W; if (Dd > 0) cur.d = Dd; const dr = parse($('#tbDrop', b).value), th = parse($('#tbTh', b).value); if (dr >= 0) cur.drop = dr; if (th > 0) cur.thick = th; cur.rot = +$('#tbRot', b).value || 0; cur.spots = { n: Math.max(0, Math.round(+$('#tbSp', b).value || 0)) }; cur.led = Object.assign(cur.led || {}, { on: $('#tbLed', b).checked }); };
      const draw = () => {
        $('#tbB', b).innerHTML = body();
        $$('[data-tsh]', b).forEach(x => x.onclick = () => { read(); cur.shape = x.dataset.tsh; delete cur.pts; delete cur.hp; delete cur.lib; if (cur.shape === 'round') cur.d = cur.w; draw(); });
        $$('[data-tcu]', b).forEach(x => x.onclick = () => { read(); const g = gypLib().find(q => q.id === x.dataset.tcu); Object.assign(cur, { shape: 'custom', lib: g.id, pts: clone(g.pts), hp: clone(g.hp || []) }); if (g.ar) cur.d = G.r2(cur.w / g.ar); draw(); });
        const gp = $('[data-a="gypPhoto"]', b); if (gp) gp.onclick = ev => { ev.stopPropagation(); read(); gypsumFromPhoto(g => { Object.assign(cur, { shape: 'custom', lib: g.id, pts: clone(g.pts), hp: clone(g.hp || []) }); cur.d = G.r2(cur.w / g.ar); draw(); }); };
        $$('[data-tlc]', b).forEach(x => x.onclick = () => { read(); cur.led.color = x.dataset.tlc; cur.led.on = true; draw(); });
        $$('[data-lm]', b).forEach(x => x.onclick = () => { read(); cur.led = Object.assign({ color: 'warm' }, cur.led, { mode: x.dataset.lm, on: true }); draw(); });
        $('#tbCenter', b).onclick = () => { cur.x = G.r2(c0.x); cur.y = G.r2(c0.y); toast('⊕'); };
        $('#tbFit', b).onclick = () => { read(); const m = parse($('#tbMg', b).value); if (!(m >= 0)) return toast(t('invalid'));
          // room box along its first wall, so rotated rooms work too
          const P0 = r.corners[0], P1 = r.corners[1], ang = Math.atan2(P1.y - P0.y, P1.x - P0.x), ca = Math.cos(-ang), sa = Math.sin(-ang);
          const loc = r.corners.map(p => ({ x: (p.x - P0.x) * ca - (p.y - P0.y) * sa, y: (p.x - P0.x) * sa + (p.y - P0.y) * ca }));
          const u0 = Math.min(...loc.map(p => p.x)), u1 = Math.max(...loc.map(p => p.x)), v0 = Math.min(...loc.map(p => p.y)), v1 = Math.max(...loc.map(p => p.y));
          const W = u1 - u0 - 2 * m, Dd = v1 - v0 - 2 * m; if (W < 20 || Dd < 20) return toast(t('invalid'));
          const cu = (u0 + u1) / 2, cv2 = (v0 + v1) / 2, c = Math.cos(ang), sn = Math.sin(ang);
          cur.x = G.r2(P0.x + cu * c - cv2 * sn); cur.y = G.r2(P0.y + cu * sn + cv2 * c); cur.rot = G.r2(ang * 180 / Math.PI);
          if (cur.shape === 'round') cur.w = cur.d = G.r2(Math.min(W, Dd)); else { cur.w = G.r2(W); cur.d = G.r2(Dd); }
          draw(); toast('⤢ ' + G.fmtNum(cur.w) + ' × ' + G.fmtNum(cur.d)); };
        const sv = $('#tbSave', b); if (sv) sv.onclick = () => { read(); const name = prompt(t('designName'), t('gypDesign') + ' ' + (gypLib().length + 1)); if (name == null) return; const g = { id: uid(), name: name || t('gypDesign'), pts: clone(cur.pts), hp: clone(cur.hp || []), ar: G.r2(cur.w / cur.d) }; gypLib().push(g); cur.lib = g.id; LS.set('settings', S); toast('💾 ' + g.name); draw(); };
        const del = $('#tbDel', b); if (del) del.onclick = () => { close(); commit(() => { r.ceilItems = r.ceilItems.filter(x => x.id !== cur.id); }); };
        $('#tbOk', b).onclick = () => { read(); if (cur.drop + cur.thick >= r.height) return toast(t('invalid')); close(); commit(() => { const i = r.ceilItems.findIndex(x => x.id === cur.id); if (i >= 0) r.ceilItems[i] = cur; else r.ceilItems.push(cur); }); if (!editing) toast(t('tabloAdded')); };
      };
      draw();
    }, { wide: true });
  }
  // cross-section drawings of the engraved profiles (gypsum board, aluminium channel, LED, light)
  function ptypeSvg(k) {
    const T = window.Ceil.PROFILE_TYPES[k] || {}, g = '#cbd5e1', al = T.body || '#94a3b8', led = '#fbbf24';
    const board = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${g}" stroke="#64748b" stroke-width="1"/><path d="M${x + 4} ${y + h}l6 -${h}M${x + 14} ${y + h}l6 -${h}M${x + 24} ${y + h}l6 -${h}" stroke="#94a3b8" stroke-width=".8"/>`;
    const rays = (cx, cy, spread, down) => [-1, -0.5, 0, 0.5, 1].map(i => `<line x1="${cx}" y1="${cy}" x2="${cx + i * spread}" y2="${cy + (down || 22)}" stroke="${led}" stroke-width="1.4" opacity=".7"/>`).join('');
    const chan = (cx, y, w, depth) => `<path d="M${cx - w / 2 - 6} ${y}h6v-${depth}h${w}v${depth}h6" fill="none" stroke="${al}" stroke-width="2.5"/><circle cx="${cx}" cy="${y - depth + 4}" r="2.5" fill="${led}"/><line x1="${cx - w / 2}" y1="${y - 1}" x2="${cx + w / 2}" y2="${y - 1}" stroke="#f8fafc" stroke-width="2"/>`;
    let body = '';
    const y = 26;
    if (T.place === 'wallCorner') body = `${board(4, 8, 72, 10)}<rect x="62" y="18" width="14" height="40" fill="${g}" stroke="#64748b"/><path d="M52 ${y - 8}v8h10v-8" fill="none" stroke="${al}" stroke-width="2.5"/><circle cx="57" cy="${y - 4}" r="2.5" fill="${led}"/>${rays(57, y, 10, 26)}`;
    else if (T.place === 'wallWash') body = `${board(4, 8, 72, 10)}<rect x="66" y="18" width="10" height="40" fill="${g}" stroke="#64748b"/>${chan(50, 18, 8, 9)}<path d="M50 20l14 30M50 20l15 18M50 20l10 34" stroke="${led}" stroke-width="1.6" opacity=".8"/>`;
    else if (T.place === 'stepFace') body = `${board(4, 8, 40, 10)}<rect x="44" y="8" width="32" height="26" fill="${g}" stroke="#64748b"/><path d="M44 16h-1v8h1" stroke="${al}" stroke-width="3"/><circle cx="46" cy="20" r="2.5" fill="${led}"/><path d="M44 20l-20 4M44 20l-20 -6M44 20l-18 12" stroke="${led}" stroke-width="1.4" opacity=".7"/>`;
    else if (T.place === 'stepEdge') body = `${board(4, 8, 40, 10)}<rect x="44" y="8" width="32" height="26" fill="${g}" stroke="#64748b"/><path d="M40 34h8v-8" fill="none" stroke="${al}" stroke-width="2.5"/><circle cx="45" cy="31" r="2.5" fill="${led}"/>${rays(44, 34, 12, 18)}`;
    else {
      body = board(4, 8, 72, 18);
      const n = T.lines || 1, gap = 14, w = Math.max(4, (T.w || 1.6) * 4);
      for (let i = 0; i < n; i++) { const cx = 40 + (i - (n - 1) / 2) * gap; body += (T.dark ? `<rect x="${cx - w / 2 - 4}" y="${y - 10}" width="${w + 8}" height="10" fill="#1f2937"/>` : '') + chan(cx, y, w, 10) + (T.flange ? `<line x1="${cx - w / 2 - 6}" y1="${y + 1}" x2="${cx + w / 2 + 6}" y2="${y + 1}" stroke="${al}" stroke-width="2"/>` : '') + (T.dome ? `<path d="M${cx - w / 2} ${y}q${w / 2} 7 ${w} 0" fill="#f8fafc" stroke="#e2e8f0"/>` : '') + rays(cx, y + 2, 10 + w); }
      if (T.round) body += `<path d="M10 52q0 -6 6 -6h48q6 0 6 6" fill="none" stroke="${led}" stroke-width="2"/>`;
    }
    return `<svg viewBox="0 0 80 60" width="70">${body}</svg>`;
  }
  const PROFILES = ['cove', 'l', 'double', 'ushape', 'steps', 'shadow', 'wallwash', 'corner', 'floating', 'custom'];
  function profileSvg(kind, r) {
    const glow = (x, y, rr) => `<circle cx="${x}" cy="${y}" r="${rr || 14}" fill="url(#gl${kind})"/><rect x="${x - 5}" y="${y - 3}" width="10" height="5" fill="#f59e0b"/>`;
    const p = d => `<path d="${d}" class="pr"/>`;
    const shapes = {
      cove: p('M6 8H194M6 8V58H58V38H76') + glow(66, 46),
      l: p('M6 8H194M6 8V38H66V54') + glow(56, 46),
      double: p('M6 8H194M6 8V58H48V34H90V48') + glow(80, 42),
      flat: p('M6 8H194M6 8V28H120') + glow(110, 34),
      ushape: p('M6 8H194M6 8V56H70V36M70 36H58') + glow(64, 46),
      steps: p('M6 8H194M6 8V62H34V48H62V34H90V24') + glow(80, 30, 12),
      shadow: p('M6 8H194M6 8V50H80M86 50H194') + glow(83, 54, 10),
      wallwash: p('M6 8H194M30 8V64M6 8V64') + glow(20, 30, 16),
      recessed: p('M6 8H86M110 8H194M86 8V20H110V8') + glow(98, 18, 12),
      corner: p('M6 8H194M6 8V64M6 44L42 8') + glow(22, 26, 14),
      floating: p('M6 8H194M30 34H150') + glow(40, 28, 14),
    };
    let body = shapes[kind];
    if (kind === 'custom') {
      const pts = r && r.lights && r.lights.strip.custom;
      body = pts && pts.length > 1 ? p('M' + pts.map(q => (6 + q.x * 188).toFixed(1) + ' ' + (8 + q.y * 56).toFixed(1)).join(' L')) + (r.lights.strip.customLed ? glow(6 + r.lights.strip.customLed.x * 188, 8 + r.lights.strip.customLed.y * 56) : '') : `<text x="100" y="40" font-size="16" text-anchor="middle" fill="currentColor">✎</text>`;
    }
    return `<svg viewBox="0 0 200 70" width="110"><defs><radialGradient id="gl${kind}"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#fde68a" stop-opacity="0"/></radialGradient></defs><style>.pr{fill:none;stroke:currentColor;stroke-width:4;stroke-linejoin:round}</style>${body}</svg>`;
  }
  // hand-drawn profile: tap points to draw the gypsum section, long-press/second button marks the LED
  function drawProfileSheet(r) {
    let pts = clone(r.lights.strip.custom || []), led = r.lights.strip.customLed || null, ledMode = false;
    sheet(t('drawProfile'), `<p class="muted small">${t('drawProfileHint')}</p><canvas id="pfC" class="pfc"></canvas>
      <div class="row"><button class="tb" id="pfUndo">↶</button><button class="tb" id="pfClr">✕</button><button class="tb" id="pfLed">💡 ${t('markLed')}</button><span class="grow"></span><button class="btn pri" id="pfOk">${t('save')}</button></div>`, (b, close) => {
      const c = $('#pfC', b), W = c.clientWidth || 320, H = Math.round(W * 0.4), dpr = window.devicePixelRatio || 1;
      c.width = W * dpr; c.height = H * dpr; c.style.height = H + 'px'; const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const snap = v => Math.round(v * 20) / 20;
      const paint = () => {
        ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = '#1e293b'; for (let i = 0; i <= 20; i++) { ctx.beginPath(); ctx.moveTo(i * W / 20, 0); ctx.lineTo(i * W / 20, H); ctx.moveTo(0, i * H / 20); ctx.lineTo(W, i * H / 20); ctx.stroke(); }
        ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q.x * W, q.y * H) : ctx.moveTo(q.x * W, q.y * H)); ctx.stroke();
        if (led) { const g = ctx.createRadialGradient(led.x * W, led.y * H, 1, led.x * W, led.y * H, 26); g.addColorStop(0, '#fde68aee'); g.addColorStop(1, '#fde68a00'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#f59e0b'; ctx.fillRect(led.x * W - 6, led.y * H - 3, 12, 6); }
      };
      c.onpointerdown = e => { const rc = c.getBoundingClientRect(); const q = { x: snap((e.clientX - rc.left) / rc.width), y: snap((e.clientY - rc.top) / rc.height) }; if (ledMode) { led = q; ledMode = false; $('#pfLed', b).classList.remove('on'); } else pts.push(q); paint(); };
      $('#pfUndo', b).onclick = () => { pts.pop(); paint(); }; $('#pfClr', b).onclick = () => { pts = []; led = null; paint(); };
      $('#pfLed', b).onclick = e => { ledMode = !ledMode; e.target.classList.toggle('on', ledMode); };
      $('#pfOk', b).onclick = () => { close(); commit(() => { r.lights.strip.custom = pts; r.lights.strip.customLed = led; }); };
      paint();
    }, { wide: true });
  }

  // ---- electrical points ----
  function socketSheet(r, so, wallIdx, along) {
    const editing = !!so, W = G.walls(r);
    const cur = so ? clone(so) : { id: uid(), kind: 'socket', wall: wallIdx || 0, right: G.r2(along != null ? along : 30), z: 30, code: '' };
    sheet(editing ? t('edit') : t('addSocket'), `<div class="patgrid">${SOCKETS.map(k => `<button class="pat ${cur.kind === k ? 'on' : ''}" data-sk="${k}"><span class="elicon">${EL_ICON[k]}</span><small>${t('el_' + k)}</small></button>`).join('')}</div>
      <label class="fld"><span>${t('wall')}</span><select id="soW">${W.map((w, i) => `<option value="${i}" ${i === cur.wall ? 'selected' : ''}>${w.code} — ${fmtL(w.length)}</option>`).join('')}</select></label>
      <div class="g2">${lenField(t('fromRight'), cur.right, 'id="soR"')}${lenField(t('heightFloor'), cur.z, 'id="soZ"')}</div>
      <div class="row">${[30, 110, 120, 220].map(h => `<button class="chip" data-hz="${h}">↑${h}</button>`).join('')}</div>
      <div id="soX">${socketDetail(cur)}</div>
      <div class="g2">${numField(t('loadW') + ' (W)', cur.load != null ? cur.load : '', 'id="soL" placeholder="' + ((window.Pro && Pro.LOADS[cur.kind]) || 0) + '"')}<label class="chk inl"><input type="checkbox" id="soD" ${cur.dedicated ? 'checked' : ''}> ${t('dedicatedLine')}</label></div>
      <div class="row end">${editing ? '<button class="btn danger" id="soDel">🗑</button>' : ''}<button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="soOk">${t('save')}</button></div>`, (b, close) => {
      const readX = () => { const X = $('#soX', b); if (!X) return; $$('[data-sx]', X).forEach(i => { const k = i.dataset.sx; cur[k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? Math.max(0, Math.round(+i.value || 0)) : i.value; }); cur.ctrl = $$('[data-sc2]', X).map(i => i.value); };
      const bindX = () => { const X = $('#soX', b); $$('[data-sx]', X).forEach(i => i.onchange = () => { readX(); if (i.dataset.sx === 'gangs') { X.innerHTML = socketDetail(cur); bindX(); } }); $$('[data-sc2]', X).forEach(i => i.onchange = readX); };
      bindX();
      $$('[data-sk]', b).forEach(x => x.onclick = () => { readX(); cur.kind = x.dataset.sk; if (x.dataset.sk === 'switch2' && !(cur.gangs > 1)) cur.gangs = 2; if (x.dataset.sk === 'socket2' && !(cur.outlets > 1)) cur.outlets = 2; $('#soX', b).innerHTML = socketDetail(cur); bindX(); $$('[data-sk]', b).forEach(y => y.classList.toggle('on', y === x)); if (!editing && x.dataset.sk.startsWith('switch')) $('#soZ', b).value = 120; const L = $('#soL', b); if (L && window.Pro) L.placeholder = Pro.LOADS[x.dataset.sk] || 0; });
      $$('[data-hz]', b).forEach(x => x.onclick = () => { $('#soZ', b).value = x.dataset.hz; });
      const del = $('#soDel', b); if (del) del.onclick = () => { close(); commit(() => { r.sockets = r.sockets.filter(x => x.id !== so.id); renumberSockets(r); }); };
      $('#soOk', b).onclick = () => {
        const wi = +$('#soW', b).value, R = parse($('#soR', b).value), Z = parse($('#soZ', b).value);
        if (!(R >= 0 && R <= W[wi].length && Z >= 0 && Z <= r.height)) { toast(t('invalid')); return; }
        readX(); const Lv = $('#soL', b).value.trim(); close(); commit(() => { Object.assign(cur, { wall: wi, right: R, z: Z, load: Lv === '' ? null : +Lv, dedicated: $('#soD', b).checked }); const i = r.sockets.findIndex(x => x.id === cur.id); if (i >= 0) r.sockets[i] = cur; else r.sockets.push(cur); renumberSockets(r); });
      };
    });
  }
  // what a switch controls, how many buttons, how many outlets, USB, outdoor…
  const SW_CTRL = ['spots', 'hidden', 'profile', 'magnetic', 'chandelier', 'ceilingLight', 'wallLight', 'fan', 'outdoorLight', 'heater', 'bell', 'other'];
  function socketDetail(so) {
    const isSw = String(so.kind).startsWith('switch'), isSock = ['socket', 'socket2', 'usb', 'power3'].includes(so.kind);
    const n = (x, lab, max, v) => `<label class="fld"><span>${lab}</span><input type="number" min="0" max="${max}" data-sx="${x}" value="${v}"></label>`;
    const ck2 = (x, lab) => `<label class="sw"><input type="checkbox" data-sx="${x}" ${so[x] ? 'checked' : ''}><span>${lab}</span></label>`;
    let h = '';
    if (isSw) {
      const g = Math.max(1, so.gangs || (so.kind === 'switch2' ? 2 : 1)), c = so.ctrl || [];
      h += `<div class="g2">${n('gangs', t('gangsN'), 6, g)}<label class="fld"><span>${t('swTypeT')}</span><select data-sx="swType">${['normal', 'twoWay', 'dimmer', 'smart', 'bell'].map(k => `<option value="${k}" ${so.swType === k ? 'selected' : ''}>${t('swt_' + k)}</option>`).join('')}</select></label></div>
        <div class="seclist">${Array.from({ length: g }, (_, i) => `<div class="secrow"><b>${i + 1}</b><select data-sc2="${i}">${SW_CTRL.map(k => `<option value="${k}" ${(c[i] || (i === 0 ? 'spots' : i === 1 ? 'hidden' : 'chandelier')) === k ? 'selected' : ''}>${t('ctl_' + k)}</option>`).join('')}</select></div>`).join('')}</div>`;
    }
    if (isSock) h += `<div class="g3x">${n('outlets', t('outletsN'), 6, so.outlets || (so.kind === 'socket2' ? 2 : 1))}${n('usbA', 'USB-A', 4, so.usbA || 0)}${n('usbC', 'USB-C', 4, so.usbC || 0)}</div>
      <label class="fld"><span>${t('sockTypeT')}</span><select data-sx="plug">${['uk', 'schuko', 'universal', 'us'].map(k => `<option value="${k}" ${(so.plug || 'uk') === k ? 'selected' : ''}>${t('plug_' + k)}</option>`).join('')}</select></label>${ck2('withSwitch', t('sockWithSwitch'))}`;
    h += ck2('outdoor', '🌧 ' + t('outdoorIP')) + `<label class="fld"><span>${t('noteT')}</span><input data-sx="note" value="${esc(so.note || '')}" placeholder="${t('elNotePh')}"></label>`;
    return h;
  }
  function socketSummary(so) {
    const p = [];
    if (String(so.kind).startsWith('switch')) { const g = so.gangs || (so.kind === 'switch2' ? 2 : 1); p.push(g + ' ' + t('gangsW')); if (so.ctrl && so.ctrl.length) p.push(so.ctrl.slice(0, g).map(k => t('ctl_' + k)).join(' / ')); if (so.swType && so.swType !== 'normal') p.push(t('swt_' + so.swType)); }
    if (so.outlets > 1) p.push(so.outlets + ' ' + t('outletsW')); if (so.usbA || so.usbC) p.push('USB ' + [so.usbA ? so.usbA + 'A' : '', so.usbC ? so.usbC + 'C' : ''].filter(Boolean).join('+')); if (so.outdoor) p.push('IP65'); if (so.note) p.push(so.note);
    return p.join(' · ');
  }
  const EL_ICON = { socket: '⏚', socket2: '⏚⏚', switch: '⏻', switch2: '⏻⏻', tvPoint: '📺', netPoint: '🌐', acPoint: '❄', usb: '⇌', heaterPoint: '♨', ovenPoint: '🍳', washerPoint: '🧺', power3: '⚡' };
  function renumberSockets(r) { const k = {}; for (const so of r.sockets) { const p = so.kind.startsWith('switch') ? 'SW' : so.kind === 'tvPoint' ? 'TV' : so.kind === 'netPoint' ? 'NET' : so.kind === 'acPoint' ? 'AC' : so.kind === 'heaterPoint' ? 'WH' : so.kind === 'ovenPoint' ? 'OV' : so.kind === 'washerPoint' ? 'WM' : so.kind === 'power3' ? 'PW' : so.kind === 'usb' ? 'USB' : 'P'; k[p] = (k[p] || 0) + 1; so.code = p + k[p]; } }

  // ---- furniture ----
  // furniture that occupies floor space (rugs, curtains, wall-mounted and items standing on others may overlap)
  const SOFT_FURN = ['rug', 'curtain', 'tvWall', 'tv', 'laptop', 'monitor', 'plant', 'gardenLight', 'stairs'];
  const solidFurn = f => !(f.z > 0) && !SOFT_FURN.includes(f.type);
  // separating-axis test for two convex quads (rotated rectangles); tol shrinks them a little so touching is allowed
  function quadsOverlap(A, B, tol) {
    tol = tol == null ? 0.5 : tol;
    for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], nx = q.y - p.y, ny = p.x - q.x, L = Math.hypot(nx, ny) || 1;
      const pa = A.map(v => (v.x * nx + v.y * ny) / L), pb = B.map(v => (v.x * nx + v.y * ny) / L);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
    return true;
  }
  const hitsOther = (r, f, x, y) => solidFurn(f) && (r.furniture || []).some(o => o.id !== f.id && solidFurn(o) && quadsOverlap(D.furnCorners(Object.assign({}, f, { x, y })), D.furnCorners(o)));
  // furniture placed against a wall: back to the wall, `gap` cm from it, `along` cm from the wall's first corner (or its last when fromEnd)
  function wallPlace(r, wi, w, d, gap, along, fromEnd) {
    const W = G.walls(r), wl = W[wi], ux = (wl.b.x - wl.a.x) / wl.length, uy = (wl.b.y - wl.a.y) / wl.length, o = G.outward(wl.a, wl.b), nx = -o.x, ny = -o.y;
    const k = fromEnd ? wl.length - along - w / 2 : along + w / 2;
    return { x: G.r2(wl.a.x + ux * k + nx * (gap + d / 2)), y: G.r2(wl.a.y + uy * k + ny * (gap + d / 2)), rot: Math.round(Math.atan2(nx, -ny) * 180 / Math.PI * 100) / 100 };
  }
  // after a drag: if the item's back is (almost) on a wall, remember that wall and its distances; otherwise it's free-standing
  function bindWall(r, f) {
    const W = G.walls(r); let best = null;
    W.forEach((wl, i) => {
      const p = wallPlace(r, i, f.w, f.d, 0, 0, false); if (Math.abs((((p.rot - (f.rot || 0)) % 360) + 360) % 360) > 1) return;
      const ux = (wl.b.x - wl.a.x) / wl.length, uy = (wl.b.y - wl.a.y) / wl.length, o = G.outward(wl.a, wl.b);
      const along = (f.x - wl.a.x) * ux + (f.y - wl.a.y) * uy - f.w / 2, gap = -((f.x - wl.a.x) * o.x + (f.y - wl.a.y) * o.y) - f.d / 2;
      if (gap > -1 && gap < 15 && along > -1 && along + f.w < wl.length + 1 && (!best || gap < best.gap)) best = { wall: i, gap: G.r2(Math.max(0, gap)), along: G.r2(Math.max(0, along)) };
    });
    if (best) Object.assign(f, best, { fromEnd: false }); else Object.assign(f, { wall: null, gap: null, along: null });
  }
  // first free place: against a wall (longest walls first), away from doors, not on other furniture; else anywhere inside
  function freeSpot(r, w, d, f0) {
    const W = G.walls(r), probe = Object.assign({ id: '_probe', type: 'custom', z: 0 }, f0 || {}, { w, d });
    const fits = (x, y, rot) => { const P = D.furnCorners(Object.assign({}, probe, { x, y, rot })); return P.every(p => G.pointInPoly(p, G.offsetPoly(r.corners, 0.5))) && !hitsOther(r, Object.assign({}, probe, { rot }), x, y); };
    const doorBlock = (wi, a0, a1) => (r.openings || []).some(op => op.kind === 'door' && op.wall === wi && a0 < op.right + op.width + 10 && a1 > op.right - 10);
    const order = W.map((x, i) => i).sort((i, j) => W[j].length - W[i].length);
    for (const wi of order) {
      if (W[wi].length < w) continue;
      for (let a = 0; a <= W[wi].length - w; a += 5) {
        if (doorBlock(wi, a, a + w)) continue;
        const p = wallPlace(r, wi, w, d, 1, a, false);
        if (fits(p.x, p.y, p.rot)) return Object.assign(p, { wall: wi, along: a, gap: 1 });
      }
    }
    const fr = window.Lights.frame(r);
    for (let v = fr.v0 + d / 2 + 2; v <= fr.v1 - d / 2; v += 10) for (let u = fr.u0 + w / 2 + 2; u <= fr.u1 - w / 2; u += 10) { const c = fr.toW(u, v); if (fits(c.x, c.y, 0)) return { x: G.r2(c.x), y: G.r2(c.y), rot: 0 }; }
    const c = G.centroid(r.corners); toast('⚠ ' + t('noFreeSpot')); return { x: G.r2(c.x), y: G.r2(c.y), rot: 0 };
  }
  // distances from a furniture item to the room's sides (along the first wall = u, across = v)
  function furnDistances(r, f) {
    const fr = window.Lights.frame(r), P = r.corners, a = P[0], b = P[1], L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
    const loc = D.furnCorners(f).map(p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * -uy + (p.y - a.y) * ux }));
    const u0 = Math.min(...loc.map(p => p.u)), u1 = Math.max(...loc.map(p => p.u)), v0 = Math.min(...loc.map(p => p.v)), v1 = Math.max(...loc.map(p => p.v));
    const W = G.walls(r), side = (nx, ny) => { let best = null, bd = -2; W.forEach(w => { const n = G.outward(w.a, w.b), dn = (n.x * ux + n.y * uy) * nx + (n.x * -uy + n.y * ux) * ny; if (dn > bd + 1e-6) { bd = dn; best = w.code; } }); return best; };
    return { ux, uy, sides: [
      { k: 'u0', wall: side(-1, 0), d: u0 - fr.u0, axis: 'u', sign: 1 }, { k: 'u1', wall: side(1, 0), d: fr.u1 - u1, axis: 'u', sign: -1 },
      { k: 'v0', wall: side(0, -1), d: v0 - fr.v0, axis: 'v', sign: 1 }, { k: 'v1', wall: side(0, 1), d: fr.v1 - v1, axis: 'v', sign: -1 }] };
  }
  // keep a furniture item fully inside its room: stop at the wall and slide along it
  function clampFurn(r, f, nx, ny) {
    if (r.outdoor && r.openArea) return { x: nx, y: ny };
    const poly = G.offsetPoly(r.corners, 0.5), loose = G.offsetPoly(r.corners, 4);
    const inside = (x, y, P) => D.furnCorners(Object.assign({}, f, { x, y })).every(p => G.pointInPoly(p, P));
    const freeNow = !hitsOther(r, f, f.x, f.y); // an item already overlapping (old data) may be dragged out freely
    const ok = (x, y) => inside(x, y, poly) && (!freeNow || !hitsOther(r, f, x, y));
    if (ok(nx, ny)) return { x: G.r2(nx), y: G.r2(ny) };
    if (!inside(f.x, f.y, loose)) return { x: G.r2(nx), y: G.r2(ny) }; // was really outside already: let the user bring it in
    const search = (x0, y0, x1, y1) => { let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(x0 + (x1 - x0) * m, y0 + (y1 - y0) * m)) lo = m; else hi = m; } return { x: x0 + (x1 - x0) * lo, y: y0 + (y1 - y0) * lo }; };
    const sx = ok(f.x, f.y) ? f.x : f.x, sy = f.y;
    let p = ok(sx, sy) ? search(sx, sy, nx, ny) : { x: sx, y: sy };
    if (ok(p.x, p.y)) { p = search(p.x, p.y, nx, p.y); p = search(p.x, p.y, p.x, ny); } // slide along the walls
    return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
  }
  function clampTablo(r, it, nx, ny) {
    const ins = (x, y, k) => window.Ceil.tabloOutline(Object.assign({}, it, { x, y })).outer.every(p => G.pointInPoly(p, G.offsetPoly(r.corners, k)));
    const ok = (x, y) => ins(x, y, 0.5);
    if (ok(nx, ny) || !ins(it.x, it.y, 4)) return { x: G.r2(nx), y: G.r2(ny) };
    const f = { x: it.x, y: it.y }, srch = (x0, y0, x1, y1) => { let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(x0 + (x1 - x0) * m, y0 + (y1 - y0) * m)) lo = m; else hi = m; } return { x: x0 + (x1 - x0) * lo, y: y0 + (y1 - y0) * lo }; };
    let p = srch(f.x, f.y, nx, ny); p = srch(p.x, p.y, nx, p.y); p = srch(p.x, p.y, p.x, ny); return { x: G.r2(p.x), y: G.r2(p.y) };
  }
  function addFurnitureQuick(r, preset) {
    const [type, w, d, h, color, z] = preset;
    const soft = z || SOFT_FURN.includes(type) || ['rug', 'diningTable', 'coffeeTable', 'chair', 'officeChair'].includes(type);
    const pos = soft ? (() => { const c = G.centroid(r.corners); return { x: G.r2(c.x), y: G.r2(c.y), rot: 0 }; })() : freeSpot(r, w, d, { type });
    const f = { id: uid(), type, name: t('f_' + type), w, d, h, z: z || 0, color, photo: '', x: pos.x, y: pos.y, rot: pos.rot || 0, opt: Object.assign({}, FURN_OPT_DEF[type] || {}) };
    if (pos.wall != null) Object.assign(f, { wall: pos.wall, gap: pos.gap, along: pos.along });
    if (STAIR_PRESET[type]) {
      const shape = STAIR_PRESET[type]; f.type = 'stairs';
      f.stair = Object.assign(window.Stairs.defaults(), { shape }, shape === 'entrance' ? { steps: 3, rise: 15, run: 40, width: 180, material: 'marble' } : shape === 'spiral' ? { width: 90, steps: 16 } : {});
      const L = window.Stairs.layout(f.stair); f.w = G.r2(L.w); f.d = G.r2(L.d); f.h = G.r2(L.h);
      const p2 = freeSpot(r, f.w, f.d, { type: 'stairs' }); f.x = p2.x; f.y = p2.y; f.rot = p2.rot || 0;
    }
    commit(() => { r.furniture.push(f); sel = r.id; selFurn = f.id; });
    toast('✓ ' + f.name); return f;
  }
  function furnPicker(r) {
    const cats = ['bed', 'living', 'office', 'dining', 'kitchen', 'bath', 'stairs', 'outdoor'];
    sheet(t('addFurniture') + ' — ' + r.name, `<p class="muted small">${t('pickPresetQuick')}</p>
      ${cats.map(c => `<h4>${t('fc_' + c)}</h4><div class="fgrid">${FURN_PRESETS.filter(p => p[6] === c).map(p => `<button class="fpre" data-pre="${p[0]}"><span class="fico">${FURN_ICON[p[0]] || '▭'}</span>${t('f_' + p[0])}<small>${p[1]}×${p[2]}</small></button>`).join('')}</div>`).join('')}
      ${(S.library.furniture || []).length ? `<h4>📚 ${t('library')}</h4><div class="fgrid">${S.library.furniture.map(x => `<button class="fpre" data-libf="${x.id}">${x.photo ? `<img src="${x.photo}">` : `<span style="background:${x.color}"></span>`}${esc(x.name)}<small>${G.fmtNum(x.w)}×${G.fmtNum(x.d)}</small></button>`).join('')}</div>` : ''}
      <div class="row"><button class="btn" id="fuCustom">＋ ${t('customItem')}</button><button class="btn" id="fuPhoto">📷 ${t('fromPhotoItem')}</button><button class="btn" id="fuSketch">📝 ${t('fromSketch')}</button></div>`, (b, close) => {
      $('#fuSketch', b).onclick = () => { close(); window.ProUI.sketchToDesign(d => { designs().unshift(d); saveDesigns(); carpToRoomDirect(r, d); }); };
      $$('[data-pre]', b).forEach(x => x.onclick = () => { close(); const f = addFurnitureQuick(r, FURN_PRESETS.find(q => q[0] === x.dataset.pre)); afterAdd(r, f); });
      $$('[data-libf]', b).forEach(x => x.onclick = () => { const p = S.library.furniture.find(q => q.id === x.dataset.libf); close(); const f = addFurnitureQuick(r, [p.type || 'custom', p.w, p.d, p.h, p.color, p.z || 0]); commit(() => { const ff = r.furniture.find(q => q.id === f.id); ff.name = p.name; ff.photo = p.photo || ''; }); afterAdd(r, f); });
      $('#fuCustom', b).onclick = () => { close(); const f = addFurnitureQuick(r, ['custom', 100, 60, 80, '#a78bfa', 0]); furnSheet(r, r.furniture.find(q => q.id === f.id)); };
      $('#fuPhoto', b).onclick = () => pickPhoto('camera').then(c => { close(); const f = addFurnitureQuick(r, ['custom', 100, 60, 80, avgColor(c), 0]); commit(() => { const ff = r.furniture.find(q => q.id === f.id); ff.photo = thumb(c, 256); }); furnSheet(r, r.furniture.find(q => q.id === f.id)); }).catch(e => { if (!/cancel/i.test(String(e && e.message))) toast(t('photoErr')); });
    }, { wide: true });
  }
  function afterAdd(r, f) { if (tab === 'plan') { drawPlan(); } const ff = r.furniture.find(q => q.id === f.id); if (ff) setTimeout(() => furnSheet(r, ff), 150); }
  const FURN_ICON = { dresser: '🪞', chestDrawers: '🗄', bedDouble: '🛏', bedSingle: '🛏', wardrobe: '🚪', nightstand: '🗄', sofa: '🛋', armchair: '💺', coffeeTable: '▭', tv: '📺', tvWall: '🖼', tvUnit: '📺', bookshelf: '📚', plant: '🪴', rug: '🟥', curtain: '🪟',
    computerDesk: '🖥', desk: '🖊', stairsFloating: '🪜', stairsL: '🪜', stairsU: '🪜', stairsSpiral: '🌀', entranceSteps: '🏛', treeRound: '🌳', palm: '🌴', cypress: '🌲', bush: '🌿', flowerBed: '🌷', rosePot: '🌹', vaseTall: '🏺', planter: '🪴', gardenLight: '💡', bench: '🪑', officeChair: '🪑', laptop: '💻', monitor: '🖥', diningTable: '🍽', chair: '🪑', kitchenBase: '🗄', wallCabinet: '🗄', fridge: '🧊', bathtub: '🛁', toilet: '🚽', washbasin: '🚰', shower: '🚿', stairs: '🪜' };
  function stairForm(f) {
    const st = Object.assign(window.Stairs.defaults(), f.stair || {}), L = window.Stairs.layout(st);
    return `<h4>🪜 ${t('stairsShape')}</h4><div class="seg wrapseg" id="stShape">${window.Stairs.SHAPES.map(k => `<button data-v="${k}" class="${st.shape === k ? 'on' : ''}">${t('ss_' + k)}</button>`).join('')}</div>
      <div class="g2">${numField(t('stepsN'), st.steps, 'id="stN"')}${lenField(t('stepRise'), st.rise, 'id="stR"')}${lenField(t('stepRun'), st.run, 'id="stT"')}${lenField(t('stairWidth'), st.width, 'id="stW"')}
      <label class="fld"><span>${t('material')}</span><select id="stM">${['marble', 'wood', 'concrete', 'color'].map(m => `<option value="${m}" ${st.material === m ? 'selected' : ''}>${t('mat_' + m)}</option>`).join('')}</select></label></div>
      <label class="sw"><input type="checkbox" id="stRail" ${st.rail ? 'checked' : ''}><span>${t('railing')}</span></label>
      <label class="sw"><input type="checkbox" id="stLed" ${st.led && st.led.on ? 'checked' : ''}><span>💡 ${t('stairLed')}</span></label>
      <div class="pal">${LIGHT_COLORS.map(([v, c]) => `<button class="swatch ${st.led && st.led.color === v ? 'on' : ''}" data-stlc="${v}" style="background:${c}"></button>`).join('')}</div>
      <p class="calcinfo">${t('totalRise')}: <b>${G.fmtNum(L.h)}</b> cm · ${t('footprint')}: <b>${G.fmtNum(L.w)} × ${G.fmtNum(L.d)}</b> cm · ${t('blondel')}: <b>${G.fmtNum(2 * st.rise + st.run)}</b> cm ${2 * st.rise + st.run >= 60 && 2 * st.rise + st.run <= 66 ? '✓' : '⚠'}</p>`;
  }
  function readStair(b, f) {
    const st = Object.assign(window.Stairs.defaults(), f.stair || {});
    const on = $('#stShape .on', b); if (on) st.shape = on.dataset.v;
    st.steps = Math.max(2, Math.round(+$('#stN', b).value || st.steps)); const R = parse($('#stR', b).value), T = parse($('#stT', b).value), W = parse($('#stW', b).value);
    if (R > 0) st.rise = R; if (T > 0) st.run = T; if (W > 0) st.width = W; st.material = $('#stM', b).value; st.rail = $('#stRail', b).checked;
    st.led = Object.assign({}, st.led, { on: $('#stLed', b).checked }); const lc = $('[data-stlc].on', b); if (lc) st.led.color = lc.dataset.stlc;
    return st;
  }
  // small drawing of what width / depth / height mean for this item
  function dimSvg() {
    return `<svg viewBox="0 0 220 120" class="dimsvg"><path d="M60 30 L150 30 L180 15 L90 15 Z" fill="#cbd5e1" stroke="#475569"/><path d="M60 30 L150 30 L150 105 L60 105 Z" fill="#e2e8f0" stroke="#475569"/><path d="M150 30 L180 15 L180 90 L150 105 Z" fill="#94a3b8" stroke="#475569"/>
      <path d="M60 113 L150 113" stroke="#0f766e" stroke-width="2"/><text x="105" y="119" font-size="11" text-anchor="middle" fill="#0f766e" font-weight="700">${t('width')}</text>
      <path d="M186 90 L186 15" stroke="#b45309" stroke-width="2"/><text x="196" y="58" font-size="11" fill="#b45309" font-weight="700" transform="rotate(90 196 58)">${t('itemH')}</text>
      <path d="M154 110 L184 95" stroke="#7c3aed" stroke-width="2"/><text x="170" y="112" font-size="11" fill="#7c3aed" font-weight="700">${t('depth')}</text>
      <path d="M20 108 L20 18" stroke="#64748b" stroke-dasharray="3 3"/><text x="8" y="70" font-size="10" fill="#64748b" transform="rotate(-90 8 70)">${t('wallW')}</text></svg>`;
  }
  // built-in units (wardrobe, shelves, TV unit, niche…) in wood or gypsum board, with what is inside
  const BUILT = ['wardrobe', 'bookshelf', 'tvUnit', 'builtin'];
  const BUILT_DEF = { mat: 'wood', T: 10, sections: 0, secKinds: '', shelves: 4, shelfMat: 'wood', drawers: 0, doorType: 'hinged', doors: 0, led: false, ledShelves: false, ledColor: 'warm', rod: true, plinth: 8 };
  function builtForm(f, o, num, ck) {
    o = Object.assign({}, BUILT_DEF, o); const sec = (k, list, lab) => `<label class="fld"><span>${lab}</span><div class="seg wrapseg" data-fos="${k}">${list.map(v => `<button data-v="${v}" class="${o[k] === v ? 'on' : ''}">${t(k + '_' + v)}</button>`).join('')}</div></label>`;
    const n = o.sections || autoSections(f, o), kinds = secKindsOf(f, o, n);
    return `${sec('mat', ['wood', 'gypsum'], t('bodyMat'))}
      ${o.mat === 'gypsum' ? `<p class="muted small">🧱 ${t('gypBuiltHint')}</p>${num('T', t('sideT'), 20)}` : ''}
      <div class="g2">${num('sections', t('sectionsN') + ' (0 = ' + t('auto') + ': ' + n + ')', 8)}${num('shelves', t('shelvesPerSec'), 12)}</div>
      <label class="fld"><span>${t('secLayout')}</span><div class="seclist">${kinds.map((k, i) => `<div class="secrow"><b>${i + 1}</b><select data-sk="${i}">${['shelves', 'hang', 'hang2', 'hangShelves', 'drawersHang', 'drawersShelves', 'drawers', 'open', 'tv'].map(v => `<option value="${v}" ${k === v ? 'selected' : ''}>${t('sk_' + v)}</option>`).join('')}</select></div>`).join('')}</div></label>
      ${sec('shelfMat', ['wood', 'gypsum', 'glass'], t('shelfMatT'))}
      ${num('drawers', t('drawersN'), 10)}
      ${sec('doorType', ['hinged', 'sliding', 'accordion', 'curtain', 'none'], t('doorsType'))}
      ${num('doors', t('doorsN') + ' (0 = ' + t('auto') + ')', 12)}
      ${ck('led', '💡 ' + t('ledInside'))}${ck('ledShelves', '💡 ' + t('ledShelves'))}
      ${sec('ledColor', ['warm', 'neutral', 'cool'], t('ledColorT'))}
      ${builtSummary(f, o)}`;
  }
  // what this one unit needs, from its real size
  // full take-off of one built-in unit with prices (from the quantities settings)
  function builtCost(f, o, rr) {
    const g = P.calc.gypsum, bi = g.builtIn || {}, gz = bi.gauge || 't05';
    const B = Pro.builtTakeoff(Object.assign({}, f, { opt: o || f.opt }), { L: g.boardL || 240, W: g.boardW || 120, roomH: rr ? rr.height : 0, studBar: bi.studBar || 300, trackBar: bi.trackBar || 300 });
    const bp = ((g.boardTypes || {})[bi.boardType || 'regular'] || {}).price || g.price || 0, gzT = String(gz).replace('t0', '0.') + ' mm', sT = bi.studW || 'C50';
    const rows = [];
    if (B.gyp) {
      rows.push({ k: 'builtInBoards', name: t('builtInBoards'), spec: B.cfg.L + '×' + B.cfg.W + ' · ' + (g.thick || 12.5) + ' mm · ' + t('bt_' + (bi.boardType || 'regular')), q: B.boards, u: 'u_pc', p: bp, m: G.fmtNum(B.area, 2) + ' m² · ' + t('wastePct') + ' ' + G.fmtNum(B.waste, 0) + '%' });
      rows.push({ k: 'builtInTrack', name: t('builtInTrack'), spec: 'U' + sT.slice(1) + ' · ' + gzT + ' · ' + B.cfg.trackBar + ' cm', q: B.trackBars, u: 'u_bar', p: (bi.trackPrices || {})[gz] || bi.trackPrice || 0, m: G.fmtNum((B.track + B.wallTrack) / 100, 1) + ' m' });
      rows.push({ k: 'builtInStud', name: t('builtInStud'), spec: sT + ' · ' + gzT + ' · ' + B.cfg.studBar + ' cm', q: B.studBars, u: 'u_bar', p: (bi.studPrices || {})[gz] || bi.studPrice || 0, m: G.fmtNum(B.stud / 100, 1) + ' m' });
      rows.push({ k: 'cornerBead', name: t('cornerBead'), spec: '300 cm', q: B.beadBars, u: 'u_bar', p: bi.beadPrice || 0, m: G.fmtNum(B.bead / 100, 1) + ' m' });
      if (B.angle) rows.push({ k: 'shelfAngles', name: t('shelfAngles'), spec: 'L · 300 cm', q: B.angleBars, u: 'u_bar', p: bi.anglePrice || 0, m: G.fmtNum(B.angle / 100, 1) + ' m' });
      rows.push({ k: 'builtInScrews', name: t('builtInScrews'), spec: '', q: B.screwsG + B.screwsM, u: 'u_pc', p: 0, m: B.screwsG + ' + ' + B.screwsM });
    }
    if (B.shelves && B.shelfMat === 'wood') rows.push({ k: 'woodShelves', name: t('woodShelves'), spec: Math.round(B.sw) + '×' + Math.round(f.d - 3) + ' · ' + (bi.woodT || 18) + ' mm', q: B.shelves, u: 'u_pc', p: bi.shelfPrice || 0, m: '' });
    else if (B.shelves && B.shelfMat === 'glass') rows.push({ k: 'glassShelves', name: t('shelvesW') + ' (' + t('shelfMat_glass') + ')', spec: Math.round(B.sw) + '×' + Math.round(f.d - 3) + ' · 8 mm', q: B.shelves, u: 'u_pc', p: 0, m: '' });
    if (B.rods) rows.push({ k: 'rails', name: t('railsW'), spec: Math.round(B.sw) + ' cm', q: B.rods, u: 'u_pc', p: 0, m: '' });
    if (B.led) rows.push({ k: 'led', name: t('furnLed'), spec: '', q: +(B.led / 100).toFixed(2), u: 'u_m', p: P.calc.lighting.stripPrice || 0, m: '' });
    if (B.doorArea) rows.push({ k: 'door', name: t('doorsType') + ': ' + t('doorType_' + B.doorType), spec: '', q: +B.doorArea.toFixed(2), u: 'u_m2', p: 0, m: '' });
    const total = rows.reduce((a, r) => a + r.q * (r.p || 0), 0);
    return { B, rows, total };
  }
  function builtSummary(f, o) {
    if (!window.Pro || !Pro.builtTakeoff) return '';
    const rr = roomView && room(roomView), { B, rows, total } = builtCost(f, o, rr), g = P.calc.gypsum;
    const parts = {}; B.pieces.forEach(p => { const k = p.name + '|' + Math.round(Math.max(p.a, p.b)) + '×' + Math.round(Math.min(p.a, p.b)); parts[k] = (parts[k] || 0) + 1; });
    return `<div class="mcard"><h4>🧾 ${t('unitNeeds')}</h4>
      ${B.gyp ? `<div class="bigstats"><div><b>${B.boards}</b><span>${t('gypsumW')} ${B.cfg.L}×${B.cfg.W}</span></div><div><b>${B.trackBars + B.studBars}</b><span>${t('metalPcs')} (${B.trackBars} ${t('trackW')} + ${B.studBars} ${t('studW')})</span></div><div><b>${B.beadBars + (B.angleBars || 0)}</b><span>${t('cornerBead')} / ${t('shelfAngles')}</span></div></div>
        <p class="muted small">🏗 ${t('builtHow').replace('{n}', B.n + 1).replace('{T}', B.T)}</p>` : ''}
      <table class="res order"><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('price')}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${r.name}${r.spec ? `<br><small class="muted" dir="ltr">${r.spec}</small>` : ''}${r.m ? `<br><small class="muted">${r.m}</small>` : ''}</td><td class="num"><b>${r.q}</b> ${t(r.u)}</td><td class="num">${r.p ? money(r.q * r.p) : '<small class="muted">—</small>'}</td></tr>`).join('')}</tbody>
      ${total ? `<tfoot><tr><td colspan="2">${t('total')}</td><td class="num">${money(total)}</td></tr></tfoot>` : ''}</table>
      ${B.gyp ? `<details><summary><b>✂ ${t('cutListT')}</b> (${B.pieces.length} ${t('piecesW')})</summary><table class="res"><tbody>${Object.keys(parts).map(k => { const [nm, sz] = k.split('|'); return `<tr><td>${t(nm)}</td><td class="num" dir="ltr">${sz}</td><td class="num">× ${parts[k]}</td></tr>`; }).join('')}</tbody></table></details>
        <div class="row wrap"><button class="btn" data-a="builtDraw" data-f="${f.id}" data-m="metal">🔩 ${t('metalPlanT')}</button><button class="btn" data-a="builtDraw" data-f="${f.id}" data-m="gypsum">▦ ${t('gypPlanT')}</button><button class="btn" data-a="builtSheets" data-f="${f.id}">🗺 ${t('builtSheetsT')}</button><button class="btn pri" data-a="builtShop" data-f="${f.id}">📐 ${t('builtShopT')}</button></div>
        <p class="muted small">${t('gypThick')}: ${(g.thick || 12.5)} mm · ${t('sideT')}: ${B.T} cm · ${t('pricesFromQty')}</p>` : ''}</div>`;
  }
  function builtShopDoc(rr, f) {
    const { B, rows, total } = builtCost(f, f.opt, rr), rtl = S.lang === 'ar', doc = new Report.Doc(rtl, f.name + ' — ' + t('builtShopT'), (S.biz && S.biz.name) || 'MHM Plan');
    const cv = (fn, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; };
    doc.heading('📐 ' + t('builtShopT') + ' — ' + f.name, 1);
    doc.text(P.name + ' · ' + rr.name + ' · ' + Math.round(f.w) + '×' + Math.round(f.d) + '×' + Math.round(f.h) + ' cm · ' + t('mat_' + ((f.opt && f.opt.mat) || 'wood')) + ' · ' + t('sideT') + ' ' + B.T + ' cm', { size: 18, color: '#475569' });
    doc.stats([[t('gypsumW'), B.boards + ' × ' + B.cfg.L + '×' + B.cfg.W], [t('metalPcs'), String(B.trackBars + B.studBars)], [t('cornerBead'), String(B.beadBars)]]);
    doc.table([{ label: t('item'), w: 3 }, { label: t('details'), w: 2.4, num: 1 }, { label: t('qty'), w: 1.2, num: 1 }, { label: t('cost'), w: 1.4, num: 1 }], rows.map(r => [r.name, (r.spec || '') + (r.m ? ' · ' + r.m : ''), r.q + ' ' + t(r.u), r.p ? money(r.q * r.p) : '']), total ? { size: 17, foot: [t('total'), '', '', money(total)] } : { size: 17 });
    doc.newPage(); doc.heading('🔩 ' + t('metalPlanT'), 2); doc.image(cv((c, w, h) => Pro.drawBuiltFrame(c, w, h, f, B, t, 2.2, 'metal'), 2000, 1500), 1100, 825);
    doc.newPage(); doc.heading('▦ ' + t('gypPlanT'), 2); doc.image(cv((c, w, h) => Pro.drawBuiltFrame(c, w, h, f, B, t, 2.2, 'gypsum'), 2000, 1500), 1100, 825);
    const rowsN = Math.ceil(B.sheets.length / Math.min(3, B.sheets.length || 1));
    doc.newPage(); doc.heading('🗺 ' + t('builtSheetsT'), 2); doc.text(B.boards + ' × ' + B.cfg.L + '×' + B.cfg.W + ' · ' + t('wastePct') + ' ' + G.fmtNum(B.waste, 0) + '%', { size: 18 }); doc.image(cv((c, w, h) => Pro.drawBuiltSheets(c, w, h, B, t, 2.2), 2000, Math.max(900, rowsN * 700)), 1100, Math.round(1100 * Math.max(900, rowsN * 700) / 2000));
    const parts = {}; B.pieces.forEach(p => { const k = t(p.name) + '|' + Math.round(Math.max(p.a, p.b)) + '×' + Math.round(Math.min(p.a, p.b)); parts[k] = (parts[k] || 0) + 1; });
    doc.table([{ label: t('item'), w: 3 }, { label: t('size'), w: 2, num: 1 }, { label: t('qty'), w: 1, num: 1 }], Object.keys(parts).map(k => { const [a, b] = k.split('|'); return [a, b, '× ' + parts[k]]; }), { size: 17 });
    doc.finish(t); return doc;
  }
  function autoSections(f, o) { return Math.max(1, Math.round(f.w / (f.type === 'wardrobe' ? 80 : 90))); }
  function secKindsOf(f, o, n) { const a = String(o.secKinds || '').split(',').filter(Boolean); return Array.from({ length: n }, (_, i) => a[i] || (f.type === 'wardrobe' ? (i === 0 ? 'hang' : i === n - 1 && n > 2 ? 'drawers' : i % 2 ? 'shelves' : 'hang') : f.type === 'tvUnit' ? (i === Math.floor(n / 2) ? 'tv' : 'shelves') : 'shelves')); }
  function furnOptsForm(f) {
    const o = Object.assign({}, FURN_OPT_DEF[f.type] || {}, f.opt || {}), num = (k, label, max) => `<label class="fld"><span>${label}</span><input type="number" min="0" max="${max || 20}" step="1" data-fo="${k}" value="${o[k] || 0}"></label>`;
    const ck = (k, label) => `<label class="sw"><input type="checkbox" data-fo="${k}" ${o[k] ? 'checked' : ''}><span>${label}</span></label>`;
    let h = '';
    if (BUILT.includes(f.type)) h = builtForm(f, o, num, ck);
    if (f.type === 'nightstand') h = `<div class="g2">${num('drawers', t('drawersN'), 6)}</div>${ck('lamp', t('withLamp'))}`;
    if (f.type === 'dresser') h = `<div class="g2">${num('drawers', t('drawersN'), 10)}</div>${ck('mirror', t('withMirror'))}`;
    if (f.type === 'chestDrawers') h = `<div class="g2">${num('drawers', t('drawersN'), 10)}</div>`;
    if (f.type === 'bookshelf') h = `<div class="g2">${num('shelves', t('shelvesN'), 12)}${num('doors', t('doorsN'), 6)}</div>`;
    if (f.type === 'tvUnit') h = `<div class="g2">${num('drawers', t('drawersN'), 8)}${num('doors', t('doorsN'), 6)}</div>`;
    if (f.type === 'kitchenBase' || f.type === 'wallCabinet') h = `<div class="g2">${num('doors', t('doorsN'), 4)}${f.type === 'kitchenBase' ? num('drawers', t('drawersN'), 5) : ''}</div>`;
    if (f.type === 'cabinet' && f.design) h = `<p class="muted small">${t('designedInCarp')}</p><button class="tb pri" id="fuCarp">🪚 ${t('openDesign')}</button>`;
    return h ? `<h4>⚙ ${t('furnOptions')}</h4>${h}` : '';
  }
  function furnSheet(r, f) {
    if (!f) { furnPicker(r); return; }
    const W = G.walls(r), n = r.corners.length;
    let mode = f.wall != null && W[f.wall] ? 'wall' : 'free', wi = f.wall != null && W[f.wall] ? f.wall : 0, fromEnd = !!f.fromEnd;
    const ds = furnDistances(r, f);
    sheet(f.name, `
      <div class="row">${f.photo ? `<img class="fbig" src="${f.photo}">` : `<span class="fico big">${FURN_ICON[f.type] || '▭'}</span>`}<button class="tb" id="fuCam">📷 ${t('takePhoto')}</button><button class="tb" id="fuGal">🖼</button></div>
      <label class="fld"><span>${t('roomName')}</span><input id="fuName" value="${esc(f.name)}"></label>
      <div class="box"><h4>📏 ${t('furnSizes')}</h4>${dimSvg()}
        <div class="g3x">${lenField('↔ ' + t('width'), f.w, 'id="fuW"')}${lenField('⤢ ' + t('depth'), f.d, 'id="fuD"')}${lenField('↕ ' + t('topHeight'), G.r2((f.z || 0) + f.h), 'id="fuTopH"')}</div>
        <div class="g2">${lenField(t('startsAt'), f.z || 0, 'id="fuZ"')}<label class="fld"><span>${t('toCeiling')}</span><input id="fuToC" readonly value="${G.fmtNum(r.height - (f.z || 0) - f.h)}"></label></div>
        <p class="muted small">${t('furnSizesHint')}</p></div>
      ${f.type === 'stairs' ? stairForm(f) : ''}
      <div class="box"><h4>📍 ${t('furnPlace')}</h4>
        <div class="seg" id="fuMode"><button data-v="wall" class="${mode === 'wall' ? 'on' : ''}">🧱 ${t('againstWall')}</button><button data-v="free" class="${mode === 'free' ? 'on' : ''}">✥ ${t('freeInRoom')}</button></div>
        <div id="fuWallBox" ${mode === 'wall' ? '' : 'hidden'}>
          <p class="muted small">${t('whichWall')}</p><div class="chips" id="fuWalls">${W.map((w, i) => `<button class="chip ${i === wi ? 'on' : ''}" data-fw="${i}">${w.code} · ${G.fmtNum(w.length)}</button>`).join('')}</div>
          <div class="g2">${lenField(t('gapFromWall'), f.gap != null ? f.gap : 0, 'id="fuGap"')}${lenField(t('fromCorner'), f.along != null ? f.along : 0, 'id="fuAlong"')}</div>
          <div class="seg" id="fuEnd"></div><p class="calcinfo" id="fuWInfo"></p></div>
        <div id="fuFreeBox" ${mode === 'free' ? '' : 'hidden'}>
          <div class="g2">${ds.sides.map(sd => lenField(t('fromWallX') + ' ' + sd.wall, G.r2(sd.d), `data-side="${sd.k}" data-orig="${G.r2(sd.d)}"`)).join('')}</div>
          <div class="row"><button class="tb" id="fuRot">⟳ 90°</button><span class="muted small" id="fuRotV">${f.rot || 0}°</span></div></div>
      </div>
      <div id="fuOpts">${furnOptsForm(f)}</div>
      <div class="row"><span>${t('color')}</span><input type="color" id="fuC" value="${esc(f.color)}"><code id="fuCx">${esc(f.color)}</code><span class="grow"></span><label class="sw"><input type="checkbox" id="fuSave"><span>${t('saveToLib')}</span></label></div>
      <div class="row end"><button class="btn danger" id="fuDel">🗑</button><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="fuOk">${t('save')}</button></div>`, (b, close) => {
      let photo = f.photo || '', rot = f.rot || 0;
      const opt = Object.assign({}, FURN_OPT_DEF[f.type] || {}, f.opt || {});
      const wallInfo = () => {
        const w = W[wi], A = r.labels[wi], B = r.labels[(wi + 1) % n], wid = parse($('#fuW', b).value) || f.w, al = parse($('#fuAlong', b).value) || 0;
        $('#fuEnd', b).innerHTML = `<button data-v="0" class="${!fromEnd ? 'on' : ''}">${t('fromCornerX')} ${esc(A)}</button><button data-v="1" class="${fromEnd ? 'on' : ''}">${t('fromCornerX')} ${esc(B)}</button>`;
        $$('#fuEnd button', b).forEach(x => x.onclick = () => { fromEnd = x.dataset.v === '1'; wallInfo(); });
        const other = w.length - al - wid;
        $('#fuWInfo', b).innerHTML = other < -0.05 ? `<span class="bad">⚠ ${t('tooLongWall')} (${G.fmtNum(w.length)} cm)</span>` : `${t('wallW')} ${w.code}: ${G.fmtNum(w.length)} cm · ${t('fromCornerX')} ${esc(fromEnd ? A : B)}: <b>${G.fmtNum(other)}</b> cm`;
      };
      wallInfo();
      ['#fuW', '#fuAlong'].forEach(q => $(q, b).addEventListener('input', wallInfo));
      $$('#fuMode button', b).forEach(x => x.onclick = () => { mode = x.dataset.v; $$('#fuMode button', b).forEach(y => y.classList.toggle('on', y === x)); $('#fuWallBox', b).hidden = mode !== 'wall'; $('#fuFreeBox', b).hidden = mode !== 'free'; });
      $$('[data-fw]', b).forEach(x => x.onclick = () => { wi = +x.dataset.fw; $$('[data-fw]', b).forEach(y => y.classList.toggle('on', y === x)); wallInfo(); });
      const topUpd = () => { const z = parse($('#fuZ', b).value) || 0, top = parse($('#fuTopH', b).value); $('#fuToC', b).value = G.fmtNum(r.height - top); if (top <= z) $('#fuToC', b).value = '⚠'; void z; };
      ['#fuZ', '#fuTopH'].forEach(q => $(q, b).addEventListener('input', topUpd));
      $$('[data-fo]', b).forEach(i => i.onchange = () => { opt[i.dataset.fo] = i.type === 'checkbox' ? i.checked : Math.max(0, Math.round(+i.value || 0)); if (BUILT.includes(f.type)) refreshOpts(); });
      $$('[data-sk]', b).forEach(i => i.onchange = () => { const n = opt.sections || autoSections(f, opt), k = secKindsOf(f, opt, n); k[+i.dataset.sk] = i.value; opt.secKinds = k.join(','); if (BUILT.includes(f.type)) refreshOpts(); });
      const refreshOpts = () => { const box = $('#fuOpts', b); if (!box) return; box.innerHTML = furnOptsForm(Object.assign({}, f, { opt })); bindOpts(); };
      const bindOpts = () => { const box = $('#fuOpts', b); if (!box) return;
        $$('[data-fo]', box).forEach(i => i.onchange = () => { opt[i.dataset.fo] = i.type === 'checkbox' ? i.checked : Math.max(0, Math.round(+i.value || 0)); refreshOpts(); });
        $$('[data-sk]', box).forEach(i => i.onchange = () => { const n = opt.sections || autoSections(f, opt), k = secKindsOf(f, opt, n); k[+i.dataset.sk] = i.value; opt.secKinds = k.join(','); refreshOpts(); });
        $$('[data-fos]', box).forEach(sg => $$('button', sg).forEach(x => x.onclick = () => { opt[sg.dataset.fos] = x.dataset.v; refreshOpts(); })); };
      $$('[data-fos]', b).forEach(sg => $$('button', sg).forEach(x => x.onclick = () => { opt[sg.dataset.fos] = x.dataset.v; $$('button', sg).forEach(y => y.classList.toggle('on', y === x)); if (BUILT.includes(f.type)) refreshOpts(); }));
      const cb = $('#fuCarp', b); if (cb) cb.onclick = () => { close(); const d0 = (S.library.designs || []).find(x => x.id === f.design.id); if (!d0) { S.library.designs = S.library.designs || []; S.library.designs.unshift(clone(f.design)); } carpView = f.design.id; go('carp'); };
      $('#fuC', b).oninput = e => { $('#fuCx', b).textContent = e.target.value; };
      $$('#stShape button', b).forEach(x => x.onclick = () => $$('#stShape button', b).forEach(y => y.classList.toggle('on', y === x)));
      $$('[data-stlc]', b).forEach(x => x.onclick = () => { $$('[data-stlc]', b).forEach(y => y.classList.toggle('on', y === x)); $('#stLed', b).checked = true; });
      const ph = src => pickPhoto(src).then(c => { photo = thumb(c, 256); $('#fuC', b).value = avgColor(c); $('#fuCx', b).textContent = $('#fuC', b).value; toast('📷 ✓'); }).catch(e => { if (!/cancel/i.test(String(e && e.message))) toast(t('photoErr')); });
      $('#fuCam', b).onclick = () => ph('camera'); $('#fuGal', b).onclick = () => ph('gallery');
      $('#fuRot', b).onclick = () => { rot = (rot + 90) % 360; $('#fuRotV', b).textContent = rot + '°'; };
      $('#fuDel', b).onclick = () => { close(); commit(() => { r.furniture = r.furniture.filter(x => x.id !== f.id); }); };
      $('#fuOk', b).onclick = () => {
        const z = parse($('#fuZ', b).value) || 0, top = parse($('#fuTopH', b).value);
        const v = { name: $('#fuName', b).value.trim() || f.name, w: parse($('#fuW', b).value), d: parse($('#fuD', b).value), h: G.r2(top - z), z, color: $('#fuC', b).value, photo, rot, opt };
        if (!(v.w > 0 && v.d > 0 && v.h > 0)) { toast(t('invalid')); return; }
        if (top > r.height + 0.05) { toast('⚠ ' + t('higherThanCeiling') + ' (' + G.fmtNum(r.height) + ' cm)'); return; }
        if (f.type === 'stairs') { const st = readStair(b, f); v.stair = st; const L = window.Stairs.layout(st); v.w = G.r2(L.w); v.d = G.r2(L.d); v.h = G.r2(L.h); }
        // work out the position first, refuse anything that leaves the room or sits on other furniture
        const test = Object.assign({}, f, v);
        if (mode === 'wall') {
          const gap = parse($('#fuGap', b).value), along = parse($('#fuAlong', b).value);
          if (!(gap >= 0 && along >= 0)) { toast(t('invalid')); return; }
          if (along + v.w > W[wi].length + 0.05) { toast('⚠ ' + t('tooLongWall') + ' ' + W[wi].code + ' (' + G.fmtNum(W[wi].length) + ' cm)'); return; }
          Object.assign(test, wallPlace(r, wi, v.w, v.d, gap, along, fromEnd), { wall: wi, gap, along, fromEnd });
        } else {
          Object.assign(test, { wall: null, gap: null, along: null });
          $$('[data-side]', b).forEach(inp => {
            const want = parse(inp.value); if (!(want >= 0) || Math.abs(want - +inp.dataset.orig) < 0.05) return;
            const cur = furnDistances(r, test).sides.find(sd => sd.k === inp.dataset.side), delta = (want - cur.d) * cur.sign; if (Math.abs(delta) < 0.05) return;
            if (cur.axis === 'u') { test.x = G.r2(test.x + ds.ux * delta); test.y = G.r2(test.y + ds.uy * delta); } else { test.x = G.r2(test.x - ds.uy * delta); test.y = G.r2(test.y + ds.ux * delta); }
          });
        }
        if (!(r.outdoor && r.openArea) && !D.furnCorners(test).every(p => G.pointInPoly(p, G.offsetPoly(r.corners, 0.6)))) { toast('⚠ ' + t('outOfRoom')); return; }
        const clash = (r.furniture || []).find(o => o.id !== f.id && solidFurn(o) && solidFurn(test) && quadsOverlap(D.furnCorners(test), D.furnCorners(o)));
        if (clash) { toast('⚠ ' + t('overlapsWith') + ' ' + clash.name); return; }
        if (f.type === 'cabinet' && f.design) { test.design = Object.assign(clone(f.design), { W: v.w, D: v.d, H: f.design.kind === 'bed' ? f.design.H : v.h }); }
        if ($('#fuSave', b).checked) { S.library.furniture.push({ id: uid(), type: f.type, name: v.name, w: v.w, d: v.d, h: v.h, z: v.z, color: v.color, photo, opt }); LS.set('settings', S); }
        close();
        commit(() => { const ff = r.furniture.find(x => x.id === f.id); Object.assign(ff, test); });
      };
    }, { wide: true });
  }
  // ---- materials library (gypsum boards, tiles, ceramics, furniture) ----
  function librarySheet(kind) {
    kind = kind || 'tiles';
    const kinds = ['tiles', 'ceramics', 'boards', 'cladding', 'gypsum', 'furniture'];
    sheet('📚 ' + t('library'), '<div id="lbB"></div>', (b, close) => {
      const draw = () => {
        if (kind === 'gypsum') {
          const gl = gypLib();
          $('#lbB', b).innerHTML = `<div class="seg">${kinds.map(k => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${t('lib_' + k)}</button>`).join('')}</div>
            <p class="muted small">${t('gypLibHint')}</p>
            <div class="row"><button class="btn pri" id="gyPh">📷 ${t('gypFromPhoto')}</button><button class="btn pri" id="gyDr">✎ ${t('gypDraw')}</button></div>
            <div class="patgrid">${gl.map(g => `<div class="pat gyc">${g.photo ? `<img class="thumb" src="${g.photo}">` : ''}${tabloSvg('custom', 80, g)}<small>${esc(g.name)}</small><div class="row nomg"><button class="tb" data-gya="${g.id}">＋ ${t('addToRoom')}</button><button class="tb danger" data-gyx="${g.id}">🗑</button></div></div>`).join('') || `<p class="muted">—</p>`}</div>`;
          $$('[data-k]', b).forEach(x => x.onclick = () => { kind = x.dataset.k; draw(); });
          $('#gyPh', b).onclick = () => gypsumFromPhoto(() => draw());
          $('#gyDr', b).onclick = () => { close(); startGypDraw(); };
          $$('[data-gyx]', b).forEach(x => x.onclick = () => { if (!confirm(t('delete') + '?')) return; S.library.gypsum = gl.filter(g => g.id !== x.dataset.gyx); LS.set('settings', S); draw(); });
          $$('[data-gya]', b).forEach(x => x.onclick = () => { const g = gl.find(q => q.id === x.dataset.gya); if (!P.rooms.length) return toast(t('noRooms'));
            const go = rr => { ensureRoom(rr); const c0 = G.centroid(rr.corners), W = 160; close(); tabloSheet(rr, null, { id: uid(), shape: 'custom', lib: g.id, pts: clone(g.pts), hp: clone(g.hp || []), w: W, d: G.r2(W / (g.ar || 1.5)), x: G.r2(c0.x), y: G.r2(c0.y), rot: 0, drop: 25, thick: 10, color: '', led: { on: true, color: 'warm' }, spots: { n: 0 } }); };
            if (P.rooms.length === 1) return go(P.rooms[0]);
            $('#lbB', b).innerHTML = `<h4>${t('addToRoom')}</h4><div class="cards">${P.rooms.map(rr => `<button class="card" data-tor="${rr.id}"><b>${esc(rr.name)}</b></button>`).join('')}</div>`;
            $$('[data-tor]', b).forEach(y => y.onclick = () => go(room(y.dataset.tor)));
          });
          return;
        }
        const list = S.library[kind] || [];
        $('#lbB', b).innerHTML = `<div class="seg">${kinds.map(k => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${t('lib_' + k)}</button>`).join('')}</div>
          ${list.map(x => `<div class="op">${x.photo ? `<img class="fthumb" src="${x.photo}">` : `<span class="swatch-mini" style="background:${esc(x.color || '#ccc')}"></span>`}<b>${esc(x.name)}</b>
            <span class="muted">${kind === 'furniture' ? G.fmtNum(x.w) + '×' + G.fmtNum(x.d) + '×' + G.fmtNum(x.h) : G.fmtNum(x.L) + '×' + G.fmtNum(x.W)} cm ${x.price ? '· ' + money(x.price) : ''}</span><span class="grow"></span>
            ${kind !== 'furniture' ? `<button class="tb" data-use="${x.id}">✓ ${t('useIt')}</button>` : ''}<button class="tb" data-ed="${x.id}">✎</button><button class="tb danger" data-del="${x.id}">🗑</button></div>`).join('') || `<p class="muted">—</p>`}
          <div id="lbF"></div><div class="row"><button class="btn pri" id="lbAdd">＋ ${t('add')}</button></div>`;
        $$('[data-k]', b).forEach(x => x.onclick = () => { kind = x.dataset.k; draw(); });
        $$('[data-del]', b).forEach(x => x.onclick = () => { if (!confirm(t('delete') + '?')) return; S.library[kind] = list.filter(i => i.id !== x.dataset.del); LS.set('settings', S); draw(); });
        $$('[data-ed]', b).forEach(x => x.onclick = () => edit(list.find(i => i.id === x.dataset.ed)));
        $$('[data-use]', b).forEach(x => x.onclick = () => { useLib(kind, list.find(i => i.id === x.dataset.use)); close(); });
        $('#lbAdd', b).onclick = () => edit(null);
      };
      const edit = item => {
        if (kind === 'furniture' && !item) { close(); toast(t('addFurnHint')); return; }
        const it = item ? clone(item) : { id: uid(), name: '', L: kind === 'boards' ? 240 : 60, W: kind === 'boards' ? 120 : 60, price: 0, color: '#d6d3d1', photo: '' };
        const fur = kind === 'furniture';
        $('#lbF', b).innerHTML = `<div class="box"><label class="fld"><span>${t('roomName')}</span><input id="lfN" value="${esc(it.name)}" placeholder="${t('libNamePh')}"></label>
          <div class="g2">${fur ? lenField(t('width'), it.w, 'id="lfL"') + lenField(t('depth'), it.d, 'id="lfW"') : lenField(t('length'), it.L, 'id="lfL"') + lenField(t('width'), it.W, 'id="lfW"')}
          ${numField(t('price') + ' (' + S.currency + ')', it.price || 0, 'id="lfP"')}
          <label class="fld"><span>${t('color')}</span><input type="color" id="lfC" value="${esc(it.color || '#d6d3d1')}"></label></div>
          <div class="row">${it.photo ? `<img class="fbig" id="lfImg" src="${it.photo}">` : ''}<button class="tb" id="lfCam">📷 ${t('takePhoto')}</button><button class="tb" id="lfGal">🖼</button><span class="muted small">${t('photoTexture')}</span></div>
          <div class="row end"><button class="btn pri" id="lfOk">${t('save')}</button></div></div>`;
        const ph = src => pickPhoto(src).then(c => { it.photo = thumb(c, 256); it.color = avgColor(c); edit(Object.assign(it, readIt())); }).catch(() => {});
        const readIt = () => { const o = { name: $('#lfN', b).value.trim() || t('lib_' + kind), price: +$('#lfP', b).value || 0, color: $('#lfC', b).value }; const a = parse($('#lfL', b).value), c = parse($('#lfW', b).value); if (fur) { o.w = a; o.d = c; } else { o.L = a; o.W = c; } return o; };
        $('#lfCam', b).onclick = () => ph('camera'); $('#lfGal', b).onclick = () => ph('gallery');
        $('#lfOk', b).onclick = () => {
          Object.assign(it, readIt()); if (!((fur ? it.w : it.L) > 0 && (fur ? it.d : it.W) > 0)) { toast(t('invalid')); return; }
          const arr = S.library[kind]; const i = arr.findIndex(x => x.id === it.id); if (i >= 0) arr[i] = it; else arr.push(it);
          LS.set('settings', S); draw();
        };
        $('#lbF', b).scrollIntoView({ behavior: 'smooth' });
      };
      draw();
    }, { wide: true });
  }
  // apply a library item to the quantities settings
  function useLib(kind, x) {
    const c = P.calc;
    if (kind === 'tiles') { c.tiles.on = true; c.tiles.mode = 'piece'; c.tiles.tileL = x.L; c.tiles.tileW = x.W; if (x.price) { c.tiles.price = x.price; } c.tiles.libId = x.id; }
    if (kind === 'ceramics') { c.ceramic.on = true; c.ceramic.tileL = x.L; c.ceramic.tileW = x.W; if (x.price) c.ceramic.price = x.price; c.ceramic.libId = x.id; }
    if (kind === 'boards') { c.gypsum.on = true; c.gypsum.boardL = x.L; c.gypsum.boardW = x.W; if (x.price) c.gypsum.price = x.price; }
    saveProject(); toast('✓ ' + x.name); if (tab === 'qty') renderQty();
  }

  function elevationSheet(r, i) {
    const W = G.walls(r)[i];
    sheet(t('elevation') + ' ' + W.code + ' — ' + r.name, `<canvas class="elev" id="elevC"></canvas><p class="muted center">${t('viewedInside')}</p>
      <div class="row"><button class="tb" data-x="window">${t('addWindow')}</button><button class="tb" data-x="door">${t('addDoor')}</button></div>`, (b, close) => {
      const c = $('#elevC', b); paintElev(c, r, i);
      $$('[data-x]', b).forEach(btn => btn.onclick = () => { close(); openingForm(r, i, btn.dataset.x, null); });
    }, { wide: true });
  }
  function paintElev(c, r, i, hl) {
    const w = c.clientWidth || 600, h = Math.round(w * 0.62); const d = window.devicePixelRatio || 1;
    c.width = w * d; c.height = h * d; c.style.height = h + 'px';
    const ctx = c.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0);
    D.drawElevation(ctx, w, h, r, i, { pal: pal(), unit: S.unit, highlight: hl, ceilText: t('ceiling'), fontScale: w < 420 ? 0.85 : 1 });
  }

  // Opening editor with live validation and elevation preview
  // smart defaults for a new opening: user's default sizes, placed where the wall was tapped (or centred), avoiding other openings
  function openingDefaults(r, wall, kind, along) {
    const L = G.walls(r)[wall].length, H = r.height;
    let width = Math.min(kind === 'door' ? S.doorW : S.winW, Math.max(10, L - 10));
    let height = kind === 'door' ? Math.min(S.doorH, H - 5) : S.winH, bottom = kind === 'door' ? 0 : S.winSill;
    if (bottom + height > H - 5) { height = Math.max(20, H - 5 - bottom); }
    let right = along != null ? along - width / 2 : (L - width) / 2;
    const busy = (r.openings || []).filter(o => o.wall === wall).sort((a, b) => a.right - b.right);
    const clash = x => busy.some(o => o.right < x + width - 0.5 && o.right + o.width > x + 0.5);
    right = Math.max(0, Math.min(L - width, right));
    if (clash(right)) { const cands = [0].concat(busy.map(o => o.right + o.width + 20)).filter(x => x + width <= L && !clash(x)); if (cands.length) right = cands.sort((a, b) => Math.abs(a - right) - Math.abs(b - right))[0]; }
    right = Math.round(right / Math.max(1, S.grid)) * Math.max(1, S.grid);
    right = Math.max(0, Math.min(L - width, right));
    return { right: G.r2(right), width, left: NaN, top: NaN, height, bottom, auto: {} };
  }
  const WIN_STYLES = ['casement', 'single', 'sliding', 'fixed', 'french', 'tilt', 'arched', 'round', 'louver'];
  const GLASS_C = { clear: 1, blue: 1, green: 1, bronze: 1, grey: 1, mirror: 1, frosted: 1 };
  const FRAME_C = ['#334155', '#ffffff', '#111827', '#8b5a2b', '#c0c0c0', '#d4af37', '#4b5563'];
  function winIcon(k) {
    const g = { casement: '<rect x="3" y="3" width="30" height="30"/><line x1="18" y1="3" x2="18" y2="33"/>', single: '<rect x="3" y="3" width="30" height="30"/><path d="M3 3 L33 18 L3 33"/>', sliding: '<rect x="3" y="3" width="30" height="30"/><rect x="5" y="6" width="15" height="24"/><path d="M22 18h8m-3-3 3 3-3 3"/>', fixed: '<rect x="3" y="3" width="30" height="30"/>',
      french: '<rect x="3" y="3" width="30" height="30"/><line x1="18" y1="3" x2="18" y2="33"/><line x1="3" y1="13" x2="33" y2="13"/><line x1="3" y1="23" x2="33" y2="23"/>', tilt: '<rect x="3" y="3" width="30" height="30"/><path d="M3 33 L18 3 L33 33"/>', arched: '<path d="M3 33 V18 A15 15 0 0 1 33 18 V33 Z"/><line x1="18" y1="3" x2="18" y2="33"/>', round: '<circle cx="18" cy="18" r="15"/><line x1="18" y1="3" x2="18" y2="33"/><line x1="3" y1="18" x2="33" y2="18"/>', louver: '<rect x="3" y="3" width="30" height="30"/><path d="M5 9h26M5 15h26M5 21h26M5 27h26"/>' }[k];
    return `<svg viewBox="0 0 36 36" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2">${g}</svg>`;
  }
  // rough look from a photo: frame = darkest/lightest border tone, glass tint from centre, shape from aspect + corners
  function guessWindow(c) {
    const w = 64, h = Math.max(8, Math.round(64 * c.height / c.width)), k = document.createElement('canvas'); k.width = w; k.height = h; const x = k.getContext('2d'); x.drawImage(c, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, px = (i, j) => { const o = (j * w + i) * 4; return [d[o], d[o + 1], d[o + 2]]; };
    const avg = list => list.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map(v => v / list.length);
    const border = [], centre = [], corner = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const e = Math.min(i, j, w - 1 - i, h - 1 - j); if (e < 4) border.push(px(i, j)); else if (Math.abs(i - w / 2) < w / 5 && Math.abs(j - h / 2) < h / 5) centre.push(px(i, j)); if ((i < 6 || i > w - 7) && j < 6) corner.push(px(i, j)); }
    const b = avg(border), g = avg(centre), cn = avg(corner), hex = p => '#' + p.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const lum = p => 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2], dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const snapF = FRAME_C.map(cc => [cc, dist(b, [1, 3, 5].map(o => parseInt(cc.slice(o, o + 2), 16)))]).sort((a, z) => a[1] - z[1])[0];
    let glass = 'clear'; const [R, G2, B] = g, L = lum(g);
    if (L > 215 && Math.max(R, G2, B) - Math.min(R, G2, B) < 18) glass = 'frosted'; else if (L < 80) glass = 'grey'; else if (R > B + 20 && R > G2) glass = 'bronze'; else if (G2 > R + 15 && G2 > B) glass = 'green'; else if (B > R + 25) glass = 'blue';
    const ar = c.width / c.height, cornerDiff = dist(cn, b) > 60;
    const style = Math.abs(ar - 1) < 0.12 && cornerDiff ? 'round' : ar < 0.8 && cornerDiff ? 'arched' : ar > 1.6 ? 'sliding' : 'casement';
    return { style, glassColor: glass, frameColor: snapF[1] < 90 ? snapF[0] : hex(b) };
  }
  function openingForm(r, wall, kind, op, along, onDone) {
    const editing = !!op;
    const W = () => G.walls(r)[cur.wall];
    const cur = editing ? clone(op) : Object.assign({ id: uid(), kind, wall }, openingDefaults(r, wall, kind, along));
    // fields that were auto-computed stay empty (shown as placeholder)
    const val = k => (cur.auto && cur.auto[k]) ? NaN : cur[k];
    const nameFor = () => { const tmp = Object.assign({}, cur); const list = orderedOpenings(r, cur.wall).filter(o => o.kind === cur.kind && o.id !== cur.id); const n = editing && op.wall === cur.wall ? orderedOpenings(r, cur.wall).filter(o => o.kind === cur.kind).findIndex(o => o.id === cur.id) + 1 : list.length + 1; return G.openingCodes(cur.kind, W().code, n || 1); };
    const html = () => {
      const c = nameFor();
      return `<div class="seg" id="ofKind"><button data-k="window" class="${cur.kind === 'window' ? 'on' : ''}">${t('window')}</button><button data-k="door" class="${cur.kind === 'door' ? 'on' : ''}">${t('door')}</button></div>
      <label class="fld"><span>${t('wall')}</span><select id="ofWall">${G.walls(r).map((w, i) => `<option value="${i}" ${i === cur.wall ? 'selected' : ''}>${w.code} — ${fmtL(w.length)}</option>`).join('')}</select></label>
      <canvas class="elev" id="ofC"></canvas>
      <p class="muted">${t('leaveEmpty')}</p>
      <div class="tri"><span class="tri-t">${t('wallLen')}: <b>${fmtL(W().length)}</b></span>
        ${lenField(t('fromRight'), val('right'), 'data-f="right"', { code: c.right })}
        ${lenField(t('opWidth'), val('width'), 'data-f="width"')}
        ${lenField(t('fromLeft'), val('left'), 'data-f="left"', { code: c.left })}
        <div class="chk" id="chkH"></div></div>
      <div class="tri"><span class="tri-t">${t('roomH')}: <b>${fmtL(r.height)}</b></span>
        ${lenField(t('fromCeil'), val('top'), 'data-f="top"')}
        ${lenField(t('opHeight'), val('height'), 'data-f="height"')}
        ${lenField(t('fromFloor'), val('bottom'), 'data-f="bottom"')}
        <div class="chk" id="chkV"></div></div>
      ${cur.kind === 'window' ? `<div class="box"><h4>🪟 ${t('winStyle')}</h4><div class="wstyles">${WIN_STYLES.map(k => `<button class="wst ${(cur.style || 'casement') === k ? 'on' : ''}" data-ws="${k}">${winIcon(k)}<small>${t('ws_' + k)}</small></button>`).join('')}</div>
        <div class="g2"><label class="fld"><span>${t('glassColor')}</span><select id="ofGlass">${Object.keys(GLASS_C).map(k => `<option value="${k}" ${(cur.glassColor || 'clear') === k ? 'selected' : ''}>${t('gl_' + k)}</option>`).join('')}</select></label>
        <label class="fld"><span>${t('frameColor')}</span><div class="row">${FRAME_C.map(c => `<button class="csw ${(cur.frameColor || '#334155') === c ? 'on' : ''}" data-fc="${c}" style="background:${c}"></button>`).join('')}<input type="color" id="ofFc" value="${cur.frameColor || '#334155'}"></div></label></div>
        <div class="row"><button class="tb" id="ofPh">📷 ${t('winFromPhoto')}</button>${cur.photo ? `<img class="thumb" src="${cur.photo}"><button class="tb danger" id="ofPhX">✕</button>` : ''}</div></div>` : ''}
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="ofOk">${t('save')}</button></div>`;
    };
    sheet((editing ? t('edit') : t('add')) + ' — ' + r.name, html(), (b, close) => {
      let solved = null;
      const read = () => { const o = {}; $$('[data-f]', b).forEach(i => { o[i.dataset.f] = parse(i.value); }); return o; };
      const check = () => {
        const v = read();
        solved = G.solveOpening(v, W().length, r.height);
        const show = (box, s, err) => {
          const el = $(box, b);
          if (s.missing > 1) { el.className = 'chk warn'; el.textContent = t('needTwo'); return; }
          if (s.ok) { el.className = 'chk ok'; el.textContent = s.computed ? '✓ ' + t('computed') + ': ' + G.fmtNum(s[s.computed], 2) + ' cm' : t('okCheck'); return; }
          el.className = 'chk bad'; el.textContent = (s.computed ? t('negative') : err + ': ' + G.fmtNum(s.error, 2) + ' cm');
        };
        show('#chkH', solved.horiz, t('errH')); show('#chkV', solved.vert, t('errV'));
        // placeholders with computed values
        const map = { right: solved.right, width: solved.width, left: solved.left, top: solved.top, height: solved.height, bottom: solved.bottom };
        $$('[data-f]', b).forEach(i => { i.placeholder = isFinite(map[i.dataset.f]) && !i.value.trim() ? showVal(map[i.dataset.f]) + ' ⟵ auto' : ''; });
        // live preview
        const tmp = clone(r); tmp.openings = tmp.openings.filter(o => o.id !== cur.id);
        if (solved.ok) tmp.openings.push(Object.assign({}, cur, { right: solved.right, width: solved.width, left: solved.left, top: solved.top, height: solved.height, bottom: solved.bottom }));
        paintElev($('#ofC', b), tmp, cur.wall, cur.id);
        $('#ofOk', b).disabled = !solved.ok;
      };
      const rebind = () => {
        $$('#ofKind button', b).forEach(btn => btn.onclick = () => { cur.kind = btn.dataset.k; if (!editing) Object.assign(cur, openingDefaults(r, cur.wall, cur.kind, along)); else { Object.assign(cur, read()); cur.auto = {}; } refresh(); });
        const keep = () => Object.assign(cur, read());
        $$('[data-ws]', b).forEach(x => x.onclick = () => { keep(); cur.style = x.dataset.ws; refresh(); });
        $$('[data-fc]', b).forEach(x => x.onclick = () => { keep(); cur.frameColor = x.dataset.fc; refresh(); });
        if ($('#ofGlass', b)) $('#ofGlass', b).onchange = e => { cur.glassColor = e.target.value; };
        if ($('#ofFc', b)) $('#ofFc', b).onchange = e => { cur.frameColor = e.target.value; };
        if ($('#ofPhX', b)) $('#ofPhX', b).onclick = () => { keep(); cur.photo = ''; refresh(); };
        if ($('#ofPh', b)) $('#ofPh', b).onclick = () => pickPhoto().then(c => { keep(); const g = guessWindow(c); cur.photo = thumb(c, 512); Object.assign(cur, g); toast('🪟 ' + t('ws_' + g.style) + ' · ' + t('gl_' + g.glassColor)); refresh(); }).catch(() => {});
        $('#ofWall', b).onchange = e => { cur.wall = +e.target.value; if (!editing) Object.assign(cur, openingDefaults(r, cur.wall, cur.kind, null)); else { Object.assign(cur, read()); cur.auto = {}; } refresh(); };
        $('#ofOk', b).onclick = () => {
          if (!solved || !solved.ok) return;
          const v = read(); const auto = {}; ['right', 'width', 'left', 'top', 'height', 'bottom'].forEach(k => { if (!isFinite(v[k])) auto[k] = true; });
          // overlap warning
          const s0 = solved.right, s1 = solved.right + solved.width;
          const clash = r.openings.some(o => o.id !== cur.id && o.wall === cur.wall && o.right < s1 - 0.5 && o.right + o.width > s0 + 0.5 && o.bottom < solved.bottom + solved.height && o.bottom + o.height > solved.bottom);
          close();
          commit(() => {
            const data = { style: cur.kind === 'window' ? (cur.style || 'casement') : undefined, glassColor: cur.glassColor, frameColor: cur.frameColor, photo: cur.photo || '', id: cur.id, kind: cur.kind, wall: cur.wall, right: solved.right, width: solved.width, left: solved.left, top: solved.top, height: solved.height, bottom: solved.bottom, auto, n: editing ? (op.n || Date.now()) : Date.now() };
            const i = r.openings.findIndex(o => o.id === cur.id);
            if (i >= 0) r.openings[i] = data; else r.openings.push(data);
          });
          if (clash) toast('⚠ ' + t('openings') + ' overlap');
        };
      };
      const refresh = () => { b.innerHTML = html(); rebind(); requestAnimationFrame(check); };
      b.addEventListener('input', check);
      rebind(); requestAnimationFrame(check);
    }, { wide: true, onClose: onDone });
  }

  // ---------------- SCAN a hand-drawn plan from a photo ----------------
  function scanStart() {
    const native = isNative && Camera;
    sheet(t('scanTitle'), `<p class="muted">${t('scanIntro')}</p>
      <div class="row">${native ? `<button class="btn pri big" id="scCamN">📷 ${t('takePhoto')}</button><button class="btn big" id="scGalN">🖼 ${t('fromGallery')}</button>`
        : `<label class="btn pri big">📷 ${t('takePhoto')}<input type="file" accept="image/*" capture="environment" id="scCam" hidden></label>
      <label class="btn big">🖼 ${t('fromGallery')}<input type="file" accept="image/*" id="scGal" hidden></label>`}</div>
      <ul class="muted tips"><li>${t('scanTip1')}</li><li>${t('scanTip2')}</li><li>${t('scanTip3')}</li></ul>`, (b, close) => {
      const go = async getter => { try { const c = await getter(); close(); scanWizard(c); } catch (err) { const m = String(err && (err.message || err)); if (!/cancel/i.test(m)) toast(t('photoErr') + ' (' + m + ')'); } };
      if (native) {
        // the native camera plugin always returns an upright JPEG (also converts HEIC photos)
        const nat = source => async () => {
          const r = await Camera.getPhoto({ source, resultType: 'base64', quality: 85, width: 1600, height: 1600, correctOrientation: true, saveToGallery: false, allowEditing: false });
          return canvasFromSrc('data:image/' + (r.format || 'jpeg') + ';base64,' + r.base64String);
        };
        $('#scCamN', b).onclick = () => go(nat('CAMERA')); $('#scGalN', b).onclick = () => go(nat('PHOTOS'));
      } else {
        const pick = e => { const f = e.target.files[0]; if (f) go(() => loadPhoto(f)); };
        $('#scCam', b).onchange = pick; $('#scGal', b).onchange = pick;
      }
    });
  }
  function toCanvas(src, w, h) {
    const s = Math.min(1, 1600 / Math.max(w, h)); const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
  }
  function canvasFromSrc(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(toCanvas(im, im.naturalWidth, im.naturalHeight)); im.onerror = () => rej(new Error('decode')); im.src = url; });
  }
  // try every decoder the browser has: createImageBitmap → blob URL → data URL
  async function loadPhoto(file) {
    if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) throw new Error('HEIC');
    try { if (window.createImageBitmap) { const bm = await createImageBitmap(file, { imageOrientation: 'from-image' }); const c = toCanvas(bm, bm.width, bm.height); bm.close && bm.close(); return c; } } catch (e) { /* next */ }
    const url = URL.createObjectURL(file);
    try { return await canvasFromSrc(url); } catch (e) { /* next */ } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
    return canvasFromSrc(dataUrl);
  }
  function scanWizard(photo) {
    const st = { sens: 0.5, snap: 90, rooms: [], step: -1, ai: false };
    const detect = () => {
      // analyse a ≤1000 px copy (fast), keep shapes in full-photo pixels
      const k = Math.min(1, 1000 / Math.max(photo.width, photo.height)), small = document.createElement('canvas');
      small.width = Math.round(photo.width * k); small.height = Math.round(photo.height * k); small.getContext('2d').drawImage(photo, 0, 0, small.width, small.height);
      const res = window.Sketch.analyze(small.getContext('2d').getImageData(0, 0, small.width, small.height), { sens: st.sens });
      st.rooms = res.rooms.map((r, i) => fromPoly(r.pts.map(p => ({ x: p.x / k, y: p.y / k })), i));
      if (st.ocr) applyOcr();
    };
    // handwriting: lengths written next to walls, letters next to corners
    const OCR = plugin('CapacitorPluginMlKitTextRecognition');
    st.ocrAvail = !!(isNative && OCR);
    const applyOcr = () => {
      const polys = st.rooms.map(r => r.shape.pts.map(p => ({ x: p.x, y: -p.y })));
      const res = window.Sketch.assignText(polys, st.ocr, Math.hypot(photo.width, photo.height));
      st.rooms.forEach((r, i) => { res.lens[i].forEach((v, w) => { if (isFinite(v) && !(r.lens[w] > 0)) r.lens[w] = v; }); if (res.labels[i].some(Boolean)) r.labels = r.shape.walls.map((_, k2) => res.labels[i][k2] || (r.labels && r.labels[k2]) || null); });
      st.ocrInfo = res;
    };
    const runOcr = async b => {
      if (!st.ocrAvail) return;
      st.ocrBusy = true; if (b) render(b);
      try { const r = await OCR.detectText({ base64Image: photo.toDataURL('image/jpeg', 0.92).split(',')[1] }); st.ocr = window.Sketch.elementsFrom(r); st.ocrText = (r.text || '').slice(0, 200); applyOcr(); }
      catch (e) { st.ocrErr = String(e && (e.message || e)); }
      st.ocrBusy = false; if (b) render(b);
    };
    const fromPoly = (pts, i, extra) => {
      const sh = window.Sketch.toShape(pts, st.snap || 0);
      const n = sh.walls.length;
      const rr = Object.assign({ include: true, name: '', type: 'room', height: S.defH, shape: sh, lens: Array(n).fill(NaN), win: Array(n).fill(0), door: Array(n).fill(0), straight: Array(n).fill(true), labels: null }, extra || {});
      applyAngles(rr); return rr;
    };
    // straight walls snap to the chosen angle step; "as drawn" keeps the sketch's own angle
    function applyAngles(r) { const step = st.snap || 90; r.shape.walls.forEach((w, i) => { w.ang = r.straight[i] ? ((Math.round(w.raw / step) * step) % 360 + 360) % 360 : Math.round(w.raw); }); }
    const resnap = () => st.rooms.forEach(r => applyAngles(r));
    // corner letters for every included room, continuing the project's sequence
    const letters = () => { let k = P.nextLabel; return st.rooms.map(r => { if (!r.include) return null; const L = r.shape.walls.map((_, i) => (r.labels && r.labels[i]) || G.letter(k + i)); k += r.shape.walls.length; return L; }); };
    // cm per image pixel from every length typed so far
    const scale = () => { const v = []; st.rooms.forEach(r => r.lens.forEach((L, i) => { if (L > 0 && r.shape.walls[i].px > 2) v.push(L / r.shape.walls[i].px); })); if (!v.length) return 0; v.sort((a, b) => a - b); return v[v.length >> 1]; };
    detect();

    const paintPhoto = (c, only) => {
      const W = Math.min(c.parentElement.clientWidth || 600, 860), s = W / photo.width, H = Math.round(photo.height * s), dpr = window.devicePixelRatio || 1;
      c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px';
      const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.drawImage(photo, 0, 0, W, H);
      x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(0, 0, W, H);
      const L = letters();
      st.rooms.forEach((r, ri) => {
        if (only != null && ri !== only) return;
        const col = D.COLS[ri % D.COLS.length], pts = r.shape.pts.map(p => ({ x: p.x * s, y: -p.y * s }));
        x.globalAlpha = r.include ? 1 : 0.3;
        x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath();
        x.fillStyle = col + '33'; x.fill(); x.strokeStyle = col; x.lineWidth = 3; x.stroke();
        const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
        D.pill(x, (r.name || (t('t_room') + ' ' + (ri + 1))), cx, cy, '#fff', col, 'bold 13px system-ui');
        if (L[ri]) pts.forEach((p, i) => { D.pill(x, L[ri][i], p.x, p.y, '#fff', '#be185d', 'bold 13px system-ui'); });
        if (only != null && L[ri]) pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; D.pill(x, L[ri][i] + L[ri][(i + 1) % pts.length], (p.x + q.x) / 2, (p.y + q.y) / 2, '#111827', '#fbbf24', 'bold 12px system-ui'); });
        x.globalAlpha = 1;
      });
    };

    let close = null;
    const render = b => {
      if (st.step < 0) {
        b.innerHTML = `<div class="scanwrap"><canvas id="scC"></canvas></div>
          <p class="${st.rooms.length ? 'ok' : 'bad'}">${st.rooms.length ? '✓ ' + t('found') + ' ' + st.rooms.length + ' ' + t('roomsWord') : t('noneFound')}</p>
          <div class="g2"><label class="fld"><span>${t('sens')}</span><input type="range" min="0" max="1" step="0.05" value="${st.sens}" id="scSens"></label>
          <label class="fld"><span>${t('angles')}</span><select id="scSnap"><option value="90" ${st.snap === 90 ? 'selected' : ''}>90°</option><option value="45" ${st.snap === 45 ? 'selected' : ''}>45°</option><option value="0" ${st.snap === 0 ? 'selected' : ''}>${t('free')}</option></select></label></div>
          ${st.rooms.map((r, i) => `<label class="sw"><input type="checkbox" data-inc="${i}" ${r.include ? 'checked' : ''}><span style="color:${D.COLS[i % D.COLS.length]}">■</span><span>${t('t_room')} ${i + 1} — ${r.shape.walls.length} ${t('wallsWord')}</span></label>`).join('')}
          <div class="ocrbox">${st.ocrAvail ? (st.ocrBusy ? `⏳ ${t('ocrBusy')}` : st.ocrInfo ? `🔍 ${t('ocrFound')}: <b>${st.ocrInfo.nNum}</b> ${t('ocrLens')} · <b>${st.ocrInfo.nLab}</b> ${t('ocrLetters')} <button class="tb" id="scOcr">↻</button>${st.ocrText ? `<br><small class="muted">${esc(st.ocrText)}</small>` : ''}` : `<button class="btn" id="scOcr">🔍 ${t('ocrRun')}</button>${st.ocrErr ? `<br><small class="bad">${esc(st.ocrErr)}</small>` : ''}`) : `<span class="muted small">🔍 ${t('ocrNative')}</span>`}</div>
          <div class="row">${S.apiKey ? `<button class="btn" id="scAI">🤖 ${t('aiRead')}</button>` : `<span class="muted small">🤖 ${t('aiHint')}</span>`}</div>
          <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="scNext" ${st.rooms.some(r => r.include) ? '' : 'disabled'}>${t('next')} ›</button></div>`;
        requestAnimationFrame(() => paintPhoto($('#scC', b)));
        $('#scSens', b).onchange = e => { st.sens = +e.target.value; detect(); render(b); };
        $('#scSnap', b).onchange = e => { st.snap = +e.target.value; resnap(); render(b); };
        $$('[data-inc]', b).forEach(c => c.onchange = () => { st.rooms[+c.dataset.inc].include = c.checked; render(b); });
        const ai = $('#scAI', b); if (ai) ai.onclick = () => aiRead(b);
        const oc = $('#scOcr', b); if (oc) oc.onclick = () => runOcr(b);
        $('#scNext', b).onclick = () => { st.step = st.rooms.findIndex(r => r.include); render(b); };
        return;
      }
      const ri = st.step, r = st.rooms[ri], L = letters()[ri], sc = scale();
      const inc = st.rooms.map((x, i) => i).filter(i => st.rooms[i].include), pos = inc.indexOf(ri);
      b.innerHTML = `<p class="muted">${t('t_room')} ${pos + 1} / ${inc.length}</p>
        <div class="scanwrap small"><canvas id="scC"></canvas></div>
        <div class="g2"><label class="fld"><span>${t('roomName')}</span><input id="scName" value="${esc(r.name)}" placeholder="${esc(typeLabel(r.type))}"></label>
        <label class="fld"><span>${t('roomType')}</span><select id="scType">${typeOptions(r.type)}</select></label></div>
        ${lenField(t('height'), r.height, 'id="scH"')}
        <p class="muted">${t('cornerLabels')} <small>(${t('cornerLabelsHint')})</small></p>
        <div class="lblgrid">${L.map((l, i) => `<input class="sclbl" data-ci="${i}" value="${esc(l)}" maxlength="6">`).join('')}</div>
        <div class="row"><button class="tb" id="scSeq">🔤 ${t('relabelSeq')}</button><button class="tb" id="scAllS">⟂ ${t('allStraight')}</button><button class="tb" id="scAllD">∠ ${t('allAsDrawn')}</button></div>
        <p class="muted">${t('enterLens')}</p>
        <table class="wt"><thead><tr><th>${t('wall')}</th><th></th><th>${t('length')}</th><th>🪟</th><th>🚪</th></tr></thead><tbody>
        ${r.shape.walls.map((w, i) => `<tr><td><b class="code big">${L[i]}${L[(i + 1) % L.length]}</b><small class="muted"> ${arrow(w.ang)}</small></td>
          <td><button class="tb stb ${r.straight[i] ? 'on' : ''}" data-str="${i}" title="${t('straightLine')}">${r.straight[i] ? '⟂' : '∠'}</button></td>
          <td><input class="len wl" data-wi="${i}" inputmode="decimal" value="${esc(showVal(r.lens[i]))}" placeholder="${sc ? '≈ ' + G.fmtNum(w.px * sc, 0) : ''}"></td>
          <td><div class="stp"><button data-st="win|${i}|-1">−</button><b>${r.win[i]}</b><button data-st="win|${i}|1">+</button></div></td>
          <td><div class="stp"><button data-st="door|${i}|-1">−</button><b>${r.door[i]}</b><button data-st="door|${i}|1">+</button></div></td></tr>`).join('')}
        </tbody></table>
        <div class="chk" id="scChk"></div>
        <div class="row end"><button class="btn" id="scBack">‹ ${t('back')}</button><button class="btn pri" id="scGo">${inc[pos + 1] != null ? t('next') + ' ›' : '✓ ' + t('createRooms')}</button></div>`;
      requestAnimationFrame(() => paintPhoto($('#scC', b), ri));
      const read = () => { r.labels = $$('.sclbl', b).map((x, i) => x.value.trim().slice(0, 6) || L[i]); r.name = $('#scName', b).value.trim(); r.type = $('#scType', b).value; const h = parse($('#scH', b).value); if (h > 0) r.height = h; $$('.wl', b).forEach(inp => { r.lens[+inp.dataset.wi] = parse(inp.value); }); };
      const check = () => {
        read(); const s = window.Sketch.solveWalls(r.shape.walls, r.lens), el = $('#scChk', b);
        $$('.wl', b).forEach(inp => { const i = +inp.dataset.wi; if (!inp.value.trim() && s.solved.includes(i) && s.ok) inp.placeholder = '= ' + G.fmtNum(s.lens[i], 1) + ' ⟵ auto'; });
        if (s.ok) { el.className = 'chk ok'; el.textContent = '✓ ' + (s.solved.length ? t('computed') + ': ' + s.solved.map(i => L[i] + L[(i + 1) % L.length] + ' = ' + G.fmtNum(s.lens[i], 1)).join(' · ') : t('closes')); }
        else { el.className = 'chk ' + (s.error === 'more' ? 'warn' : 'bad'); el.textContent = s.error === 'more' ? t('needMoreLens') : s.error === 'parallel' ? t('parallelErr') : s.error === 'neg' ? t('negative') : t('gapErr') + ': ' + G.fmtNum(s.gap, 1) + ' cm'; }
        $('#scGo', b).disabled = !s.ok; return s;
      };
      b.oninput = e => { if (e.target.classList.contains('wl') || e.target.id === 'scH') check(); };
      $$('[data-st]', b).forEach(btn => btn.onclick = () => { read(); const [k, i, d] = btn.dataset.st.split('|'); r[k][+i] = Math.max(0, Math.min(6, r[k][+i] + +d)); render(b); });
      $$('[data-str]', b).forEach(btn => btn.onclick = () => { read(); const i = +btn.dataset.str; r.straight[i] = !r.straight[i]; applyAngles(r); render(b); });
      $('#scSeq', b).onclick = () => { read(); const v = prompt(t('startLetter'), 'A'); if (v && v.trim()) { r.labels = seqLabels(v.trim(), r.shape.walls.length); render(b); } };
      $('#scAllS', b).onclick = () => { read(); r.straight = r.straight.map(() => true); applyAngles(r); render(b); };
      $('#scAllD', b).onclick = () => { read(); r.straight = r.straight.map(() => false); applyAngles(r); render(b); };
      $$('.sclbl', b).forEach(x => x.onchange = () => { read(); requestAnimationFrame(() => paintPhoto($('#scC', b), ri)); });
      $('#scBack', b).onclick = () => { read(); const prev = inc[pos - 1]; st.step = prev != null ? prev : -1; render(b); };
      $('#scGo', b).onclick = () => { const s = check(); if (!s.ok) return; r.solved = s; const next = inc[pos + 1]; if (next != null) { st.step = next; render(b); } else finish(); };
      check();
    };
    const arrow = a => ({ 0: '→', 45: '↗', 90: '↑', 135: '↖', 180: '←', 225: '↙', 270: '↓', 315: '↘' }[Math.round(a)] || Math.round(a) + '°');

    // Ask Claude (user's own API key) to read the sketch: corners, written lengths, windows and doors
    async function aiRead(b) {
      const btn = $('#scAI', b); btn.disabled = true; btn.textContent = '⏳ ' + t('aiWorking');
      try {
        const data = photo.toDataURL('image/jpeg', 0.85).split(',')[1];
        const prompt = 'This photo shows a hand-drawn floor plan (one room or a whole house) on paper. Return ONLY JSON, no prose: '
          + '{"rooms":[{"name":"","corners":[{"label":"A","x":0.0,"y":0.0}],"walls":[{"length_cm":null,"windows":0,"doors":0}]}]} '
          + 'Each room is one closed area. corners: the room\'s corner points in drawing order, x and y normalised to 0..1 of the image width/height (y downwards), with the letter written next to it if any. '
          + 'walls[i] is the wall from corners[i] to corners[i+1] (last one closes back to the first); length_cm only if a length is written on the drawing (convert m to cm), else null; '
          + 'windows/doors: how many are drawn or written on that wall. name: room name if written (keep the language), else "".';
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': S.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model: S.aiModel || 'claude-sonnet-5-5', max_tokens: 4000, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }, { type: 'text', text: prompt }] }] }),
        });
        const j = await resp.json();
        if (!resp.ok) throw new Error((j.error && j.error.message) || resp.status);
        const txt = (j.content || []).map(c => c.text || '').join(''); const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON');
        const out = JSON.parse(m[0]);
        const rooms = (out.rooms || []).filter(r => r.corners && r.corners.length >= 3).map((r, i) => {
          const pts = r.corners.map(c => ({ x: c.x * photo.width, y: c.y * photo.height }));
          const room = fromPoly(pts, i, { name: r.name || '' });
          // toShape may have reversed / rotated the order: map the AI's walls by matching corner positions
          const shp = room.shape.pts.map(p => ({ x: p.x, y: -p.y }));
          const idx = shp.map(p => pts.reduce((bi, q, k) => Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(pts[bi].x - p.x, pts[bi].y - p.y) ? k : bi, 0));
          const n = pts.length, rev = room.shape.pts.length > 1 && idx.length > 1 && ((idx[1] - idx[0] + n) % n) !== 1;
          room.shape.walls.forEach((w, k) => {
            const a = idx[k], wi = rev ? (a - 1 + n) % n : a, src = (r.walls || [])[wi] || {};
            if (src.length_cm > 0) room.lens[k] = +src.length_cm; room.win[k] = +src.windows || 0; room.door[k] = +src.doors || 0;
          });
          room.labels = room.shape.pts.map((p, k) => (r.corners[idx[k]] && r.corners[idx[k]].label) ? String(r.corners[idx[k]].label).slice(0, 6) : null);
          if (!room.labels.some(Boolean)) room.labels = null;
          return room;
        });
        if (!rooms.length) throw new Error(t('noneFound'));
        st.rooms = rooms; st.ai = true; toast('🤖 ✓ ' + rooms.length + ' ' + t('roomsWord'));
      } catch (e) { toast('🤖 ' + (e.message || e)); }
      render(b);
    }

    function finish() {
      const sc = scale() || 1; const created = [];
      close();
      commit(() => {
        // keep the rooms' relative positions from the drawing; put the set to the right of the existing plan
        const inc = st.rooms.filter(r => r.include && r.solved && r.solved.ok);
        const o = freeOrigin(); let minx = Infinity, miny = Infinity;
        inc.forEach(r => r.shape.pts.forEach(p => { minx = Math.min(minx, p.x * sc); miny = Math.min(miny, p.y * sc); }));
        for (const r of inc) {
          const base = { x: r.shape.pts[0].x * sc - minx + o.x, y: r.shape.pts[0].y * sc - miny + o.y };
          let corners = r.solved.corners.map(p => ({ x: G.r2(p.x + base.x), y: G.r2(p.y + base.y) }));
          if (snapOn) { const g = S.grid; const dx = Math.round(corners[0].x / g) * g - corners[0].x, dy = Math.round(corners[0].y / g) * g - corners[0].y; corners = corners.map(p => ({ x: G.r2(p.x + dx), y: G.r2(p.y + dy) })); }
          const labels = corners.map((_, i) => (r.labels && r.labels[i]) || G.letter(P.nextLabel + i)); P.nextLabel += corners.length;
          const nr = { id: uid(), name: r.name || typeLabel(r.type), type: r.type, height: r.height, wallT: S.defT, corners, labels, openings: [] };
          r.shape.walls.forEach((w, i) => {
            const L = r.solved.lens[i], items = [];
            for (let k = 0; k < r.win[i]; k++) items.push('window'); for (let k = 0; k < r.door[i]; k++) items.push('door');
            items.forEach((kind, k) => {
              const along = L * (k + 1) / (items.length + 1);
              const d = openingDefaults(nr, i, kind, along); d.right = Math.max(0, Math.min(L - d.width, G.r2(along - d.width / 2)));
              const op = Object.assign({ id: uid(), kind, wall: i, n: Date.now() + created.length }, d);
              const s2 = G.solveOpening(op, L, nr.height); Object.assign(op, { left: s2.left, top: s2.top, auto: { left: true, top: true } });
              nr.openings.push(op); created.push({ room: nr, op });
            });
          });
          ensureRoom(nr); P.rooms.push(nr); sel = nr.id;
        }
        planFit = true;
      });
      resizePlan(); drawPlan();
      toast(t('created'));
      // then walk through every window/door so the exact distances can be typed
      const queue = created.slice();
      const nextOp = () => { const it = queue.shift(); if (!it) return; const r = room(it.room.id); const op = r && r.openings.find(o => o.id === it.op.id); if (op) openingForm(r, op.wall, op.kind, op, null, nextOp); else nextOp(); };
      setTimeout(nextOp, 250);
    }
    close = sheet(t('scanTitle'), '<div id="scBody"></div>', b => { render(b); if (st.ocrAvail) runOcr(b); }, { wide: true });
  }

  // ---------------- CARPENTRY tab: design wardrobes, cabinets, tables, beds… ----------------
  let carpView = null, carpPrev = 'front';
  const designs = () => (S.library.designs = S.library.designs || []);
  const customVeneers = () => (S.library.veneers = S.library.veneers || []);
  const vName = code => { const v = window.Carp.byCode(code, customVeneers()); return v.code + ' — ' + (I18n.lang === 'ar' ? v.ar : v.en); };
  function saveDesigns() { LS.set('settings', S); }
  function renderCarp() {
    const el = $('#page-carp'); const C = window.Carp;
    const d = carpView && designs().find(x => x.id === carpView);
    if (!d) {
      carpView = null;
      el.innerHTML = `<div class="row"><b class="grow">${t('carpTitle')}</b></div><p class="muted small">${t('carpIntro')}</p>
        <div class="box"><div class="row"><button class="btn pri" data-a="carpSketch">📝 ${t('fromSketch')}</button></div><p class="muted small">${t('fromSketchHint')}</p></div>
        <div class="fgrid">${C.KINDS.map(k => `<button class="fpre" data-newd="${k}"><span class="fico">${CARP_ICON[k]}</span>${t('ck_' + k)}</button>`).join('')}</div>
        <h4>${t('myDesigns')}</h4>
        ${designs().length ? `<div class="cards">${designs().map(x => `<button class="card" data-opend="${x.id}"><b>${esc(x.name || t('ck_' + x.kind))}</b><span class="tag">${t('ck_' + x.kind)}</span><span>${G.fmtNum(x.W)} × ${G.fmtNum(x.H)} × ${G.fmtNum(x.D)} cm</span><span class="muted small">${esc(vName(x.veneer))}</span></button>`).join('')}</div>` : `<p class="muted">—</p>`}`;
      return;
    }
    const num = (label, k, v, step) => `<label class="fld"><span>${label}</span><input type="number" inputmode="decimal" step="${step || 'any'}" data-dk="${k}" value="${esc(v)}"></label>`;
    const len = (label, k, v) => `<label class="fld"><span>${label}</span><input class="len" inputmode="decimal" data-dk="${k}" data-len value="${esc(showVal(v))}"><small class="hint"></small></label>`;
    const sel = (label, k, v, opts) => `<label class="fld"><span>${label}</span><select data-dk="${k}">${opts.map(([a, b]) => `<option value="${a}" ${String(v) === String(a) ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
    const vpick = (label, k) => `<div class="vpick"><span class="muted small">${label}</span><button class="vbtn" data-vpick="${k}"><span class="sw2" style="background:${C.byCode(d[k], customVeneers()).color}"></span>${esc(vName(d[k]))} ▾</button></div>`;
    const carc = C.isCarcass(d);
    const cl = C.cutList(d), hw = C.hardware(d), sh = C.sheets(d);
    el.innerHTML = `<div class="row"><button class="btn" data-a="carpBack">‹ ${t('back')}</button><span class="grow"></span><button class="btn" data-a="carpDup">⧉</button><button class="btn danger" data-a="carpDel">🗑</button></div>
      <label class="fld"><span>${t('designName')}</span><input data-dk="name" value="${esc(d.name)}" placeholder="${t('ck_' + d.kind)}"></label>
      <div class="seg">${['front', 'side', '3d'].map(v => `<button data-cprev="${v}" class="${carpPrev === v ? 'on' : ''}">${t('view_' + v)}</button>`).join('')}</div>
      <div class="carpprev"><canvas id="cpC"></canvas><img id="cpImg" hidden></div>
      <div class="box"><h4>${t('mainDims')}</h4><div class="g3x">${len(t('width'), 'W', d.W)}${len(t('itemH'), 'H', d.H)}${len(d.kind === 'bed' ? t('bedLength') : t('depth'), 'D', d.D)}</div>
        <div class="g2">${carc || d.kind === 'table' || d.kind === 'desk' ? num(t('boardT') + ' (cm)', 'board', d.board, 0.1) : ''}${carc ? len(t('plinthH'), 'plinth', d.plinth) : ''}
        ${d.kind === 'kitchen' || d.kind === 'table' || d.kind === 'desk' ? len(t('topT'), 'top', d.top || 0) : ''}
        ${carc ? sel(t('doorsType'), 'doorType', d.doorType || 'hinged', [['hinged', t('dt_hinged')], ['sliding', t('dt_sliding')], ['none', t('dt_none')]]) : ''}
        ${carc && d.doorType === 'sliding' ? num(t('slidePanels'), 'slideDoors', d.slideDoors || Math.min(3, d.sections.length) || 2, 1) : ''}
        ${carc || d.kind === 'desk' || (d.kind === 'bed' && d.bedDrawers) ? sel(t('handleType'), 'handle', d.handle, [['bar', t('h_bar')], ['knob', t('h_knob')], ['profile', t('h_profile')], ['push', t('h_push')], ['none', t('h_none')]]) : ''}
        ${carc ? `<label class="fld"><span>${t('handleColor')}</span><input type="color" data-dk="handleColor" value="${esc(d.handleColor || '#c0c4c8')}"></label>` : ''}</div>
        ${d.kind === 'dresser' ? `<div class="g2"><label class="sw"><input type="checkbox" data-dk="mirror" ${d.mirror ? 'checked' : ''}><span>${t('withMirror')}</span></label>${d.mirror ? len(t('mirrorW'), 'mirrorW', d.mirrorW) + len(t('mirrorH'), 'mirrorH', d.mirrorH) : ''}</div>` : ''}
        ${d.kind === 'table' || d.kind === 'desk' ? `<div class="g2">${sel(t('legsType'), 'legs', d.legs, [['square', t('lg_square')], ['round', t('lg_round')], ['panel', t('lg_panel')], ['metal', t('lg_metal')]])}${len(t('legSize'), 'legSize', d.legSize)}${len(t('apronH'), 'apron', d.apron || 0)}${d.kind === 'desk' ? num(t('deskDrawers'), 'deskDrawers', d.deskDrawers, 1) : ''}</div>` : ''}
        ${d.kind === 'bed' ? `<div class="g2">${len(t('mattressW'), 'mattressW', d.mattressW)}${len(t('mattressL'), 'mattressL', d.mattressL)}${len(t('mattressH'), 'mattressH', d.mattressH)}${len(t('headH'), 'headH', d.headH)}${sel(t('headStyle'), 'headStyle', d.headStyle, [['panels', t('hs_panels')], ['plain', t('hs_plain')]])}${num(t('bedDrawers'), 'bedDrawers', d.bedDrawers || 0, 1)}</div>` : ''}
      </div>
      ${carc ? `<div class="box"><h4>${t('sectionsT')} (${d.sections.length})</h4>
        ${d.sections.map((s, i) => `<div class="secrow"><b class="code">${i + 1}</b>
          ${lenField(t('secW') + ' (0 = ' + t('auto') + ')', s.w || 0, `data-sk="${i}|w" data-len`)}
          ${numField(t('shelvesN'), s.shelves || 0, `data-sk="${i}|shelves"`)}${numField(t('drawersN'), s.drawers || 0, `data-sk="${i}|drawers"`)}
          ${s.drawers ? lenField(t('drawerH'), s.drawerH || 18, `data-sk="${i}|drawerH" data-len`) : ''}
          ${d.doorType !== 'sliding' ? `<label class="fld"><span>${t('secDoor')}</span><select data-sk="${i}|door">${[['hinged', t('dt_hinged')], ['glass', t('dt_glass')], ['none', t('dt_none')]].map(([a, b]) => `<option value="${a}" ${s.door === a ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
          ${s.door !== 'none' ? numField(t('doorsN'), s.doors || 1, `data-sk="${i}|doors"`) : ''}` : ''}
          <label class="sw"><input type="checkbox" data-sk="${i}|hang" ${s.hang ? 'checked' : ''}><span>${t('hangRod')}</span></label>
          <button class="tb danger" data-delsec="${i}">🗑</button></div>`).join('')}
        <div class="row"><button class="tb pri" data-a="addSec">＋ ${t('addSection')}</button></div></div>` : ''}
      <div class="box"><h4>🎨 ${t('veneerT')}</h4>
        ${vpick(carc ? t('carcassVeneer') : t('mainVeneer'), 'veneer')}${carc || d.kind === 'bed' ? vpick(t('doorVeneer'), 'doorVeneer') : ''}${d.kind === 'kitchen' || d.kind === 'table' || d.kind === 'desk' ? vpick(t('topVeneer'), 'topVeneer') : ''}
      </div>
      <label class="fld"><span>${t('carpNotes')}</span><textarea data-dk="notes" rows="2">${esc(d.notes || '')}</textarea></label>
      <div class="seg fmtseg">${[['pdf', '📄 PDF'], ['html', '🌐 HTML']].map(([k, lb]) => `<button data-fmt="${k}" class="${(S.outFmt || 'pdf') === k ? 'on' : ''}">${lb}</button>`).join('')}</div>
      <div class="row"><button class="btn pri" data-a="carpToRoom">🛋 ${t('addToRoom')}</button><button class="btn pri" data-a="carpPdf">📄 ${t('carpPdf')}</button></div>
      <div id="cpOut"></div>
      <div class="box"><h4>🪚 ${t('cutList')}</h4><table class="res"><thead><tr><th>${t('part')}</th><th>${t('qty')}</th><th>L×W×T cm</th><th>${t('veneerT')}</th><th>${t('edgeBand')}</th></tr></thead><tbody>
        ${cl.map(r => `<tr><td>${esc(r.ar)}</td><td class="num">${r.qty}</td><td class="num">${G.fmtNum(r.L, 1)}×${G.fmtNum(r.W, 1)}×${G.fmtNum(r.T, 1)}</td><td class="small">${esc(r.veneer === 'MDF' ? 'MDF' : r.veneer)}</td><td class="num">${r.edge}</td></tr>`).join('')}</tbody></table>
        <h4>🔩 ${t('hardwareT')}</h4><table class="res"><tbody>${hw.map(h => `<tr><td>${esc(I18n.lang === 'ar' ? h[1] : t('hw_' + h[0]))}</td><td class="num">${h[2]}</td></tr>`).join('')}</tbody></table>
        <h4>📦 ${t('boardsT')}</h4><table class="res"><tbody>${sh.map(x => `<tr><td>${esc(x.material)}</td><td class="num">${G.fmtNum(x.area)} m²</td><td class="num">${x.sheets} ${t('sheetsW')}</td></tr>`).join('')}</tbody></table></div>`;
    requestAnimationFrame(() => paintCarp(d));
  }
  const CARP_ICON = { wardrobe: '🚪', cabinet: '🗄', tvUnit: '📺', dresser: '🪞', nightstand: '🛏', kitchen: '🍳', shelf: '📚', table: '🍽', desk: '🖥', bed: '🛏' };
  function paintCarp(d) {
    const c = $('#cpC'), img = $('#cpImg'); if (!c) return;
    if (carpPrev === '3d') {
      c.hidden = true; img.hidden = false;
      const go = () => { try { img.src = window.View3D.renderDesign(d, 900, 640, { lib: S.library }); } catch (e) { console.error(e); } };
      if (window.View3D) go(); else window.addEventListener('view3d-ready', go, { once: true });
      return;
    }
    c.hidden = false; img.hidden = true;
    const w = c.parentElement.clientWidth || 380, h = Math.round(w * 0.78), dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px'; const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    (carpPrev === 'side' ? window.Carp.drawSide : window.Carp.drawFront)(ctx, w, h, d, { veneers: customVeneers(), fs: w < 420 ? 0.85 : 1 });
  }
  function veneerSheet(d, key) {
    const C = window.Carp, all = customVeneers().concat(C.VENEERS);
    const groups = [['custom', customVeneers()], ['wood', C.VENEERS.filter(v => v.kind === 'wood')], ['plain', C.VENEERS.filter(v => v.kind === 'plain')], ['gloss', C.VENEERS.filter(v => v.kind === 'gloss' || v.kind === 'marble')]];
    const prev = v => v.photo || (v.kind === 'wood' || v.kind === 'marble' ? window.Tex.veneer(v).toDataURL('image/jpeg', 0.7) : '');
    sheet(t('veneerT'), groups.filter(g => g[1].length).map(([k, list]) => `<h4>${t('vg_' + k)}</h4><div class="vgrid">${list.map(v => `<button class="vcard ${d[key] === v.code ? 'on' : ''}" data-v="${esc(v.code)}">${prev(v) ? `<img src="${prev(v)}">` : `<span style="background:${v.color}"></span>`}<b>${esc(v.code)}</b><small>${esc(I18n.lang === 'ar' ? v.ar : v.en)}</small></button>`).join('')}</div>`).join('') +
      `<div class="box"><h4>＋ ${t('customVeneer')}</h4><div class="g2"><label class="fld"><span>${t('code')}</span><input id="cvC" placeholder="EG-1234"></label><label class="fld"><span>${t('roomName')}</span><input id="cvN" placeholder="${t('veneerNamePh')}"></label>
        <label class="fld"><span>${t('color')}</span><input type="color" id="cvCol" value="#a0785a"></label></div><div class="row"><button class="tb" id="cvPh">📷 ${t('fromPhotoItem')}</button><button class="btn pri" id="cvAdd">${t('add')}</button></div></div>`, (b, close) => {
      let photo = '';
      $$('[data-v]', b).forEach(x => x.onclick = () => { close(); d[key] = x.dataset.v; if (key === 'veneer' && !d._doorSet) d.doorVeneer = x.dataset.v; saveDesigns(); renderCarp(); });
      $('#cvPh', b).onclick = () => pickPhoto('gallery').then(c => { photo = thumb(c, 256); $('#cvCol', b).value = avgColor(c); toast('📷 ✓'); }).catch(() => {});
      $('#cvAdd', b).onclick = () => { const code = $('#cvC', b).value.trim() || ('U-' + (customVeneers().length + 1)); const name = $('#cvN', b).value.trim() || code; customVeneers().push({ code, ar: name, en: name, color: $('#cvCol', b).value, kind: photo ? 'photo' : 'plain', photo }); d[key] = code; saveDesigns(); close(); renderCarp(); };
      void all;
    }, { wide: true });
  }
  async function carpPdf(d) {
    const out = $('#cpOut'); out.innerHTML = `<p class="muted">${t('generating')}</p>`;
    try {
      await new Promise(r => setTimeout(r, 30));
      const fmt = S.outFmt || 'pdf';
      const blob = await window.Report.buildCarpenter(d, { S, t, vName, customVeneers: customVeneers(), format: fmt });
      const name = (d.name || t('ck_' + d.kind)).replace(/[\\/:*?"<>|]+/g, '_') + ' - ' + t('forCarpenter') + '.' + fmt;
      lastPdf = { blob, name, mime: fmt === 'html' ? 'text/html' : 'application/pdf' };
      out.innerHTML = `<p class="ok">✓ ${esc(name)} (${Math.round(blob.size / 1024)} KB)</p><div class="row"><button class="btn pri" data-a="sharePdf">↗ ${t('sharePdf')}</button><button class="btn" data-a="savePdf">⬇ ${t('savePdf')}</button></div>`;
    } catch (e) { console.error(e); out.innerHTML = `<p class="bad">Error: ${esc(e.message || e)}</p>`; }
  }
  function carpToRoomDirect(r, d) {
    ensureRoom(r); const v = window.Carp.byCode(d.veneer, customVeneers()), pos = freeSpot(r, d.W, d.D, { type: 'cabinet' });
    const f = { id: uid(), type: 'cabinet', name: d.name || t('ck_' + d.kind), w: d.W, d: d.D, h: d.kind === 'bed' ? Math.max(d.H, d.headH) : d.H, z: 0, color: v.color, photo: '', x: pos.x, y: pos.y, rot: pos.rot || 0, wall: pos.wall, gap: pos.gap, along: pos.along, design: clone(d) };
    commit(() => { r.furniture.push(f); sel = r.id; selFurn = f.id; }); toast('✓ ' + f.name + ' → ' + r.name); setTimeout(() => furnSheet(r, r.furniture.find(q => q.id === f.id)), 200);
  }
  function carpToRoom(d) {
    if (!P.rooms.length) { toast(t('noRooms')); return; }
    sheet(t('addToRoom'), `<div class="cards">${P.rooms.map(r => `<button class="card" data-tor="${r.id}"><b>${esc(r.name)}</b><span class="muted">${esc(typeLabel(r.type))}</span></button>`).join('')}</div>`, (b, close) => {
      $$('[data-tor]', b).forEach(x => x.onclick = () => {
        close(); const r = room(x.dataset.tor); ensureRoom(r);
        const v = window.Carp.byCode(d.veneer, customVeneers()), isBed = d.kind === 'bed';
        const pos = freeSpot(r, d.W, d.D, { type: 'cabinet' });
        const f = { id: uid(), type: 'cabinet', name: d.name || t('ck_' + d.kind), w: d.W, d: d.D, h: isBed ? Math.max(d.H, d.headH) : d.H + (d.kind === 'dresser' && d.mirror ? 5 + d.mirrorH : 0), z: 0, color: v.color, photo: '', x: pos.x, y: pos.y, rot: pos.rot || 0, wall: pos.wall, gap: pos.gap, along: pos.along, design: clone(d) };
        commit(() => { r.furniture.push(f); sel = r.id; selFurn = f.id; });
        toast('✓ ' + f.name + ' → ' + r.name);
      });
    });
  }

  // ---------------- 3D tab ----------------
  let v3Mounted = false, v3Refit = true, v3Key = '';
  let v3Mode = 'orbit';
  function render3D() {
    const v = P.v3;
    if (v.roomId && !room(v.roomId)) v.roomId = '';
    const walk = v3Mode === 'walk';
    $('#v3Bar').innerHTML = `<div class="seg v3seg"><button data-v3m="orbit" class="${!walk ? 'on' : ''}">🧊 ${t('outsideView')}</button><button data-v3m="walk" class="${walk ? 'on' : ''}">🚶 ${t('insideView')}</button></div>
      <select id="v3Room"><option value="">${t('house')}</option>${P.rooms.map(r => `<option value="${r.id}" ${r.id === v.roomId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      ${['windows', 'doors', 'columns', 'ceiling', 'labels', 'dims', 'furniture', 'inside', 'lights'].filter(k => !(walk && (k === 'ceiling' || k === 'labels' || k === 'columns')) && !(!walk && k === 'dims')).map(k => `<button class="chip ${v[k] ? 'on' : ''}" data-v3="${k}">${t('show' + k[0].toUpperCase() + k.slice(1))}</button>`).join('')}
      <button class="chip ${v.night ? 'on' : ''}" data-v3="night">${v.night ? '🌙' : '☀️'} ${t(v.night ? 'nightMode' : 'dayMode')}</button><button class="chip" data-a="v3snap">📷</button><button class="chip" data-a="tour">🎬 ${t('videoTour')}</button>`;
    $('#v3Hint').textContent = walk ? t('walkHint') : t('tap3d');
    $('#v3Joy').hidden = !walk;
    let cb = $('#v3Corners'); if (!cb) { cb = document.createElement('div'); cb.id = 'v3Corners'; cb.className = 'v3corners'; $('#v3Canvas').appendChild(cb); }
    cb.hidden = !walk; if (walk) cb.innerHTML = `<button data-a="v3corner" data-d="-1">◀</button><span id="v3CornerL">${t('cornerW')}</span><button data-a="v3corner" data-d="1">▶</button><button data-a="v3corner" data-d="0" title="${t('centerW')}">⊙</button>`;
    if (!$('#v3Zoom')) { const z = document.createElement('div'); z.id = 'v3Zoom'; z.className = 'zoomb'; z.innerHTML = '<button data-zm="1.15">＋</button><button data-zm="0.87">－</button>'; $('#v3Canvas').appendChild(z); z.addEventListener('click', e => { const b2 = e.target.closest('[data-zm]'); if (b2 && window.View3D) window.View3D.zoom(+b2.dataset.zm); }); }
    const go3 = () => {
      if (!window.View3D) return;
      const V = window.View3D;
      if (!v3Mounted) {
        V.mount($('#v3Canvas')); v3Mounted = true; V.onPick = pick3d;
        V.onFurnMove = (fid, x, y) => { for (const r of P.rooms) { const f = (r.furniture || []).find(q => q.id === fid); if (f) { undoStack.push(snap()); redoStack = []; f.x = x; f.y = y; saveProject(); } } };
        V.onFurnTap = fid => { for (const r of P.rooms) { const f = (r.furniture || []).find(q => q.id === fid); if (f) furnSheet(r, f); } };
        bindJoystick();
      }
      const rooms = v.roomId ? P.rooms.filter(r => r.id === v.roomId) : P.rooms;
      if (V.mode !== v3Mode) { V.mode = v3Mode; V.walk.room = v.roomId || (sel || (P.rooms[0] && P.rooms[0].id)); V.controls.enabled = v3Mode === 'orbit'; v3Refit = true; }
      // keep the camera where it was after edits; reframe only when the view or room changes
      const key = v3Mode + '|' + (walk ? V.walk.room : v.roomId) + '|' + P.id; if (key !== v3Key) { v3Key = key; v3Refit = true; }
      V.show(walk ? P.rooms : rooms, Object.assign({}, v, { columnSize: S.colSize, colColor: S.colColor, colMode: S.colMode, lib: S.library, calc: P.calc, furniture: v.furniture, lightsOn: v.lights }), v3Refit); v3Refit = false;
    };
    if (window.View3D) requestAnimationFrame(go3); else window.addEventListener('view3d-ready', () => requestAnimationFrame(go3), { once: true });
  }
  // on-screen joystick for walking inside
  function bindJoystick() {
    const j = $('#v3Joy'), k = $('.knob', j); let act = null;
    const move = e => { const rc = j.getBoundingClientRect(), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2, R = rc.width / 2;
      let dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      k.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`; window.View3D.setMove(dx, -dy); };
    j.addEventListener('pointerdown', e => { act = e.pointerId; j.setPointerCapture(e.pointerId); move(e); e.stopPropagation(); });
    j.addEventListener('pointermove', e => { if (act === e.pointerId) move(e); });
    const end = () => { act = null; k.style.transform = ''; window.View3D.setMove(0, 0); };
    j.addEventListener('pointerup', end); j.addEventListener('pointercancel', end);
  }
  function pick3d(d) {
    const r = room(d.roomId); if (!r) return;
    const w = G.walls(r)[d.wall];
    sheet(r.name + ' — ' + t('wall') + ' ' + w.code, `<p>${fmtL(w.length)} × ${fmtL(r.height)}</p>
      <div class="row"><button class="btn pri" data-x="window">${t('addWindow')}</button><button class="btn pri" data-x="door">${t('addDoor')}</button><button class="btn" data-x="sock">🔌 ${t('addSocket')}</button>
      <button class="btn" data-x="clad">🪨 ${t('cladding')}</button><button class="btn" data-x="elev">▭ ${t('elevation')}</button></div>`, (b, close) => {
      $$('[data-x]', b).forEach(btn => btn.onclick = () => {
        close(); const x = btn.dataset.x;
        if (x === 'elev') elevationSheet(r, d.wall);
        else if (x === 'sock') socketSheet(r, null, d.wall, w.length / 2);
        else if (x === 'clad') { ensureRoom(r); commit(() => { r.cladding.on = true; r.cladding.walls[d.wall] = !r.cladding.walls[d.wall]; }); }
        else openingForm(r, d.wall, x, null);
      });
    });
  }

  // ---------------- QUANTITIES tab ----------------
  const getPath = (o, p) => p.split('.').reduce((a, k) => a && a[k], o);
  const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
  function qLen(label, path) { return lenField(label, getPath(P.calc, path), `data-q="${path}" data-ql`); }
  function qNum(label, path) { return numField(label, getPath(P.calc, path), `data-q="${path}"`); }
  function qPrice(path, unitKey) { return numField(t('price') + ' (' + S.currency + (unitKey ? ' / ' + t(unitKey) : '') + ')', getPath(P.calc, path), `data-q="${path}"`, { cls: 'price' }); }
  function qChk(label, path) { return `<label class="sw"><input type="checkbox" data-q="${path}" ${getPath(P.calc, path) ? 'checked' : ''}><span>${label}</span></label>`; }
  function qSub(key, label, inner) { const on = getPath(P.calc, key + '.on'); return `<div class="sub ${on ? '' : 'off'}">${qChk(label, key + '.on')}${on ? `<div class="g2">${inner}</div>` : ''}</div>`; }
  function roomSel(mat, surf) {
    if (!P.rooms.length) return '';
    return `<div class="rsel"><div class="row"><b>${t('calcRooms')}</b><span class="grow"></span><button class="tb" data-rs="${mat}" data-v="1">${t('all')}</button><button class="tb" data-rs="${mat}" data-v="0">${t('none')}</button></div>
      ${P.rooms.map(r => {
        const s = Q.sel(P.calc, mat, r);
        return `<div class="rs-room ${s.on ? '' : 'off'}"><label class="sw"><input type="checkbox" data-rsel="${mat}|${r.id}|on" ${s.on ? 'checked' : ''}><span>${esc(r.name)}</span></label>
          ${s.on && surf ? `<div class="chips">${surf.includes('ceiling') ? `<button class="chip ${s.ceiling ? 'on' : ''}" data-rsel="${mat}|${r.id}|ceiling">${t('ceiling')}</button>` : ''}
            ${surf.includes('walls') ? G.walls(r).map((w, i) => `<button class="chip ${s.walls[i] ? 'on' : ''}" data-rsel="${mat}|${r.id}|w${i}">${w.code}</button>`).join('') : ''}</div>` : ''}</div>`;
      }).join('')}</div>`;
  }
  function section(mat, title, body) {
    const on = P.calc[mat].on;
    return `<div class="qsec ${on ? '' : 'off'}"><div class="qsec-h">${qChk('<b>' + title + '</b>', mat + '.on')}</div>${on ? `<div class="qsec-b">${body}</div>` : ''}</div>`;
  }
  function renderQty() {
    const c = P.calc;
    const el = $('#page-qty');
    el.innerHTML = `<div id="qRes"></div>
    <div class="row"><button class="tb" data-a="saveCalcDef">${t('saveDefaults')}</button><button class="tb" data-a="resetCalc">${t('resetDefaults')}</button></div>
    ${section('tiles', t('tiles'), `
      <div class="seg" data-qseg="tiles.mode"><button data-v="piece" class="${c.tiles.mode === 'piece' ? 'on' : ''}">${t('byPiece')}</button><button data-v="m2" class="${c.tiles.mode === 'm2' ? 'on' : ''}">${t('byM2')}</button></div>
      <div class="g2">${c.tiles.mode === 'piece' ? qLen(t('tileL'), 'tiles.tileL') + qLen(t('tileW'), 'tiles.tileW') : ''}
        <label class="fld"><span>${t('pattern')}</span><select data-q="tiles.pattern"><option value="straight" ${c.tiles.pattern === 'straight' ? 'selected' : ''}>${t('straight')}</option><option value="diagonal" ${c.tiles.pattern === 'diagonal' ? 'selected' : ''}>${t('diagonal')}</option></select></label>
        ${qNum(t('waste'), 'tiles.waste')}${qNum(t('boxM2'), 'tiles.boxM2')}
        ${qPrice('tiles.price', c.tiles.priceUnit === 'piece' ? 'perPiece' : 'perM2')}
        ${c.tiles.mode === 'piece' ? `<label class="fld"><span>${t('price')}</span><select data-q="tiles.priceUnit"><option value="m2" ${c.tiles.priceUnit === 'm2' ? 'selected' : ''}>${t('perM2')}</option><option value="piece" ${c.tiles.priceUnit === 'piece' ? 'selected' : ''}>${t('perPiece')}</option></select></label>` : ''}</div>
      ${qSub('tiles.skirting', t('skirting'), qLen(t('pieceL'), 'tiles.skirting.pieceL') + qPrice('tiles.skirting.price', 'u_m'))}
      ${qSub('tiles.adhesive', t('adhesive'), qNum(t('kgPerM2'), 'tiles.adhesive.rate') + qNum(t('bag'), 'tiles.adhesive.bag') + qPrice('tiles.adhesive.price', 'u_bag'))}
      ${qSub('tiles.grout', t('grout'), qNum(t('kgPerM2'), 'tiles.grout.rate') + qNum(t('bag'), 'tiles.grout.bag') + qPrice('tiles.grout.price', 'u_bag'))}
      <div class="row"><button class="tb" data-a="openLib" data-lib="tiles">📚 ${t('fromLibrary')}</button></div>
      ${roomSel('tiles', null)}`)}
    ${section('gypsum', t('gypsum'), `
      <div class="g2">${qLen(t('boardL'), 'gypsum.boardL')}${qLen(t('boardW'), 'gypsum.boardW')}
        <label class="fld"><span>${t('layers')}</span><select data-q="gypsum.layers" data-num><option value="1" ${c.gypsum.layers == 1 ? 'selected' : ''}>1</option><option value="2" ${c.gypsum.layers == 2 ? 'selected' : ''}>2</option></select></label>
        ${qNum(t('waste'), 'gypsum.waste')}${qPrice('gypsum.price', 'u_pc')}</div>
      ${qChk(t('deduct'), 'gypsum.deduct')}
      <div class="g2">${qPrice('gypsum.installPrice', 'u_m2').replace(t('price'), t('installPrice'))}<div>${qChk(t('includeMaterials'), 'gypsum.materials')}</div></div>
      <p class="muted small">${t('installHint')}</p>
      <div class="sub ${c.gypsum.detailed ? '' : 'off'}">${qChk('<b>📐 ' + t('gypDetailed') + '</b>', 'gypsum.detailed')}${c.gypsum.detailed ? `<p class="muted small">${t('gypDetailedHint')}</p>
        <h4>${t('boardTypesT')}</h4><div class="g3x">${['regular', 'moisture', 'fire'].map(k => numField(t('bt_' + k) + ' (' + S.currency + '/' + t('u_pc') + ')', c.gypsum.boardTypes[k].price, `data-q="gypsum.boardTypes.${k}.price"`, { cls: 'price' })).join('')}</div>
        <label class="fld"><span>${t('defBoardType')}</span><select data-q="gypsum.boardType">${['regular', 'moisture', 'fire'].map(k => `<option value="${k}" ${c.gypsum.boardType === k ? 'selected' : ''}>${t('bt_' + k)}</option>`).join('')}</select></label>
        <h4>${t('mtOmega')}</h4><div class="g2"><label class="fld"><span>${t('thickness')}</span><select data-q="gypsum.omega.type">${['t04', 't05', 't06'].map(k => `<option value="${k}" ${c.gypsum.omega.type === k ? 'selected' : ''}>${k.replace('t0', '0.')} mm</option>`).join('')}</select></label>${qLen(t('barL'), 'gypsum.omega.bar')}${['t04', 't05', 't06'].map(k => numField(t('price') + ' ' + k.replace('t0', '0.') + ' mm (' + S.currency + '/' + t('u_bar') + ')', c.gypsum.omega.prices[k], `data-q="gypsum.omega.prices.${k}"`, { cls: 'price' })).join('')}</div>
        <h4>${t('cchT')}</h4><p class="muted small">${t('cchHint')}</p><div class="g2">${qLen(t('cchBar'), 'gypsum.cch.bar')}${qLen(t('cchCut'), 'gypsum.cch.cut')}${qPrice('gypsum.cch.price', 'u_bar')}</div>
        <h4>${t('trackT')}</h4><p class="muted small">${t('trackHint')}</p><div class="g2">${qLen(t('barL'), 'gypsum.track.bar')}${qPrice('gypsum.track.price', 'u_bar')}</div>
        <h4>${t('screwTypesT')}</h4><div class="g2">${['gypsum', 'metal', 'anchor'].map(k => qNum(t('st_' + k) + ' — ' + t('boxPcs'), 'gypsum.screwTypes.' + k + '.per') + qPrice('gypsum.screwTypes.' + k + '.price', 'u_box')).join('')}</div>` : ''}</div>
      ${c.gypsum.detailed ? '' : qSub('gypsum.profiles', t('profiles'), qNum(t('spacing'), 'gypsum.profiles.spacing') + qNum(t('ceilRate'), 'gypsum.profiles.ceilRate') + qLen(t('barL'), 'gypsum.profiles.barL') + qPrice('gypsum.profiles.price', 'u_bar'))}
      ${qSub('gypsum.screws', t('screws'), qNum(t('perM2pcs'), 'gypsum.screws.rate') + qNum(t('boxPcs'), 'gypsum.screws.box') + qPrice('gypsum.screws.price', 'u_box'))}
      ${qSub('gypsum.tape', t('tape'), qNum(t('mPerM2'), 'gypsum.tape.rate') + qNum(t('rollM'), 'gypsum.tape.roll') + qPrice('gypsum.tape.price', 'u_roll'))}
      ${qSub('gypsum.compound', t('compound'), qNum(t('kgPerM2'), 'gypsum.compound.rate') + qNum(t('bag'), 'gypsum.compound.bag') + qPrice('gypsum.compound.price', 'u_bag'))}
      <div class="g2"><label class="fld"><span>${t('gypThick')}</span><select data-q="gypsum.thick" data-num>${[9.5, 12.5, 15, 18].map(v => `<option value="${v}" ${(+c.gypsum.thick || 12.5) === v ? 'selected' : ''}>${v} mm</option>`).join('')}</select></label><label class="fld"><span>${t('woodThick')}</span><select data-q="gypsum.builtIn.woodT" data-num>${[16, 18, 25].map(v => `<option value="${v}" ${(+(c.gypsum.builtIn || {}).woodT || 18) === v ? 'selected' : ''}>${v} mm</option>`).join('')}</select></label></div>
      <h4>🧱 ${t('builtInT')}</h4><p class="muted small">${t('builtInQHint')}</p>
      <div class="g3x"><label class="fld"><span>${t('studTypeT')}</span><select data-q="gypsum.builtIn.studW">${['C50', 'C70', 'C75', 'C100'].map(k => `<option ${((c.gypsum.builtIn || {}).studW || 'C50') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="fld"><span>${t('gaugeT')}</span><select data-q="gypsum.builtIn.gauge">${['t04', 't05', 't06'].map(k => `<option value="${k}" ${((c.gypsum.builtIn || {}).gauge || 't05') === k ? 'selected' : ''}>${k.replace('t0', '0.')} mm</option>`).join('')}</select></label>
        <label class="fld"><span>${t('boardTypeRoom').replace(/ .*/, '')} </span><select data-q="gypsum.builtIn.boardType">${['regular', 'moisture', 'fire'].map(k => `<option value="${k}" ${((c.gypsum.builtIn || {}).boardType || 'regular') === k ? 'selected' : ''}>${t('bt_' + k)}</option>`).join('')}</select></label></div>
      <p class="muted small">ℹ ${t('studTHint').replace('{w}', String(((c.gypsum.builtIn || {}).studW || 'C50')).slice(1) / 10).replace('{t}', ((+((c.gypsum.builtIn || {}).studW || 'C50').slice(1)) / 10 + 2 * (c.gypsum.thick || 12.5) / 10).toFixed(1))}</p>
      <div class="g3x">${['t04', 't05', 't06'].map(k => numField(t('builtInStud') + ' ' + k.replace('t0', '0.') + ' mm', ((c.gypsum.builtIn || {}).studPrices || {})[k] || 0, `data-q="gypsum.builtIn.studPrices.${k}"`, { cls: 'price' })).join('')}${['t04', 't05', 't06'].map(k => numField(t('builtInTrack') + ' ' + k.replace('t0', '0.') + ' mm', ((c.gypsum.builtIn || {}).trackPrices || {})[k] || 0, `data-q="gypsum.builtIn.trackPrices.${k}"`, { cls: 'price' })).join('')}</div>
      <div class="g2">${numField(t('cornerBead') + ' (' + S.currency + '/' + t('u_bar') + ')', (c.gypsum.builtIn || {}).beadPrice || 0, 'data-q="gypsum.builtIn.beadPrice"', { cls: 'price' })}${numField(t('woodShelves') + ' (' + S.currency + '/' + t('u_pc') + ')', (c.gypsum.builtIn || {}).shelfPrice || 0, 'data-q="gypsum.builtIn.shelfPrice"', { cls: 'price' })}${numField(t('shelfAngles') + ' (' + S.currency + '/' + t('u_bar') + ')', (c.gypsum.builtIn || {}).anglePrice || 0, 'data-q="gypsum.builtIn.anglePrice"', { cls: 'price' })}</div>
      ${c.gypsum.detailed ? '' : qSub('gypsum.hangers', t('hangers'), qNum(t('perM2pcs'), 'gypsum.hangers.rate') + qPrice('gypsum.hangers.price', 'u_pc'))}
      <div class="row"><button class="tb" data-a="openLib" data-lib="boards">📚 ${t('fromLibrary')}</button></div>
      ${roomSel('gypsum', ['ceiling', 'walls'])}`)}
    ${section('paint', t('paint'), `
      <div class="g2">${qNum(t('coats'), 'paint.coats')}${qNum(t('coverage'), 'paint.coverage')}${qNum(t('can'), 'paint.can')}${qPrice('paint.price', 'u_can')}</div>
      ${qChk(t('deduct'), 'paint.deduct')}
      ${qSub('paint.primer', t('primer'), qNum(t('coverage'), 'paint.primer.coverage') + qNum(t('can'), 'paint.primer.can') + qPrice('paint.primer.price', 'u_can'))}
      <h4>${t('paintWork')}</h4>
      ${qSub('paint.combined', t('paintCombined'), qPrice('paint.combined.price', 'u_m2'))}
      ${c.paint.combined.on ? `<p class="muted small">${t('combinedHint')}</p>` : `
      ${qSub('paint.putty', t('puttyWork'), qNum(t('coats'), 'paint.putty.coats') + qPrice('paint.putty.price', 'u_m2'))}
      ${qSub('paint.sealer', t('sealerWork'), qNum(t('coats'), 'paint.sealer.coats') + qPrice('paint.sealer.price', 'u_m2'))}
      ${qSub('paint.labor', t('paintLabor'), qPrice('paint.labor.price', 'u_m2'))}`}
      ${qSub('paint.gypsum', t('gypsumPaint'), qPrice('paint.gypsum.price', 'u_m2') + `<div>${qChk(t('mergeGypsum'), 'paint.gypsum.merge')}</div>`)}
      ${roomSel('paint', ['ceiling', 'walls'])}`)}
    ${section('ceramic', t('ceramic'), `
      <div class="g2">${qLen(t('tileL'), 'ceramic.tileL')}${qLen(t('tileW'), 'ceramic.tileW')}${qLen(t('fromH'), 'ceramic.from')}${qLen(t('toH'), 'ceramic.to')}${qNum(t('waste'), 'ceramic.waste')}
        ${qPrice('ceramic.price', c.ceramic.priceUnit === 'piece' ? 'perPiece' : 'perM2')}
        <label class="fld"><span>${t('price')}</span><select data-q="ceramic.priceUnit"><option value="m2" ${c.ceramic.priceUnit === 'm2' ? 'selected' : ''}>${t('perM2')}</option><option value="piece" ${c.ceramic.priceUnit === 'piece' ? 'selected' : ''}>${t('perPiece')}</option></select></label></div>
      ${qChk(t('deduct'), 'ceramic.deduct')}
      <div class="row"><button class="tb" data-a="openLib" data-lib="ceramics">📚 ${t('fromLibrary')}</button></div>
      ${roomSel('ceramic', ['walls'])}`)}
    ${section('lighting', t('lighting'), `<p class="muted small">${t('lightingQtyHint')}</p><div class="g2">${qPrice('lighting.spotPrice', 'u_pc')}${numField(t('stripPrice') + ' (' + S.currency + ' / ' + t('u_m') + ')', c.lighting.stripPrice, 'data-q="lighting.stripPrice"', { cls: 'price' })}${numField(t('profilePrice') + ' (' + S.currency + ' / ' + t('u_m') + ')', c.lighting.profilePrice, 'data-q="lighting.profilePrice"', { cls: 'price' })}${numField(t('engravedPrice') + ' (' + S.currency + ' / ' + t('u_m') + ')', c.lighting.engravedPrice || 0, 'data-q="lighting.engravedPrice"', { cls: 'price' })}${numField(t('engravedLedPrice') + ' (' + S.currency + ' / ' + t('u_m') + ')', c.lighting.engravedLedPrice || 0, 'data-q="lighting.engravedLedPrice"', { cls: 'price' })}</div><h4>🧲 ${t('magnetic')}</h4><div class="g2">${qPrice('lighting.magTrackPrice', 'u_m')}${numField(t('mod_spot') + ' (' + S.currency + ')', c.lighting.magSpotPrice, 'data-q="lighting.magSpotPrice"', { cls: 'price' })}${numField(t('mod_linear') + ' (' + S.currency + ')', c.lighting.magLinearPrice, 'data-q="lighting.magLinearPrice"', { cls: 'price' })}${numField(t('mod_grille') + ' (' + S.currency + ')', c.lighting.magGrillePrice, 'data-q="lighting.magGrillePrice"', { cls: 'price' })}${numField(t('mag48') + ' (' + S.currency + ')', c.lighting.magDriverPrice, 'data-q="lighting.magDriverPrice"', { cls: 'price' })}</div>`)}
    ${section('cladding', t('cladding'), `<p class="muted small">${t('claddingQtyHint')}</p><div class="g2">${qPrice('cladding.installPrice', 'u_m2').replace(t('price'), t('installPrice'))}</div>`)}
    ${section('electric', t('electric'), `<p class="muted small">${t('electricQtyHint')}</p><div class="g2">${SOCKETS.map(k => numField(t('el_' + k) + ' (' + S.currency + ')', (c.electric.prices || {})[k] || 0, `data-q="electric.prices.${k}"`, { cls: 'price' })).join('')}</div>
      <div class="sub ${c.electric.wiring.on ? '' : 'off'}">${qChk('<b>🔌 ' + t('wiringT') + '</b>', 'electric.wiring.on')}${c.electric.wiring.on ? `<p class="muted small">${t('wiringHint')}</p><div class="g2">${qNum(t('diversity'), 'electric.wiring.diversity')}${['m1_5', 'm2_5', 'm4', 'm6', 'm10', 'm16'].map(k => numField(k.slice(1).replace('_', '.') + ' mm² (' + S.currency + '/' + t('u_m') + ')', c.electric.wiring.prices[k], `data-q="electric.wiring.prices.${k}"`, { cls: 'price' })).join('')}${qPrice('electric.wiring.conduitPrice', 'u_m')}${qPrice('electric.wiring.breakerPrice', 'u_pc')}</div>` : ''}</div>`)}
    ${section('labor', '👷 ' + t('laborT'), `<p class="muted small">${t('laborHint')}</p>${qChk('<b>' + t('mergeLabor') + '</b>', 'labor.merge')}
      <div class="g2">${[['gypsumM2', 'u_m2'], ['paintM2', 'u_m2'], ['tilesM2', 'u_m2'], ['ceramicM2', 'u_m2'], ['spotPc', 'u_pc'], ['hiddenM', 'u_m'], ['profileM', 'u_m'], ['magneticM', 'u_m'], ['socketPc', 'u_pc'], ['wireM', 'u_m']].map(([k, u]) => numField(t('lb_' + k) + ' (' + S.currency + '/' + t(u) + ')', c.labor[k], `data-q="labor.${k}"`, { cls: 'price' })).join('')}</div>`)}
    ${section('plaster', t('plaster'), `<div class="g2">${qNum(t('thick'), 'plaster.thick')}${qPrice('plaster.price', 'u_m2')}</div>${qChk(t('deduct'), 'plaster.deduct')}${roomSel('plaster', ['ceiling', 'walls'])}`)}
    ${section('blocks', t('blocks'), `<div class="g2">${qLen(t('blockL'), 'blocks.blockL')}${qLen(t('blockH'), 'blocks.blockH')}${qNum(t('joint'), 'blocks.joint')}${qNum(t('waste'), 'blocks.waste')}${qPrice('blocks.price', 'u_pc')}</div>${qChk(t('deduct'), 'blocks.deduct')}${roomSel('blocks', ['walls'])}`)}
    `;
    renderQtyResults();
  }
  function resultsTable(res, withCost) {
    const sections = ['tiles', 'gypsum', 'cladding', 'paint', 'ceramic', 'lighting', 'electric', 'plaster', 'blocks', 'labor'];
    const view = P.calc.view || 'all'; if (view !== 'all') res = Object.assign({}, res, { lines: res.lines.filter(l => l.kind === view), total: view === 'mat' ? res.matTotal : res.labTotal });
    return `<table class="res"><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('unit')}</th>${withCost ? `<th>${t('cost')}</th>` : ''}</tr></thead><tbody>
      ${sections.map(s => { const ls = res.lines.filter(l => l.section === s); if (!ls.length) return ''; return `<tr class="sec"><td colspan="${withCost ? 4 : 3}">${t(s)}</td></tr>` +
        ls.map(l => `<tr><td>${t(l.key)}${l.note ? ` <small class="muted">(${esc(l.note)})</small>` : ''}</td><td class="num">${G.fmtNum(l.qty, 2)}</td><td>${l.unit === 'money' ? S.currency : t('u_' + l.unit)}</td>${withCost ? `<td class="num">${l.cost ? money(l.cost) : ''}</td>` : ''}</tr>`).join(''); }).join('')}
      </tbody>${withCost && res.total ? `<tfoot>${view === 'all' && res.labTotal && !P.calc.labor.merge ? `<tr><td colspan="3">${t('matTotal')}</td><td class="num">${money(res.matTotal)}</td></tr><tr><td colspan="3">${t('labTotal')}</td><td class="num">${money(res.labTotal)}</td></tr>` : ''}<tr><td colspan="3">${view === 'all' && P.calc.labor.merge ? t('totalMerged') : t('total')}</td><td class="num">${money(res.total)}</td></tr></tfoot>` : ''}</table>`;
  }
  function renderQtyResults() {
    const res = Q.compute(P); saveProject();
    $('#qRes').innerHTML = `<div class="box res-box"><h3>${t('results')}</h3><div class="seg">${['all', 'mat', 'lab'].map(k => `<button data-qview="${k}" class="${(P.calc.view || 'all') === k ? 'on' : ''}">${t('qv_' + k)}</button>`).join('')}</div>${res.lines.length ? resultsTable(res, true) : `<p class="muted">${P.rooms.length ? '—' : t('noRooms')}</p>`}</div>`;
  }

  // ---------------- REPORT tab ----------------
  function renderReport() {
    const o = P.pdf, el = $('#page-report');
    const ck = (k, label) => `<label class="sw"><input type="checkbox" data-pdf="${k}" ${o[k] ? 'checked' : ''}><span>${label}</span></label>`;
    el.innerHTML = `<div class="box"><h3>${t('pdfOptions')}</h3>
      ${ck('summary', t('optSummary'))}${ck('house', t('optHouse'))}${ck('house3d', t('optHouse3d'))}${ck('roomPlans', t('optRoomPlans'))}${ck('room3d', t('optRoom3d'))}
      ${ck('elev', t('optElev'))}${ck('allElev', t('optAllElev'))}${ck('openTable', t('optOpenTable'))}${ck('qty', t('optQty'))}${ck('cost', t('optCost'))}
      <h4>📷 ${t('roomViews')}</h4>${ck('vOut', t('optVOut'))}${ck('vTop', t('optVTop'))}${ck('vIn', t('optVIn'))}${ck('vCeil', t('optVCeil'))}
      <h4>🛠 ${t('techSection')}</h4>${ck('tPaint', t('optTPaint'))}${ck('tLight', t('optTLight'))}${ck('tGyp', t('optTGyp'))}${ck('tFurn', t('optTFurn'))}${ck('tSock', t('optTSock'))}
      <div class="row"><button class="tb" data-a="pdfAll">☑ ${t('selAll')}</button><button class="tb" data-a="pdfTech">🛠 ${t('techOnly')}</button><button class="tb" data-a="pdfNone">☐ ${t('selNone')}</button></div>
      <h4>🖼 ${t('inImages')}</h4><div class="chips">${[['windows', t('showWindows')], ['doors', t('showDoors')], ['furnImg', t('furniture')], ['colColored', t('colColored')], ['labels', t('showLabels')]].map(([k, lb]) => `<button class="chip ${(k === 'furnImg' ? o[k] !== false : o[k]) ? 'on' : ''}" data-pdfc="${k}">${o[k] || (k === 'furnImg' && o[k] !== false) ? '✓' : '✕'} ${lb}</button>`).join('')}</div>
      <p class="muted small">${t('colColoredHint')}</p>
      ${o.furnImg !== false ? P.rooms.filter(r => o.rooms[r.id] !== false && (r.furniture || []).length).map(r => `<div class="furnpick"><b>${esc(r.name)}</b><div class="chips">${r.furniture.map(f => { const on = !(o.hideFurn || {})[f.id]; return `<button class="chip ${on ? 'on' : ''}" data-pdff="${f.id}">${on ? '✓' : '✕'} ${esc(f.name || f.type)}</button>`; }).join('')}</div></div>`).join('') : ''}
      <h4>${t('selectRooms')}</h4><div class="chips">${P.rooms.map(r => `<button class="chip ${o.rooms[r.id] !== false ? 'on' : ''}" data-pdfr="${r.id}">${esc(r.name)}</button>`).join('')}</div>
      <h4>💾 ${t('fileFormat')}</h4><div class="seg fmtseg">${[['pdf', '📄 PDF'], ['html', '🌐 HTML']].map(([k, lb]) => `<button data-fmt="${k}" class="${(S.outFmt || 'pdf') === k ? 'on' : ''}">${lb}</button>`).join('')}</div>
      <div class="row end"><button class="btn pri big" data-a="makePdf" ${P.rooms.length ? '' : 'disabled'}>📄 ${t('makeFile')}</button></div>
      <div id="pdfOut"></div></div>`;
  }
  let lastPdf = null;
  async function makePdf() {
    const out = $('#pdfOut'); out.innerHTML = `<p class="muted">${t('generating')}</p>`;
    try {
      await new Promise(r => setTimeout(r, 30));
      const fmt = S.outFmt || 'pdf';
      const blob = await window.Report.build(P, { S, t, pal: D.PAL.light, orderedOpenings, codesFor, typeLabel, resultsLines: Q.compute(P), format: fmt });
      const name = (P.name || 'MHM-Plan').replace(/[\\/:*?"<>|]+/g, '_') + '.' + fmt;
      lastPdf = { blob, name, mime: fmt === 'html' ? 'text/html' : 'application/pdf' };
      out.innerHTML = `<p class="ok">✓ ${esc(name)} (${Math.round(blob.size / 1024)} KB)</p><div class="row"><button class="btn pri" data-a="sharePdf">↗ ${t('sharePdf')}</button><button class="btn" data-a="savePdf">⬇ ${t('savePdf')}</button></div>`;
    } catch (e) { console.error(e); out.innerHTML = `<p class="bad">Error: ${esc(e.message || e)}</p>`; }
  }
  const blobToB64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  async function shareFile(blob, name, mime) {
    if (isNative && Filesystem && Share) {
      const w = await Filesystem.writeFile({ path: name, directory: 'CACHE', data: await blobToB64(blob) });
      await Share.share({ title: name, files: [w.uri], dialogTitle: name }); return;
    }
    const f = new File([blob], name, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return; }
    saveFile(blob, name);
  }
  const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()); };
  // every exported picture/file: the user picks — keep it on the device, or share it (WhatsApp, Drive…)
  function saveOrShare(blob, name, mime) {
    const url = URL.createObjectURL(blob), img = mime.startsWith('image/');
    sheet(name, `${img ? `<img class="snapprev" src="${url}">` : ''}<p class="muted small">${Math.round(blob.size / 1024)} KB</p>
      <div class="row"><button class="btn pri" id="ssSave">💾 ${t('saveDevice')}</button><button class="btn pri" id="ssShare">↗ ${t('shareIt')}</button></div>`, (b, close) => {
      $('#ssSave', b).onclick = () => { close(); saveFile(blob, name); };
      $('#ssShare', b).onclick = () => { close(); shareFile(blob, name, mime).catch(err => toast(String(err.message || err))); };
    }, { onClose: () => setTimeout(() => URL.revokeObjectURL(url), 2000) });
  }
  // the plan as a sharp picture (current view: plan or ceiling), white background
  function planImage() {
    const rooms = P.rooms; const w = 2000, h = 1500, c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    const v = D.fitView(rooms, w, h, 120); D.drawGrid(ctx, v, w, h, D.PAL.light, S.grid || 10);
    D.drawRooms(ctx, v, rooms, { pal: D.PAL.light, unit: S.unit, fontScale: 2.2, colColor: S.colColor, colMode: S.colMode, colSize: S.colSize, lights: lightsOn || ceilView, ceilingView: ceilView, opCodes: true, imgCache });
    ctx.fillStyle = '#0f766e'; ctx.font = 'bold 34px system-ui'; ctx.fillText((P.name || '') + ' — MHM Plan', 30, 50);
    return new Promise(res => c.toBlob(res, 'image/png'));
  }
  // ---- full backup: every project + library + settings in one file ----
  function makeBackup(ids) {
    const set = Object.assign({}, S); delete set.apiKey; delete set.sync;
    let projects = index.map(x => LS.get('p.' + x.id, null)).filter(Boolean);
    if (P && !projects.some(x => x.id === P.id)) projects.unshift(P); else { const i = projects.findIndex(x => x.id === P.id); if (i >= 0) projects[i] = P; }
    if (ids) projects = projects.filter(x => ids.includes(x.id));
    return { app: 'MHM Plan', kind: 'backup', version: 1, created: new Date().toISOString(), settings: set, projects };
  }
  const backupBlob = ids => new Blob([JSON.stringify(makeBackup(ids))], { type: 'application/json' });
  const backupName = ids => 'MHM-Plan-' + (ids && ids.length === 1 ? (index.find(x => x.id === ids[0]) || {}).name || 'project' : ids ? ids.length + '-projects' : 'backup') + '-' + stamp() + '.json';
  async function autoBackup(force) {
    if (!(isNative && Filesystem)) return false;
    try { await Filesystem.writeFile({ path: 'MHM Plan/Backups/MHM-Plan-auto-backup.json', directory: 'DOCUMENTS', data: await blobToB64(backupBlob()), recursive: true }); S.lastAutoBackup = Date.now(); LS.set('settings', S); if (force) toast('✓ ' + t('backupSaved') + ': Documents/MHM Plan/Backups'); return true; }
    catch (e) { if (force) toast(t('backupFail') + ': ' + (e.message || e)); return false; }
  }
  function restoreBackup(data, mode) {
    if (!data || data.kind !== 'backup' || !Array.isArray(data.projects)) throw new Error(t('notBackup'));
    if (mode === 'replace') { index.forEach(x => LS.del('p.' + x.id)); index.length = 0; }
    for (const raw of data.projects) { const p = migrate(raw); const i = index.findIndex(x => x.id === p.id); LS.set('p.' + p.id, p); if (i >= 0) index[i] = { id: p.id, name: p.name, updated: p.updated }; else index.push({ id: p.id, name: p.name, updated: p.updated }); }
    LS.set('index', index);
    if (data.settings) { const key = S.apiKey; const lib = S.library; Object.assign(S, data.settings, { apiKey: key });
      if (mode !== 'replace') for (const k of Object.keys(lib || {})) { const ids = new Set((S.library[k] || []).map(x => x.id)); S.library[k] = (S.library[k] || []).concat((lib[k] || []).filter(x => !ids.has(x.id))); }
      LS.set('settings', S); }
    loadProject(data.projects[0] && data.projects[0].id); renderAll();
  }
  function backupSheet() {
    const last = S.lastAutoBackup ? new Date(S.lastAutoBackup).toLocaleString(I18n.lang === 'ar' ? 'ar-JO' : 'en-GB') : '—';
    sheet('🛟 ' + t('backupT'), `<p class="muted small">${t('backupIntro')}</p>
      <div class="box"><h4>💾 ${t('backupMake')}</h4>
        <div class="seg"><button data-bks="all" class="on">📦 ${t('bkAll')} (${index.length})</button><button data-bks="pick">☑ ${t('bkPick')}</button></div>
        <div id="bkPickL" class="bkpick" hidden>${index.map(x => `<label class="sw"><input type="checkbox" data-bkp="${x.id}" ${P && x.id === P.id ? 'checked' : ''}><span>${esc(x.name)} <small class="muted">${x.updated ? new Date(x.updated).toLocaleDateString() : ''}</small></span></label>`).join('')}</div>
        <div class="dest-grid">
          <button class="dest" id="bkSave"><span>📱</span><b>${t('bkDocs')}</b><small>Documents/MHM Plan/Backups</small></button>
          ${isNative ? `<button class="dest" id="bkDl"><span>⬇</span><b>${t('bkDownload')}</b><small>Download/MHM Plan</small></button>` : ''}
          <button class="dest" id="bkShare"><span>☁</span><b>${t('bkCloud')}</b><small>Google Drive · pCloud · OneDrive · ${t('bkSd')}</small></button>
          ${window.V32 && V32.spLabel() ? `<button class="dest" id="bkMy"><span>📁</span><b>${t('spMyFolder')}</b><small>${esc(V32.spLabel())}</small></button>` : ''}
          ${window.mhmDesktop ? `<button class="dest" id="bkFolder"><span>🗂</span><b>${t('bkFolder')}</b><small>${t('bkFolderHint')}</small></button>` : ''}
        </div>
        <p class="muted small">${t('backupShareHint')}</p></div>
      ${isNative ? `<div class="box"><label class="sw"><input type="checkbox" id="bkAuto" ${S.autoBackup !== false ? 'checked' : ''}><span><b>${t('autoBackup')}</b></span></label><p class="muted small">${t('autoBackupHint')} · ${t('lastBackup')}: ${last}</p></div>` : ''}
      <div class="box"><h4>♻ ${t('backupRestore')}</h4><label class="btn">📂 ${t('chooseBackup')}<input type="file" accept=".json,application/json" id="bkFile" hidden></label>
        <div id="bkRes"></div></div>`, (b, close) => {
      let scope = 'all';
      const ids = () => { if (scope === 'all') return null; const l = $$('[data-bkp]', b).filter(x => x.checked).map(x => x.dataset.bkp); if (!l.length) { toast(t('bkPickNone')); throw new Error('none'); } return l; };
      $$('[data-bks]', b).forEach(x => x.onclick = () => { scope = x.dataset.bks; $$('[data-bks]', b).forEach(y => y.classList.toggle('on', y === x)); $('#bkPickL', b).hidden = scope !== 'pick'; });
      const writeTo = async (dir, folder) => { let I; try { I = ids(); } catch (e) { return; } const name = backupName(I); try { await Filesystem.writeFile({ path: folder + '/' + name, directory: dir, data: await blobToB64(backupBlob(I)), recursive: true }); toast('✓ ' + t('backupSaved') + ': ' + folder + '/' + name, 4500); } catch (e) { toast(t('backupFail') + ' → ' + t('bkCloud')); shareFile(backupBlob(I), name, 'application/json').catch(() => {}); } };
      $('#bkSave', b).onclick = async () => { if (isNative && Filesystem) return writeTo('DOCUMENTS', 'MHM Plan/Backups'); let I; try { I = ids(); } catch (e) { return; } saveFile(backupBlob(I), backupName(I)); };
      const dl = $('#bkDl', b); if (dl) dl.onclick = () => writeTo('EXTERNAL_STORAGE', 'Download/MHM Plan');
      $('#bkShare', b).onclick = () => { let I; try { I = ids(); } catch (e) { return; } shareFile(backupBlob(I), backupName(I), 'application/json').catch(err => toast(String(err.message || err))); };
      const my = $('#bkMy', b); if (my) my.onclick = async () => { let I; try { I = ids(); } catch (e) { return; } try { const w = await V32.writeToSavePath(backupName(I), JSON.stringify(makeBackup(I))); toast('✓ ' + t('backupSaved') + ': ' + w, 4500); } catch (e) { toast(t('backupFail') + ': ' + (e.message || e)); } };
      const fo = $('#bkFolder', b); if (fo) fo.onclick = async () => { let I; try { I = ids(); } catch (e) { return; } const dir = await window.mhmDesktop.chooseFolder(); if (!dir) return; const r = await window.mhmDesktop.writeFile(dir, backupName(I), JSON.stringify(makeBackup(I))); toast(r && r.ok ? '✓ ' + t('backupSaved') + ': ' + r.path : t('backupFail'), 4500); };
      const au = $('#bkAuto', b); if (au) au.onchange = () => { S.autoBackup = au.checked; LS.set('settings', S); if (au.checked) autoBackup(true); };
      $('#bkFile', b).onchange = async e => {
        const f = e.target.files[0]; if (!f) return; let data;
        try { data = JSON.parse(await f.text()); if (data.kind !== 'backup') throw new Error(t('notBackup')); } catch (err) { $('#bkRes', b).innerHTML = `<p class="bad">${esc(err.message || err)}</p>`; return; }
        $('#bkRes', b).innerHTML = `<p class="ok">✓ ${esc(f.name)} · ${data.projects.length} ${t('projects')} · ${esc((data.created || '').slice(0, 16).replace('T', ' '))}</p>
          <div class="row"><button class="btn pri" id="bkMerge">➕ ${t('restoreMerge')}</button><button class="btn danger" id="bkRepl">⚠ ${t('restoreReplace')}</button></div>`;
        $('#bkMerge', b).onclick = () => { try { restoreBackup(data, 'merge'); close(); toast('✓ ' + t('restored')); } catch (err) { toast(String(err.message || err)); } };
        $('#bkRepl', b).onclick = () => { if (!confirm(t('restoreReplaceQ'))) return; try { restoreBackup(data, 'replace'); close(); toast('✓ ' + t('restored')); } catch (err) { toast(String(err.message || err)); } };
      };
    }, { wide: true });
  }
  async function saveFile(blob, name) {
    if (isNative && Filesystem) {
      try { await Filesystem.writeFile({ path: 'MHM Plan/' + name, directory: 'DOCUMENTS', data: await blobToB64(blob), recursive: true }); toast(t('saved') + ': Documents/MHM Plan/' + name); return; }
      catch (e) { return shareFile(blob, name, blob.type); }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(t('saved'));
  }

  // ---------------- settings & projects ----------------
  function settingsSheet() {
    const sw = ['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#64748b'];
    const typesHtml = () => (S.types || []).map(x => `<span class="chip on">${esc(x.name)} <b data-deltype="${esc(x.id)}">✕</b></span>`).join('') || `<span class="muted">—</span>`;
    sheet(t('settings'), `
      <h4>${t('appearance')}</h4>
      <div class="g2"><label class="fld"><span>${t('lang')}</span><select id="sLang"><option value="ar" ${S.lang === 'ar' ? 'selected' : ''}>العربية</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>English</option></select></label>
      <label class="fld"><span>${t('theme')}</span><select id="sTheme">${['system', 'light', 'dark'].map(m => `<option value="${m}" ${S.theme === m ? 'selected' : ''}>${t(m)}</option>`).join('')}</select></label></div>
      <h4>${t('columns')}</h4>
      <div class="row" id="sSw">${sw.map(c => `<button class="swatch ${S.colColor === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}<input type="color" id="sColC" value="${esc(S.colColor)}"></div>
      <div class="g2"><label class="fld"><span>${t('colMode')}</span><select id="sColM"><option value="uniform" ${S.colMode === 'uniform' ? 'selected' : ''}>${t('uniform')}</option><option value="distinct" ${S.colMode === 'distinct' ? 'selected' : ''}>${t('distinct')}</option></select></label>
      ${lenField(t('columnSize'), S.colSize, 'id="sCol"')}</div>
      <h4>${t('units')}</h4>
      <label class="fld"><span>${t('inputMode')}</span><select id="sIn">${['auto', 'cm', 'm'].map(m => `<option value="${m}" ${S.inputMode === m ? 'selected' : ''}>${t('im_' + m)}</option>`).join('')}</select></label>
      <div class="g2"><label class="fld"><span>${t('dispUnit')}</span><select id="sUnit"><option value="cm" ${S.unit === 'cm' ? 'selected' : ''}>${t('cm')}</option><option value="m" ${S.unit === 'm' ? 'selected' : ''}>${t('m')}</option></select></label>
      ${numField(t('grid'), S.grid, 'id="sGrid"')}${lenField(t('defHeight'), S.defH, 'id="sH"')}${lenField(t('defWallT'), S.defT, 'id="sT"')}
      <label class="fld"><span>${t('currency')}</span><input id="sCur" value="${esc(S.currency)}"></label></div>
      <h4>${t('openDefaults')}</h4>
      <div class="g2">${lenField(t('winW'), S.winW, 'id="sWW"')}${lenField(t('winH'), S.winH, 'id="sWH"')}${lenField(t('winSill'), S.winSill, 'id="sWS"')}${lenField(t('doorW'), S.doorW, 'id="sDW"')}${lenField(t('doorH'), S.doorH, 'id="sDH"')}</div>
      <h4>${t('aiSection')}</h4>
      <label class="fld"><span>${t('apiKey')}</span><input id="sKey" type="password" autocomplete="off" value="${esc(S.apiKey || '')}" placeholder="sk-ant-…"></label>
      <div class="row"><button class="btn" id="sLib">📚 ${t('library')}</button><button class="btn pri" id="sBak">🛟 ${t('backupT')}</button><button class="btn pri" data-a="syncSheet">☁ ${t('syncT')}</button><button class="btn pri" data-a="savePath">📁 ${t('spT')}</button><button class="btn" data-a="bizSheet">🏢 ${t('bizT')}</button><button class="btn" data-a="aiSheet">🤖 ${t('aiT')}</button><button class="btn" data-a="aiPackHouse">🧠 ${t('aiPackT')}</button></div>
      <h4>${t('roomTypes')}</h4>
      <div class="chips" id="sTypes">${typesHtml()}</div>
      <div class="row"><input id="sTypeIn" class="grow" placeholder="${t('typeName')}"><button class="btn" id="sTypeAdd">＋ ${t('addType')}</button></div>
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="sOk">${t('save')}</button></div>
      <p class="muted center">MHM Plan v3.7.0</p>`, (b, close) => {
      let col = S.colColor; const types = clone(S.types || []);
      const setCol = c => { col = c; $('#sColC', b).value = c; $$('.swatch', b).forEach(x => x.classList.toggle('on', x.dataset.c === c)); };
      $$('.swatch', b).forEach(x => x.onclick = () => setCol(x.dataset.c));
      $('#sColC', b).oninput = e => setCol(e.target.value);
      const drawTypes = () => { $('#sTypes', b).innerHTML = types.map(x => `<span class="chip on">${esc(x.name)} <b data-deltype="${esc(x.id)}">✕</b></span>`).join('') || '<span class="muted">—</span>'; };
      $('#sTypes', b).onclick = e => { const d = e.target.closest('[data-deltype]'); if (d) { const i = types.findIndex(x => x.id === d.dataset.deltype); types.splice(i, 1); drawTypes(); } };
      $('#sTypeAdd', b).onclick = () => { const v = $('#sTypeIn', b).value.trim(); if (!v) return; types.push({ id: 'c_' + uid(), name: v }); $('#sTypeIn', b).value = ''; drawTypes(); };
      $('#sLib', b).onclick = () => { close(); librarySheet('tiles'); };
      $('#sBak', b).onclick = () => { close(); backupSheet(); };
      $('#sOk', b).onclick = () => {
        const L = id => G.parseLen($(id, b).value, $('#sIn', b).value);
        S.lang = $('#sLang', b).value; S.theme = $('#sTheme', b).value; S.inputMode = $('#sIn', b).value; S.unit = $('#sUnit', b).value;
        S.grid = Math.max(1, +$('#sGrid', b).value || 5); S.colColor = col; S.colMode = $('#sColM', b).value;
        const set = (k, id, min) => { const v = L(id); if (v >= (min || 0.1)) S[k] = v; };
        set('colSize', '#sCol', 1); set('defH', '#sH', 1); set('winW', '#sWW'); set('winH', '#sWH'); set('winSill', '#sWS', 0); set('doorW', '#sDW'); set('doorH', '#sDH');
        const tt = L('#sT'); if (tt >= 0) S.defT = tt;
        S.currency = $('#sCur', b).value.trim() || 'JOD'; S.types = types; S.apiKey = $('#sKey', b).value.trim();
        LS.set('settings', S); I18n.set(S.lang); close(); v3Refit = false; renderAll(); requestAnimationFrame(drawPlan);
      };
    });
  }
  function projectsSheet() {
    const list = () => index.slice().sort((a, b) => b.updated - a.updated).map(p => `<div class="proj ${p.id === P.id ? 'cur' : ''}"><button class="pname" data-p="open" data-id="${p.id}"><b>${esc(p.name)}</b><small>${p.status ? `<span class="stag st-${p.status}">${t('st_' + p.status)}</span> ` : ''}${p.client ? esc(p.client) + ' · ' : ''}${new Date(p.updated).toLocaleString()}</small></button>
      <button class="tb" data-p="rename" data-id="${p.id}">✎</button><button class="tb" data-p="dup" data-id="${p.id}">⧉</button><button class="tb danger" data-p="del" data-id="${p.id}">🗑</button></div>`).join('');
    sheet(t('projects'), `<div class="row"><button class="btn pri" data-p="new">＋ ${t('newProject')}</button><button class="btn" data-p="export">⬇ ${t('exportJson')}</button>
      <label class="btn">⬆ ${t('importJson')}<input type="file" accept=".json,.mhmplan,application/json" id="impF" hidden></label><button class="btn pri" id="bakB">🛟 ${t('backupT')}</button><button class="btn" data-a="syncSheet">☁ ${t('syncT')}</button><button class="btn" data-a="savePath">📁 ${t('spT')}</button><button class="btn" data-a="versions">📜 ${t('versionsT')}</button></div><div id="plist">${list()}</div>`, (b, close) => {
      b.addEventListener('click', e => {
        const el = e.target.closest('[data-p]'); if (!el) return; const id = el.dataset.id, a = el.dataset.p;
        if (a === 'new') { ask(t('newProject'), t('project'), t('untitled'), name => { const np = newProject(name); LS.set('p.' + np.id, np); index.unshift({ id: np.id, name: np.name, updated: np.updated }); LS.set('index', index); loadProject(np.id); close(); go('plan'); }); }
        if (a === 'open') { loadProject(id); close(); go('plan'); }
        if (a === 'rename') { const it = index.find(x => x.id === id); ask(t('rename'), t('project'), it.name, name => { if (id === P.id) { P.name = name; saveProject(); } else { const p = LS.get('p.' + id); p.name = name; LS.set('p.' + id, p); it.name = name; LS.set('index', index); } $('#plist', b).innerHTML = list(); applyChrome(); }); }
        if (a === 'dup') { if (id === P.id) { LS.set('p.' + P.id, P); } const p = LS.get('p.' + id); if (!p) return; p.id = uid(); p.name += ' (' + t('copy') + ')'; p.updated = Date.now(); LS.set('p.' + p.id, p); index.unshift({ id: p.id, name: p.name, updated: p.updated }); LS.set('index', index); $('#plist', b).innerHTML = list(); }
        if (a === 'del') { if (!confirm(t('confirmDelete'))) return; LS.del('p.' + id); index = index.filter(x => x.id !== id); LS.set('index', index); if (id === P.id) { loadProject(index[0] ? index[0].id : null); } $('#plist', b).innerHTML = list(); renderAll(); }
        if (a === 'export') { const blob = new Blob([JSON.stringify(P, null, 1)], { type: 'application/json' }); saveFile(blob, (P.name || 'project').replace(/[\\/:*?"<>|]+/g, '_') + '.mhmplan.json'); }
      });
      $('#bakB', b).onclick = () => { close(); backupSheet(); };
      $('#impF', b).onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const raw = JSON.parse(await f.text()); if (raw && raw.kind === 'backup') { restoreBackup(raw, 'merge'); close(); toast('✓ ' + t('restored')); return; } const asNew = () => { const p = migrate(raw); p.id = uid(); p.updated = Date.now(); LS.set('p.' + p.id, p); index.unshift({ id: p.id, name: p.name, updated: p.updated }); LS.set('index', index); loadProject(p.id); toast(t('imported')); close(); go('plan'); if (window.V32) setTimeout(() => window.V32.importSummary(P.rooms), 400); }; if (window.V32 && raw && raw.rooms) { close(); window.V32.importSheet(raw, asNew); } else asNew(); }
        catch (err) { toast(t('invalid')); }
      };
    });
  }

  // ---------------- global events ----------------
  document.addEventListener('click', e => {
    const tb = e.target.closest('[data-tab]'); if (tb) { go(tb.dataset.tab); return; }
    const dd = e.target.closest('[data-dir]'); if (dd) { addSegment(+dd.dataset.dir); return; }
    const a = e.target.closest('[data-a]');
    if (a) {
      const act = a.dataset.a, r = sel && room(sel);
      switch (act) {
        case 'newRoom': roomForm(null, null); break;
        case 'scan': scanStart(); break;
        case 'startDraw': mode = 'draw'; drawKind = 'room'; drawPts = []; preview = null; sel = null; renderPlanUI(); break;
        case 'gypDraw': startGypDraw(); break;
        case 'gypDrawX': mode = 'draw'; drawKind = 'gyp'; drawPts = []; preview = null; ceilView = true; renderPlanUI(); drawPlan(); toast(t('gypDrawHint')); break;
        case 'gypLib': librarySheet('gypsum'); break;
        case 'fixFurn': { const r = room(roomView); if (!r) break; let n = 0;
          commit(() => { for (const f of r.furniture) { const out = !D.furnCorners(f).every(p => G.pointInPoly(p, G.offsetPoly(r.corners, 2))), ov = solidFurn(f) && r.furniture.some(o => o.id !== f.id && solidFurn(o) && quadsOverlap(D.furnCorners(f), D.furnCorners(o)));
            if (out || ov) { const p = freeSpot(r, f.w, f.d, f); Object.assign(f, { x: p.x, y: p.y, rot: p.rot || 0, wall: p.wall != null ? p.wall : null, gap: p.gap, along: p.along }); n++; } } });
          toast('🧲 ' + n); break; }
        case 'gypStart': { const rr = room(sel) || P.rooms[0]; const u = parse($('#gsU').value), v = parse($('#gsV').value); if (!(u >= 0 && v >= 0)) { toast(t('invalid')); break; } const f = window.Lights.frame(rr), p = f.toW(f.u0 + u, f.v0 + v); if (!G.pointInPoly(p, rr.corners)) { toast(t('invalid')); break; } drawPts = [{ x: G.r2(p.x), y: G.r2(p.y) }]; renderPlanUI(); drawPlan(); break; }
        case 'gypDrawRoom': { const id = roomView; sel = id; startGypDraw(); break; }
        case 'gypPhotoRoom': { const rr = room(roomView); gypsumFromPhoto(g => { ensureRoom(rr); const c0 = G.centroid(rr.corners), W0 = 160; tabloSheet(rr, null, { id: uid(), shape: 'custom', lib: g.id, pts: clone(g.pts), hp: clone(g.hp || []), w: W0, d: G.r2(W0 / (g.ar || 1.5)), x: G.r2(c0.x), y: G.r2(c0.y), rot: 0, drop: 25, thick: 10, color: '', led: { on: true, color: 'warm' }, spots: { n: 0 } }); }); break; }
        case 'magClear': { const r = room(roomView); if (r && confirm(t('delete') + '?')) commit(() => { r.magLines = []; }); break; }
        case 'magDrawRoom': { const id = roomView; $$('.sheet-wrap').forEach(w => w.remove()); go('plan'); sel = id; mode = 'draw'; drawKind = 'mag'; drawPts = []; preview = null; ceilView = true; renderPlanUI(); drawPlan(); toast(t('ledDrawHint')); break; }
        case 'ledDrawRoom': { const id = roomView; $$('.sheet-wrap').forEach(w => w.remove()); go('plan'); sel = id; mode = 'draw'; drawKind = 'led'; drawPts = []; preview = null; ceilView = true; renderPlanUI(); drawPlan(); toast(t('ledDrawHint')); break; }
        case 'ledDraw': mode = 'draw'; drawKind = 'led'; drawPts = []; preview = null; ceilView = true; renderPlanUI(); toast(t('ledDrawHint')); break;
        case 'cancelDraw': drawKind = 'room'; mode = 'select'; drawPts = []; preview = null; renderPlanUI(); break;
        case 'ceilView': ceilView = !ceilView; renderPlanUI(); break;
        case 'opClose': selOp = null; renderPlanUI(); break;
        case 'opSet': opSetValue(a.dataset.k); break;
        case 'opFull': { const rr = room(selOp.roomId), op = rr.openings.find(o => o.id === selOp.id); openingForm(rr, op.wall, op.kind, op); break; }
        case 'opDel': { const rr = room(selOp.roomId); if (confirm(t('delete') + '?')) { commit(() => { rr.openings = rr.openings.filter(o => o.id !== selOp.id); }); selOp = null; renderPlanUI(); } break; }
        case 'opNudge': { const rr = room(selOp.roomId), op = rr.openings.find(o => o.id === selOp.id), L = G.walls(rr)[op.wall].length; const nr = Math.max(0, Math.min(L - op.width, op.right + +a.dataset.d)); commit(() => { op.right = G.r2(nr); op.left = G.r2(L - nr - op.width); op.auto = {}; }); break; }
        case 'lightsL': lightsOn = !lightsOn; renderPlanUI(); break;
        case 'relabel': { const rr = room(roomView); ask(t('relabelSeq'), t('startLetter'), rr.labels[0], v => { if (!v) return; commit(() => { rr.labels = seqLabels(v, rr.labels.length); }); }); break; }
        case 'openLib': librarySheet(a.dataset.lib); break;
        case 'addFurn': furnPicker(room(roomView)); break;
        case 'addFurnPlan': if (r) furnPicker(r); break;
        case 'addSockPlan': if (r) socketSheet(r, null, 0, null); break;
        case 'dupFurn': { const rr = room(roomView); commit(() => { const f = rr.furniture.find(x => x.id === a.dataset.f); const n = Object.assign(clone(f), { id: uid(), x: f.x + 20, y: f.y - 20 }); rr.furniture.push(n); }); break; }
        case 'addSock': socketSheet(room(roomView), null, 0, null); break;
        case 'editSock': { const rr = room(roomView); socketSheet(rr, rr.sockets.find(x => x.id === a.dataset.s)); break; }
        case 'delSock': { const rr = room(roomView); commit(() => { rr.sockets = rr.sockets.filter(x => x.id !== a.dataset.s); renumberSockets(rr); }); break; }
        case 'floorPhoto': { const rr = room(roomView); pickPhoto('gallery').then(c => commit(() => { rr.floor.photo = thumb(c, 384); rr.floor.color = avgColor(c); })).catch(e => { if (!/cancel/i.test(String(e && e.message))) toast(t('photoErr')); }); break; }
        case 'floorPhotoDel': { const rr = room(roomView); commit(() => { rr.floor.photo = ''; }); break; }
        case 'floorAll': { const rr = room(roomView); commit(() => P.rooms.forEach(x => { x.floor = clone(rr.floor); })); toast('✓'); break; }
        case 'floorToQty': { const rr = room(roomView); P.calc.tiles.tileL = rr.floor.L; P.calc.tiles.tileW = rr.floor.W; P.calc.tiles.mode = 'piece'; saveProject(); toast('✓ ' + rr.floor.L + '×' + rr.floor.W); break; }
        case 'cladPhoto': { const rr = room(roomView); pickPhoto('gallery').then(c => { const it = { id: uid(), name: t('cladding') + ' ' + ((S.library.cladding || []).length + 1), L: rr.cladding.panelW, W: rr.cladding.panelL, price: rr.cladding.price || 0, color: avgColor(c), photo: thumb(c, 384) }; S.library.cladding.push(it); LS.set('settings', S); commit(() => { rr.cladding.libId = it.id; }); }).catch(e => { if (!/cancel/i.test(String(e && e.message))) toast(t('photoErr')); }); break; }
        case 'drawProfile': drawProfileSheet(room(roomView)); break;
        case 'addTablo': tabloSheet(room(roomView), null); break;
        case 'addTabloPlan': if (r) { ensureRoom(r); tabloSheet(r, null); } break;
        case 'editTablo': { const rr = room(roomView); tabloSheet(rr, rr.ceilItems.find(x => x.id === a.dataset.t)); break; }
        case 'dupTablo': { const rr = room(roomView); commit(() => { const it = rr.ceilItems.find(x => x.id === a.dataset.t); rr.ceilItems.push(Object.assign(clone(it), { id: uid(), x: it.x + 30, y: it.y - 30 })); }); break; }
        case 'delTablo': { const rr = room(roomView); commit(() => { rr.ceilItems = rr.ceilItems.filter(x => x.id !== a.dataset.t); }); break; }
        case 'myColorsEdit': sheet('🎨 ' + t('myColorsT'), `<div id="mcL"></div>`, (b) => { const draw = () => { $('#mcL', b).innerHTML = (S.myColors || []).map((x, i) => `<div class="op"><span class="swatch-mini" style="background:${x.c}"></span><b>${esc(x.n || '')}</b><code>${x.c}</code><span class="grow"></span><button class="tb" data-mcr="${i}">✎</button><button class="tb" data-mcd="${i}">🗑</button></div>`).join('') || '<p class="muted">—</p>';
            $$('[data-mcd]', b).forEach(y => y.onclick = () => { S.myColors.splice(+y.dataset.mcd, 1); LS.set('settings', S); draw(); renderAll(); });
            $$('[data-mcr]', b).forEach(y => y.onclick = () => { const x = S.myColors[+y.dataset.mcr], n = prompt(t('colorNameAsk'), x.n || ''); if (n != null) { x.n = n.trim(); LS.set('settings', S); draw(); } }); }; draw(); }); break;
        case 'builtDraw': { const rr = room(roomView), f = rr && rr.furniture.find(x => x.id === a.dataset.f); if (!f) break; const md = a.dataset.m, { B } = builtCost(f, f.opt, rr);
          sheet((md === 'metal' ? '🔩 ' + t('metalPlanT') : '▦ ' + t('gypPlanT')) + ' — ' + esc(f.name), `<canvas id="bdC" style="width:100%;background:#fff;border-radius:10px"></canvas><div class="row end"><button class="btn pri" id="bdExp">📤 ${t('exportT')}</button></div>`, (b) => {
            const c = $('#bdC', b), W0 = c.clientWidth || 360; c.width = W0 * 2; c.height = Math.round(W0 * 2 * 0.75); Pro.drawBuiltFrame(c.getContext('2d'), c.width, c.height, f, B, t, 1.7, md);
            $('#bdExp', b).onclick = () => window.V32.exportDialog({ name: P.name + ' - ' + f.name + ' - ' + t(md === 'metal' ? 'metalPlanT' : 'gypPlanT'), formats: ['png', 'pdf'], build: async fk => { const big = document.createElement('canvas'); big.width = 2000; big.height = 1500; Pro.drawBuiltFrame(big.getContext('2d'), 2000, 1500, f, B, t, 2.4, md); if (fk === 'png') return new Promise(r2 => big.toBlob(r2, 'image/png')); const doc = new Report.Doc(S.lang === 'ar', f.name, 'MHM Plan'); doc.heading(t(md === 'metal' ? 'metalPlanT' : 'gypPlanT') + ' — ' + f.name, 1); doc.image(big, 1100, 825); doc.finish(t); return Report.output(doc, 'pdf', f.name, S.lang === 'ar'); } });
          }, { wide: true }); break; }
        case 'builtShop': { const rr = room(roomView), f = rr && rr.furniture.find(x => x.id === a.dataset.f); if (!f) break;
          window.V32.exportDialog({ name: P.name + ' - ' + f.name + ' - ' + t('builtShopT'), formats: ['pdf', 'png', 'html'], build: async fk => { const doc = builtShopDoc(rr, f); return Report.output(doc, fk, f.name, S.lang === 'ar'); } }); break; }
        case 'builtSheets': { const rr = room(roomView), f = rr && rr.furniture.find(x => x.id === a.dataset.f); if (!f) break; const g = P.calc.gypsum, bi = g.builtIn || {};
          const B = Pro.builtTakeoff(f, { L: g.boardL || 240, W: g.boardW || 120, roomH: rr.height, studBar: bi.studBar || 300, trackBar: bi.trackBar || 300 });
          const draw = (c, w, h, fs) => Pro.drawBuiltSheets(c.getContext('2d'), w, h, B, t, fs);
          sheet('🗺 ' + t('builtSheetsT') + ' — ' + esc(f.name), `<p class="muted small">${B.boards} × ${B.cfg.L}×${B.cfg.W} · ${t('wastePct')} ${G.fmtNum(B.waste, 0)}%</p><canvas id="bsC" style="width:100%;background:#fff;border-radius:10px"></canvas>
            <div class="legend"><span><i style="background:#bfdbfe"></i>${t('bpFaceSide')}</span><span><i style="background:#fde68a"></i>${t('bpFront')}</span><span><i style="background:#bbf7d0"></i>${t('bpTopFace')}</span><span><i style="background:#fbcfe8"></i>${t('bpShelfFace')}</span></div>
            <div class="row end"><button class="btn pri" id="bsExp">📤 ${t('exportT')}</button></div>`, (b) => {
            const c = $('#bsC', b), W0 = c.clientWidth || 360, rows = Math.ceil(B.sheets.length / Math.min(3, B.sheets.length || 1)); c.width = W0 * 2; c.height = Math.round(W0 * 2 * 0.5 * rows / Math.max(1, Math.min(3, B.sheets.length) / 2)); draw(c, c.width, c.height, 2);
            $('#bsExp', b).onclick = () => window.V32.exportDialog({ name: P.name + ' - ' + f.name + ' - ' + t('builtSheetsT'), formats: ['png', 'pdf'], build: async fk => { const big = document.createElement('canvas'); big.width = 2000; big.height = Math.max(900, rows * 700); draw(big, big.width, big.height, 2.2); if (fk === 'png') return new Promise(r2 => big.toBlob(r2, 'image/png')); const doc = new Report.Doc(S.lang === 'ar', f.name, 'MHM Plan'); doc.heading('🗺 ' + t('builtSheetsT') + ' — ' + f.name, 1); doc.image(big, 1100, Math.round(1100 * big.height / big.width)); doc.finish(t); return Report.output(doc, 'pdf', f.name, S.lang === 'ar'); } });
          }, { wide: true }); break; }
        case 'hideFurn': { const rr = room(roomView); commit(() => { const f = rr.furniture.find(f => f.id === a.dataset.f); f.hidden = !f.hidden; }); break; }
        case 'v3corner': if (window.View3D) { window.View3D.gotoCorner(+a.dataset.d); } break;
        case 'editFurn': { const rr = room(roomView); furnSheet(rr, rr.furniture.find(f => f.id === a.dataset.f)); break; }
        case 'rotFurn': { const rr = room(roomView); commit(() => { const f = rr.furniture.find(f => f.id === a.dataset.f); f.rot = ((f.rot || 0) + 90) % 360; }); break; }
        case 'delFurn': { const rr = room(roomView); commit(() => { rr.furniture = rr.furniture.filter(f => f.id !== a.dataset.f); }); break; }
        case 'tapAdd': tapAdd = !tapAdd; renderPlanUI(); break;
        case 'undoPt': drawPts.pop(); renderPlanUI(); break;
        case 'addSeg': addSegment(); break;
        case 'finishDraw': finishDraw(); break;
        case 'undo': undo(); break;
        case 'redo': redo(); break;
        case 'fit': fit(); drawPlan(); break;
        case 'snap': snapOn = !snapOn; renderPlanUI(); break;
        case 'dims': dimsOn = !dimsOn; renderPlanUI(); break;
        case 'roomDetails': roomView = sel; go('rooms'); break;
        case 'room3d': P.v3.roomId = sel; go('3d'); break;
        case 'delRoom': if (r && confirm(t('confirmDelRoom'))) commit(() => { P.rooms = P.rooms.filter(x => x.id !== r.id); sel = null; }); break;
        case 'roomsBack': roomView = null; renderRooms(); break;
        case 'room3dFrom': P.v3.roomId = roomView; go('3d'); break;
        case 'delRoomFrom': if (confirm(t('confirmDelRoom'))) commit(() => { P.rooms = P.rooms.filter(x => x.id !== roomView); roomView = null; }); break;
        case 'wallLen': { const rr = room(roomView), i = +a.dataset.w, w = G.walls(rr)[i]; ask(t('wall') + ' ' + w.code, t('editLen'), w.length, v => commit(() => { rr.corners = G.setWallLength(rr.corners, i, v); }), true); break; }
        case 'elev': elevationSheet(room(roomView), +a.dataset.w); break;
        case 'addOp': openingForm(room(roomView), +a.dataset.w, a.dataset.kind, null); break;
        case 'editOp': { const rr = room(roomView); const op = rr.openings.find(o => o.id === a.dataset.op); openingForm(rr, op.wall, op.kind, op); break; }
        case 'delOp': { const rr = room(roomView); if (confirm(t('delete') + '?')) commit(() => { rr.openings = rr.openings.filter(o => o.id !== a.dataset.op); }); break; }
        case 'v3snap': if (window.View3D && window.View3D.renderer) fetch(window.View3D.snapshotView()).then(r2 => r2.blob()).then(bl => saveOrShare(bl, (P.name || '3d') + '-3D-' + stamp() + '.jpg', 'image/jpeg')); break;
        case 'planSnap': planImage().then(bl => saveOrShare(bl, (P.name || 'plan') + (ceilView ? '-ceiling-' : '-plan-') + stamp() + '.png', 'image/png')); break;
        case 'saveCalcDef': { const c = clone(P.calc); Object.keys(c).forEach(k => { if (c[k] && c[k].sel) c[k].sel = {}; }); S.calcDefaults = c; LS.set('settings', S); toast(t('defaultsSaved')); break; }
        case 'resetCalc': if (confirm(t('resetDefaults') + '?')) { P.calc = Q.defaults(); S.calcDefaults = null; LS.set('settings', S); saveProject(); renderQty(); } break;
        case 'makePdf': makePdf(); break;
        case 'pdfAll': case 'pdfNone': case 'pdfTech': { const on = a.dataset.a !== 'pdfNone'; const tech = ['vOut', 'vIn', 'vCeil', 'tPaint', 'tLight', 'tGyp', 'tFurn', 'tSock', 'elev', 'openTable', 'roomPlans'];
          ['summary', 'house', 'house3d', 'roomPlans', 'room3d', 'elev', 'allElev', 'openTable', 'qty', 'cost', 'vOut', 'vTop', 'vIn', 'vCeil', 'tPaint', 'tLight', 'tGyp', 'tFurn', 'tSock'].forEach(k => { P.pdf[k] = a.dataset.a === 'pdfTech' ? tech.includes(k) : on; }); saveProject(); renderReport(); break; }
        case 'roomPdf': { const id = a.dataset.r || roomView || sel; if (!id) break; P.rooms.forEach(x => { P.pdf.rooms[x.id] = x.id === id; }); saveProject(); go('report'); toast(t('roomPdfHint')); break; }
        case 'carpBack': carpView = null; renderCarp(); break;
        case 'carpSketch': window.ProUI.sketchToDesign(d => { designs().unshift(d); saveDesigns(); carpView = d.id; go('carp'); toast('✓ ' + (d.name || t('ck_' + d.kind))); }); break;
        case 'carpDup': { const d = designs().find(x => x.id === carpView); const n = Object.assign(clone(d), { id: uid(), name: (d.name || t('ck_' + d.kind)) + ' (' + t('copy') + ')' }); designs().unshift(n); saveDesigns(); carpView = n.id; renderCarp(); break; }
        case 'carpDel': if (confirm(t('delete') + '?')) { S.library.designs = designs().filter(x => x.id !== carpView); saveDesigns(); carpView = null; renderCarp(); } break;
        case 'addSec': { const d = designs().find(x => x.id === carpView); d.sections.push({ w: 0, shelves: 2, drawers: 0, hang: false, door: d.doorType === 'none' ? 'none' : 'hinged', doors: 1, drawerH: 18 }); saveDesigns(); renderCarp(); break; }
        case 'carpPdf': carpPdf(designs().find(x => x.id === carpView)); break;
        case 'carpToRoom': carpToRoom(designs().find(x => x.id === carpView)); break;
        case 'sharePdf': if (lastPdf) shareFile(lastPdf.blob, lastPdf.name, lastPdf.mime || 'application/pdf').catch(err => toast(String(err.message || err))); break;
        case 'savePdf': if (lastPdf) saveFile(lastPdf.blob, lastPdf.name); break;
        default: if (!(window.ProUI && window.ProUI.action(act, a, e)) && window.V32) window.V32.action(act, a, e);
      }
      return;
    }
    const card = e.target.closest('[data-room]'); if (card) { roomView = card.dataset.room; renderRooms(); window.scrollTo(0, 0); return; }
    const nd = e.target.closest('[data-newd]'); if (nd) { const d = Object.assign(window.Carp.defaults(nd.dataset.newd), { id: uid() }); designs().unshift(d); saveDesigns(); carpView = d.id; renderCarp(); window.scrollTo(0, 0); return; }
    const od = e.target.closest('[data-opend]'); if (od) { carpView = od.dataset.opend; renderCarp(); return; }
    const cpv = e.target.closest('[data-cprev]'); if (cpv) { carpPrev = cpv.dataset.cprev; renderCarp(); return; }
    const vp = e.target.closest('[data-vpick]'); if (vp) { const d = designs().find(x => x.id === carpView); if (vp.dataset.vpick === 'doorVeneer') d._doorSet = true; veneerSheet(d, vp.dataset.vpick); return; }
    const ds = e.target.closest('[data-delsec]'); if (ds) { const d = designs().find(x => x.id === carpView); if (d.sections.length > 1) d.sections.splice(+ds.dataset.delsec, 1); saveDesigns(); renderCarp(); return; }
    const rv = roomView && room(roomView);
    if (rv) {
      const fp = e.target.closest('[data-fpat]'); if (fp) { commit(() => { rv.floor.pattern = fp.dataset.fpat; rv.floor.photo = ''; rv.floorTile = ''; }); return; }
      const cw = e.target.closest('[data-clw]'); if (cw) { commit(() => { if (cw.dataset.clw === 'all') { const allOn = rv.cladding.walls.every(Boolean); rv.cladding.walls = rv.cladding.walls.map(() => !allOn); } else rv.cladding.walls[+cw.dataset.clw] = !rv.cladding.walls[+cw.dataset.clw]; }); return; }
      const cp = e.target.closest('[data-clpat]'); if (cp) { commit(() => { rv.cladding.pattern = cp.dataset.clpat; rv.cladding.libId = ''; }); return; }
      const cb = e.target.closest('[data-cllib]'); if (cb) { commit(() => { rv.cladding.libId = cb.dataset.cllib; const it = S.library.cladding.find(x => x.id === cb.dataset.cllib); if (it && it.price) rv.cladding.price = it.price; }); return; }
      const cd = e.target.closest('[data-cdes]'); if (cd) { commit(() => { rv.ceiling.design = cd.dataset.cdes; if (cd.dataset.cdes !== 'none' && rv.lights.strip.on) rv.lights.strip.offset = rv.ceiling.width; }); return; }
      const lc = e.target.closest('[data-lc]'); if (lc) { const [w, v, fld] = lc.dataset.lc.split('|'); commit(() => { rv.lights[w][fld || 'color'] = v; }); return; }
      const mgc = e.target.closest('[data-magc]'); if (mgc) { commit(() => { rv.lights.magnetic.color = mgc.dataset.magc; }); return; }
      const skc = e.target.closest('[data-skipc]'); if (skc) { commit(() => { const a2 = rv.lights.spots.skipCorners = rv.lights.spots.skipCorners || []; const k = skc.dataset.skipc, i = a2.indexOf(k); if (i >= 0) a2.splice(i, 1); else a2.push(k); }); return; }
      const ptp = e.target.closest('[data-ptype]'); if (ptp) { commit(() => { rv.lights.profile.type = ptp.dataset.ptype; rv.lights.profile.on = true; }); return; }
      const pf = e.target.closest('[data-prof]'); if (pf) { commit(() => { rv.lights.strip.profile = pf.dataset.prof; }); if (pf.dataset.prof === 'custom' && !(rv.lights.strip.custom || []).length) drawProfileSheet(rv); return; }
    }
    const myc = e.target.closest('[data-myc]'); if (myc && roomView) { const [pth, c] = myc.dataset.myc.split('|'); const rr = room(roomView); commit(() => { setPathDeep(rr, pth, c); if (pth === 'cladding.color' && rr.cladding.libId) rr.cladding.libId = ''; if (pth === 'floor.color' && !rr.floor.photo && rr.floor.pattern !== 'plain' && confirm(t('plainAsk'))) rr.floor.pattern = 'plain'; }); return; }
    const mya = e.target.closest('[data-mycadd]'); if (mya && roomView) { const rr = room(roomView), pth = mya.dataset.mycadd, cur = pth.split('.').reduce((o, k) => o && o[k], rr) || '#ffffff';
      const picker = document.createElement('input'); picker.type = 'color'; picker.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#ffffff';
      picker.onchange = () => { const n = prompt(t('colorNameAsk'), '') ; S.myColors = (S.myColors || []).filter(x => x.c !== picker.value).concat([{ c: picker.value, n: (n || '').trim() }]); LS.set('settings', S); commit(() => setPathDeep(rr, pth, picker.value)); };
      picker.click(); return; }
    const pt = e.target.closest('[data-paint]'); if (pt && roomView) { const rr = room(roomView); commit(() => { rr.wallColor = pt.dataset.paint; }); return; }
    const rsg = e.target.closest('[data-rseg] button'); if (rsg && roomView) { const rr = room(roomView); commit(() => setPath(rr, rsg.parentElement.dataset.rseg, rsg.dataset.v)); return; }
    const v3m = e.target.closest('[data-v3m]'); if (v3m) { v3Mode = v3m.dataset.v3m; render3D(); return; }
    const v3 = e.target.closest('[data-v3]'); if (v3) { P.v3[v3.dataset.v3] = !P.v3[v3.dataset.v3]; saveProject(); render3D(); return; }
    const rs = e.target.closest('button[data-rsel]'); if (rs) { toggleSel(rs.dataset.rsel); return; }
    const rsa = e.target.closest('[data-rs]'); if (rsa) { P.rooms.forEach(r => { Q.sel(P.calc, rsa.dataset.rs, r).on = rsa.dataset.v === '1'; }); renderQty(); return; }
    const seg = e.target.closest('[data-qseg] button'); if (seg) { setPath(P.calc, seg.parentElement.dataset.qseg, seg.dataset.v); renderQty(); return; }
    const pc = e.target.closest('[data-pdfc]'); if (pc) { const k = pc.dataset.pdfc; P.pdf[k] = k === 'furnImg' ? P.pdf[k] === false : !P.pdf[k]; saveProject(); renderReport(); return; }
    const qv = e.target.closest('[data-qview]'); if (qv) { P.calc.view = qv.dataset.qview; saveProject(); renderQtyResults(); return; }
    const fm = e.target.closest('[data-fmt]'); if (fm) { S.outFmt = fm.dataset.fmt; LS.set('settings', S); $$('[data-fmt]').forEach(x => x.classList.toggle('on', x.dataset.fmt === S.outFmt)); return; }
    const pff = e.target.closest('[data-pdff]'); if (pff) { P.pdf.hideFurn = P.pdf.hideFurn || {}; const id = pff.dataset.pdff; if (P.pdf.hideFurn[id]) delete P.pdf.hideFurn[id]; else P.pdf.hideFurn[id] = true; saveProject(); renderReport(); return; }
    const pr = e.target.closest('[data-pdfr]'); if (pr) { P.pdf.rooms[pr.dataset.pdfr] = P.pdf.rooms[pr.dataset.pdfr] === false; saveProject(); renderReport(); return; }
  });
  function toggleSel(spec) {
    const [mat, id, k] = spec.split('|'); const r = room(id); const s = Q.sel(P.calc, mat, r);
    if (k === 'on') s.on = !s.on; else if (k === 'ceiling') s.ceiling = !s.ceiling; else { const i = +k.slice(1); s.walls[i] = !s.walls[i]; }
    renderQty();
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.rf && roomView) {
      const r = room(roomView), k = el.dataset.rf;
      let v = el.value; if (k === 'height' || k === 'wallT') { v = parse(v); if (!(v >= (k === 'wallT' ? 0 : 1))) { toast(t('invalid')); renderRooms(); return; } }
      if (k === 'height' && r.ceiling.hung && r.ceiling.hung.on) { commit(() => setHung(r, true, r.ceiling.hung.gap, v)); return; }
      commit(() => { r[k] = v; if (k === 'height') r.openings.forEach(o => { if (o.auto && o.auto.top) o.top = G.r2(v - o.height - o.bottom); else if (o.auto && o.auto.bottom) o.bottom = G.r2(v - o.height - o.top); }); });
      return;
    }
    if ((el.dataset.dk || el.dataset.sk) && tab === 'carp' && carpView) {
      const d = designs().find(x => x.id === carpView); if (!d) return;
      let v = el.type === 'checkbox' ? el.checked : el.dataset.len != null ? parse(el.value) : el.type === 'number' ? parseFloat(el.value) : el.value;
      if (el.dataset.len != null || el.type === 'number') { if (!(v >= 0)) { toast(t('invalid')); renderCarp(); return; } }
      if (el.dataset.dk) { const k = el.dataset.dk; if (['W', 'H', 'D', 'board'].includes(k) && !(v > 0)) { toast(t('invalid')); renderCarp(); return; } d[k] = (['doors', 'shelves', 'drawers', 'deskDrawers', 'bedDrawers', 'slideDoors'].includes(k)) ? Math.round(v) : v; }
      else { const [i, k] = el.dataset.sk.split('|'); d.sections[+i][k] = ['doors', 'shelves', 'drawers'].includes(k) ? Math.max(0, Math.min(k === 'doors' ? 4 : 20, Math.round(v))) : v; }
      saveDesigns(); if (el.dataset.dk === 'name' || el.dataset.dk === 'notes') return; renderCarp(); return;
    }
    if (el.dataset.hung && roomView) {
      const r = room(roomView), k = el.dataset.hung, H = r.ceiling.hung || { on: false, gap: 20 };
      if (k === 'few') { commit(() => { r.pro = r.pro || {}; r.pro.fewJoints = el.checked; }); return; }
      if (k === 'on') { commit(() => setHung(r, el.checked, H.gap || 20)); return; }
      const v = parse(el.value); if (!(v > 0)) { toast(t('invalid')); renderRooms(); return; }
      if (k === 'gap') { if (v >= (r.slabH || r.height) - 150) { toast(t('hungTooLow')); renderRooms(); return; } commit(() => setHung(r, true, v)); }
      if (k === 'slab') commit(() => setHung(r, true, H.gap, v));
      return;
    }
    if (el.dataset.pw != null && roomView) { const r = room(roomView), k = +el.dataset.pw, v = Math.max(0, Math.round(+el.value || 0)); commit(() => { r.lights.spots.perWall = r.lights.spots.perWall || {}; r.lights.spots.perWall[k] = v; }); return; }
    if (el.dataset.rp && roomView) {
      const rr = room(roomView), ty = el.dataset.type; let v = el.value;
      if (ty === 'bool') v = el.checked; else if (ty === 'num') { v = parseFloat(v); if (!isFinite(v) || v < 0) { toast(t('invalid')); renderRooms(); return; } }
      else if (ty === 'len') { v = parse(v); if (!(v >= 0)) { toast(t('invalid')); renderRooms(); return; } }
      else if (ty === 'hex') { v = v.trim(); if (!/^#?[0-9a-f]{6}$/i.test(v)) { toast(t('invalid')); renderRooms(); return; } if (v[0] !== '#') v = '#' + v; }
      if (el.dataset.rp === 'floorTile') { const tl = S.library.tiles.find(x => x.id === v); commit(() => { rr.floorTile = v; rr.floorColor = tl ? tl.color : ''; }); return; }
      commit(() => setPath(rr, el.dataset.rp, v)); return;
    }
    if (el.dataset.lbl != null && roomView) { const rr = room(roomView), v = el.value.trim().slice(0, 6); if (!v) { renderRooms(); return; } commit(() => { rr.labels[+el.dataset.lbl] = v; }); return; }
    if (el.dataset.q) {
      const path = el.dataset.q; let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.dataset.ql != null) { v = parse(el.value); if (!(v > 0) && !path.endsWith('.from')) { toast(t('invalid')); return; } if (!(v >= 0)) return; }
      else if (el.tagName === 'SELECT') v = el.dataset.num != null ? +el.value : el.value;
      else { v = parseFloat(String(el.value).replace(',', '.')); if (!isFinite(v)) v = 0; }
      setPath(P.calc, path, v);
      if (path === 'tiles.pattern') P.calc.tiles.waste = v === 'diagonal' ? Math.max(P.calc.tiles.waste, 12) : Math.min(P.calc.tiles.waste, 7);
      if (el.type === 'checkbox' || el.tagName === 'SELECT') renderQty(); else renderQtyResults();
      return;
    }
    if (el.dataset.rsel) { toggleSel(el.dataset.rsel); return; }
    if (el.dataset.pdf) { P.pdf[el.dataset.pdf] = el.checked; saveProject(); return; }
    if (el.id === 'v3Room') { P.v3.roomId = el.value; v3Refit = true; saveProject(); render3D(); }
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'segLen' && e.key === 'Enter') { e.preventDefault(); addSegment(); return; }
    if (e.target.matches('input,select,textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    if (e.key === 'Escape' && mode === 'draw') { mode = 'select'; drawPts = []; renderPlanUI(); }
  });

  // ---------------- boot ----------------
  // internals for the pro module (quotes, site tools, variants, photos…)
  window.AppCtx = { get tab() { return tab; }, get P() { return P; }, get S() { return S; }, get roomView() { return roomView; }, get sel() { return sel; }, get index() { return index; }, get ceilView() { return ceilView; },
    t, $, $$, esc, uid, clone, sheet, toast, commit, room, ensureRoom, renderAll, saveProject, LS, lenField, numField, parse, showVal, fmtL, go, typeLabel, saveOrShare, shareFile, saveFile, pickPhoto, thumb, avgColor, stamp, migrate, loadProject, orderedOpenings, codesFor, Q, D, G, isNative,
    undo: () => undo(), redo: () => redo(), canUndo: () => undoStack.length > 0, canRedo: () => redoStack.length > 0, newRoomFromCorners: corners => roomForm(null, { corners }), get dirty() { return dirty; }, setClean: () => { dirty = false; updSaveBtn(); }, wallPlace, freeSpot, hitsOther, quadsOverlap, solidFurn, FURN_PRESETS, FURN_OPT_DEF, STAIR_PRESET, resultsTable: (res, c) => resultsTable(res, c), money: v => money(v), makeBackup, restoreBackup, manualSave, furnSheet: (r, f) => furnSheet(r, f), get selFurn() { return selFurn; } };
  window.App = { customVeneers: () => (S.library.veneers || []), orderedOpenings, codesFor, typeLabel, clampFurnId: (fid, x, y) => { for (const r of P.rooms) { const f = (r.furniture || []).find(q => q.id === fid); if (f) return clampFurn(r, f, x, y); } return { x, y }; }, _dbg: () => ({ drawHits, hits, view, drawPts }) };
  function boot() {
    try { const AppP = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App; if (AppP && AppP.addListener) AppP.addListener('backButton', onBack); } catch (e) { /* no back button */ }
    document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); manualSave(); } });
    const sb = document.getElementById('saveBtn'); if (sb) sb.onclick = () => manualSave();
    setTimeout(() => { if (isNative && S.autoBackup !== false && Date.now() - (S.lastAutoBackup || 0) > 86400000) autoBackup(false); }, 4000);
    const cur = LS.get('current', null);
    loadProject(index.find(x => x.id === cur) ? cur : (index[0] && index[0].id));
    const c = cv();
    c.addEventListener('pointerdown', onDown); c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerup', onUp); c.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); gesture = null; });
    c.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', () => { resizePlan(); drawPlan(); });
    if (darkMQ && darkMQ.addEventListener) darkMQ.addEventListener('change', () => { if (S.theme === 'system') { renderAll(); drawPlan(); } });
    $('#projBtn').onclick = projectsSheet; $('#setBtn').onclick = settingsSheet;
    $('#langBtn').onclick = () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; LS.set('settings', S); I18n.set(S.lang); renderAll(); };
    renderAll(); resizePlan(); drawPlan();
    // Android back button closes sheets first
    document.addEventListener('backbutton', () => { const s = $$('.sheet-wrap').pop(); if (s) s.remove(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

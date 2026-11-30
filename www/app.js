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
  const Filesystem = plugin('Filesystem'), Share = plugin('Share');

  // ---------------- settings & storage ----------------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('mhmplan.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('mhmplan.' + k, JSON.stringify(v)); } catch (e) { toast('Storage error'); } },
    del(k) { try { localStorage.removeItem('mhmplan.' + k); } catch (e) { /* ignore */ } },
  };
  const S = Object.assign({ lang: 'ar', theme: 'dark', inputMode: 'auto', unit: 'cm', grid: 5, defH: 300, defT: 15, currency: 'JOD', columnSize: 30 }, LS.get('settings', {}));
  I18n.set(S.lang);

  function newProject(name) {
    return {
      id: uid(), name: name || t('untitled'), created: Date.now(), updated: Date.now(), nextLabel: 0, rooms: [], calc: Q.defaults(),
      v3: { roomId: '', walls: true, windows: true, doors: true, columns: false, ceiling: false, labels: true },
      pdf: { summary: true, house: true, roomPlans: true, room3d: true, house3d: true, elev: true, allElev: false, openTable: true, qty: true, cost: true,
        windows: true, doors: true, columns: false, labels: true, rooms: {} },
    };
  }
  function migrate(p) {
    const d = newProject(p.name);
    p.calc = deepMerge(d.calc, p.calc || {}); p.v3 = Object.assign(d.v3, p.v3 || {}); p.pdf = Object.assign(d.pdf, p.pdf || {});
    p.rooms = p.rooms || []; p.rooms.forEach(r => { r.openings = r.openings || []; });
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
  }
  let saveTimer = 0;
  function saveProject() {
    P.updated = Date.now();
    const it = index.find(x => x.id === P.id); if (it) { it.name = P.name; it.updated = P.updated; } else index.unshift({ id: P.id, name: P.name, updated: P.updated });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { LS.set('p.' + P.id, P); LS.set('index', index); }, 150);
  }

  // ---------------- history ----------------
  let undoStack = [], redoStack = [];
  const snap = () => JSON.stringify({ rooms: P.rooms, nextLabel: P.nextLabel });
  function commit(fn) { undoStack.push(snap()); if (undoStack.length > 100) undoStack.shift(); redoStack = []; fn(); saveProject(); renderAll(); }
  function undo() { if (!undoStack.length) return; redoStack.push(snap()); Object.assign(P, JSON.parse(undoStack.pop())); fixSel(); saveProject(); renderAll(); }
  function redo() { if (!redoStack.length) return; undoStack.push(snap()); Object.assign(P, JSON.parse(redoStack.pop())); fixSel(); saveProject(); renderAll(); }
  function fixSel() { if (sel && !room(sel)) sel = null; }
  const room = id => P.rooms.find(r => r.id === id);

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
    document.body.className = 'theme-' + S.theme;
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
  }
  function go(tb) { tab = tb; if (tb === '3d') v3Refit = true; renderAll(); if (tb === 'plan') requestAnimationFrame(() => { resizePlan(); drawPlan(); }); }

  let toastT = 0;
  function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600); }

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
  let mode = 'select', drawPts = [], preview = null, snapOn = true, dimsOn = true;
  let hits = [];
  const pal = () => D.PAL[S.theme] || D.PAL.dark;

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
    hits = [];
    D.drawRooms(ctx, view, P.rooms, { pal: pal(), selectedId: sel, dims: dimsOn, unit: S.unit, hit: hits, handles: mode === 'select' });
    // drawing in progress
    if (mode === 'draw' && drawPts.length) {
      const p = pal();
      ctx.strokeStyle = p.wallSel; ctx.lineWidth = 3; ctx.beginPath();
      drawPts.forEach((q, i) => { const s = D.toS(view, q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      if (preview) { const s = D.toS(view, preview); ctx.lineTo(s.x, s.y); }
      ctx.stroke();
      drawPts.forEach((q, i) => { const s = D.toS(view, q); ctx.beginPath(); ctx.arc(s.x, s.y, i === 0 ? 9 : 6, 0, 7); ctx.fillStyle = i === 0 ? p.label : p.wallSel; ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(G.letter(P.nextLabel + i), s.x, s.y); });
      for (let i = 1; i < drawPts.length; i++) segLabel(ctx, drawPts[i - 1], drawPts[i]);
      if (preview) segLabel(ctx, drawPts[drawPts.length - 1], preview, true);
    } else if (mode === 'draw' && preview) {
      const s = D.toS(view, preview); ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, 7); ctx.fillStyle = pal().wallSel; ctx.fill();
    }
  }
  function segLabel(ctx, a, b, live) {
    const L = G.dist(a, b); if (L < 1) return;
    const s = D.toS(view, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
    D.pill(ctx, fmtL(L) + (live ? '  ∠' + ang + '°' : ''), s.x, s.y - 14, '#111827', pal().dim, 'bold 12px system-ui');
  }

  function renderPlanUI() {
    $('#planTools').innerHTML = mode === 'draw' ? `
      <button class="tb" data-a="cancelDraw">✕ ${t('cancel')}</button>
      <button class="tb" data-a="undoPt">↶</button>
      <span class="grow"></span>
      <input class="len mini" id="segLen" inputmode="decimal" placeholder="${t('nextLen')}">
      <button class="tb pri" data-a="addSeg">${t('add')}</button>
      <button class="tb pri" data-a="finishDraw">✓ ${t('finish')}</button>` : `
      <button class="tb pri" data-a="newRoom">＋ ${t('addRoom')}</button>
      <button class="tb" data-a="startDraw">✎ ${t('draw')}</button>
      <button class="tb" data-a="undo" ${undoStack.length ? '' : 'disabled'}>↶</button>
      <button class="tb" data-a="redo" ${redoStack.length ? '' : 'disabled'}>↷</button>
      <button class="tb" data-a="fit">⤢</button>
      <button class="tb ${snapOn ? 'on' : ''}" data-a="snap">🧲</button>
      <button class="tb ${dimsOn ? 'on' : ''}" data-a="dims">📏</button>`;
    $('#planHint').textContent = mode === 'draw' ? t('drawHint') : t('selectHint');
    const r = sel && room(sel);
    $('#selPanel').innerHTML = r && mode === 'select' ? `<div class="selbar"><b>${esc(r.name)}</b><span>${G.fmtNum(G.area(r.corners) / 10000)} m² · ${t('height')}: ${fmtL(r.height)}</span>
      <span class="grow"></span><button class="tb" data-a="roomDetails">☰ ${t('details')}</button><button class="tb" data-a="room3d">🧊 3D</button><button class="tb danger" data-a="delRoom">🗑</button></div>` : '';
    requestAnimationFrame(drawPlan);
  }

  // pointer handling
  const ptrs = new Map(); let gesture = null;
  function local(e) { const r = cv().getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function snapPoint(w, from) {
    // snap to existing corners first (px radius)
    const R = 14 / view.scale;
    if (mode === 'draw' && drawPts.length >= 3 && G.dist(w, drawPts[0]) < R * 1.4) return { p: { x: drawPts[0].x, y: drawPts[0].y }, close: true };
    for (const r of P.rooms) for (const c of r.corners) if (G.dist(w, c) < R) return { p: { x: c.x, y: c.y } };
    if (!snapOn) return { p: { x: G.r2(w.x), y: G.r2(w.y) } };
    if (from) return { p: G.snapFrom(from, w, S.grid, true) };
    return { p: G.snapGrid(w, S.grid) };
  }
  function onDown(e) {
    cv().setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, local(e));
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: Object.assign({}, view) }; preview = mode === 'draw' ? preview : null; return; }
    if (ptrs.size > 2) return;
    const s = local(e), w = D.toW(view, s);
    if (mode === 'draw') { gesture = { type: 'place', s }; preview = snapPoint(w, drawPts[drawPts.length - 1]).p; drawPlan(); return; }
    // select mode
    const r = sel && room(sel);
    if (r) {
      const k = r.corners.findIndex(c => { const cs = D.toS(view, c); return Math.hypot(cs.x - s.x, cs.y - s.y) < 18; });
      if (k >= 0) { gesture = { type: 'corner', k, s, before: snap(), moved: false }; return; }
    }
    const h = hits.find(b => s.x >= b.box.x - 4 && s.x <= b.box.x + b.box.w + 4 && s.y >= b.box.y - 4 && s.y <= b.box.y + b.box.h + 4);
    if (h) { gesture = { type: 'dimTap', h, s }; return; }
    const hitRoom = [...P.rooms].reverse().find(rr => G.pointInPoly(w, rr.corners));
    if (hitRoom) { sel = hitRoom.id; gesture = { type: 'room', s, w0: w, orig: clone(hitRoom.corners), before: snap(), moved: false }; renderPlanUI(); return; }
    gesture = { type: 'pan', s, v: Object.assign({}, view), moved: false };
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId)) { if (mode === 'draw' && e.pointerType === 'mouse') { preview = snapPoint(D.toW(view, local(e)), drawPts[drawPts.length - 1]).p; drawPlan(); } return; }
    ptrs.set(e.pointerId, local(e));
    if (!gesture) return;
    if (gesture.type === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = d / (gesture.d || 1), v0 = gesture.v;
      const sc = Math.max(0.02, Math.min(20, v0.scale * k));
      const wm = D.toW(v0, gesture.m);
      view = { scale: sc, ox: m.x - wm.x * sc, oy: m.y + wm.y * sc }; drawPlan(); return;
    }
    const s = local(e), w = D.toW(view, s);
    const moved = Math.hypot(s.x - gesture.s.x, s.y - gesture.s.y) > 6;
    if (gesture.type === 'place') { preview = snapPoint(w, drawPts[drawPts.length - 1]).p; drawPlan(); }
    else if (gesture.type === 'pan') { if (moved) gesture.moved = true; view = { scale: view.scale, ox: gesture.v.ox + s.x - gesture.s.x, oy: gesture.v.oy + s.y - gesture.s.y }; drawPlan(); }
    else if (gesture.type === 'room' && (moved || gesture.moved)) {
      gesture.moved = true; const r = room(sel); let dx = w.x - gesture.w0.x, dy = w.y - gesture.w0.y;
      if (snapOn) { dx = Math.round(dx / S.grid) * S.grid; dy = Math.round(dy / S.grid) * S.grid; }
      r.corners = gesture.orig.map(p => ({ x: G.r2(p.x + dx), y: G.r2(p.y + dy) })); drawPlan();
    } else if (gesture.type === 'corner' && (moved || gesture.moved)) {
      gesture.moved = true; const r = room(sel); const n = r.corners.length;
      let p = snapPoint(w).p;
      // align with neighbours (keeps right angles easy)
      for (const nb of [r.corners[(gesture.k + n - 1) % n], r.corners[(gesture.k + 1) % n]]) {
        if (Math.abs(p.x - nb.x) * view.scale < 10) p.x = nb.x; if (Math.abs(p.y - nb.y) * view.scale < 10) p.y = nb.y;
      }
      r.corners[gesture.k] = p; drawPlan();
    }
  }
  function onUp(e) {
    ptrs.delete(e.pointerId);
    if (!gesture) return;
    const g = gesture;
    if (g.type === 'pinch') { if (ptrs.size === 0) gesture = null; return; }
    gesture = null;
    if (g.type === 'place' && preview) {
      const sp = snapPoint(D.toW(view, local(e)), drawPts[drawPts.length - 1]);
      if (sp.close) { finishDraw(); return; }
      const last = drawPts[drawPts.length - 1];
      if (!last || G.dist(last, sp.p) >= 1) drawPts.push(sp.p);
      preview = null; renderPlanUI();
    } else if (g.type === 'pan' && !g.moved) { if (sel) { sel = null; renderPlanUI(); } }
    else if (g.type === 'room') { if (g.moved) { pushBefore(g.before); saveProject(); } renderPlanUI(); }
    else if (g.type === 'corner') {
      if (g.moved) { const r = room(sel); if (G.signedArea(r.corners) < 0) { r.corners = JSON.parse(g.before).rooms.find(x => x.id === sel).corners; toast(t('invalid')); } else { pushBefore(g.before); saveProject(); } }
      renderPlanUI();
    } else if (g.type === 'dimTap') {
      const r = room(g.h.roomId), w = G.walls(r)[g.h.wall];
      sel = r.id;
      ask(t('wall') + ' ' + w.code, t('editLen'), w.length, v => commit(() => { r.corners = G.setWallLength(r.corners, g.h.wall, v); }), true);
      renderPlanUI();
    }
  }
  function pushBefore(before) { undoStack.push(before); redoStack = []; }
  function onWheel(e) {
    e.preventDefault(); const s = local(e), k = Math.exp(-e.deltaY * 0.0015), wm = D.toW(view, s);
    const sc = Math.max(0.02, Math.min(20, view.scale * k)); view = { scale: sc, ox: s.x - wm.x * sc, oy: s.y + wm.y * sc }; drawPlan();
  }

  function finishDraw() {
    if (drawPts.length < 3) { toast(t('tooFew')); return; }
    const pts = drawPts.slice(); mode = 'select'; drawPts = []; preview = null;
    roomForm(null, { corners: pts });
  }
  function addSegment() {
    const inp = $('#segLen'); const L = parse(inp.value);
    if (!(L > 0)) { toast(t('invalid')); return; }
    if (!drawPts.length) drawPts.push(freeOrigin());
    const last = drawPts[drawPts.length - 1];
    let ang = 0;
    if (preview && G.dist(last, preview) > 1) ang = Math.atan2(preview.y - last.y, preview.x - last.x);
    else if (drawPts.length >= 2) { const p = drawPts[drawPts.length - 2]; ang = Math.atan2(last.y - p.y, last.x - p.x) + Math.PI / 2; }
    drawPts.push({ x: G.r2(last.x + Math.cos(ang) * L), y: G.r2(last.y + Math.sin(ang) * L) });
    preview = null; inp.value = ''; renderPlanUI(); setTimeout(() => { const i = $('#segLen'); if (i) i.focus(); }, 30);
  }

  // place a new room to the right of existing ones
  function freeOrigin() { if (!P.rooms.length) return { x: 0, y: 0 }; const b = D.bounds(P.rooms, 0); return { x: Math.ceil((b.x1 + 150) / 10) * 10, y: Math.round(b.y0 / 10) * 10 }; }

  // Room form: create (shape templates) or from drawn corners
  function roomForm(existing, drawn) {
    const types = ['room', 'hall', 'bath', 'kitchen', 'corridor', 'other'];
    const r = existing || { name: t('t_room') + ' ' + (P.rooms.length + 1), type: 'room', height: S.defH, wallT: S.defT };
    let shape = 'rect';
    const seq = [{ len: 400 }, { len: 300 }, { len: 400 }, { len: 300 }];
    const body = () => `
      <label class="fld"><span>${t('roomName')}</span><input id="rfName" value="${esc(r.name)}"></label>
      <label class="fld"><span>${t('roomType')}</span><select id="rfType">${types.map(x => `<option value="${x}" ${x === r.type ? 'selected' : ''}>${t('t_' + x)}</option>`).join('')}</select></label>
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
        const name = $('#rfName', b).value.trim() || t('t_room'), type = $('#rfType', b).value;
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
          const nr = { id: uid(), name, type, height: H, wallT: T, corners, labels, openings: [] };
          P.rooms.push(nr); sel = nr.id; planFit = true;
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
        return `<button class="card" data-room="${x.id}"><b>${esc(x.name)}</b><span class="tag">${t('t_' + x.type)}</span>
          <span>${t('net')}: <b>${G.fmtNum(s.net)} m²</b></span><span class="muted">${x.labels.join(' ')} · ${t('openings')}: ${x.openings.length}</span></button>`;
      }).join('')}</div>` : `<p class="empty">${t('noRooms')}</p>`;
      return;
    }
    const s = Q.roomSummary(r), W = G.walls(r);
    el.innerHTML = `
      <div class="row"><button class="btn" data-a="roomsBack">‹ ${t('back')}</button><span class="grow"></span>
        <button class="btn" data-a="room3dFrom">🧊 3D</button><button class="btn danger" data-a="delRoomFrom">🗑</button></div>
      <div class="box">
        <label class="fld"><span>${t('roomName')}</span><input data-rf="name" value="${esc(r.name)}"></label>
        <label class="fld"><span>${t('roomType')}</span><select data-rf="type">${['room', 'hall', 'bath', 'kitchen', 'corridor', 'other'].map(x => `<option value="${x}" ${x === r.type ? 'selected' : ''}>${t('t_' + x)}</option>`).join('')}</select></label>
        <div class="g2">${lenField(t('height'), r.height, 'data-rf="height"')}${lenField(t('wallT'), r.wallT, 'data-rf="wallT"')}</div>
      </div>
      <div class="stats">
        <div><span>${t('net')}</span><b>${G.fmtNum(s.net)} m²</b></div>
        <div><span>${t('gross')}</span><b>${G.fmtNum(s.gross)} m²</b></div>
        <div><span>${t('perimeter')}</span><b>${G.fmtNum(s.perimeter)} m</b></div>
        <div><span>${t('wallsArea')}</span><b>${G.fmtNum(s.wallsNet)} m²</b></div>
        <div><span>${t('volume')}</span><b>${G.fmtNum(s.volume)} m³</b></div>
      </div>
      <h3>${t('walls')}</h3>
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
      }).join('')}`;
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
  function openingForm(r, wall, kind, op) {
    const editing = !!op;
    const W = () => G.walls(r)[cur.wall];
    const cur = editing ? clone(op) : { id: uid(), kind, wall, right: NaN, width: kind === 'door' ? 90 : 120, left: NaN, top: NaN, height: kind === 'door' ? 210 : 130, bottom: kind === 'door' ? 0 : NaN, auto: {} };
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
        $$('#ofKind button', b).forEach(btn => btn.onclick = () => { Object.assign(cur, read()); cur.auto = {}; cur.kind = btn.dataset.k; refresh(); });
        $('#ofWall', b).onchange = e => { Object.assign(cur, read()); cur.auto = {}; cur.wall = +e.target.value; refresh(); };
        $('#ofOk', b).onclick = () => {
          if (!solved || !solved.ok) return;
          const v = read(); const auto = {}; ['right', 'width', 'left', 'top', 'height', 'bottom'].forEach(k => { if (!isFinite(v[k])) auto[k] = true; });
          // overlap warning
          const s0 = solved.right, s1 = solved.right + solved.width;
          const clash = r.openings.some(o => o.id !== cur.id && o.wall === cur.wall && o.right < s1 - 0.5 && o.right + o.width > s0 + 0.5 && o.bottom < solved.bottom + solved.height && o.bottom + o.height > solved.bottom);
          close();
          commit(() => {
            const data = { id: cur.id, kind: cur.kind, wall: cur.wall, right: solved.right, width: solved.width, left: solved.left, top: solved.top, height: solved.height, bottom: solved.bottom, auto, n: editing ? (op.n || Date.now()) : Date.now() };
            const i = r.openings.findIndex(o => o.id === cur.id);
            if (i >= 0) r.openings[i] = data; else r.openings.push(data);
          });
          if (clash) toast('⚠ ' + t('openings') + ' overlap');
        };
      };
      const refresh = () => { b.innerHTML = html(); rebind(); requestAnimationFrame(check); };
      b.addEventListener('input', check);
      rebind(); requestAnimationFrame(check);
    }, { wide: true });
  }

  // ---------------- 3D tab ----------------
  let v3Mounted = false, v3Refit = true;
  function render3D() {
    const el = $('#page-3d');
    const v = P.v3;
    if (v.roomId && !room(v.roomId)) v.roomId = '';
    $('#v3Bar').innerHTML = `<select id="v3Room"><option value="">${t('house')}</option>${P.rooms.map(r => `<option value="${r.id}" ${r.id === v.roomId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      ${['windows', 'doors', 'columns', 'ceiling', 'labels'].map(k => `<button class="chip ${v[k] ? 'on' : ''}" data-v3="${k}">${t('show' + k[0].toUpperCase() + k.slice(1))}</button>`).join('')}
      <button class="chip" data-a="v3snap">📷</button>`;
    $('#v3Hint').textContent = t('tap3d');
    const go3 = () => {
      if (!window.View3D) return;
      if (!v3Mounted) { window.View3D.mount($('#v3Canvas')); v3Mounted = true; window.View3D.onPick = pick3d; }
      const rooms = v.roomId ? P.rooms.filter(r => r.id === v.roomId) : P.rooms;
      window.View3D.show(rooms, Object.assign({}, v, { columnSize: S.columnSize }), v3Refit); v3Refit = false;
    };
    if (window.View3D) requestAnimationFrame(go3); else window.addEventListener('view3d-ready', () => requestAnimationFrame(go3), { once: true });
    void el;
  }
  function pick3d(d) {
    const r = room(d.roomId); if (!r) return;
    const w = G.walls(r)[d.wall];
    sheet(r.name + ' — ' + t('wall') + ' ' + w.code, `<p>${fmtL(w.length)} × ${fmtL(r.height)}</p>
      <div class="row"><button class="btn pri" data-x="window">${t('addWindow')}</button><button class="btn pri" data-x="door">${t('addDoor')}</button><button class="btn" data-x="elev">▭ ${t('elevation')}</button></div>`, (b, close) => {
      $$('[data-x]', b).forEach(btn => btn.onclick = () => { close(); if (btn.dataset.x === 'elev') elevationSheet(r, d.wall); else openingForm(r, d.wall, btn.dataset.x, null); });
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
      ${roomSel('tiles', null)}`)}
    ${section('gypsum', t('gypsum'), `
      <div class="g2">${qLen(t('boardL'), 'gypsum.boardL')}${qLen(t('boardW'), 'gypsum.boardW')}
        <label class="fld"><span>${t('layers')}</span><select data-q="gypsum.layers" data-num><option value="1" ${c.gypsum.layers == 1 ? 'selected' : ''}>1</option><option value="2" ${c.gypsum.layers == 2 ? 'selected' : ''}>2</option></select></label>
        ${qNum(t('waste'), 'gypsum.waste')}${qPrice('gypsum.price', 'u_pc')}</div>
      ${qChk(t('deduct'), 'gypsum.deduct')}
      ${qSub('gypsum.profiles', t('profiles'), qNum(t('spacing'), 'gypsum.profiles.spacing') + qNum(t('ceilRate'), 'gypsum.profiles.ceilRate') + qLen(t('barL'), 'gypsum.profiles.barL') + qPrice('gypsum.profiles.price', 'u_bar'))}
      ${qSub('gypsum.screws', t('screws'), qNum(t('perM2pcs'), 'gypsum.screws.rate') + qNum(t('boxPcs'), 'gypsum.screws.box') + qPrice('gypsum.screws.price', 'u_box'))}
      ${qSub('gypsum.tape', t('tape'), qNum(t('mPerM2'), 'gypsum.tape.rate') + qNum(t('rollM'), 'gypsum.tape.roll') + qPrice('gypsum.tape.price', 'u_roll'))}
      ${qSub('gypsum.compound', t('compound'), qNum(t('kgPerM2'), 'gypsum.compound.rate') + qNum(t('bag'), 'gypsum.compound.bag') + qPrice('gypsum.compound.price', 'u_bag'))}
      ${qSub('gypsum.hangers', t('hangers'), qNum(t('perM2pcs'), 'gypsum.hangers.rate') + qPrice('gypsum.hangers.price', 'u_pc'))}
      ${roomSel('gypsum', ['ceiling', 'walls'])}`)}
    ${section('paint', t('paint'), `
      <div class="g2">${qNum(t('coats'), 'paint.coats')}${qNum(t('coverage'), 'paint.coverage')}${qNum(t('can'), 'paint.can')}${qPrice('paint.price', 'u_can')}</div>
      ${qChk(t('deduct'), 'paint.deduct')}
      ${qSub('paint.primer', t('primer'), qNum(t('coverage'), 'paint.primer.coverage') + qNum(t('can'), 'paint.primer.can') + qPrice('paint.primer.price', 'u_can'))}
      ${roomSel('paint', ['ceiling', 'walls'])}`)}
    ${section('ceramic', t('ceramic'), `
      <div class="g2">${qLen(t('tileL'), 'ceramic.tileL')}${qLen(t('tileW'), 'ceramic.tileW')}${qLen(t('fromH'), 'ceramic.from')}${qLen(t('toH'), 'ceramic.to')}${qNum(t('waste'), 'ceramic.waste')}
        ${qPrice('ceramic.price', c.ceramic.priceUnit === 'piece' ? 'perPiece' : 'perM2')}
        <label class="fld"><span>${t('price')}</span><select data-q="ceramic.priceUnit"><option value="m2" ${c.ceramic.priceUnit === 'm2' ? 'selected' : ''}>${t('perM2')}</option><option value="piece" ${c.ceramic.priceUnit === 'piece' ? 'selected' : ''}>${t('perPiece')}</option></select></label></div>
      ${qChk(t('deduct'), 'ceramic.deduct')}
      ${roomSel('ceramic', ['walls'])}`)}
    ${section('plaster', t('plaster'), `<div class="g2">${qNum(t('thick'), 'plaster.thick')}${qPrice('plaster.price', 'u_m2')}</div>${qChk(t('deduct'), 'plaster.deduct')}${roomSel('plaster', ['ceiling', 'walls'])}`)}
    ${section('blocks', t('blocks'), `<div class="g2">${qLen(t('blockL'), 'blocks.blockL')}${qLen(t('blockH'), 'blocks.blockH')}${qNum(t('joint'), 'blocks.joint')}${qNum(t('waste'), 'blocks.waste')}${qPrice('blocks.price', 'u_pc')}</div>${qChk(t('deduct'), 'blocks.deduct')}${roomSel('blocks', ['walls'])}`)}
    `;
    renderQtyResults();
  }
  function resultsTable(res, withCost) {
    const sections = ['tiles', 'gypsum', 'paint', 'ceramic', 'plaster', 'blocks'];
    return `<table class="res"><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('unit')}</th>${withCost ? `<th>${t('cost')}</th>` : ''}</tr></thead><tbody>
      ${sections.map(s => { const ls = res.lines.filter(l => l.section === s); if (!ls.length) return ''; return `<tr class="sec"><td colspan="${withCost ? 4 : 3}">${t(s)}</td></tr>` +
        ls.map(l => `<tr><td>${t(l.key)}${l.note ? ` <small class="muted">(${esc(l.note)})</small>` : ''}</td><td class="num">${G.fmtNum(l.qty, 2)}</td><td>${t('u_' + l.unit)}</td>${withCost ? `<td class="num">${l.cost ? money(l.cost) : ''}</td>` : ''}</tr>`).join(''); }).join('')}
      </tbody>${withCost && res.total ? `<tfoot><tr><td colspan="3">${t('total')}</td><td class="num">${money(res.total)}</td></tr></tfoot>` : ''}</table>`;
  }
  function renderQtyResults() {
    const res = Q.compute(P); saveProject();
    $('#qRes').innerHTML = `<div class="box res-box"><h3>${t('results')}</h3>${res.lines.length ? resultsTable(res, true) : `<p class="muted">${P.rooms.length ? '—' : t('noRooms')}</p>`}</div>`;
  }

  // ---------------- REPORT tab ----------------
  function renderReport() {
    const o = P.pdf, el = $('#page-report');
    const ck = (k, label) => `<label class="sw"><input type="checkbox" data-pdf="${k}" ${o[k] ? 'checked' : ''}><span>${label}</span></label>`;
    el.innerHTML = `<div class="box"><h3>${t('pdfOptions')}</h3>
      ${ck('summary', t('optSummary'))}${ck('house', t('optHouse'))}${ck('house3d', t('optHouse3d'))}${ck('roomPlans', t('optRoomPlans'))}${ck('room3d', t('optRoom3d'))}
      ${ck('elev', t('optElev'))}${ck('allElev', t('optAllElev'))}${ck('openTable', t('optOpenTable'))}${ck('qty', t('optQty'))}${ck('cost', t('optCost'))}
      <h4>${t('in3d')}</h4><div class="chips">${['windows', 'doors', 'columns', 'labels'].map(k => `<button class="chip ${o[k] ? 'on' : ''}" data-pdfc="${k}">${t('show' + k[0].toUpperCase() + k.slice(1))}</button>`).join('')}</div>
      <h4>${t('selectRooms')}</h4><div class="chips">${P.rooms.map(r => `<button class="chip ${o.rooms[r.id] !== false ? 'on' : ''}" data-pdfr="${r.id}">${esc(r.name)}</button>`).join('')}</div>
      <div class="row end"><button class="btn pri big" data-a="makePdf" ${P.rooms.length ? '' : 'disabled'}>📄 ${t('makePdf')}</button></div>
      <div id="pdfOut"></div></div>`;
  }
  let lastPdf = null;
  async function makePdf() {
    const out = $('#pdfOut'); out.innerHTML = `<p class="muted">${t('generating')}</p>`;
    try {
      await new Promise(r => setTimeout(r, 30));
      const blob = await window.Report.build(P, { S, t, pal: D.PAL.light, orderedOpenings, codesFor, resultsLines: Q.compute(P) });
      const name = (P.name || 'MHM-Plan').replace(/[\\/:*?"<>|]+/g, '_') + '.pdf';
      lastPdf = { blob, name };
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
    sheet(t('settings'), `
      <label class="fld"><span>${t('lang')}</span><select id="sLang"><option value="ar" ${S.lang === 'ar' ? 'selected' : ''}>العربية</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>English</option></select></label>
      <label class="fld"><span>${t('theme')}</span><select id="sTheme"><option value="dark" ${S.theme === 'dark' ? 'selected' : ''}>${t('dark')}</option><option value="light" ${S.theme === 'light' ? 'selected' : ''}>${t('light')}</option></select></label>
      <label class="fld"><span>${t('inputMode')}</span><select id="sIn">${['auto', 'cm', 'm'].map(m => `<option value="${m}" ${S.inputMode === m ? 'selected' : ''}>${t('im_' + m)}</option>`).join('')}</select></label>
      <label class="fld"><span>${t('dispUnit')}</span><select id="sUnit"><option value="cm" ${S.unit === 'cm' ? 'selected' : ''}>${t('cm')}</option><option value="m" ${S.unit === 'm' ? 'selected' : ''}>${t('m')}</option></select></label>
      <div class="g2">${numField(t('grid'), S.grid, 'id="sGrid"')}${numField(t('columnSize'), S.columnSize, 'id="sCol"')}${lenField(t('defHeight'), S.defH, 'id="sH"')}${lenField(t('defWallT'), S.defT, 'id="sT"')}</div>
      <label class="fld"><span>${t('currency')}</span><input id="sCur" value="${esc(S.currency)}"></label>
      <div class="row end"><button class="btn" data-close>${t('cancel')}</button><button class="btn pri" id="sOk">${t('save')}</button></div>
      <p class="muted center">MHM Plan v1.0.0</p>`, (b, close) => {
      $('#sOk', b).onclick = () => {
        S.lang = $('#sLang', b).value; S.theme = $('#sTheme', b).value; S.inputMode = $('#sIn', b).value; S.unit = $('#sUnit', b).value;
        S.grid = Math.max(1, +$('#sGrid', b).value || 5); S.columnSize = Math.max(5, +$('#sCol', b).value || 30);
        const h = G.parseLen($('#sH', b).value, S.inputMode), tt = G.parseLen($('#sT', b).value, S.inputMode);
        if (h > 0) S.defH = h; if (tt >= 0) S.defT = tt; S.currency = $('#sCur', b).value.trim() || 'JOD';
        LS.set('settings', S); I18n.set(S.lang); close(); renderAll(); requestAnimationFrame(drawPlan);
      };
    });
  }
  function projectsSheet() {
    const list = () => index.slice().sort((a, b) => b.updated - a.updated).map(p => `<div class="proj ${p.id === P.id ? 'cur' : ''}"><button class="pname" data-p="open" data-id="${p.id}"><b>${esc(p.name)}</b><small>${new Date(p.updated).toLocaleString()}</small></button>
      <button class="tb" data-p="rename" data-id="${p.id}">✎</button><button class="tb" data-p="dup" data-id="${p.id}">⧉</button><button class="tb danger" data-p="del" data-id="${p.id}">🗑</button></div>`).join('');
    sheet(t('projects'), `<div class="row"><button class="btn pri" data-p="new">＋ ${t('newProject')}</button><button class="btn" data-p="export">⬇ ${t('exportJson')}</button>
      <label class="btn">⬆ ${t('importJson')}<input type="file" accept=".json,.mhmplan,application/json" id="impF" hidden></label></div><div id="plist">${list()}</div>`, (b, close) => {
      b.addEventListener('click', e => {
        const el = e.target.closest('[data-p]'); if (!el) return; const id = el.dataset.id, a = el.dataset.p;
        if (a === 'new') { ask(t('newProject'), t('project'), t('untitled'), name => { const np = newProject(name); LS.set('p.' + np.id, np); index.unshift({ id: np.id, name: np.name, updated: np.updated }); LS.set('index', index); loadProject(np.id); close(); go('plan'); }); }
        if (a === 'open') { loadProject(id); close(); go('plan'); }
        if (a === 'rename') { const it = index.find(x => x.id === id); ask(t('rename'), t('project'), it.name, name => { if (id === P.id) { P.name = name; saveProject(); } else { const p = LS.get('p.' + id); p.name = name; LS.set('p.' + id, p); it.name = name; LS.set('index', index); } $('#plist', b).innerHTML = list(); applyChrome(); }); }
        if (a === 'dup') { if (id === P.id) { LS.set('p.' + P.id, P); } const p = LS.get('p.' + id); if (!p) return; p.id = uid(); p.name += ' (' + t('copy') + ')'; p.updated = Date.now(); LS.set('p.' + p.id, p); index.unshift({ id: p.id, name: p.name, updated: p.updated }); LS.set('index', index); $('#plist', b).innerHTML = list(); }
        if (a === 'del') { if (!confirm(t('confirmDelete'))) return; LS.del('p.' + id); index = index.filter(x => x.id !== id); LS.set('index', index); if (id === P.id) { loadProject(index[0] ? index[0].id : null); } $('#plist', b).innerHTML = list(); renderAll(); }
        if (a === 'export') { const blob = new Blob([JSON.stringify(P, null, 1)], { type: 'application/json' }); saveFile(blob, (P.name || 'project').replace(/[\\/:*?"<>|]+/g, '_') + '.mhmplan.json'); }
      });
      $('#impF', b).onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const p = migrate(JSON.parse(await f.text())); p.id = uid(); p.updated = Date.now(); LS.set('p.' + p.id, p); index.unshift({ id: p.id, name: p.name, updated: p.updated }); LS.set('index', index); loadProject(p.id); toast(t('imported')); close(); go('plan'); }
        catch (err) { toast(t('invalid')); }
      };
    });
  }

  // ---------------- global events ----------------
  document.addEventListener('click', e => {
    const tb = e.target.closest('[data-tab]'); if (tb) { go(tb.dataset.tab); return; }
    const a = e.target.closest('[data-a]');
    if (a) {
      const act = a.dataset.a, r = sel && room(sel);
      switch (act) {
        case 'newRoom': roomForm(null, null); break;
        case 'startDraw': mode = 'draw'; drawPts = []; preview = null; sel = null; renderPlanUI(); break;
        case 'cancelDraw': mode = 'select'; drawPts = []; preview = null; renderPlanUI(); break;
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
        case 'v3snap': if (window.View3D) window.View3D.renderer && fetch(window.View3D.snapshotView()).then(r2 => r2.blob()).then(bl => shareFile(bl, (P.name || '3d') + '-3D.jpg', 'image/jpeg')); break;
        case 'makePdf': makePdf(); break;
        case 'sharePdf': if (lastPdf) shareFile(lastPdf.blob, lastPdf.name, 'application/pdf').catch(err => toast(String(err.message || err))); break;
        case 'savePdf': if (lastPdf) saveFile(lastPdf.blob, lastPdf.name); break;
      }
      return;
    }
    const card = e.target.closest('[data-room]'); if (card) { roomView = card.dataset.room; renderRooms(); window.scrollTo(0, 0); return; }
    const v3 = e.target.closest('[data-v3]'); if (v3) { P.v3[v3.dataset.v3] = !P.v3[v3.dataset.v3]; saveProject(); render3D(); return; }
    const rs = e.target.closest('button[data-rsel]'); if (rs) { toggleSel(rs.dataset.rsel); return; }
    const rsa = e.target.closest('[data-rs]'); if (rsa) { P.rooms.forEach(r => { Q.sel(P.calc, rsa.dataset.rs, r).on = rsa.dataset.v === '1'; }); renderQty(); return; }
    const seg = e.target.closest('[data-qseg] button'); if (seg) { setPath(P.calc, seg.parentElement.dataset.qseg, seg.dataset.v); renderQty(); return; }
    const pc = e.target.closest('[data-pdfc]'); if (pc) { P.pdf[pc.dataset.pdfc] = !P.pdf[pc.dataset.pdfc]; saveProject(); renderReport(); return; }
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
      commit(() => { r[k] = v; if (k === 'height') r.openings.forEach(o => { if (o.auto && o.auto.top) o.top = G.r2(v - o.height - o.bottom); else if (o.auto && o.auto.bottom) o.bottom = G.r2(v - o.height - o.top); }); });
      return;
    }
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
  window.App = { orderedOpenings, codesFor };
  function boot() {
    const cur = LS.get('current', null);
    loadProject(index.find(x => x.id === cur) ? cur : (index[0] && index[0].id));
    const c = cv();
    c.addEventListener('pointerdown', onDown); c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerup', onUp); c.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); gesture = null; });
    c.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', () => { resizePlan(); drawPlan(); });
    $('#projBtn').onclick = projectsSheet; $('#setBtn').onclick = settingsSheet;
    $('#langBtn').onclick = () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; LS.set('settings', S); I18n.set(S.lang); renderAll(); };
    renderAll(); resizePlan(); drawPlan();
    // Android back button closes sheets first
    document.addEventListener('backbutton', () => { const s = $$('.sheet-wrap').pop(); if (s) s.remove(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

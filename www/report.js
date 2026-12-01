// MHM Plan — PDF report. Pages are drawn on canvases (so Arabic shaping and RTL are handled by the
// browser), then placed into an A4 PDF with jsPDF.
(function (root) {
  'use strict';
  const G = root.Geom, D = root.Draw, Q = root.Quant;
  const PW = 1240, PH = 1754, M = 70; // A4 @150dpi
  const FONT = 'system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif';

  function Doc(rtl, title) {
    this.rtl = rtl; this.title = title; this.pages = []; this.newPage();
  }
  Doc.prototype.newPage = function () {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
    ctx.direction = this.rtl ? 'rtl' : 'ltr';
    // header band
    ctx.fillStyle = '#0f766e'; ctx.fillRect(0, 0, PW, 8);
    ctx.font = '600 18px ' + FONT; ctx.fillStyle = '#64748b'; ctx.textBaseline = 'middle';
    ctx.textAlign = this.rtl ? 'right' : 'left'; ctx.fillText(this.title, this.rtl ? PW - M : M, 36);
    ctx.textAlign = this.rtl ? 'left' : 'right'; ctx.fillText('MHM Plan', this.rtl ? M : PW - M, 36);
    this.pages.push(c); this.ctx = ctx; this.y = 80;
  };
  Doc.prototype.ensure = function (h) { if (this.y + h > PH - 70) this.newPage(); };
  Doc.prototype.xStart = function () { return this.rtl ? PW - M : M; };
  Doc.prototype.text = function (s, o) {
    o = o || {}; const size = o.size || 22, lh = Math.round(size * 1.45);
    const ctx = this.ctx; ctx.font = (o.bold ? 'bold ' : '') + size + 'px ' + FONT;
    const maxW = PW - 2 * M; const words = String(s).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { const tst = cur ? cur + ' ' + w : w; if (ctx.measureText(tst).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tst; }
    if (cur) lines.push(cur);
    for (const ln of lines) {
      this.ensure(lh); const c = this.ctx; c.font = (o.bold ? 'bold ' : '') + size + 'px ' + FONT;
      c.fillStyle = o.color || '#0f172a'; c.textBaseline = 'top';
      if (o.center) { c.textAlign = 'center'; c.fillText(ln, PW / 2, this.y); }
      else { c.textAlign = this.rtl ? 'right' : 'left'; c.fillText(ln, this.xStart(), this.y); }
      this.y += lh;
    }
    this.y += o.after || 0;
  };
  Doc.prototype.heading = function (s, level) {
    const size = level === 1 ? 40 : level === 2 ? 30 : 24;
    this.ensure(size * 3); this.y += level === 1 ? 10 : 18;
    this.text(s, { size, bold: true, color: level === 1 ? '#0f766e' : '#0f172a' });
    const c = this.ctx; c.fillStyle = level === 1 ? '#0f766e' : '#cbd5e1'; c.fillRect(M, this.y + 2, PW - 2 * M, level === 1 ? 4 : 2); this.y += 18;
  };
  // cols: [{label, w (fraction), num}] rows: [[...]] opts: {head:true, foot:[...]}
  Doc.prototype.table = function (cols, rows, opts) {
    opts = opts || {}; const size = opts.size || 19, rh = Math.round(size * 1.9);
    const total = cols.reduce((s, c) => s + c.w, 0), W = PW - 2 * M;
    const xs = []; let acc = 0;
    cols.forEach(c => { const w = c.w / total * W; xs.push(this.rtl ? { x0: PW - M - acc - w, w } : { x0: M + acc, w }); acc += w; });
    const drawRow = (cells, style) => {
      this.ensure(rh); const c = this.ctx;
      if (style === 'head') { c.fillStyle = '#0f766e'; c.fillRect(M, this.y, W, rh); }
      else if (style === 'sec') { c.fillStyle = '#e2e8f0'; c.fillRect(M, this.y, W, rh); }
      else if (style === 'foot') { c.fillStyle = '#fef3c7'; c.fillRect(M, this.y, W, rh); }
      else { c.strokeStyle = '#e2e8f0'; c.lineWidth = 1; c.beginPath(); c.moveTo(M, this.y + rh); c.lineTo(PW - M, this.y + rh); c.stroke(); }
      c.font = (style && style !== 'row' ? 'bold ' : '') + size + 'px ' + FONT; c.textBaseline = 'middle';
      c.fillStyle = style === 'head' ? '#fff' : '#0f172a';
      if (style === 'sec') { c.textAlign = this.rtl ? 'right' : 'left'; c.fillText(cells[0], this.rtl ? PW - M - 10 : M + 10, this.y + rh / 2); this.y += rh; return; }
      cells.forEach((txt, i) => {
        const col = cols[i], b = xs[i]; let s = String(txt == null ? '' : txt);
        while (s.length > 1 && c.measureText(s).width > b.w - 12) s = s.slice(0, -2) + '…';
        if (col.num) { c.textAlign = 'center'; c.fillText(s, b.x0 + b.w / 2, this.y + rh / 2); }
        else { c.textAlign = this.rtl ? 'right' : 'left'; c.fillText(s, this.rtl ? b.x0 + b.w - 8 : b.x0 + 8, this.y + rh / 2); }
      });
      this.y += rh;
    };
    drawRow(cols.map(c => c.label), 'head');
    for (const r of rows) { if (this.y + rh > PH - 70) { this.newPage(); drawRow(cols.map(c => c.label), 'head'); } if (r.sec) drawRow([r.sec], 'sec'); else drawRow(r, 'row'); }
    if (opts.foot) drawRow(opts.foot, 'foot');
    this.y += 16;
  };
  Doc.prototype.image = function (img, w, h, caption) {
    this.ensure(h + (caption ? 40 : 10));
    this.ctx.drawImage(img, (PW - w) / 2, this.y, w, h);
    this.ctx.strokeStyle = '#e2e8f0'; this.ctx.strokeRect((PW - w) / 2, this.y, w, h);
    this.y += h + 8;
    if (caption) this.text(caption, { size: 17, color: '#64748b', center: true });
    this.y += 10;
  };
  Doc.prototype.stats = function (pairs) {
    const per = 3, W = (PW - 2 * M - (per - 1) * 14) / per, h = 92;
    for (let i = 0; i < pairs.length; i += per) {
      this.ensure(h + 14);
      pairs.slice(i, i + per).forEach((p, k) => {
        const c = this.ctx, x = this.rtl ? PW - M - (k + 1) * W - k * 14 : M + k * (W + 14);
        c.fillStyle = '#f1f5f9'; c.fillRect(x, this.y, W, h);
        c.textAlign = 'center'; c.textBaseline = 'top'; c.fillStyle = '#64748b'; c.font = '17px ' + FONT; c.fillText(p[0], x + W / 2, this.y + 14);
        c.fillStyle = '#0f172a'; c.font = 'bold 26px ' + FONT; c.fillText(p[1], x + W / 2, this.y + 46);
      });
      this.y += h + 14;
    }
  };
  Doc.prototype.finish = function (t) {
    const n = this.pages.length;
    this.pages.forEach((c, i) => { const ctx = c.getContext('2d'); ctx.font = '16px ' + FONT; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t('page') + ' ' + (i + 1) + ' / ' + n, PW / 2, PH - 34); });
  };

  function planCanvas(rooms, w, h, unit, t, opt) {
    opt = opt || CUR;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    const v = D.fitView(rooms, w, h, 90);
    D.drawGrid(ctx, v, w, h, D.PAL.light, 10);
    D.drawRooms(ctx, v, rooms, { pal: D.PAL.light, unit, fontScale: 1.5, colColor: opt.colColor, colMode: opt.colMode, colSize: opt.colSize });
    void t; return c;
  }
  const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

  let CUR = {}, T = k => k;
  const lcName = c => (c && c[0] === '#') ? c : T(c + 'Light');
  async function build(P, ctx) {
    const { S, t, orderedOpenings, codesFor } = ctx;
    CUR = S; T = t;
    const rtl = S.lang === 'ar', unit = S.unit, o = P.pdf;
    const rooms = P.rooms.filter(r => o.rooms[r.id] !== false);
    const doc = new Doc(rtl, P.name);
    const o3 = { walls: true, windows: o.windows, doors: o.doors, columns: o.columns, labels: o.labels, ceiling: false, columnSize: S.colSize, colColor: S.colColor, colMode: S.colMode, lib: S.library, calc: P.calc, furniture: true, lightsOn: true };
    const has3d = !!(root.View3D && root.View3D.render);
    const tick = () => new Promise(r => setTimeout(r, 0));

    // ---- title / summary ----
    doc.y = 110;
    doc.text(t('reportTitle'), { size: 46, bold: true, color: '#0f766e', center: true });
    doc.text(P.name, { size: 30, center: true, after: 6 });
    doc.text(t('date') + ': ' + new Date().toLocaleDateString(rtl ? 'ar-JO' : 'en-GB'), { size: 20, color: '#64748b', center: true, after: 20 });
    if (o.summary) {
      const sums = rooms.map(r => ({ r, s: Q.roomSummary(r) }));
      doc.stats([[t('roomsCount'), String(rooms.length)], [t('totalNet'), G.fmtNum(sums.reduce((a, x) => a + x.s.net, 0)) + ' m²'], [t('totalGross'), G.fmtNum(sums.reduce((a, x) => a + x.s.gross, 0)) + ' m²']]);
      doc.table([{ label: t('roomName'), w: 3 }, { label: t('roomType'), w: 2 }, { label: t('net') + ' m²', w: 2, num: 1 }, { label: 'm² ' + t('gross').split(' ')[0], w: 2, num: 1 }, { label: t('perimeter') + ' m', w: 2, num: 1 }, { label: t('height'), w: 2, num: 1 }, { label: t('wallsArea') + ' m²', w: 2, num: 1 }],
        sums.map(({ r, s }) => [r.name, (ctx.typeLabel ? ctx.typeLabel(r.type) : r.type), G.fmtNum(s.net), G.fmtNum(s.gross), G.fmtNum(s.perimeter), G.fmtLen(r.height, unit), G.fmtNum(s.wallsNet)]));
    }
    if (o.house && rooms.length) { doc.ensure(1040); doc.heading(t('optHouse'), 2); doc.image(planCanvas(rooms, 1100, 900, unit, t), 1100, 900); }
    if (o.house3d && has3d && rooms.length) { await tick(); doc.ensure(860); doc.heading(t('optHouse3d'), 2); const img = await loadImg(root.View3D.render(rooms, o3, 1100, 720)); doc.image(img, 1100, 720); }

    // ---- rooms ----
    for (const r of rooms) {
      await tick();
      doc.newPage();
      doc.heading(r.name + ' — ' + (ctx.typeLabel ? ctx.typeLabel(r.type) : r.type), 1);
      const s = Q.roomSummary(r);
      doc.stats([[t('net'), G.fmtNum(s.net) + ' m²'], [t('gross').split('(')[0], G.fmtNum(s.gross) + ' m²'], [t('perimeter'), G.fmtNum(s.perimeter) + ' m'],
        [t('height'), G.fmtLen(r.height, unit)], [t('wallT'), G.fmtLen(r.wallT, unit)], [t('wallsArea'), G.fmtNum(s.wallsNet) + ' m²']]);
      // colours, lighting and furniture of the room
      { const bits = [];
        if (r.wallColor) bits.push(t('colors') + ': ' + r.wallColor + (r.paintCode ? ' — ' + r.paintCode : ''));
        const tl = r.floorTile && (S.library.tiles || []).find(x => x.id === r.floorTile); if (tl) bits.push(t('floorTile') + ': ' + tl.name + ' ' + G.fmtNum(tl.L) + '×' + G.fmtNum(tl.W));
        const sp = root.Lights ? root.Lights.spots(r) : { pts: [] }, st = root.Lights ? root.Lights.strip(r) : null;
        if (sp.info && sp.info.mode === 'grid') bits.push(t('spots') + ': ' + sp.info.count + ' (' + sp.info.rows + '×' + sp.info.cols + ') · ' + t('gapBetween') + ' ' + G.fmtNum(sp.info.gapU, 1) + ' × ' + G.fmtNum(sp.info.gapV, 1) + ' cm · ' + t('fromWall') + ' ' + G.fmtNum(sp.info.edgeU, 1) + ' / ' + G.fmtNum(sp.info.edgeV, 1) + ' cm · ' + lcName(r.lights.spots.color));
        if (sp.info && sp.info.mode === 'perimeter') bits.push(t('spots') + ': ' + sp.info.count + ' · ' + t('fromWall') + ' ' + G.fmtNum(sp.info.offset) + ' cm · ' + sp.info.walls.map((w, i) => G.walls(r)[i].code + ' ' + t('gapBetween') + ' ' + G.fmtNum(w.gap, 1)).join(' • '));
        if (st) bits.push(t('hiddenLight') + ': LED ' + G.fmtNum(st.length / 100) + ' m · ' + t('profileLen') + ' ' + G.fmtNum(st.profileLength / 100) + ' m · ' + lcName(r.lights.strip.color));
        bits.forEach(b => doc.text('• ' + b, { size: 19, color: '#334155' }));
        if ((r.furniture || []).length) doc.table([{ label: t('furniture'), w: 3 }, { label: t('size') + ' cm', w: 3, num: 1 }, { label: t('color'), w: 2, num: 1 }], r.furniture.map(f => [f.name, G.fmtNum(f.w) + '×' + G.fmtNum(f.d) + '×' + G.fmtNum(f.h), f.color]), { size: 17 });
      }
      if (o.roomPlans) doc.image(planCanvas([r], 1000, 700, unit, t), 1000, 700);
      if (o.room3d && has3d) { const img = await loadImg(root.View3D.render([r], o3, 1000, 640)); doc.image(img, 1000, 640); }
      // walls table
      const W = G.walls(r);
      doc.table([{ label: t('wall'), w: 1.4 }, { label: t('length'), w: 2, num: 1 }, { label: t('angle'), w: 2, num: 1 }, { label: 'm² ' + t('gross').split(' ')[0], w: 2, num: 1 }, { label: t('openings') + ' m²', w: 2, num: 1 }, { label: t('net') + ' m²', w: 2, num: 1 }],
        W.map((w, i) => [w.code, G.fmtLen(w.length, unit), w.from + ' ' + G.fmtNum(G.cornerAngle(r.corners, i), 1) + '°', G.fmtNum(s.walls[i].gross), G.fmtNum(s.walls[i].openings), G.fmtNum(s.walls[i].net)]));
      if (o.openTable && r.openings.length) {
        const rows = [];
        W.forEach((w, i) => orderedOpenings(r, i).forEach(op => {
          const c = codesFor(r, op);
          rows.push([c.name, t(op.kind), G.fmtNum(op.width) + '×' + G.fmtNum(op.height), c.right + ' = ' + G.fmtNum(op.right), c.left + ' = ' + G.fmtNum(op.left), G.fmtNum(op.top), G.fmtNum(op.bottom)]);
        }));
        doc.table([{ label: t('code'), w: 1.6 }, { label: t('kind'), w: 1.3 }, { label: t('size') + ' cm', w: 2, num: 1 }, { label: t('fromRight'), w: 2.2, num: 1 }, { label: t('fromLeft'), w: 2.2, num: 1 }, { label: '↑ ' + t('ceiling'), w: 1.5, num: 1 }, { label: '↓ ' + t('floor'), w: 1.5, num: 1 }], rows, { size: 17 });
      }
      if (o.elev || o.allElev) {
        for (let i = 0; i < W.length; i++) {
          const has = r.openings.some(op => op.wall === i);
          if (!has && !o.allElev) continue;
          const n = r.openings.filter(op => op.wall === i).length;
          const w = 1100, h = 560 + 45 * Math.max(0, n - 1);
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          D.drawElevation(c.getContext('2d'), w, h, r, i, { pal: D.PAL.light, unit, fontScale: 1.6, ceilText: t('ceiling') });
          doc.ensure(h + 90); doc.text(t('elevation') + ' ' + W[i].code + ' — ' + t('viewedInside'), { size: 22, bold: true });
          doc.image(c, w, h);
        }
      }
    }

    // ---- quantities ----
    const res = ctx.resultsLines;
    if ((o.qty || o.cost) && res.lines.length) {
      doc.newPage(); doc.heading(t('quantities'), 1);
      const withCost = o.cost;
      const cols = [{ label: t('item'), w: 4 }, { label: t('qty'), w: 1.4, num: 1 }, { label: t('unit'), w: 1.4, num: 1 }];
      if (withCost) cols.push({ label: t('unitPrice'), w: 1.6, num: 1 }, { label: t('cost') + ' (' + S.currency + ')', w: 1.8, num: 1 });
      const rows = [];
      for (const sec of ['tiles', 'gypsum', 'cladding', 'paint', 'ceramic', 'lighting', 'electric', 'plaster', 'blocks']) {
        const ls = res.lines.filter(l => l.section === sec); if (!ls.length) continue;
        rows.push({ sec: t(sec) });
        ls.forEach(l => { const row = [t(l.key) + (l.note ? ' (' + l.note + ')' : ''), G.fmtNum(l.qty, 2), l.unit === 'money' ? S.currency : t('u_' + l.unit)]; if (withCost) row.push(l.price ? G.fmtNum(l.price, 2) : '', l.cost ? G.fmtNum(l.cost, 2) : ''); rows.push(row); });
      }
      doc.table(cols, rows, { foot: withCost && res.total ? [t('total'), '', '', '', G.fmtNum(res.total, 2) + ' ' + S.currency] : null });
      // which rooms/surfaces were included per material
      const info = res.info;
      if (info.gypsum && info.gypsum.per.length) doc.text(t('gypsum') + ': ' + info.gypsum.per.map(p => p.room + ' [' + [p.ceiling ? t('ceiling') : ''].concat(p.wallCodes).filter(Boolean).join(', ') + ']').join(' • '), { size: 18, color: '#475569' });
      if (info.tiles && info.tiles.per.length) doc.text(t('tiles') + ': ' + info.tiles.per.map(p => p.room + ' ' + G.fmtNum(p.area) + ' m²').join(' • '), { size: 18, color: '#475569' });
    }

    doc.finish(t);
    const { jsPDF } = root.jspdf;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    doc.pages.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, 595.28, 841.89); });
    return pdf.output('blob');
  }

  // ---- separate PDF for the carpenter ----
  Doc.prototype.swatches = function (items) { // [{color, img, code, name}]
    const per = 2, W = (PW - 2 * M - 20) / per, h = 110;
    for (let i = 0; i < items.length; i += per) {
      this.ensure(h + 14);
      items.slice(i, i + per).forEach((it, k) => {
        const c = this.ctx, x = this.rtl ? PW - M - (k + 1) * W - k * 20 : M + k * (W + 20), sx = this.rtl ? x + W - 100 : x;
        c.fillStyle = '#f8fafc'; c.fillRect(x, this.y, W, h); c.strokeStyle = '#cbd5e1'; c.strokeRect(x, this.y, W, h);
        if (it.img) c.drawImage(it.img, sx + 6, this.y + 6, 88, h - 12); else { c.fillStyle = it.color; c.fillRect(sx + 6, this.y + 6, 88, h - 12); }
        c.strokeStyle = '#111827'; c.strokeRect(sx + 6, this.y + 6, 88, h - 12);
        c.fillStyle = '#0f172a'; c.textBaseline = 'top'; c.textAlign = this.rtl ? 'right' : 'left';
        const tx = this.rtl ? sx - 10 : sx + 108;
        c.font = 'bold 24px ' + FONT; c.fillText(it.code, tx, this.y + 14);
        c.font = '19px ' + FONT; c.fillText(it.name, tx, this.y + 48); c.fillStyle = '#64748b'; c.font = '16px ' + FONT; c.fillText(it.role + ' · ' + it.color, tx, this.y + 78);
      });
      this.y += h + 14;
    }
  };
  async function buildCarpenter(d, ctx) {
    const { S, t } = ctx, C = root.Carp, rtl = S.lang === 'ar', ven = ctx.customVeneers || [];
    const title = (d.name || t('ck_' + d.kind));
    const doc = new Doc(rtl, title + ' — ' + t('forCarpenter'));
    doc.y = 100;
    doc.text(title, { size: 44, bold: true, color: '#0f766e', center: true });
    doc.text(t('ck_' + d.kind) + ' · ' + t('date') + ': ' + new Date().toLocaleDateString(rtl ? 'ar-JO' : 'en-GB'), { size: 20, color: '#64748b', center: true, after: 10 });
    doc.stats([[t('width'), G.fmtNum(d.W) + ' cm'], [t('itemH'), G.fmtNum(d.H) + ' cm'], [d.kind === 'bed' ? t('bedLength') : t('depth'), G.fmtNum(d.D) + ' cm']]);
    if (root.View3D && root.View3D.renderDesign) { const img = await loadImg(root.View3D.renderDesign(d, 1000, 700, { lib: S.library })); doc.image(img, 1000, 700); }
    doc.newPage(); doc.heading(t('view_front'), 2);
    { const c = document.createElement('canvas'); c.width = 1100; c.height = 900; C.drawFront(c.getContext('2d'), 1100, 900, d, { veneers: ven, fs: 1.6 }); doc.image(c, 1100, 900); }
    doc.ensure(760); doc.heading(t('view_side'), 2);
    { const c = document.createElement('canvas'); c.width = 700; c.height = 520; C.drawSide(c.getContext('2d'), 700, 520, d, { veneers: ven, fs: 1.4 }); doc.image(c, 700, 520); }
    // specs
    doc.newPage(); doc.heading(t('specs'), 2);
    const used = [['veneer', C.isCarcass(d) ? t('carcassVeneer') : t('mainVeneer')]];
    if (C.isCarcass(d) || d.kind === 'bed') used.push(['doorVeneer', t('doorVeneer')]);
    if (d.kind === 'kitchen' || d.kind === 'table' || d.kind === 'desk') used.push(['topVeneer', t('topVeneer')]);
    const sw = []; const seen = {};
    for (const [k, role] of used) { const code = d[k] || d.veneer; const v = C.byCode(code, ven); const key = v.code + role; if (seen[key]) continue; seen[key] = 1; sw.push({ code: v.code, name: rtl ? v.ar : v.en, color: v.color, role, img: v.photo ? await loadImg(v.photo) : (v.kind === 'wood' || v.kind === 'marble') ? root.Tex.veneer(v) : null }); }
    doc.swatches(sw);
    const spec = [[t('boardT'), G.fmtNum(d.board) + ' cm'], [t('backT'), G.fmtNum(d.back || 0) + ' cm']];
    if (C.isCarcass(d)) spec.push([t('plinthH'), G.fmtNum(d.plinth || 0) + ' cm'], [t('doorsType'), t('dt_' + (d.doorType || 'hinged'))], [t('handleType'), t('h_' + d.handle)], [t('sectionsT'), String(d.sections.length)]);
    if (d.top) spec.push([t('topT'), G.fmtNum(d.top) + ' cm']);
    if (d.kind === 'bed') spec.push([t('mattressW') + ' × ' + t('mattressL'), d.mattressW + ' × ' + d.mattressL], [t('headH'), G.fmtNum(d.headH) + ' cm']);
    if (d.kind === 'dresser' && d.mirror) spec.push([t('mirrorW') + ' × ' + t('mirrorH'), d.mirrorW + ' × ' + d.mirrorH]);
    if (d.kind === 'table' || d.kind === 'desk') spec.push([t('legsType'), t('lg_' + d.legs)], [t('legSize'), G.fmtNum(d.legSize) + ' cm']);
    doc.table([{ label: t('item'), w: 3 }, { label: t('size'), w: 3, num: 1 }], spec);
    if (C.isCarcass(d)) {
      const X = C.sectionsX(d);
      doc.table([{ label: '#', w: 0.6, num: 1 }, { label: t('secW'), w: 1.5, num: 1 }, { label: t('shelvesN'), w: 1.3, num: 1 }, { label: t('drawersN'), w: 1.3, num: 1 }, { label: t('secDoor'), w: 1.8, num: 1 }, { label: t('hangRod'), w: 1.3, num: 1 }],
        d.sections.map((sc, i) => [String(i + 1), G.fmtNum(X[i].w, 1) + ' cm', String(sc.shelves || 0), String(sc.drawers || 0) + (sc.drawers ? ' × ' + (sc.drawerH || 18) : ''), d.doorType === 'sliding' ? t('dt_sliding') : (sc.door === 'none' ? '—' : (sc.doors || 1) + ' ' + t('dt_' + sc.door)), sc.hang ? '✓' : '']));
    }
    doc.ensure(240); doc.heading('🪚 ' + t('cutList'), 2);
    const cl = C.cutList(d);
    doc.table([{ label: t('part'), w: 3 }, { label: t('qty'), w: 1, num: 1 }, { label: t('length'), w: 1.4, num: 1 }, { label: t('width'), w: 1.4, num: 1 }, { label: t('thick'), w: 1.4, num: 1 }, { label: t('veneerT'), w: 1.6, num: 1 }, { label: t('edgeBand'), w: 1.2, num: 1 }],
      cl.map(r => [r.ar, String(r.qty), G.fmtNum(r.L, 1), G.fmtNum(r.W, 1), G.fmtNum(r.T, 1), r.veneer, String(r.edge)]), { size: 17 });
    doc.text(t('edgeHint'), { size: 16, color: '#64748b' });
    doc.ensure(240); doc.heading('🔩 ' + t('hardwareT'), 2);
    doc.table([{ label: t('item'), w: 4 }, { label: t('qty'), w: 1.4, num: 1 }], C.hardware(d).map(h => [rtl ? h[1] : t('hw_' + h[0]), String(h[2])]));
    doc.ensure(240); doc.heading('📦 ' + t('boardsT'), 2);
    doc.table([{ label: t('material'), w: 3 }, { label: t('area'), w: 1.5, num: 1 }, { label: t('sheetsW') + ' 244×122', w: 1.8, num: 1 }], C.sheets(d).map(x => [x.material, G.fmtNum(x.area) + ' m²', String(x.sheets)]));
    if (d.notes) { doc.ensure(160); doc.heading(t('carpNotes'), 2); doc.text(d.notes, { size: 20 }); }
    doc.finish(t);
    const { jsPDF } = root.jspdf; const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    doc.pages.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 595.28, 841.89); });
    return pdf.output('blob');
  }
  root.Report = { build, buildCarpenter };
})(window);

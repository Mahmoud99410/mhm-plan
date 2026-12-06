// MHM Plan — PDF report. Pages are drawn on canvases (so Arabic shaping and RTL are handled by the
// browser), then placed into an A4 PDF with jsPDF.
(function (root) {
  'use strict';
  const G = root.Geom, D = root.Draw, Q = root.Quant;
  const PW = 1240, PH = 1754, M = 70; // A4 @150dpi
  const FONT = 'system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif';

  function Doc(rtl, title, brand) {
    this.rtl = rtl; this.title = title; this.brand = brand; this.pages = []; this.newPage();
  }
  Doc.prototype.newPage = function () {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
    ctx.direction = this.rtl ? 'rtl' : 'ltr';
    // header band
    ctx.fillStyle = '#0f766e'; ctx.fillRect(0, 0, PW, 8);
    ctx.font = '600 18px ' + FONT; ctx.fillStyle = '#64748b'; ctx.textBaseline = 'middle';
    ctx.textAlign = this.rtl ? 'right' : 'left'; ctx.fillText(this.title, this.rtl ? PW - M : M, 36);
    ctx.textAlign = this.rtl ? 'left' : 'right'; ctx.fillText(this.brand || 'MHM Plan', this.rtl ? M : PW - M, 36);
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
    if (this.footerText) this.pages.forEach(c => { const x = c.getContext('2d'); x.font = '15px ' + FONT; x.fillStyle = '#64748b'; x.textAlign = this.rtl ? 'right' : 'left'; x.textBaseline = 'middle'; x.fillText(this.footerText, this.rtl ? PW - M : M, PH - 30); });
    this.pages.forEach((c, i) => { const ctx = c.getContext('2d'); ctx.font = '16px ' + FONT; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t('page') + ' ' + (i + 1) + ' / ' + n, PW / 2, PH - 34); });
  };

  // complete gypsum ceiling shop drawing of one room: design + lights, key figures, board plan, metal & hangers
  function ceilingShop(r, t, P0) {
    T = t; const S0 = (root.AppCtx && root.AppCtx.S) || {}, rtl = root.I18n.lang === 'ar', doc = new Doc(rtl, r.name + ' — ' + t('ceilShopT'), (S0.biz && S0.biz.name) || 'MHM Plan');
    const g = ((P0 || {}).calc || {}).gypsum || {}, po = Object.assign({ L: g.boardL || 240, W: g.boardW || 120 }, r.pro || {});
    const b = Pro.boards(r, po), m = Pro.metal(r, Object.assign({}, po, { boards: b.total, boardPlan: b })), H = r.ceiling && r.ceiling.hung;
    doc.heading('📐 ' + t('ceilShopT') + ' — ' + r.name, 1);
    doc.image(ceilingCanvas(r, 1100, 820), 1100, 820);
    const A = Math.abs(G.signedArea(r.corners)) / 1e4;
    doc.stats([[t('area'), G.fmtNum(A, 2) + ' m²'], [t('ceilDesign'), t('cd_' + ((r.ceiling && r.ceiling.design) || 'none'))]].concat(H && H.on ? [[t('slabH'), G.fmtNum(r.slabH, 0)], [t('hungGap'), G.fmtNum(H.gap, 0)], [t('netH'), G.fmtNum(r.height, 0) + ' cm']] : [[t('height'), G.fmtNum(r.height, 0) + ' cm']]));
    doc.table([{ label: t('item'), w: 3 }, { label: t('qty'), w: 1.6, num: 1 }, { label: t('details'), w: 3, num: 1 }], [
      [t('gypsumBoards'), b.total + ' ' + t('u_pc'), po.L + '×' + po.W + ' · ' + (g.thick || 12.5) + ' mm · ' + t('wastePct') + ' ' + G.fmtNum(b.wastePct, 0) + '%'],
      [t('jointsLen'), G.fmtNum(b.seamLen / 100, 1) + ' m', b.pieces.length + ' ' + t('piecesW')],
      [t('mtOmega'), m.lines.find(l => l.key === 'mtOmega').bars + ' × ' + m.o.bar, G.fmtNum(m.fur.reduce((a, l) => a + l.len, 0) / 100, 1) + ' m · ' + t('omegaW') + ' ' + G.fmtNum(m.align.omegaW, 1)],
    ].concat(m.two ? [[t('mtMain'), m.lines.find(l => l.key === 'mtMain').bars + ' × ' + m.o.bar, G.fmtNum(m.mains.reduce((a, l) => a + l.len, 0) / 100, 1) + ' m']] : []).concat([
      [t('cchForHangers'), m.cch.hBars + ' × ' + m.cch.bar, m.cch.hangers + ' × ' + G.fmtNum(m.cch.hangL, 0) + ' cm'],
      [t('cchForWalls'), m.cch.wallBars + ' × ' + m.cch.bar, G.fmtNum(m.cch.perim / 100, 1) + ' m'],
      [t('mtHangers'), String(m.cch.hangers), t('hangGap') + ' ' + G.fmtNum(m.o.hangGap, 0)],
    ]).concat(m.cove.len ? [[t('coveT'), m.cove.boards + ' ' + t('u_pc') + ' ' + t('gypsumW'), G.fmtNum(m.cove.len / 100, 1) + ' m · ' + m.cove.trackBars + ' ' + t('trackW') + ' + ' + m.cove.studBars + ' ' + t('studW')]] : []).concat(m.track.len ? [[t('trackT'), m.track.bars + ' × ' + m.track.bar, G.fmtNum(m.track.len / 100, 1) + ' m']] : []).concat(m.lines.filter(l => ['mtScrews', 'mtAnchors', 'mtStuds'].includes(l.key) && l.count).map(l => [t(l.key), String(l.count), ''])), { size: 18 });
    const ap = r.aiPlan; if (ap && typeof ap === 'object') {
      doc.newPage(); doc.heading('🤖 ' + t('aiPlanT'), 2); if (ap.summary) doc.text(String(ap.summary), { size: 18 });
      if (Array.isArray(ap.steps) && ap.steps.length) { doc.heading(t('aiSteps'), 3); ap.steps.forEach((x, i) => doc.text((i + 1) + '. ' + x, { size: 17 })); }
      if (Array.isArray(ap.materials) && ap.materials.length) { doc.heading(t('aiMaterials'), 3); doc.table([{ label: t('item'), w: 3 }, { label: t('qty'), w: 1.2, num: 1 }, { label: t('size'), w: 2, num: 1 }], ap.materials.map(m => [String(m.item || '') + (m.note ? ' — ' + m.note : ''), (m.qty == null ? '' : m.qty) + ' ' + (m.unit || ''), String(m.size || '')]), { size: 17 }); }
      if (Array.isArray(ap.notes) && ap.notes.length) { doc.heading('⚠ ' + t('aiNotesT'), 3); ap.notes.forEach(x => doc.text('• ' + x, { size: 17 })); }
    }
    proPages(doc, r, { tBoards: true, tMetal: true }, t);
    doc.finish(t); return doc;
  }
  function planCanvas(rooms, w, h, unit, t, opt) {
    opt = opt || CUR;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    const v = D.fitView(rooms, w, h, 90);
    D.drawGrid(ctx, v, w, h, D.PAL.light, 10);
    D.drawRooms(ctx, v, rooms, { pal: D.PAL.light, unit, fontScale: 1.5, colColor: opt.colColor, colMode: opt.colMode, colSize: opt.colSize, forReport: true });
    void t; return c;
  }
  const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

  let CUR = {}, T = k => k;
  const lcName = c => (c && c[0] === '#') ? c : T(c + 'Light');

  // ======== price quote ========
  const fmtM = (v, S) => G.fmtNum(v, 2) + ' ' + (S.currency || 'JOD');
  async function letterhead(doc, b, title, sub) {
    const c = doc.ctx; let logoW = 0;
    if (b.logo) { try { const im = await loadImg(b.logo), h = 120, w = Math.min(260, im.width * h / im.height); c.drawImage(im, doc.rtl ? M : PW - M - w, 70, w, h); logoW = w; } catch (e) { /* */ } }
    c.textBaseline = 'top'; c.textAlign = doc.rtl ? 'right' : 'left'; const x = doc.rtl ? PW - M : M;
    c.fillStyle = '#0f766e'; c.font = 'bold 40px ' + FONT; c.fillText(b.name || 'MHM Plan', x, 74);
    c.fillStyle = '#334155'; c.font = '20px ' + FONT;
    const info = [b.owner, [b.phone, b.phone2].filter(Boolean).join(' · '), b.email, b.address].filter(Boolean);
    info.forEach((ln, i) => c.fillText(ln, x, 128 + i * 28));
    doc.y = Math.max(200, 132 + info.length * 28);
    c.fillStyle = '#0f766e'; c.fillRect(M, doc.y, PW - 2 * M, 4); doc.y += 24;
    doc.text(title, { size: 38, bold: true, color: '#0f172a', center: true });
    if (sub) doc.text(sub, { size: 20, color: '#64748b', center: true, after: 8 });
    void logoW;
  }
  async function buildQuote(P, ctx) {
    const { S, t, biz: b, rows, tot } = ctx, q = P.quote, rtl = S.lang === 'ar'; CUR = S; T = t;
    const doc = new Doc(rtl, t('quoteT') + ' #' + q.no + (P.client.name ? ' — ' + P.client.name : ''), b.name || 'MHM Plan');
    await letterhead(doc, b, t('quoteT'), '#' + q.no + ' · ' + t('date') + ': ' + q.date + (q.validity ? ' · ' + t('validFor') + ' ' + q.validity + ' ' + t('daysW') : ''));
    doc.stats([[t('clientName'), P.client.name || '—'], [t('phone'), P.client.phone || '—'], [t('projectW'), P.name || '—']]);
    if (P.client.address) doc.text('📍 ' + P.client.address, { size: 20, color: '#334155' });
    if (q.show.rooms) {
      doc.heading(t('roomsScope'), 2);
      doc.table([{ label: t('roomName'), w: 3 }, { label: t('roomType'), w: 2.4 }, { label: t('net') + ' m²', w: 1.6, num: 1 }, { label: t('height'), w: 1.6, num: 1 }],
        P.rooms.map(r => [r.name, ctx.typeLabel ? ctx.typeLabel(r.type) : r.type, G.fmtNum(Q.roomSummary(r).net), G.fmtNum(r.height) + ' cm']), { size: 18 });
    }
    doc.heading(t('quoteItems'), 2);
    const secName = sc => sc === 'custom' ? t('customItems') : t(sc);
    const trows = []; let n = 0, lastSec = null;
    rows.forEach(r => { if (r.sec !== lastSec) { trows.push({ sec: secName(r.sec) }); lastSec = r.sec; } trows.push([String(++n), r.desc, G.fmtNum(r.qty, 2), r.unit, r.price ? G.fmtNum(r.price, 2) : '—', r.total ? G.fmtNum(r.total, 2) : '—']); });
    doc.table([{ label: '#', w: 0.6, num: 1 }, { label: t('item'), w: 4.2 }, { label: t('qty'), w: 1.3, num: 1 }, { label: t('unit'), w: 1.2, num: 1 }, { label: t('unitPrice'), w: 1.5, num: 1 }, { label: t('total') + ' (' + S.currency + ')', w: 1.7, num: 1 }], trows, { size: 18 });
    const sums = [[t('subtotal'), fmtM(tot.sub, S)]];
    if (tot.disc) sums.push([t('discount') + (q.discType === '%' ? ' ' + q.discount + '%' : ''), '− ' + fmtM(tot.disc, S)]);
    if (tot.vat) sums.push([t('vat') + ' ' + q.vat + '%', fmtM(tot.vat, S)]);
    doc.ensure(80 * sums.length + 120);
    doc.table([{ label: '', w: 4 }, { label: '', w: 2.4, num: 1 }], sums, { size: 20 });
    doc.table([{ label: t('grandTotal'), w: 4 }, { label: fmtM(tot.total, S), w: 2.4, num: 1 }], [], { size: 24 });
    if (q.duration) doc.text('⏱ ' + t('duration') + ': ' + q.duration, { size: 20 });
    if (q.payment) { doc.heading(t('paymentTerms'), 3); doc.text(q.payment, { size: 19 }); }
    if (q.notes) { doc.heading(t('notes'), 3); doc.text(q.notes, { size: 19 }); }
    if (q.show.terms && b.terms) { doc.heading(t('defTerms'), 3); String(b.terms).split('\n').filter(Boolean).forEach(l => doc.text('• ' + l, { size: 17, color: '#334155' })); }
    if (q.show.bank && b.bank) { doc.heading(t('bankInfo'), 3); String(b.bank).split('\n').forEach(l => doc.text(l, { size: 18 })); }
    if (q.show.signature) {
      doc.ensure(260); doc.y += 30; const c = doc.ctx, half = (PW - 2 * M) / 2;
      c.font = 'bold 20px ' + FONT; c.fillStyle = '#0f172a'; c.textBaseline = 'top'; c.textAlign = 'center';
      const xA = doc.rtl ? PW - M - half / 2 : M + half / 2, xB = doc.rtl ? M + half / 2 : PW - M - half / 2;
      c.fillText(b.name || t('contractor'), xA, doc.y); c.fillText(t('clientSig'), xB, doc.y);
      if (b.stamp) { try { const im = await loadImg(b.stamp), h = 150, w = im.width * h / im.height; c.drawImage(im, xA - w / 2, doc.y + 34, w, h); } catch (e) { /* */ } }
      c.strokeStyle = '#94a3b8'; c.beginPath(); c.moveTo(xA - 160, doc.y + 200); c.lineTo(xA + 160, doc.y + 200); c.moveTo(xB - 160, doc.y + 200); c.lineTo(xB + 160, doc.y + 200); c.stroke();
      doc.y += 230;
    }
    const o3 = { walls: true, windows: true, doors: true, columns: false, labels: false, ceiling: false, lib: S.library, calc: P.calc, furniture: true, lightsOn: true };
    if (q.show.plan && P.rooms.length) { doc.newPage(); doc.heading(t('optHouse'), 2); doc.image(planCanvas(P.rooms, 1100, 900, S.unit, t), 1100, 900); }
    if (q.show.images && root.View3D && root.View3D.renderViews && P.rooms.length) {
      doc.newPage(); doc.heading(t('roomViews'), 2);
      const imgs = [], caps = [];
      for (const r of P.rooms) { const [a, b2] = root.View3D.renderViews([r], o3, 900, 640, [{ kind: 'out', az: 30 }, { kind: 'in', wall: 0 }]); imgs.push(await loadImg(a), await loadImg(b2)); caps.push(r.name, r.name + ' — ' + t('inside')); }
      doc.imageGrid(imgs, caps, 2);
    }
    if (q.show.photos) await photoPages(doc, P.rooms, t);
    if (b.footer) doc.footerText = b.footer;
    doc.finish(t);
    return output(doc, ctx.format, t('quoteT') + ' #' + q.no, rtl);
  }
  async function photoPages(doc, rooms, t) {
    const all = rooms.filter(r => (r.photos || []).length); if (!all.length) return;
    doc.newPage(); doc.heading('📸 ' + t('sitePhotos'), 2);
    for (const r of all) { doc.heading(r.name, 3); const imgs = [], caps = []; for (const p of r.photos) { imgs.push(await loadImg(p.src)); caps.push(t('ph_' + p.tag) + (p.cap ? ' — ' + p.cap : '') + (p.date ? ' · ' + p.date : '')); } doc.imageGrid(imgs, caps, 2); }
  }
  // payments statement for the client
  async function buildStatement(P, ctx) {
    const { S, t, biz: b, contract, paid } = ctx, rtl = S.lang === 'ar'; CUR = S; T = t;
    const doc = new Doc(rtl, t('payStatement') + ' — ' + (P.client.name || P.name), b.name || 'MHM Plan');
    await letterhead(doc, b, t('payStatement'), t('date') + ': ' + new Date().toISOString().slice(0, 10));
    doc.stats([[t('clientName'), P.client.name || '—'], [t('projectW'), P.name || '—'], [t('projStatus'), t('st_' + (P.status || 'quote'))]]);
    doc.table([{ label: '#', w: 0.6, num: 1 }, { label: t('date'), w: 2 }, { label: t('notes'), w: 4 }, { label: t('amount') + ' (' + S.currency + ')', w: 2, num: 1 }],
      (P.payments || []).map((p, i) => [String(i + 1), p.date, p.note || '', G.fmtNum(+p.amount, 2)]), { size: 19 });
    doc.stats([[t('contractAmt'), fmtM(contract, S)], [t('paidAmt'), fmtM(paid, S)], [t('remainAmt'), fmtM(contract - paid, S)]]);
    doc.finish(t);
    return output(doc, ctx.format, t('payStatement'), rtl);
  }
  // site-tool pages for one room (boards / metal / circuits)
  function proPages(doc, r, o, t) {
    const Pro = root.Pro; if (!Pro) return;
    const po = Object.assign({ L: 240, W: 120, dir: 0, stagger: true, waste: 5, system: 'omega', grout: 0.3, tRot: 0, tOffU: 0, tOffV: 0, mainGap: 120, furGap: 40, hangGap: 120, bar: 300, screwsPerBoard: 25, spotW: 7, hiddenWm: 14.4, profWm: 10, driverW: 100, maxSpots: 12 }, r.pro || {});
    const b = Pro.boards(r, po);
    const cv = fn => { const c = document.createElement('canvas'); c.width = 1100; c.height = 820; fn(c.getContext('2d'), 1100, 820); return c; };
    if (o.tBoards) {
      doc.newPage(); doc.heading('🧩 ' + t('tt_boards') + ' — ' + r.name, 2);
      doc.stats([[t('fullBoards'), String(b.full)], [t('cutBoards'), String(b.cutSheets)], [t('totalBoards'), String(b.total) + ' (' + po.L + '×' + po.W + ')']]);
      const mb = Pro.metal(r, Object.assign({}, po, { boards: b.total, boardPlan: b }));
      doc.image(cv((c, w, h) => Pro.drawBoards(c, w, h, r, b, 1.5, po.showOmega !== false ? mb : undefined)), 1100, 820);
      doc.stats([[t('jointsLen'), G.fmtNum(b.seamLen / 100, 1) + ' m'], [t('jointsN'), b.pieces.length + ' ' + t('piecesW')], [t('wastePct'), G.fmtNum(b.wastePct, 0) + '%']].concat(mb.align.on ? [[t('omegaW'), G.fmtNum(mb.align.omegaW, 1) + ' cm → ' + G.fmtNum(mb.align.bearing, 1) + ' cm']] : []));
      if (mb.align.on) doc.text('🧷 ' + t('jointsOnOmega').replace('{n}', mb.align.joints.length).replace('{w}', G.fmtNum(mb.align.bearing, 1)), { size: 18, color: '#0f766e' });
      doc.table([{ label: '#', w: 0.8, num: 1 }, { label: t('rowCol'), w: 1.4, num: 1 }, { label: 'cm', w: 2, num: 1 }, { label: '', w: 2.6 }], b.pieces.map(p => [String(p.no), p.row + '/' + p.col, p.full ? po.L + '×' + po.W : Math.round(p.len) + '×' + Math.round(p.wid), p.full ? t('fullBoard') : p.notRect ? t('shapedCut') : t('straightCut')]), { size: 16 });
      if (b.strips.length) doc.text(t('stripsInfo') + ': ' + b.strips.map(s => Math.round(s.len) + '×' + Math.round(s.h)).join(' · ') + ' cm', { size: 17, color: '#475569' });
    }
    if (o.tMetal) {
      const m = Pro.metal(r, Object.assign({}, po, { boards: b.total }));
      doc.newPage(); doc.heading('🔩 ' + t('tt_metal') + ' — ' + r.name, 2);
      doc.image(cv((c, w, h) => Pro.drawMetal(c, w, h, r, m, 1.5)), 1100, 820);
      doc.stats([[t('omegaBarL'), G.fmtNum(m.o.bar, 0)], [t('cchBarL'), G.fmtNum(m.cch.bar, 0)], [t('hangerLen'), G.fmtNum(m.cch.hangL, 0) + ' cm']]);
      if (m.align.on) {
        doc.heading('🧷 ' + t('omegaJointT'), 3);
        doc.text(t('od_' + (m.align.para ? 'para' : 'perp')) + ' · ' + t('omegaW') + ' ' + G.fmtNum(m.align.omegaW, 1) + ' cm · ' + t('bearingEach') + ' ' + G.fmtNum(m.align.bearing, 1) + ' cm', { size: 18 });
        doc.text(t('jointsOnOmega').replace('{n}', m.align.joints.length).replace('{w}', G.fmtNum(m.align.bearing, 1)), { size: 18, color: '#0f766e' });
        if (m.align.fromWall.length) doc.text(t('jointsAt') + ': ' + m.align.fromWall.map(j => G.fmtNum(j, 0)).join(' · ') + ' cm', { size: 17, color: '#475569' });
        doc.text(t('omegaSpacing') + ': ' + m.align.spacings.map(x => G.fmtNum(x, 0)).join(' · ') + ' cm', { size: 17, color: '#475569' });
      }
      doc.text(t(m.two ? 'metalLegend2' : 'metalLegend1'), { size: 17, color: '#475569' });
      doc.table([{ label: t('item'), w: 3 }, { label: t('length'), w: 1.6, num: 1 }, { label: t('qty'), w: 1.6, num: 1 }], m.lines.map(l => [t(l.key) + (l.gap ? ' (' + l.gap + ' cm)' : ''), l.len != null ? G.fmtNum(l.len / 100, 1) + ' m' : '', l.bars != null ? l.bars + ' ' + t('barsW') + ' × ' + (/^mtCch/.test(l.key) ? m.cch.bar : l.key === 'mtTrack' ? m.track.bar : m.o.bar) : String(l.count)]), { size: 18 });
      doc.heading('🔩 ' + t('cchCutT'), 3);
      doc.text(t('cchFromBar').replace('{bar}', G.fmtNum(m.cch.bar, 0)).replace('{n}', m.cch.perBar).replace('{l}', G.fmtNum(m.cch.hangL, 0)) + ' — ' + m.cch.hangers + ' ' + t('mtHangers') + ' → ' + m.cch.hBars + ' ' + t('barsW'), { size: 18 });
      doc.table([{ label: t('wall'), w: 1 }, { label: t('length'), w: 1.4, num: 1 }, { label: t('details'), w: 3, num: 1 }], m.cch.walls.map(w => [w.code, G.fmtNum(w.len, 0) + ' cm', (w.full ? w.full + ' × ' + m.cch.bar : '') + (w.rem > 1 ? (w.full ? ' + ' : '') + G.fmtNum(w.rem, 0) : '')]), { size: 18 });
      doc.text(t('cchTotal') + ': ' + m.cch.total + ' ' + t('barsW') + ' (' + m.cch.hBars + ' + ' + m.cch.wallBars + ')', { size: 19, bold: true });
      doc.heading('✂ ' + t('cutPlan') + ' — ' + t('mtOmega'), 3);
      doc.table([{ label: '#', w: 0.8, num: 1 }, { label: t('length'), w: 1.6, num: 1 }, { label: t('details'), w: 4.5, num: 1 }], m.fur.map((l, i) => [String(i + 1), G.fmtNum(l.len, 0) + ' cm', (l.full ? l.full + ' × ' + m.o.bar : '') + (l.rem > 1 ? (l.full ? ' + ' : '') + G.fmtNum(l.rem, 0) + ' ← ' + t('offcutBar') + l.bin : '')]), { size: 16 });
    }
    if (o.tTiles && r.floor) {
      const tl = Pro.tiles(r, { L: r.floor.L, W: r.floor.W, grout: po.grout, rot: po.tRot, offU: po.tOffU, offV: po.tOffV });
      doc.newPage(); doc.heading('🟫 ' + t('tt_tiles') + ' — ' + r.name, 2);
      doc.stats([[t('fullTiles'), String(tl.full)], [t('cutTiles'), String(tl.cuts)], [t('tilesNeeded'), String(tl.need) + ' (' + r.floor.L + '×' + r.floor.W + ')']]);
      doc.image(cv((c, w, h) => Pro.drawTiles(c, w, h, r, tl, 1.5)), 1100, 820);
      doc.text(t('tilesLegend'), { size: 17, color: '#475569' });
    }
    if (o.tElec) {
      const e = Pro.electric(r, po);
      doc.newPage(); doc.heading('⚡ ' + t('tt_elec') + ' — ' + r.name, 2);
      doc.image(cv((c, w, h) => Pro.drawElectric(c, w, h, r, e, 1.5)), 1100, 820);
      doc.text(t('elecLegend'), { size: 17, color: '#475569' });
      doc.table([{ label: t('circuit'), w: 2 }, { label: t('load'), w: 1.3, num: 1 }, { label: t('details'), w: 4.5, num: 1 }], e.circuits.map(c => [t(c.key) + (c.n ? ' ' + c.n : ''), G.fmtNum(c.watts, 0) + ' W', c.chain ? c.items + ' · ' + t('cableLen') + ' ≈ ' + G.fmtNum(c.cable / 100 * 1.15, 1) + ' m · ' + c.codes : G.fmtNum(c.meters, 1) + ' m · ' + t('driversN') + ' ' + c.drivers + '×' + po.driverW + 'W']), { size: 17 });
      doc.stats([[t('totalLoad'), G.fmtNum(e.watts, 0) + ' W'], [t('current'), G.fmtNum(e.amps, 2) + ' A'], [t('driversN'), String(e.drivers)]]);
    }
    if (o.tWire && Pro.wiring) {
      const wr = Pro.wiring(r, po);
      doc.newPage(); doc.heading('🔌 ' + t('tt_wire') + ' — ' + r.name, 2);
      doc.image(cv((c, w, h) => Pro.drawWiring(c, w, h, r, wr, 1.5)), 1100, 820);
      doc.table([{ label: t('circuit'), w: 3 }, { label: t('load'), w: 1.2, num: 1 }, { label: t('wireSize'), w: 1.2, num: 1 }, { label: t('breakerA'), w: 1, num: 1 }, { label: t('cableLen'), w: 1.2, num: 1 }],
        wr.circuits.map(c => [t(c.key) + (c.n ? ' ' + c.n : '') + (c.kind ? ' — ' + t('el_' + c.kind) : '') + ' · ' + c.items.join(', '), G.fmtNum(c.load, 0) + ' W', c.mm2 + ' mm²', c.breaker + ' A', G.fmtNum(c.route / 100, 1) + ' m']));
      doc.stats([[t('totalLoad'), G.fmtNum(wr.load, 0) + ' W']].concat(Object.keys(wr.wireByMm).sort((a, b) => a - b).map(mm => [t('wireW') + ' ' + mm + ' mm²', G.fmtNum(wr.wireByMm[mm] / 100, 0) + ' m'])).concat([[t('conduitM'), G.fmtNum(wr.conduit / 100, 0) + ' m']]));
      doc.text(t('wireCoresHint'), { size: 16, color: '#475569' });
    }
  }
  async function variantPages(doc, r, t, o3) {
    if (!(r.variants || []).length || !root.View3D || !root.View3D.renderViews) return;
    doc.newPage(); doc.heading('🎭 ' + t('variants') + ' — ' + r.name, 2);
    const imgs = [], caps = [];
    for (const v of [{ name: t('currentDesign'), data: null }].concat(r.variants)) { const rr = Object.assign(JSON.parse(JSON.stringify(r)), v.data ? JSON.parse(JSON.stringify(v.data)) : {}); const [a] = root.View3D.renderViews([rr], o3, 900, 640, [{ kind: 'in', wall: 0 }]); imgs.push(await loadImg(a)); caps.push(v.name); }
    doc.imageGrid(imgs, caps, 2);
  }
  // ======== technician sheet: everything needed to build the room on site ========
  Doc.prototype.imageGrid = function (imgs, caps, cols) {
    cols = cols || 2; const gap = 16, W = (PW - 2 * M - gap * (cols - 1)) / cols;
    for (let i = 0; i < imgs.length; i += cols) {
      const row = imgs.slice(i, i + cols), H = Math.max(...row.map(im => W * (im.height / im.width)));
      this.ensure(H + 44);
      row.forEach((im, k) => {
        const x = this.rtl ? PW - M - (k + 1) * W - k * gap : M + k * (W + gap), h = W * im.height / im.width;
        this.ctx.drawImage(im, x, this.y, W, h); this.ctx.strokeStyle = '#cbd5e1'; this.ctx.strokeRect(x, this.y, W, h);
        if (caps && caps[i + k]) { this.ctx.fillStyle = '#334155'; this.ctx.font = 'bold 18px ' + FONT; this.ctx.textAlign = 'center'; this.ctx.textBaseline = 'top'; this.ctx.fillText(caps[i + k], x + W / 2, this.y + h + 6); }
      });
      this.y += H + 40;
    }
  };
  const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1; const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)); return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy); };
  // the two nearest walls that are not parallel → "12 cm from AB · 45 cm from DA"
  function fromWalls(r, pts) {
    pts = Array.isArray(pts) ? pts : [pts];
    const W = G.walls(r), n = r.corners.length;
    const d = W.map((w, i) => ({ code: w.code, i, d: Math.min(...pts.map(p => segDist(p, r.corners[i], r.corners[(i + 1) % n]))), ang: Math.atan2(r.corners[(i + 1) % n].y - r.corners[i].y, r.corners[(i + 1) % n].x - r.corners[i].x) })).sort((a, b) => a.d - b.d);
    const first = d[0], second = d.find(x => Math.abs(Math.sin(x.ang - first.ang)) > 0.5) || d[1];
    return [first, second].filter(Boolean).map(x => ({ code: x.code, d: x.d }));
  }
  const fw = (r, p) => fromWalls(r, p).map(x => x.code + ': ' + G.fmtNum(x.d, 1)).join('  ·  ');
  const colHex = c => (c && c[0] === '#') ? c : ((root.Lights && root.Lights.KELVIN[c]) || {}).hex || '#ffd08a';
  const colTxt = c => (c && c[0] === '#') ? c : T(c + 'Light');
  const ltr = s => '\u2066' + s + '\u2069';

  // ceiling plan drawn to scale in the room's own frame, with dimension chains for every spot
  function ceilingCanvas(r, w, h) {
    const Lt = root.Lights, Cl = root.Ceil, f = Lt.frame(r), a = r.corners[0], b = r.corners[1];
    const L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const toUV = p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy });
    const pad = 150, s = Math.min((w - 2 * pad) / f.W, (h - 2 * pad) / f.H);
    const ox = (w - f.W * s) / 2 - f.u0 * s, oy = (h + f.H * s) / 2 + f.v0 * s;
    const X = p => { const q = toUV(p); return [ox + q.u * s, oy - q.v * s]; };
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    const poly = (pts, fill, stroke, lw, dash) => { x.beginPath(); pts.forEach((p, i) => { const [px, py] = X(p); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.closePath(); if (fill) { x.fillStyle = fill; x.fill('evenodd'); } if (stroke) { x.setLineDash(dash || []); x.strokeStyle = stroke; x.lineWidth = lw || 2; x.stroke(); x.setLineDash([]); } };
    poly(r.corners, '#f8fafc', '#0f172a', 6);
    // gypsum
    let ds = null; try { ds = Cl.design(r); } catch (e) { ds = null; }
    if (ds) for (const sl of ds.slabs) { x.beginPath(); [sl.outer].concat(sl.holes || []).forEach(pp => pp.forEach((p, i) => { const [px, py] = X(p); i ? x.lineTo(px, py) : x.moveTo(px, py); })); x.closePath(); x.fillStyle = sl.tablo ? 'rgba(148,163,184,.35)' : 'rgba(203,213,225,.55)'; x.fill('evenodd'); x.strokeStyle = '#64748b'; x.lineWidth = 2; x.stroke(); }
    // LED
    const path = (ln, closed) => { x.beginPath(); ln.forEach((p, i) => { const [px, py] = X(p); i ? x.lineTo(px, py) : x.moveTo(px, py); }); if (closed !== false) x.closePath(); };
    for (const cv of Cl.coves(r, ds || undefined)) { path(cv.line, true); x.save(); x.setLineDash([12, 7]); x.strokeStyle = colHex(cv.color || r.lights.strip.color); x.shadowColor = x.strokeStyle; x.shadowBlur = 10; x.lineWidth = 6; x.stroke(); x.restore(); }
    for (const pf of Cl.profiles(r, ds || undefined)) { path(pf.line, pf.closed); x.strokeStyle = '#334155'; x.lineWidth = 9; x.stroke(); x.save(); x.strokeStyle = colHex(pf.color || r.lights.profile.color); x.shadowColor = x.strokeStyle; x.shadowBlur = 8; x.lineWidth = 5; x.stroke(); x.restore(); }
    // walls & corners
    const W = G.walls(r), n = r.corners.length;
    x.font = 'bold 22px ' + FONT; x.textAlign = 'center'; x.textBaseline = 'middle';
    W.forEach((wl, i) => { const p = r.corners[i], q = r.corners[(i + 1) % n], [px, py] = X({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), [cx, cy] = X(G.centroid(r.corners)); const k = 26 / Math.hypot(px - cx, py - cy), tx = px - (px - cx) * k, ty = py - (py - cy) * k, lb = wl.code + ' ' + G.fmtNum(wl.length), tw = x.measureText(lb).width; x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(tx - tw / 2 - 5, ty - 14, tw + 10, 28); x.fillStyle = '#0f766e'; x.fillText(lb, tx, ty); });
    // spots
    const sp = Lt.allSpots(r), rS = Math.max(9, (r.lights.spots.size || 9) / 2 * s);
    const scol = colHex(r.lights.spots.color);
    sp.forEach(p => { const [px, py] = X(p); x.beginPath(); x.arc(px, py, rS, 0, Math.PI * 2); x.fillStyle = scol; x.fill(); x.strokeStyle = '#111827'; x.lineWidth = 2; x.stroke(); x.fillStyle = '#111827'; x.font = 'bold 15px ' + FONT; x.fillText(p.code || '', px, py - rS - 11); });
    // dimension chains (wall → spot → spot → wall) along both room axes
    const dimChain = (vals, horiz) => {
      const red = '#dc2626'; x.strokeStyle = red; x.fillStyle = red; x.lineWidth = 1.5; x.font = 'bold 15px ' + FONT;
      const base = horiz ? oy - f.v1 * s - 78 : ox + f.u1 * s + 78;
      for (let i = 0; i < vals.length; i++) {
        const t0 = vals[i], px = horiz ? ox + t0 * s : base, py = horiz ? base : oy - t0 * s;
        x.beginPath(); horiz ? (x.moveTo(px, py - 8), x.lineTo(px, py + 8)) : (x.moveTo(px - 8, py), x.lineTo(px + 8, py)); x.stroke();
        if (i) { const t1 = vals[i - 1], d = t0 - t1; const p0 = horiz ? [ox + t1 * s, base] : [base, oy - t1 * s];
          x.beginPath(); x.moveTo(p0[0], p0[1]); x.lineTo(px, py); x.stroke();
          x.save(); x.translate((p0[0] + px) / 2, (p0[1] + py) / 2); if (!horiz) x.rotate(-Math.PI / 2); x.fillText(G.fmtNum(d, 1), 0, -11); x.restore(); }
      }
      // guide lines from the chain to the spots
      x.setLineDash([4, 5]); x.strokeStyle = 'rgba(220,38,38,.35)';
      for (const t0 of vals.slice(1, -1)) { x.beginPath(); if (horiz) { x.moveTo(ox + t0 * s, base); x.lineTo(ox + t0 * s, oy - f.v0 * s); } else { x.moveTo(base, oy - t0 * s); x.lineTo(ox + f.u0 * s, oy - t0 * s); } x.stroke(); }
      x.setLineDash([]);
    };
    const uniq = arr => arr.sort((p, q) => p - q).filter((v, i, A) => !i || v - A[i - 1] > 1);
    if (sp.length) { const uv = sp.map(toUV); dimChain(uniq([f.u0, f.u1].concat(uv.map(q => q.u))), true); dimChain(uniq([f.v0, f.v1].concat(uv.map(q => q.v))), false); }
    // north arrow-ish legend
    x.textAlign = 'left'; x.fillStyle = '#475569'; x.font = '16px ' + FONT; x.fillText(T('ceilPlanLegend'), 20, h - 22);
    return c;
  }

  async function techRoom(doc, r, o, ctx, o3, rImg) {
    const t = ctx.t, Lt = root.Lights, Cl = root.Ceil, S = ctx.S, W = G.walls(r);
    // ---- 3D views ----
    const views = [], caps = [];
    if (o.vOut) [[30, 'viewNE'], [120, 'viewSE'], [210, 'viewSW'], [300, 'viewNW']].forEach(([az, k]) => { views.push({ kind: 'out', az }); caps.push(t('outside') + ' — ' + t(k)); });
    if (o.vTop) { views.push({ kind: 'top' }); caps.push(t('viewTop')); }
    if (o.vIn) W.forEach((wl, i) => { views.push({ kind: 'in', wall: i }); caps.push(t('inside') + ' — ' + t('facingWall') + ' ' + wl.code); });
    if (o.vCeil) { views.push({ kind: 'ceil' }); caps.push(t('inside') + ' — ' + t('lookUp')); }
    if (views.length && root.View3D && root.View3D.renderViews) {
      const urls = root.View3D.renderViews([rImg || r], Object.assign({}, o3, { lights: true }), 900, 640, views);
      const imgs = []; for (const u of urls) imgs.push(await loadImg(u));
      doc.heading('📷 ' + t('roomViews'), 2); doc.imageGrid(imgs, caps, 2);
    }
    // ---- paint & finishes ----
    if (o.tPaint) {
      doc.ensure(260); doc.heading('🎨 ' + t('finishes'), 2);
      const sw = [{ code: r.paintCode || '—', name: t('wallPaint'), color: r.wallColor || '#f5f0e6', role: t('walls') }, { code: r.ceilCode || '—', name: t('ceilColor'), color: r.ceilColor || '#ffffff', role: t('ceiling') }];
      doc.swatches(sw);
      const rows = [];
      if (r.floor) rows.push([t('floor'), (r.floor.pattern || '') + ' ' + G.fmtNum(r.floor.L) + '×' + G.fmtNum(r.floor.W) + ' cm', r.floor.color || '']);
      const tl = r.floorTile && (S.library.tiles || []).find(q => q.id === r.floorTile); if (tl) rows.push([t('floorTile'), tl.name + ' ' + G.fmtNum(tl.L) + '×' + G.fmtNum(tl.W), tl.color || '']);
      if (r.cladding && r.cladding.on) rows.push([t('cladding'), W.filter((_, i) => r.cladding.walls[i]).map(w => w.code).join(', ') + ' · ' + G.fmtNum(r.cladding.from) + '→' + G.fmtNum(r.cladding.to || r.height) + ' cm', r.cladding.pattern || '']);
      if (rows.length) doc.table([{ label: t('item'), w: 2 }, { label: t('details'), w: 4, num: 1 }, { label: t('color'), w: 2, num: 1 }], rows);
    }
    // ---- ceiling: lights & gypsum ----
    const sp = Lt.allSpots(r), covs = Cl ? Cl.coves(r) : [], profs = Cl ? Cl.profiles(r) : [];
    if (o.tLight && (sp.length || covs.length || profs.length || (r.ceilItems || []).length || (r.ceiling && r.ceiling.design !== 'none'))) {
      doc.newPage(); doc.heading('💡 ' + t('ceilPlan'), 2);
      doc.text(t('ceilPlanNote'), { size: 17, color: '#64748b' });
      doc.image(ceilingCanvas(r, 1100, 900), 1100, 900);
      if (sp.length) {
        const s = r.lights.spots;
        doc.text('• ' + t('spots') + ': ' + sp.length + ' · ' + t('color') + ': ' + colTxt(s.color) + ' · ' + t('shapeL') + ': ' + t(s.shape) + ' · Ø ' + G.fmtNum(s.size) + ' cm', { size: 19, color: '#334155' });
        const info = Lt.spots(r).info;
        if (info && info.mode === 'corners') doc.text('• ' + t('cornerSpots') + ': ' + info.corners + ' · ' + t('fromWall') + ' ' + G.fmtNum(info.margin) + ' cm' + (info.skipped.length ? ' · ' + t('exceptCorners') + ' ' + info.skipped.join(', ') : ''), { size: 19, color: '#334155' });
        if (info && info.mode === 'frame') doc.text('• ' + t('onGypBand') + ' · ' + t('fromWall') + ' ' + G.fmtNum(info.fromWall, 1) + ' cm · ' + t('gapBetween') + ' ≈ ' + G.fmtNum(info.gap, 1) + ' cm', { size: 19, color: '#334155' });
        { const ws = Lt.check(r); if (ws.length) { doc.text('⚠ ' + t('spotWarnTitle'), { size: 19, bold: true, color: '#b45309' }); ws.forEach(w => doc.text('   ' + w.code + ' — ' + t(w.key) + (w.v != null ? ' (' + G.fmtNum(w.v, 1) + ' cm)' : ''), { size: 17, color: '#b45309' })); } }
        if (info && info.mode === 'grid') doc.text('• ' + t('gapBetween') + ' ' + G.fmtNum(info.gapU, 1) + ' × ' + G.fmtNum(info.gapV, 1) + ' cm · ' + t('fromWall') + ' ' + G.fmtNum(info.edgeU, 1) + ' / ' + G.fmtNum(info.edgeV, 1) + ' cm', { size: 19, color: '#334155' });
        // gap to the nearest other spot
        const near = p => { let m = Infinity; for (const q of sp) if (q !== p) m = Math.min(m, G.dist(p, q)); return m; };
        doc.table([{ label: t('code'), w: 1.2 }, { label: t('fromWalls') + ' (cm)', w: 4, num: 1 }, { label: t('nearestSpot') + ' cm', w: 1.8, num: 1 }, { label: t('heightFloor'), w: 1.6, num: 1 }],
          sp.map(p => [(p.code || '') + (p.corner ? ' (' + p.corner + ')' : ''), fw(r, p), isFinite(near(p)) ? G.fmtNum(near(p), 1) : '—', G.fmtNum(p.h || (Cl ? Cl.heightAt(r, p) : r.height), 1)]), { size: 17 });
      }
      if (covs.length || profs.length) {
        const rows = covs.map(cv => [t('hiddenLight'), G.fmtNum(cv.length / 100, 2), colTxt(cv.color || r.lights.strip.color), cv.kind === 'cove' ? t('hidCove') : cv.kind === 'top' ? t('hidTop') : t('hidWall') + ' ' + G.fmtNum(r.lights.strip.offset || 15) + ' cm'])
          .concat(profs.map(pf => [t('engravedProfile'), G.fmtNum(pf.length / 100, 2), colTxt(pf.color || r.lights.profile.color), (pf.src === 'gyp' ? t('insetGyp') + ' ' + G.fmtNum(r.lights.profile.inset || 8) + ' cm' : pf.src === 'wall' ? t('offsetWall') + ' ' + G.fmtNum(r.lights.profile.offset || 30) + ' cm' : pf.src === 'tablo' ? t('tablos') : t('ledLine') + (pf.closed ? '' : ' (' + t('openLine') + ')')) + ' · ' + t('pt_' + (pf.type || 'trimless16')) + ' · ' + t('slotWidth') + ' ' + G.fmtNum(pf.width || 1.6) + (pf.lines > 1 ? ' · ×' + pf.lines : '')]));
        doc.table([{ label: 'LED', w: 2.4 }, { label: t('length') + ' m', w: 1.3, num: 1 }, { label: t('color'), w: 2, num: 1 }, { label: t('details'), w: 3.6, num: 1 }], rows, { size: 17 });
      }
    }
    if (o.tGyp && ((r.ceiling && r.ceiling.design !== 'none') || (r.ceilItems || []).length)) {
      doc.ensure(300); doc.heading('🔲 ' + t('gypsum'), 2);
      if (r.ceiling && r.ceiling.design !== 'none') doc.text('• ' + t('ceilDesign') + ': ' + t('cd_' + r.ceiling.design) + ' · ' + t('width') + ' ' + G.fmtNum(r.ceiling.width) + ' cm · ' + t('tabloDrop') + ' ' + G.fmtNum(r.ceiling.drop) + ' cm', { size: 19, color: '#334155' });
      if ((r.ceilItems || []).length) doc.table([{ label: '#', w: 0.8 }, { label: t('shape'), w: 1.6, num: 1 }, { label: t('size') + ' cm', w: 1.6, num: 1 }, { label: '↓ / ' + t('tabloThick'), w: 1.4, num: 1 }, { label: t('centerFrom') + ' (cm)', w: 3.4, num: 1 }, { label: 'LED', w: 1.4, num: 1 }],
        r.ceilItems.map((it, k) => ['T' + (k + 1), it.shape === 'custom' ? t('tb_custom') : t('tb_' + it.shape), ltr(G.fmtNum(it.w) + '×' + G.fmtNum(it.d)) + (it.rot ? ' ∠' + G.fmtNum(it.rot) + '°' : ''), G.fmtNum(it.drop) + ' / ' + G.fmtNum(it.thick), fw(r, { x: it.x, y: it.y }), it.led && it.led.on ? colTxt(it.led.color) : '—']), { size: 17 });
    }
    // ---- furniture & electrical ----
    if (o.tFurn && (r.furniture || []).length) {
      doc.ensure(240); doc.heading('🛋 ' + t('furnPositions'), 2);
      doc.table([{ label: t('furniture'), w: 2.4 }, { label: t('size') + ' cm', w: 2, num: 1 }, { label: t('fromWalls') + ' (cm)', w: 3.6, num: 1 }, { label: t('color'), w: 1.4, num: 1 }],
        r.furniture.map(f => [f.name || f.type, ltr(G.fmtNum(f.w) + '×' + G.fmtNum(f.d) + '×' + G.fmtNum(f.h || 0)) + (f.rot ? ' ∠' + G.fmtNum(f.rot) + '°' : ''), fw(r, D.furnCorners(f)), f.design ? (f.design.veneer || '') : (f.color || '')]), { size: 17 });
    }
    if (o.tSock && (r.sockets || []).length) {
      doc.ensure(240); doc.heading('🔌 ' + t('electric'), 2);
      doc.table([{ label: t('code'), w: 1.2 }, { label: t('kind'), w: 2.4, num: 1 }, { label: t('wall'), w: 1, num: 1 }, { label: t('fromRight'), w: 1.8, num: 1 }, { label: t('heightFloor'), w: 1.8, num: 1 }],
        r.sockets.map(so => [so.code || '', t('el_' + so.kind), W[so.wall] ? W[so.wall].code : '', G.fmtNum(so.right, 1), G.fmtNum(so.z, 1)]), { size: 17 });
    }
  }
  async function build(P, ctx) {
    const { S, t, orderedOpenings, codesFor } = ctx;
    CUR = S; T = t;
    const rtl = S.lang === 'ar', unit = S.unit, o = P.pdf;
    const rooms = P.rooms.filter(r => o.rooms[r.id] !== false);
    const doc = new Doc(rtl, P.name);
    const o3 = { walls: true, windows: o.windows, doors: o.doors, columns: !!o.colColored, labels: o.labels, ceiling: false, columnSize: S.colSize, colColor: S.colColor, colMode: S.colMode, lib: S.library, calc: P.calc, furniture: o.furnImg !== false, lightsOn: true };
    // what the pictures show: furniture the user switched off is left out of every 3D image
    const hideF = o.hideFurn || {}, imgRoom = r => Object.assign({}, r, { furniture: o.furnImg === false ? [] : (r.furniture || []).filter(f => !hideF[f.id]) });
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
    if (o.house3d && has3d && rooms.length) { await tick(); doc.ensure(860); doc.heading(t('optHouse3d'), 2); const img = await loadImg(root.View3D.render(rooms.map(imgRoom), o3, 1100, 720)); doc.image(img, 1100, 720); }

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
        const pfl = root.Lights && root.Lights.profile ? root.Lights.profile(r) : null; if (pfl) bits.push(t('engravedProfile') + ': ' + G.fmtNum(pfl.length / 100) + ' m · ' + lcName(r.lights.profile.color));
        if (st) bits.push(t('hiddenLight') + ': LED ' + G.fmtNum(st.length / 100) + ' m · ' + t('profileLen') + ' ' + G.fmtNum(st.profileLength / 100) + ' m · ' + lcName(r.lights.strip.color));
        bits.forEach(b => doc.text('• ' + b, { size: 19, color: '#334155' }));
        if ((r.furniture || []).length) doc.table([{ label: t('furniture'), w: 3 }, { label: t('size') + ' cm', w: 3, num: 1 }, { label: t('color'), w: 2, num: 1 }], r.furniture.map(f => [f.name, G.fmtNum(f.w) + '×' + G.fmtNum(f.d) + '×' + G.fmtNum(f.h), f.color]), { size: 17 });
      }
      if (o.roomPlans) doc.image(planCanvas([r], 1000, 700, unit, t), 1000, 700);
      if (o.room3d && has3d) { const img = await loadImg(root.View3D.render([imgRoom(r)], o3, 1000, 640)); doc.image(img, 1000, 640); }
      if (has3d || o.tLight) await techRoom(doc, r, o, ctx, o3, imgRoom(r));
      proPages(doc, r, o, t);
      if (o.variants && has3d) await variantPages(doc, r, t, o3);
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

    if (o.photos) await photoPages(doc, rooms, t);
    doc.finish(t);
    return output(doc, ctx.format, P.name || t('reportTitle'), rtl);
  }
  // one set of pages → PDF or a self-contained HTML page (opens in any browser, prints like the PDF)
  function output(doc, fmt, title, rtl) {
    if (fmt === 'png') { // all pages stacked in one tall picture
      const w = doc.pages[0].width, hs = doc.pages.map(c => c.height), H = Math.min(32000, hs.reduce((a, b) => a + b, 0)), big = document.createElement('canvas'); big.width = w; big.height = H;
      const x = big.getContext('2d'); let y = 0; doc.pages.forEach(c => { x.drawImage(c, 0, y); y += c.height; });
      return new Promise(res => big.toBlob(res, 'image/png'));
    }
    if (fmt === 'html') {
      const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const pages = doc.pages.map((c, i) => `<section class="pg"><img alt="${i + 1}" src="${c.toDataURL('image/jpeg', 0.88)}"></section>`).join('\n');
      const html = `<!DOCTYPE html><html lang="${rtl ? 'ar' : 'en'}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#e2e8f0;font-family:system-ui,Tahoma,Arial,sans-serif}header{position:sticky;top:0;background:#0f766e;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;z-index:2}header b{flex:1}button{border:0;border-radius:8px;padding:8px 14px;background:#fff;color:#0f766e;font-weight:700}
.pg{max-width:900px;margin:14px auto;background:#fff;box-shadow:0 2px 12px #0002}.pg img{display:block;width:100%;height:auto}@media print{header{display:none}body{background:#fff}.pg{margin:0;box-shadow:none;page-break-after:always;max-width:none}}</style></head>
<body><header><b>${esc(title)} — MHM Plan</b><span>${doc.pages.length}</span><button onclick="print()">🖨</button></header>
${pages}</body></html>`;
      return new Blob([html], { type: 'text/html' });
    }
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
    return output(doc, ctx.format, title + ' — ' + t('forCarpenter'), rtl);
  }
  root.Report = { build, buildCarpenter, buildQuote, buildStatement, Doc, planCanvas, output, loadImg, proPages, ceilingCanvas, ceilingShop };
})(window);

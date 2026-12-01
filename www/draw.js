// MHM Plan — 2D drawing of plans and wall elevations on a canvas (screen and PDF share this code)
(function (root) {
  'use strict';
  const G = root.Geom;

  const COLS = ['#f59e0b', '#22c55e', '#3b82f6', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#eab308', '#6366f1', '#f97316'];
  const PAL = {
    dark: { bg: '#0b1220', grid: '#162034', grid2: '#1e2b45', wall: '#cbd5e1', wallSel: '#38bdf8', floor: 'rgba(56,189,248,0.06)', floorSel: 'rgba(56,189,248,0.16)',
      text: '#e2e8f0', dim: '#fbbf24', label: '#f472b6', win: '#7dd3fc', door: '#fb923c', muted: '#94a3b8' },
    light: { bg: '#ffffff', grid: '#eef2f7', grid2: '#dfe6ef', wall: '#1e293b', wallSel: '#0369a1', floor: 'rgba(14,116,144,0.05)', floorSel: 'rgba(14,116,144,0.14)',
      text: '#0f172a', dim: '#b45309', label: '#be185d', win: '#0284c7', door: '#c2410c', muted: '#64748b' },
  };

  // view: { scale (px per cm), ox, oy (screen px of world 0,0) }  world y-up → screen y-down
  const toS = (v, p) => ({ x: v.ox + p.x * v.scale, y: v.oy - p.y * v.scale });
  const toW = (v, s) => ({ x: (s.x - v.ox) / v.scale, y: (v.oy - s.y) / v.scale });

  function bounds(rooms, pad) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rooms) for (const p of G.offsetPoly(r.corners, (r.wallT || 0))) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    if (!isFinite(x0)) return { x0: -200, y0: -200, x1: 600, y1: 500 };
    pad = pad || 0;
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  }
  function fitView(rooms, w, h, pad) {
    const b = bounds(rooms, pad == null ? 80 : pad);
    const scale = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
    return { scale, ox: w / 2 - (b.x0 + b.x1) / 2 * scale, oy: h / 2 + (b.y0 + b.y1) / 2 * scale };
  }

  function drawGrid(ctx, v, w, h, pal, step) {
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
    let s = step || 10; while (s * v.scale < 8) s *= 5;
    const big = s * 10;
    const tl = toW(v, { x: 0, y: 0 }), br = toW(v, { x: w, y: h });
    ctx.lineWidth = 1;
    for (const [st, col] of [[s, pal.grid], [big, pal.grid2]]) {
      ctx.strokeStyle = col; ctx.beginPath();
      for (let x = Math.floor(tl.x / st) * st; x <= br.x; x += st) { const sx = Math.round(toS(v, { x, y: 0 }).x) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
      for (let y = Math.floor(br.y / st) * st; y <= tl.y; y += st) { const sy = Math.round(toS(v, { x: 0, y }).y) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(w, sy); }
      ctx.stroke();
    }
  }

  function pathPoly(ctx, v, pts) {
    pts.forEach((p, i) => { const s = toS(v, p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    ctx.closePath();
  }

  function pill(ctx, text, x, y, fg, bg, font) {
    ctx.font = font; const w = ctx.measureText(text).width + 8, h = parseFloat((font.match(/(\d+(?:\.\d+)?)px/) || [0, 12])[1]) + 8;
    ctx.fillStyle = bg; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 4); else ctx.rect(x - w / 2, y - h / 2, w, h);
    ctx.fill(); ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5);
    return { x: x - w / 2, y: y - h / 2, w, h };
  }

  // opts: { pal, selectedId, dims, unit, labels, openings, names, hit:[] (collect wall-length label boxes), fontScale }
  function drawRooms(ctx, v, rooms, opts) {
    const pal = opts.pal, fs = opts.fontScale || 1;
    const F = n => Math.round(n * fs) + 'px system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif';
    // floors
    for (const r of rooms) {
      ctx.beginPath(); pathPoly(ctx, v, r.corners);
      ctx.fillStyle = r.id === opts.selectedId ? pal.floorSel : pal.floor; ctx.fill();
      if (r.floorColor && opts.floorColors !== false) { ctx.globalAlpha = 0.28; ctx.fillStyle = r.floorColor; ctx.fill(); ctx.globalAlpha = 1; }
    }
    // walls (band between inner face and outer face)
    for (const r of rooms) {
      const t = r.wallT || 0, sel = r.id === opts.selectedId;
      const outer = G.offsetPoly(r.corners, t);
      ctx.beginPath(); pathPoly(ctx, v, outer); pathPoly(ctx, v, r.corners.slice().reverse());
      ctx.fillStyle = sel ? pal.wallSel : pal.wall; ctx.globalAlpha = 0.85; ctx.fill('evenodd'); ctx.globalAlpha = 1;
      ctx.lineWidth = sel ? 2 : 1.2; ctx.strokeStyle = sel ? pal.wallSel : pal.wall;
      ctx.beginPath(); pathPoly(ctx, v, r.corners); ctx.stroke();
      // openings
      if (opts.openings !== false) drawOpenings(ctx, v, r, pal);
    }
    // columns at every corner (to scale, uniform or distinct colours)
    if (opts.columns !== false) {
      let gi = 0;
      for (const r of rooms) {
        const t = r.wallT || 0, outer = G.offsetPoly(r.corners, t), W = G.walls(r);
        r.corners.forEach((p, i) => {
          const q = outer[i] || p, c = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
          const size = Math.max(t, opts.colSize || 30), w = W[i], ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
          const sc = toS(v, c), half = size * v.scale / 2;
          ctx.save(); ctx.translate(sc.x, sc.y); ctx.rotate(-ang);
          ctx.fillStyle = opts.colMode === 'distinct' ? COLS[gi % COLS.length] : (opts.colColor || '#f59e0b');
          ctx.fillRect(-half, -half, half * 2, half * 2);
          ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeRect(-half, -half, half * 2, half * 2);
          ctx.beginPath(); ctx.moveTo(-half, -half); ctx.lineTo(half, half); ctx.moveTo(half, -half); ctx.lineTo(-half, half); ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
          ctx.restore(); gi++;
        });
      }
    }
    // furniture (floor view only)
    if (opts.furniture !== false && !opts.ceilingView) for (const r of rooms) for (const f of r.furniture || []) drawFurniture(ctx, v, f, pal, fs, opts);
    // gypsum ceiling design outlines (ceiling view)
    if (opts.ceilingView) for (const r of rooms) drawCeiling(ctx, v, r, pal);
    // sockets / switches
    if (!opts.ceilingView && opts.sockets !== false) for (const r of rooms) drawSockets(ctx, v, r, fs);
    // selected opening: dimension chain along its wall
    if (opts.selOp) { const r = rooms.find(x => x.id === opts.selOp.roomId); const op = r && r.openings.find(o => o.id === opts.selOp.id); if (op) opDims(ctx, v, r, op, pal, opts); }
    // ceiling lighting layer
    if (opts.lights !== false && root.Lights) for (const r of rooms) {
      const st = root.Lights.strip(r);
      if (st) { ctx.beginPath(); pathPoly(ctx, v, st.line); ctx.setLineDash([8, 5]); ctx.strokeStyle = (root.Lights.KELVIN[r.lights.strip.color] || {}).hex || '#ffd08a'; ctx.lineWidth = 3; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0; ctx.setLineDash([]); }
      const sp = root.Lights.spots(r); if (!sp.pts.length) continue;
      const showCodes = opts.ceilingView || opts.selectedId === r.id;
      const k = (root.Lights.KELVIN[r.lights.spots.color] || {}).hex || '#ffd08a', rad = Math.max(4, (r.lights.spots.size || 9) * v.scale / 2);
      for (const p of sp.pts) {
        const s0 = toS(v, p);
        ctx.beginPath(); if (r.lights.spots.shape === 'square') ctx.rect(s0.x - rad, s0.y - rad, rad * 2, rad * 2); else ctx.arc(s0.x, s0.y, rad, 0, 7);
        ctx.fillStyle = k; ctx.shadowColor = k; ctx.shadowBlur = 10; ctx.fill(); ctx.shadowBlur = 0; ctx.lineWidth = 1.2; ctx.strokeStyle = '#78350f'; ctx.stroke();
        if (showCodes && p.code) { ctx.font = 'bold ' + Math.round(9 * fs) + 'px system-ui'; ctx.fillStyle = pal.text; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(p.code, s0.x, s0.y + rad + 2); }
      }
      // spacing dimensions between the first spots (ceiling view)
      if (opts.ceilingView && sp.info && sp.info.mode === 'grid' && sp.pts.length > 1) {
        const a = sp.pts[0], row = sp.pts.filter(q => q.row === a.row), col = sp.pts.filter(q => q.col === a.col);
        if (row[1]) { const s1 = toS(v, row[0]), s2 = toS(v, row[1]); pill(ctx, root.Geom.fmtNum(sp.info.gapU, 1), (s1.x + s2.x) / 2, (s1.y + s2.y) / 2 - 12, '#111827', '#fde68a', 'bold ' + Math.round(10 * fs) + 'px system-ui'); }
        if (col[1]) { const s1 = toS(v, col[0]), s2 = toS(v, col[1]); pill(ctx, root.Geom.fmtNum(sp.info.gapV, 1), (s1.x + s2.x) / 2 + 18, (s1.y + s2.y) / 2, '#111827', '#fde68a', 'bold ' + Math.round(10 * fs) + 'px system-ui'); }
      }
    }
    // labels: corners, wall lengths, names
    for (const r of rooms) {
      const t = r.wallT || 0, W = G.walls(r), sel = r.id === opts.selectedId;
      if (opts.dims !== false) {
        W.forEach((w, i) => {
          const n = G.outward(w.a, w.b), mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
          const off = t + 14 / v.scale * fs + 6 / v.scale;
          const pIn = toS(v, { x: mid.x - n.x * (10 / v.scale) * fs * 1.4, y: mid.y - n.y * (10 / v.scale) * fs * 1.4 });
          const pOut = toS(v, { x: mid.x + n.x * off, y: mid.y + n.y * off });
          const txt = G.fmtLen(w.length, opts.unit);
          const box = pill(ctx, txt, pOut.x, pOut.y, '#111827', pal.dim, 'bold ' + F(11));
          if (opts.hit) opts.hit.push({ roomId: r.id, wall: i, box });
          ctx.fillStyle = pal.muted; ctx.font = F(10); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(w.code, pIn.x, pIn.y);
        });
      }
      if (opts.labels !== false) {
        const inner = G.offsetPoly(r.corners, -(20 / v.scale) * fs);
        r.corners.forEach((p, i) => {
          const s = toS(v, inner[i] || p);
          ctx.font = 'bold ' + F(12); const lw = Math.max(22 * fs, ctx.measureText(r.labels[i]).width + 10); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(s.x - lw / 2, s.y - 11 * fs, lw, 22 * fs, 11 * fs); else ctx.arc(s.x, s.y, 11 * fs, 0, Math.PI * 2); ctx.fillStyle = pal.label; ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = 'bold ' + F(12); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(r.labels[i], s.x, s.y + 0.5);
          if (opts.labelHit) opts.labelHit.push({ roomId: r.id, i, x: s.x, y: s.y });
          if (sel && opts.handles) { const c = toS(v, p); ctx.beginPath(); ctx.arc(c.x, c.y, 10, 0, Math.PI * 2); ctx.strokeStyle = pal.wallSel; ctx.lineWidth = 3; ctx.fillStyle = pal.bg; ctx.fill(); ctx.stroke(); }
        });
      }
      if (opts.names !== false) {
        const c = toS(v, G.centroid(r.corners));
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.text; ctx.font = 'bold ' + F(13); ctx.fillText(r.name, c.x, c.y - 9 * fs);
        ctx.fillStyle = pal.muted; ctx.font = F(11); ctx.fillText(G.fmtNum(G.area(r.corners) / 10000) + ' m²', c.x, c.y + 8 * fs);
      }
    }
  }

  function furnCorners(f) {
    const a = (f.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), hw = f.w / 2, hd = f.d / 2;
    return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({ x: f.x + x * c - y * s, y: f.y + x * s + y * c }));
  }
  function drawFurniture(ctx, v, f, pal, fs, opts) {
    const P = furnCorners(f);
    ctx.beginPath(); pathPoly(ctx, v, P);
    ctx.fillStyle = f.color || '#a78bfa'; ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1;
    const img = opts.imgCache && f.photo && opts.imgCache(f.photo);
    if (img && img.complete && img.naturalWidth) {
      const c = toS(v, { x: f.x, y: f.y }), w = f.w * v.scale, h = f.d * v.scale;
      ctx.save(); ctx.beginPath(); pathPoly(ctx, v, P); ctx.clip(); ctx.translate(c.x, c.y); ctx.rotate(-(f.rot || 0) * Math.PI / 180);
      ctx.globalAlpha = 0.85; ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore(); ctx.globalAlpha = 1;
    }
    ctx.lineWidth = f.id === opts.selFurn ? 3 : 1.5; ctx.strokeStyle = f.id === opts.selFurn ? pal.wallSel : '#1f2937'; ctx.beginPath(); pathPoly(ctx, v, P); ctx.stroke();
    const c = toS(v, { x: f.x, y: f.y });
    if (Math.min(f.w, f.d) * v.scale > 24) { ctx.font = 'bold ' + Math.round(11 * fs) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#111827'; ctx.fillText(f.name, c.x, c.y - 6 * fs); ctx.font = Math.round(9 * fs) + 'px system-ui'; ctx.fillText(Math.round(f.w) + '×' + Math.round(f.d), c.x, c.y + 7 * fs); }
  }

  function drawCeiling(ctx, v, r, pal) {
    const c = r.ceiling || {}; if (!c.design || c.design === 'none') return;
    const w = c.width || 60, line = (pts, dash) => { ctx.beginPath(); pathPoly(ctx, v, pts); ctx.setLineDash(dash || []); ctx.lineWidth = 2; ctx.strokeStyle = pal.wallSel; ctx.stroke(); ctx.setLineDash([]); };
    const fill = (pts, a) => { ctx.beginPath(); pathPoly(ctx, v, r.corners); pathPoly(ctx, v, pts.slice().reverse()); ctx.globalAlpha = a; ctx.fillStyle = pal.wallSel; ctx.fill('evenodd'); ctx.globalAlpha = 1; };
    const ins = k => G.offsetPoly(r.corners, -k);
    if (['frame', 'double', 'rect'].includes(c.design)) { fill(ins(w), 0.18); line(ins(w)); }
    if (c.design === 'double') line(ins(w * 1.5), [6, 4]);
    if (c.design === 'rect') line(ins(w + 12), [3, 3]);
    if (c.design === 'island') { ctx.beginPath(); pathPoly(ctx, v, ins(w)); ctx.globalAlpha = 0.2; ctx.fillStyle = pal.wallSel; ctx.fill(); ctx.globalAlpha = 1; line(ins(w)); }
    if (c.design === 'circle') { const cen = G.centroid(r.corners), f = root.Lights.frame(r), R = Math.max(30, Math.min(f.W, f.H) / 2 - w), s0 = toS(v, cen); ctx.beginPath(); ctx.arc(s0.x, s0.y, R * v.scale, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = pal.wallSel; ctx.stroke(); }
    if (c.design === 'grooves') { const f = root.Lights.frame(r), n = Math.max(2, Math.round(f.W / 80)); for (let i = 1; i < n; i++) { const a = toS(v, f.toW(f.u0 + i * f.W / n, f.v0 + 10)), b = toS(v, f.toW(f.u0 + i * f.W / n, f.v1 - 10)); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineWidth = 2; ctx.strokeStyle = pal.wallSel; ctx.stroke(); } }
  }
  function drawSockets(ctx, v, r, fs) {
    const W = G.walls(r);
    for (const so of r.sockets || []) {
      const w = W[so.wall]; if (!w) continue;
      const u = { x: (w.b.x - w.a.x) / w.length, y: (w.b.y - w.a.y) / w.length }, n = G.outward(w.a, w.b);
      const p = { x: w.a.x + u.x * so.right - n.x * 8 / v.scale, y: w.a.y + u.y * so.right - n.y * 8 / v.scale }, s0 = toS(v, p);
      ctx.beginPath(); ctx.arc(s0.x, s0.y, 6 * fs, 0, 7); ctx.fillStyle = '#7c3aed'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = 'bold ' + Math.round(8 * fs) + 'px system-ui'; ctx.fillStyle = '#7c3aed'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(so.code || '', s0.x, s0.y - 7 * fs);
    }
  }
  function opDims(ctx, v, r, op, pal, opts) {
    const w = G.walls(r)[op.wall]; if (!w) return;
    const u = { x: (w.b.x - w.a.x) / w.length, y: (w.b.y - w.a.y) / w.length }, n = G.outward(w.a, w.b), off = -26 / v.scale;
    const P = k => toS(v, { x: w.a.x + u.x * k + n.x * off, y: w.a.y + u.y * k + n.y * off });
    const seg = (k0, k1, txt, col) => { const a = P(k0), b = P(k1); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); for (const q of [a, b]) { ctx.beginPath(); ctx.arc(q.x, q.y, 3, 0, 7); ctx.fillStyle = col; ctx.fill(); } return pill(ctx, txt, (a.x + b.x) / 2, (a.y + b.y) / 2, '#fff', col, 'bold 12px system-ui'); };
    const codes = opts.opCodes || { right: 'R', left: 'L' };
    const hb = [];
    hb.push({ k: 'right', box: seg(0, op.right, codes.right + ' ' + G.fmtNum(op.right, 1), '#0ea5e9') });
    hb.push({ k: 'width', box: seg(op.right, op.right + op.width, '↔ ' + G.fmtNum(op.width, 1), op.kind === 'door' ? '#ea580c' : '#0284c7') });
    hb.push({ k: 'left', box: seg(op.right + op.width, w.length, codes.left + ' ' + G.fmtNum(op.left, 1), '#0ea5e9') });
    if (opts.opHit) opts.opHit.push(...hb);
    void pal;
  }

  function drawOpenings(ctx, v, r, pal) {
    const t = r.wallT || 0, W = G.walls(r);
    for (const op of r.openings || []) {
      const w = W[op.wall]; if (!w) continue;
      const u = { x: (w.b.x - w.a.x) / w.length, y: (w.b.y - w.a.y) / w.length }, n = G.outward(w.a, w.b);
      const p0 = { x: w.a.x + u.x * op.right, y: w.a.y + u.y * op.right }, p1 = { x: p0.x + u.x * op.width, y: p0.y + u.y * op.width };
      const q0 = { x: p0.x + n.x * t, y: p0.y + n.y * t }, q1 = { x: p1.x + n.x * t, y: p1.y + n.y * t };
      ctx.beginPath(); pathPoly(ctx, v, [p0, p1, q1, q0]); ctx.fillStyle = pal.bg; ctx.fill();
      ctx.strokeStyle = op.kind === 'door' ? pal.door : pal.win; ctx.lineWidth = 1.5;
      if (op.kind === 'window') {
        ctx.stroke();
        const m0 = toS(v, { x: p0.x + n.x * t / 2, y: p0.y + n.y * t / 2 }), m1 = toS(v, { x: p1.x + n.x * t / 2, y: p1.y + n.y * t / 2 });
        ctx.beginPath(); ctx.moveTo(m0.x, m0.y); ctx.lineTo(m1.x, m1.y); ctx.lineWidth = 2.5; ctx.stroke();
      } else {
        // leaf + swing arc into the room, hinged at p0
        const leaf = { x: p0.x - n.x * op.width, y: p0.y - n.y * op.width };
        const s0 = toS(v, p0), s1 = toS(v, leaf), s2 = toS(v, p1);
        ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.lineTo(s1.x, s1.y); ctx.stroke();
        const a1 = Math.atan2(s1.y - s0.y, s1.x - s0.x), a2 = Math.atan2(s2.y - s0.y, s2.x - s0.x);
        let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        ctx.beginPath(); ctx.setLineDash([4, 3]); ctx.arc(s0.x, s0.y, op.width * v.scale, a1, a2, d < 0); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  // ---------- elevation (one wall seen from inside the room) ----------
  // In the picture the wall's LEFT end (corner i+1) is on the left, RIGHT end (corner i) on the right.
  function drawElevation(ctx, w, h, room, wallIdx, opts) {
    opts = opts || {};
    const pal = opts.pal || PAL.light, unit = opts.unit || 'cm';
    const W = G.walls(room)[wallIdx]; if (!W) return;
    const L = W.length, H = room.height;
    const fs = opts.fontScale || 1, F = n => Math.round(n * fs) + 'px system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif';
    const nOps = (room.openings || []).filter(o => o.wall === wallIdx).length;
    const padL = 70 * fs, padR = 70 * fs, padT = 40 * fs, padB = (96 + 30 * Math.max(0, nOps - 1)) * fs;
    const sc = Math.min((w - padL - padR) / L, (h - padT - padB) / H);
    const X0 = padL + ((w - padL - padR) - L * sc) / 2, Y0 = padT + ((h - padT - padB) - H * sc) / 2 + H * sc; // floor line y
    const X = u => X0 + u * sc, Y = z => Y0 - z * sc;
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pal.floor; ctx.fillRect(X(0), Y(H), L * sc, H * sc);
    ctx.strokeStyle = pal.wall; ctx.lineWidth = 2; ctx.strokeRect(X(0), Y(H), L * sc, H * sc);
    ctx.font = F(10); ctx.fillStyle = pal.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((opts.ceilText || 'Ceiling'), X(L / 2), Y(H) - 10 * fs);
    // corner letters (left = to, right = from)
    pill(ctx, W.to, X(0), Y(0) + 16 * fs, '#fff', pal.label, 'bold ' + F(12));
    pill(ctx, W.from, X(L), Y(0) + 16 * fs, '#fff', pal.label, 'bold ' + F(12));
    // overall length
    dimH(ctx, X(0), X(L), Y(0) + (68 + 30 * Math.max(0, nOps - 1)) * fs, W.code + ' = ' + G.fmtLen(L, unit), pal.text, fs);
    dimV(ctx, X(L) + 40 * fs, Y(0), Y(H), G.fmtLen(H, unit), pal.text, fs);

    const counters = { window: 0, door: 0 };
    const sorted = (root.App && root.App.orderedOpenings) ? root.App.orderedOpenings(room, wallIdx) : (room.openings || []).filter(o => o.wall === wallIdx);
    sorted.forEach((op, k) => {
      const n = ++counters[op.kind];
      const codes = G.openingCodes(op.kind, W.code, n);
      const xl = L - op.right - op.width; // left edge in picture coords
      const col = op.kind === 'door' ? pal.door : pal.win;
      const hi = opts.highlight && op.id === opts.highlight;
      ctx.fillStyle = op.kind === 'door' ? 'rgba(251,146,60,0.25)' : 'rgba(125,211,252,0.3)';
      ctx.fillRect(X(xl), Y(op.bottom + op.height), op.width * sc, op.height * sc);
      ctx.strokeStyle = col; ctx.lineWidth = hi ? 3 : 1.5; ctx.strokeRect(X(xl), Y(op.bottom + op.height), op.width * sc, op.height * sc);
      if (op.kind === 'window') { ctx.beginPath(); ctx.moveTo(X(xl + op.width / 2), Y(op.bottom)); ctx.lineTo(X(xl + op.width / 2), Y(op.bottom + op.height)); ctx.lineWidth = 1; ctx.stroke(); }
      pill(ctx, codes.name, X(xl + op.width / 2), Y(op.bottom + op.height / 2), '#fff', col, 'bold ' + F(10));
      // horizontal chain under the floor line
      const yy = Y(0) + (44 + k * 30) * fs;
      const tc = hi ? pal.dim : pal.text;
      dimH(ctx, X(0), X(xl), yy, codes.left + ' ' + G.fmtNum(op.left, 1), tc, fs);
      dimH(ctx, X(xl), X(xl + op.width), yy - 16 * fs, G.fmtNum(op.width, 1), tc, fs);
      dimH(ctx, X(xl + op.width), X(L), yy, codes.right + ' ' + G.fmtNum(op.right, 1), tc, fs);
      // vertical chain beside the opening
      const vx = X(xl) - 14 * fs;
      if (op.top > 0.5) dimV(ctx, vx, Y(op.bottom + op.height), Y(H), '↑' + G.fmtNum(op.top, 1), tc, fs);
      dimV(ctx, X(xl + op.width) + 14 * fs, Y(op.bottom), Y(op.bottom + op.height), G.fmtNum(op.height, 1), tc, fs);
      if (op.bottom > 0.5) dimV(ctx, vx, Y(0), Y(op.bottom), '↓' + G.fmtNum(op.bottom, 1), tc, fs);
    });
    for (const so of (room.sockets || []).filter(x => x.wall === wallIdx)) {
      const x = X(L - so.right), y = Y(so.z); ctx.fillStyle = '#7c3aed'; ctx.fillRect(x - 6 * fs, y - 6 * fs, 12 * fs, 12 * fs);
      ctx.fillStyle = pal.text; ctx.font = 'bold ' + Math.round(9 * fs) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText((so.code || '') + ' ↑' + G.fmtNum(so.z, 0), x, y - 8 * fs);
    }
    if (opts.caption) { ctx.fillStyle = pal.muted; ctx.font = F(10); ctx.textAlign = 'center'; ctx.fillText(opts.caption, w / 2, h - 10 * fs); }
  }
  function dimH(ctx, x0, x1, y, text, col, fs) {
    if (Math.abs(x1 - x0) < 2) return;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.moveTo(x0, y - 5); ctx.lineTo(x0, y + 5); ctx.moveTo(x1, y - 5); ctx.lineTo(x1, y + 5); ctx.stroke();
    ctx.font = Math.round(10 * fs) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(text, (x0 + x1) / 2, y - 2);
  }
  function dimV(ctx, x, y0, y1, text, col, fs) {
    if (Math.abs(y1 - y0) < 2) return;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.moveTo(x - 5, y0); ctx.lineTo(x + 5, y0); ctx.moveTo(x - 5, y1); ctx.lineTo(x + 5, y1); ctx.stroke();
    ctx.save(); ctx.translate(x - 3, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2);
    ctx.font = Math.round(10 * fs) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(text, 0, 0); ctx.restore();
  }

  root.Draw = { PAL, COLS, furnCorners, toS, toW, bounds, fitView, drawGrid, drawRooms, drawElevation, pill };
})(window);

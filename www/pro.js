// MHM Plan — site-work tools: gypsum board cut plan, metal frame, lighting circuits & drivers (pure functions)
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const G = node ? require('./geom.js') : root.Geom;
  const Lt = () => node ? require('./lights.js') : root.Lights;
  const Cl = () => node ? require('./ceiling.js') : root.Ceil;
  const r1 = x => Math.round(x * 10) / 10;

  // room box aligned with its first wall: u along AB, v away from AB
  function axes(room) {
    const a = room.corners[0], b = room.corners[1], L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const toUV = p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy });
    const toW = (u, v) => ({ x: a.x + ux * u + vx * v, y: a.y + uy * u + vy * v });
    const loc = room.corners.map(toUV);
    const u0 = Math.min(...loc.map(p => p.u)), u1 = Math.max(...loc.map(p => p.u)), v0 = Math.min(...loc.map(p => p.v)), v1 = Math.max(...loc.map(p => p.v));
    return { toUV, toW, loc, u0, u1, v0, v1, W: u1 - u0, H: v1 - v0 };
  }
  // where a straight line (in u,v) crosses the room: list of [from, to] inside segments
  function cut(loc, along, at) { // along 'u' → line v = at
    const xs = [];
    for (let i = 0; i < loc.length; i++) {
      const p = loc[i], q = loc[(i + 1) % loc.length];
      const pa = along === 'u' ? p.v : p.u, qa = along === 'u' ? q.v : q.u, pb = along === 'u' ? p.u : p.v, qb = along === 'u' ? q.u : q.v;
      if ((pa > at) !== (qa > at)) xs.push(pb + (at - pa) / (qa - pa) * (qb - pb));
    }
    xs.sort((x, y) => x - y); const out = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 1) out.push([xs[i], xs[i + 1]]);
    return out;
  }
  const evenly = (a, b, gap, edge) => { const span = b - a - 2 * edge; if (span <= 0) return [(a + b) / 2]; const n = Math.max(1, Math.ceil(span / gap)); return Array.from({ length: n + 1 }, (_, i) => a + edge + span * i / n); };

  // ---------- gypsum boards: laying plan on the ceiling, cut pieces, sheets ----------
  function boards(room, o) {
    o = Object.assign({ L: 240, W: 120, dir: 0, stagger: true, waste: 5 }, o || {});
    const A = axes(room), inside = (u, v) => G.pointInPoly(A.toW(u, v), room.corners);
    const along = o.dir ? 'v' : 'u', span = o.dir ? A.H : A.W, cross = o.dir ? A.W : A.H, s0 = o.dir ? A.v0 : A.u0, c0 = o.dir ? A.u0 : A.v0;
    const pieces = []; const rows = Math.ceil(cross / o.W - 1e-6);
    for (let j = 0; j < rows; j++) {
      const off = o.stagger && j % 2 ? o.L / 2 : 0, cols = Math.ceil((span + off) / o.L - 1e-6);
      for (let i = 0; i < cols; i++) {
        let a0 = s0 - off + i * o.L, a1 = a0 + o.L; const b0 = c0 + j * o.W, b1 = b0 + o.W;
        a0 = Math.max(a0, s0); a1 = Math.min(a1, s0 + span); const bb0 = b0, bb1 = Math.min(b1, c0 + cross);
        if (a1 - a0 < 0.5 || bb1 - bb0 < 0.5) continue;
        // sample the cell to see how much of it is inside the room
        const nx = 16, ny = 8; let n = 0, mna = Infinity, mxa = -Infinity, mnb = Infinity, mxb = -Infinity;
        for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
          const a = a0 + (x + 0.5) * (a1 - a0) / nx, b = bb0 + (y + 0.5) * (bb1 - bb0) / ny, uu = o.dir ? b : a, vv = o.dir ? a : b;
          if (inside(uu, vv)) { n++; mna = Math.min(mna, a); mxa = Math.max(mxa, a); mnb = Math.min(mnb, b); mxb = Math.max(mxb, b); }
        }
        if (!n) continue;
        const da = (a1 - a0) / nx / 2, db = (bb1 - bb0) / ny / 2;
        const pa0 = Math.max(a0, mna - da), pa1 = Math.min(a1, mxa + da), pb0 = Math.max(bb0, mnb - db), pb1 = Math.min(bb1, mxb + db);
        const full = n === nx * ny && Math.abs((a1 - a0) - o.L) < 0.5 && Math.abs((bb1 - bb0) - o.W) < 0.5;
        const len = r1(pa1 - pa0), wid = r1(pb1 - pb0), frac = n / (nx * ny);
        const corners = [[pa0, pb0], [pa1, pb0], [pa1, pb1], [pa0, pb1]].map(([a, b]) => o.dir ? A.toW(b, a) : A.toW(a, b));
        pieces.push({ row: j + 1, col: i + 1, full, len: full ? o.L : len, wid: full ? o.W : wid, area: (pa1 - pa0) * (pb1 - pb0) * frac, notRect: frac < 0.98 && !full, corners });
      }
    }
    pieces.forEach((p, i) => { p.no = i + 1; });
    // cut pieces packed onto sheets (shelf packing), so off-cuts get reused
    const cuts = pieces.filter(p => !p.full).map(p => ({ no: p.no, w: Math.min(o.L, Math.max(p.len, p.wid)), h: Math.min(o.W, Math.min(p.len, p.wid)) })).sort((a, b) => b.h - a.h || b.w - a.w);
    const sheets = [];
    for (const c of cuts) {
      let placed = false;
      for (const s of sheets) {
        for (const sh of s.shelves) if (c.h <= sh.h && sh.x + c.w <= o.L) { sh.items.push(Object.assign({ x: sh.x, y: sh.y }, c)); sh.x += c.w + 0.4; placed = true; break; }
        if (placed) break;
        if (s.y + c.h <= o.W) { s.shelves.push({ y: s.y, h: c.h, x: c.w + 0.4, items: [Object.assign({ x: 0, y: s.y }, c)] }); s.y += c.h + 0.4; placed = true; break; }
      }
      if (!placed) sheets.push({ y: c.h + 0.4, shelves: [{ y: 0, h: c.h, x: c.w + 0.4, items: [Object.assign({ x: 0, y: 0 }, c)] }] });
    }
    const full = pieces.filter(p => p.full).length;
    // vertical faces of the gypsum steps and floating parts: strips cut along the sheet length
    const strips = []; let under = 0;
    try {
      const ds = Cl().design(room);
      for (const sl of ds.slabs) {
        if (sl.attached && !sl.beam) for (const h of sl.holes) strips.push({ len: G.perimeter(h), h: sl.depth, what: 'step' });
        else { strips.push({ len: G.perimeter(sl.outer), h: sl.depth, what: sl.tablo ? 'tablo' : 'float' }); (sl.holes || []).forEach(h => strips.push({ len: G.perimeter(h), h: sl.depth, what: 'float' })); if (!sl.beam) under += G.area(sl.outer) - (sl.holes || []).reduce((t, h) => t + G.area(h), 0); }
      }
    } catch (e) { /* no ceiling module */ }
    const stripSheets = strips.reduce((t, s) => { const per = Math.max(1, Math.floor(o.W / Math.max(1, s.h))); return t + s.len / (o.L * per); }, 0);
    const underSheets = under / (o.L * o.W) * 1.12;
    const net = G.area(room.corners) + strips.reduce((t, s) => t + s.len * s.h, 0) + under;
    const total = Math.ceil((full + sheets.length + stripSheets + underSheets) * (1 + o.waste / 100));
    return { o, A, pieces, full, cutSheets: sheets.length, sheets, strips, stripSheets: Math.ceil(stripSheets), underSheets: Math.ceil(underSheets), total, net, wastePct: total ? Math.max(0, 100 - net / (total * o.L * o.W) * 100) : 0 };
  }

  // ---------- metal frame (main channels, furring, hangers, wall angle, studs) ----------
  function metal(room, o) {
    o = Object.assign({ mainGap: 120, furGap: 40, hangGap: 120, bar: 300, screwsPerBoard: 25, dir: 0, boards: 0 }, o || {});
    const A = axes(room);
    // boards run along `dir`; furring channels run across the boards' long side, mains run across the furring
    const furAlong = o.dir ? 'u' : 'v', mainAlong = furAlong === 'u' ? 'v' : 'u';
    const lines = (along, gap, edge) => {
      const a0 = along === 'u' ? A.v0 : A.u0, a1 = along === 'u' ? A.v1 : A.u1, out = [];
      for (const at of evenly(a0, a1, gap, edge)) for (const [s, e] of cut(A.loc, along, at)) out.push({ at, s, e, len: e - s, along });
      return out;
    };
    const fur = lines(furAlong, o.furGap, 5), mains = lines(mainAlong, o.mainGap, 30);
    let hangers = 0; const hangPts = [];
    for (const m of mains) for (const p of evenly(m.s, m.e, o.hangGap, Math.min(30, m.len / 2))) { hangers++; hangPts.push(m.along === 'u' ? A.toW(p, m.at) : A.toW(m.at, p)); }
    let steps = 0; try { const ds = Cl().design(room); for (const sl of ds.slabs) if (sl.attached && !sl.beam) for (const h of sl.holes) steps += G.perimeter(h); else if (!sl.attached) steps += G.perimeter(sl.outer); } catch (e) { /* */ }
    const perim = G.perimeter(room.corners);
    const furLen = fur.reduce((t, l) => t + l.len, 0), mainLen = mains.reduce((t, l) => t + l.len, 0), angleLen = perim + 2 * steps;
    const bars = len => Math.ceil(len / o.bar * 1.05);
    const studs = Math.ceil(steps / 60);
    const seg = l => l.along === 'u' ? [A.toW(l.s, l.at), A.toW(l.e, l.at)] : [A.toW(l.at, l.s), A.toW(l.at, l.e)];
    return {
      o, fur: fur.map(seg), mains: mains.map(seg), hangPts,
      lines: [
        { key: 'mtMain', len: mainLen, bars: bars(mainLen), gap: o.mainGap },
        { key: 'mtFurring', len: furLen, bars: bars(furLen), gap: o.furGap },
        { key: 'mtAngle', len: angleLen, bars: bars(angleLen) },
        { key: 'mtStuds', count: studs, note: steps ? Math.round(steps) : 0 },
        { key: 'mtHangers', count: hangers, gap: o.hangGap },
        { key: 'mtScrews', count: Math.ceil((o.boards || 0) * o.screwsPerBoard) },
        { key: 'mtAnchors', count: hangers + Math.ceil(perim / 60) },
      ],
    };
  }

  // ---------- lighting circuits, loads and LED drivers ----------
  function electric(room, o) {
    o = Object.assign({ spotW: 7, hiddenWm: 14.4, profWm: 10, driverW: 100, driverLoad: 0.8, maxSpots: 12, volt: 230 }, o || {});
    const L = Lt(), sp = L.allSpots(room), st = L.strip(room), pf = L.profile ? L.profile(room) : null;
    const W = G.walls(room);
    // switch: a drawn switch if any, otherwise beside the first door
    let sw = null;
    const so = (room.sockets || []).find(s => /^switch/.test(s.kind));
    if (so && W[so.wall]) { const w = W[so.wall], ux = (w.b.x - w.a.x) / w.length, uy = (w.b.y - w.a.y) / w.length; sw = { x: w.a.x + ux * so.right, y: w.a.y + uy * so.right, code: so.code || 'SW', drawn: true }; }
    else { const d = (room.openings || []).find(x => x.kind === 'door'); if (d && W[d.wall]) { const w = W[d.wall], ux = (w.b.x - w.a.x) / w.length, uy = (w.b.y - w.a.y) / w.length, k = Math.min(w.length - 10, d.right + d.width + 15); sw = { x: w.a.x + ux * k, y: w.a.y + uy * k, code: 'SW', drawn: false }; } }
    if (!sw) sw = Object.assign({ code: 'SW', drawn: false }, room.corners[0]);
    const circuits = [];
    // spots in groups, each wired as a chain: nearest spot first
    for (let i = 0, k = 1; i < sp.length; i += o.maxSpots, k++) {
      let left = sp.slice(i, i + o.maxSpots), cur = sw; const chain = [];
      while (left.length) { left.sort((p, q) => G.dist(cur, p) - G.dist(cur, q)); cur = left.shift(); chain.push(cur); }
      const len = chain.reduce((t, p, j) => t + G.dist(j ? chain[j - 1] : sw, p), 0);
      circuits.push({ key: 'ckSpots', n: k, items: chain.length, watts: chain.length * o.spotW, cable: len, chain, codes: chain.map(p => p.code).join(' ') });
    }
    const led = (key, len, wm) => { const w = len / 100 * wm; return { key, meters: len / 100, watts: w, drivers: Math.max(1, Math.ceil(w / (o.driverW * o.driverLoad))), cable: 0 }; };
    if (st) circuits.push(led('ckHidden', st.length, o.hiddenWm));
    if (pf) circuits.push(led('ckProfile', pf.lines.reduce((t, l) => t + l.length * (l.lines || 1), 0), o.profWm));
    const watts = circuits.reduce((t, c) => t + c.watts, 0);
    return { o, sw, circuits, watts, amps: watts / o.volt, drivers: circuits.reduce((t, c) => t + (c.drivers || 0), 0) };
  }

  // ---------- drawings (browser) ----------
  function frameView(room, w, h, pad) {
    const A = axes(room), s = Math.min((w - 2 * pad) / A.W, (h - 2 * pad) / A.H), ox = (w - A.W * s) / 2 - A.u0 * s, oy = (h + A.H * s) / 2 + A.v0 * s;
    return { A, s, X: p => { const q = A.toUV(p); return [ox + q.u * s, oy - q.v * s]; } };
  }
  function base(ctx, room, V, fs) {
    const path = pts => { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = V.X(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); };
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    path(room.corners); ctx.fillStyle = '#f8fafc'; ctx.fill(); ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 4 * fs; ctx.stroke();
    const W = G.walls(room), c = G.centroid(room.corners), [cx, cy] = V.X(c);
    ctx.font = `bold ${15 * fs}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    W.forEach(w => { const [x, y] = V.X({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }), k = 22 * fs / (Math.hypot(x - cx, y - cy) || 1); ctx.fillStyle = '#0f766e'; ctx.fillText(w.code + ' ' + Math.round(w.length), x + (x - cx) * k, y + (y - cy) * k); });
    return path;
  }
  function drawBoards(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs), path = base(ctx, room, V, fs);
    for (const p of res.pieces) {
      path(p.corners); ctx.fillStyle = p.full ? 'rgba(148,163,184,.35)' : 'rgba(251,191,36,.35)'; ctx.fill(); ctx.strokeStyle = p.full ? '#475569' : '#b45309'; ctx.lineWidth = 1.5 * fs; ctx.stroke();
      const c = G.centroid(p.corners), [x, y] = V.X(c); ctx.fillStyle = '#0f172a'; ctx.font = `bold ${13 * fs}px system-ui`; ctx.fillText('#' + p.no, x, y - 8 * fs);
      ctx.font = `${11 * fs}px system-ui`; ctx.fillStyle = p.full ? '#334155' : '#92400e'; ctx.fillText('\u2066' + (p.full ? res.o.L + '×' + res.o.W : Math.round(p.len) + '×' + Math.round(p.wid)) + '\u2069', x, y + 8 * fs);
    }
  }
  function drawMetal(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs); base(ctx, room, V, fs);
    const line = (seg, col, lw) => { ctx.beginPath(); const [a, b] = seg.map(V.X); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = col; ctx.lineWidth = lw * fs; ctx.stroke(); };
    res.fur.forEach(sg => line(sg, '#94a3b8', 2)); res.mains.forEach(sg => line(sg, '#2563eb', 4));
    res.hangPts.forEach(p => { const [x, y] = V.X(p); ctx.beginPath(); ctx.arc(x, y, 5 * fs, 0, 7); ctx.fillStyle = '#dc2626'; ctx.fill(); });
  }
  function drawElectric(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs); base(ctx, room, V, fs);
    const cols = ['#dc2626', '#2563eb', '#16a34a', '#9333ea', '#ea580c'];
    try { const C = Cl(); const path = (pts, closed) => { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = V.X(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); if (closed !== false) ctx.closePath(); };
      for (const cv of C.coves(room)) { path(cv.line); ctx.setLineDash([8 * fs, 5 * fs]); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3 * fs; ctx.stroke(); ctx.setLineDash([]); }
      for (const pf of C.profiles(room)) { path(pf.line, pf.closed); ctx.strokeStyle = '#0ea5e9'; ctx.lineWidth = 3 * fs; ctx.stroke(); } } catch (e) { /* */ }
    res.circuits.filter(c => c.chain).forEach((c, k) => {
      ctx.beginPath(); const [sx, sy] = V.X(res.sw); ctx.moveTo(sx, sy); c.chain.forEach(p => { const [x, y] = V.X(p); ctx.lineTo(x, y); });
      ctx.strokeStyle = cols[k % cols.length]; ctx.lineWidth = 2 * fs; ctx.setLineDash([6 * fs, 4 * fs]); ctx.stroke(); ctx.setLineDash([]);
      c.chain.forEach(p => { const [x, y] = V.X(p); ctx.beginPath(); ctx.arc(x, y, 7 * fs, 0, 7); ctx.fillStyle = '#fde68a'; ctx.fill(); ctx.strokeStyle = cols[k % cols.length]; ctx.lineWidth = 2 * fs; ctx.stroke(); ctx.fillStyle = '#111827'; ctx.font = `bold ${11 * fs}px system-ui`; ctx.fillText(p.code, x, y - 14 * fs); });
    });
    const [x, y] = V.X(res.sw); ctx.fillStyle = '#7c3aed'; ctx.fillRect(x - 9 * fs, y - 9 * fs, 18 * fs, 18 * fs); ctx.fillStyle = '#fff'; ctx.font = `bold ${10 * fs}px system-ui`; ctx.fillText('SW', x, y);
  }

  const api = { axes, boards, metal, electric, drawBoards, drawMetal, drawElectric };
  if (node) module.exports = api; else root.Pro = Object.assign(root.Pro || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);

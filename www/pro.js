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
        let a0 = o.fromEnd ? s0 + span + off - (i + 1) * o.L : s0 - off + i * o.L, a1 = a0 + o.L; const b0 = c0 + j * o.W, b1 = b0 + o.W;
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

  // ---------- metal frame: omegas carry the boards; hangers hold the omegas (or the main channels in a two-level frame) ----------
  const LIMITS = { furGap: [30, 60], mainGap: [60, 120], hangGap: [40, 120], bar: [200, 600] };
  function checkMetal(o) {
    const warn = [], fixed = Object.assign({}, o);
    for (const k of Object.keys(LIMITS)) { const [lo, hi] = LIMITS[k]; if (!(fixed[k] >= lo && fixed[k] <= hi)) { warn.push({ k, lo, hi, was: fixed[k] }); fixed[k] = Math.min(hi, Math.max(lo, +fixed[k] || lo)); } }
    if (fixed.furGap && 120 % fixed.furGap > 0.5 && 120 % fixed.furGap < fixed.furGap - 0.5) warn.push({ k: 'furGapBoard', was: fixed.furGap });
    return { o: fixed, warn };
  }
  // cut every line from stock bars: whole bars first, then the leftovers packed together (first-fit decreasing), joints ≥ 10 cm overlap ignored
  function packBars(lens, bar) {
    const lines = lens.map(len => ({ len, full: Math.floor(len / bar + 1e-6), rem: len - Math.floor(len / bar + 1e-6) * bar }));
    const rems = lines.map((l, i) => ({ i, r: l.rem })).filter(x => x.r > 1).sort((a, b) => b.r - a.r);
    const bins = [];
    for (const x of rems) { let bn = bins.find(b => b.left >= x.r); if (!bn) { bn = { left: bar, items: [] }; bins.push(bn); } bn.left -= x.r; bn.items.push(x); lines[x.i].bin = bins.indexOf(bn) + 1; }
    const full = lines.reduce((t, l) => t + l.full, 0);
    return { lines, bins, bars: full + bins.length, waste: bins.reduce((t, b) => t + b.left, 0) };
  }
  function metal(room, o0) {
    const chk = checkMetal(Object.assign({ system: 'omega', mainGap: 120, furGap: 40, hangGap: 120, bar: 300, screwsPerBoard: 25, dir: 0, boards: 0 }, o0 || {}));
    const o = chk.o, A = axes(room);
    const furAlong = o.dir ? 'u' : 'v', mainAlong = furAlong === 'u' ? 'v' : 'u';
    const lines = (along, gap, edge) => {
      const a0 = along === 'u' ? A.v0 : A.u0, a1 = along === 'u' ? A.v1 : A.u1, out = [];
      for (const at of evenly(a0, a1, gap, edge)) for (const [s, e] of cut(A.loc, along, at)) out.push({ at, s, e, len: e - s, along });
      return out;
    };
    const two = o.system === 'twoLevel';
    const fur = lines(furAlong, o.furGap, 5), mains = two ? lines(mainAlong, o.mainGap, 30) : [];
    // hangers sit ON the profile that carries the load: on the omegas (direct system) or on the main channels (two-level)
    let hangers = 0; const hangPts = [];
    for (const m of (two ? mains : fur)) for (const p of evenly(m.s, m.e, o.hangGap, Math.min(Math.max(15, o.hangGap / 3), m.len / 2))) { hangers++; hangPts.push(m.along === 'u' ? A.toW(p, m.at) : A.toW(m.at, p)); }
    let steps = 0; try { const ds = Cl().design(room); for (const sl of ds.slabs) if (sl.attached && !sl.beam) for (const h of sl.holes) steps += G.perimeter(h); else if (!sl.attached) steps += G.perimeter(sl.outer); } catch (e) { /* */ }
    const perim = G.perimeter(room.corners), angleLen = perim + 2 * steps;
    const pf = packBars(fur.map(l => l.len), o.bar), pm = packBars(mains.map(l => l.len), o.bar), pa = packBars([perim].concat(steps ? [steps, steps] : []), o.bar);
    const seg = l => l.along === 'u' ? [A.toW(l.s, l.at), A.toW(l.e, l.at)] : [A.toW(l.at, l.s), A.toW(l.at, l.e)];
    const lab = (l, p) => ({ seg: seg(l), len: l.len, full: p.full, rem: p.rem, bin: p.bin });
    const furLen = fur.reduce((t, l) => t + l.len, 0), mainLen = mains.reduce((t, l) => t + l.len, 0);
    const out = [];
    if (two) out.push({ key: 'mtMain', len: mainLen, bars: pm.bars, gap: o.mainGap, waste: pm.waste });
    out.push({ key: 'mtOmega', len: furLen, bars: pf.bars, gap: o.furGap, waste: pf.waste, n: fur.length });
    out.push({ key: 'mtAngle', len: angleLen, bars: pa.bars }, { key: 'mtStuds', count: Math.ceil(steps / 60) }, { key: 'mtHangers', count: hangers, gap: o.hangGap },
      { key: 'mtScrews', count: Math.ceil((o.boards || 0) * o.screwsPerBoard) }, { key: 'mtAnchors', count: hangers + Math.ceil(perim / 60) });
    return { o, warn: chk.warn, two, fur: fur.map((l, i) => lab(l, pf.lines[i])), mains: mains.map((l, i) => lab(l, pm.lines[i])), hangPts, bins: { omega: pf.bins, main: pm.bins }, lines: out };
  }

  // ---------- waste optimiser: try board lengths, directions, joint pattern and start wall ----------
  function optimizeBoards(room, o0) {
    const base = Object.assign({ W: 120, waste: 0 }, o0 || {}), Ls = [240, 250, 260, 270, 280, 300];
    if (base.customL > 0 && !Ls.includes(+base.customL)) Ls.push(+base.customL);
    const res = [];
    for (const L of Ls) for (const dir of [0, 1]) for (const stagger of [true, false]) for (const fromEnd of [false, true]) {
      const b = boards(room, Object.assign({}, base, { L, dir, stagger, fromEnd, waste: 0 }));
      const tiny = b.pieces.filter(p => !p.full && Math.min(p.len, p.wid) < 15).length; // slivers are hard to fix
      res.push({ L, dir, stagger, fromEnd, sheets: b.total, waste: b.wastePct, cuts: b.pieces.filter(p => !p.full).length, tiny, score: b.total * 100 + tiny * 15 + b.wastePct });
    }
    res.sort((a, b) => a.score - b.score);
    const seen = new Set(); return res.filter(r => { const k = r.L + '|' + r.sheets + '|' + r.tiny; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
  }

  // ---------- floor tiles: lay-out, cuts, slivers; and the best start point ----------
  function tiles(room, o) {
    o = Object.assign({ L: 60, W: 60, grout: 0.3, rot: 0, offU: 0, offV: 0 }, o || {});
    const A = axes(room), tw = (o.rot ? o.W : o.L) + o.grout, th = (o.rot ? o.L : o.W) + o.grout, inside = (u, v) => G.pointInPoly(A.toW(u, v), room.corners);
    const u0 = A.u0 - ((o.offU % tw) + tw) % tw, v0 = A.v0 - ((o.offV % th) + th) % th, out = [];
    for (let v = v0; v < A.v1 - 0.01; v += th) for (let u = u0; u < A.u1 - 0.01; u += tw) {
      const a0 = Math.max(u, A.u0), a1 = Math.min(u + tw - o.grout, A.u1), b0 = Math.max(v, A.v0), b1 = Math.min(v + th - o.grout, A.v1); if (a1 - a0 < 0.3 || b1 - b0 < 0.3) continue;
      const nx = 8, ny = 8; let n = 0; for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) if (inside(a0 + (x + 0.5) * (a1 - a0) / nx, b0 + (y + 0.5) * (b1 - b0) / ny)) n++;
      if (!n) continue;
      const full = n === nx * ny && a1 - a0 > tw - o.grout - 0.3 && b1 - b0 > th - o.grout - 0.3;
      out.push({ full, wu: a1 - a0, wv: b1 - b0, frac: n / (nx * ny), corners: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([a, b]) => A.toW(a, b)) });
    }
    const cuts = out.filter(p => !p.full), tw0 = tw - o.grout, th0 = th - o.grout;
    // two small cuts can come from one tile when both fit in it side by side
    const small = cuts.filter(p => p.wu <= tw0 / 2 + 0.1 || p.wv <= th0 / 2 + 0.1).length, big = cuts.length - small;
    const need = out.filter(p => p.full).length + big + Math.ceil(small / 2);
    const slivers = cuts.filter(p => Math.min(p.wu < tw0 - 0.3 ? p.wu : 999, p.wv < th0 - 0.3 ? p.wv : 999) < 5).length;
    return { o, A, pieces: out, full: out.length - cuts.length, cuts: cuts.length, need, slivers };
  }
  function optimizeTiles(room, o0) {
    const o = Object.assign({ L: 60, W: 60, grout: 0.3 }, o0 || {}), A = axes(room), res = [];
    for (const rot of o.L === o.W ? [0] : [0, 1]) {
      const tw = (rot ? o.W : o.L) + o.grout, th = (rot ? o.L : o.W) + o.grout;
      const cen = (span, t) => ((span % t) / 2 + t / 2) % t; // centred: equal cuts on both sides
      const opts = [['wallStart', 0, 0], ['centred', cen(A.W, tw), cen(A.H, th)], ['halfShift', tw / 2, th / 2], ['centredU', cen(A.W, tw), 0], ['centredV', 0, cen(A.H, th)]];
      for (const [k, offU, offV] of opts) { const r = tiles(room, Object.assign({}, o, { rot, offU: -offU, offV: -offV })); res.push({ k, rot, offU: -offU, offV: -offV, need: r.need, cuts: r.cuts, slivers: r.slivers, score: r.need * 10 + r.slivers * 25 }); }
    }
    res.sort((a, b) => a.score - b.score); return res;
  }
  function drawTiles(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs), path = base(ctx, room, V, fs);
    for (const p of res.pieces) { path(p.corners); const small = !p.full && Math.min(p.wu, p.wv) < 5; ctx.fillStyle = p.full ? 'rgba(203,213,225,.55)' : small ? 'rgba(239,68,68,.45)' : 'rgba(251,191,36,.4)'; ctx.fill(); ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1 * fs; ctx.stroke(); }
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
    const label = (l, col, k) => { // how many stock pieces this line uses
      const [a, b] = l.seg.map(V.X), mx = a[0] + (b[0] - a[0]) * 0.5, my = a[1] + (b[1] - a[1]) * 0.5, txt = (l.full ? l.full + '×' + Math.round(res.o.bar) : '') + (l.rem > 1 ? (l.full ? '+' : '') + Math.round(l.rem) : '');
      ctx.save(); ctx.translate(mx, my); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); ctx.rotate(Math.abs(ang) > Math.PI / 2 ? ang + Math.PI : ang);
      ctx.font = `bold ${10 * fs}px system-ui`; const tw = ctx.measureText(txt).width + 8 * fs; ctx.fillStyle = '#fff'; ctx.fillRect(-tw / 2, -7 * fs + (k % 2 ? 9 * fs : -9 * fs), tw, 14 * fs);
      ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 0, k % 2 ? 9 * fs : -9 * fs); ctx.restore();
    };
    res.mains.forEach(l => line(l.seg, '#2563eb', 4)); res.fur.forEach(l => line(l.seg, res.two ? '#64748b' : '#0d9488', res.two ? 2 : 3));
    res.hangPts.forEach(p => { const [x, y] = V.X(p); ctx.beginPath(); ctx.arc(x, y, 4.5 * fs, 0, 7); ctx.fillStyle = '#dc2626'; ctx.fill(); });
    res.fur.forEach((l, k) => label(l, res.two ? '#334155' : '#0f766e', k)); res.mains.forEach((l, k) => label(l, '#1d4ed8', k));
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

  const api = { axes, boards, metal, packBars, checkMetal, optimizeBoards, tiles, optimizeTiles, drawTiles, electric, drawBoards, drawMetal, drawElectric };
  if (node) module.exports = api; else root.Pro = Object.assign(root.Pro || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);

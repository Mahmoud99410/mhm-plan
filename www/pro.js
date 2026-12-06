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
    const sB = ((+o.shiftB || 0) % o.W + o.W) % o.W, sA = +o.shiftA || 0; // start shifts: first row / first board narrower, so no thin strip at the far wall
    const pieces = []; const rows = Math.ceil((cross + sB) / o.W - 1e-6);
    for (let j = 0; j < rows; j++) {
      const off = (((o.stagger && j % 2 ? o.L / 2 : 0) + sA) % o.L + o.L) % o.L, cols = Math.ceil((span + off) / o.L - 1e-6);
      for (let i = 0; i < cols; i++) {
        let a0 = o.fromEnd ? s0 + span + off - (i + 1) * o.L : s0 - off + i * o.L, a1 = a0 + o.L; const b0 = Math.max(c0, c0 - sB + j * o.W), b1 = c0 - sB + (j + 1) * o.W;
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
        pieces.push({ row: j + 1, col: i + 1, full, len: full ? o.L : len, wid: full ? o.W : wid, area: (pa1 - pa0) * (pb1 - pb0) * frac, notRect: frac < 0.98 && !full, corners, a0: pa0, a1: pa1, b0: pb0, b1: pb1 });
      }
    }
    pieces.forEach((p, i) => { p.no = i + 1; });
    // cut pieces packed onto sheets (shelf packing), so off-cuts get reused
    // fewest joints: every cut piece comes from its own whole board (no pieced fillers from off-cuts) — more waste, cleaner ceiling
    const cuts = o.fewJoints ? [] : pieces.filter(p => !p.full).map(p => ({ no: p.no, w: Math.min(o.L, Math.max(p.len, p.wid)), h: Math.min(o.W, Math.min(p.len, p.wid)) })).sort((a, b) => b.h - a.h || b.w - a.w);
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
    if (o.fewJoints) pieces.filter(p => !p.full).forEach(p => sheets.push({ y: o.W, shelves: [{ y: 0, h: Math.min(p.len, p.wid), x: o.L, items: [{ no: p.no, x: 0, y: 0, w: Math.max(p.len, p.wid), h: Math.min(p.len, p.wid) }] }] }));
    const full = pieces.filter(p => p.full).length;
    // joints = edges between boards inside the room (half of the pieces' outline minus the room outline)
    const seamLen = Math.max(0, (pieces.reduce((t, p) => t + 2 * (p.len + p.wid), 0) - G.perimeter(room.corners)) / 2);
    const tiny = pieces.filter(p => !p.full && Math.min(p.len, p.wid) < 30).length;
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
    return { o, A, pieces, full, seamLen, joints: Math.max(0, pieces.length - 1), tiny, cutSheets: sheets.length, sheets, strips, stripSheets: Math.ceil(stripSheets), underSheets: Math.ceil(underSheets), total, net, wastePct: total ? Math.max(0, 100 - net / (total * o.L * o.W) * 100) : 0 };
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
    // omega direction: parallel to the long edges of the boards (long joints sit on an omega) or across them (end joints sit on an omega)
    const para = o.omegaDir !== 'perp', boardA = o.dir ? 'v' : 'u';
    const furAlong = para ? boardA : (boardA === 'u' ? 'v' : 'u'), mainAlong = furAlong === 'u' ? 'v' : 'u';
    const lines = (along, gap, edge, ats) => {
      const a0 = along === 'u' ? A.v0 : A.u0, a1 = along === 'u' ? A.v1 : A.u1, out = [];
      for (const at of ats || evenly(a0, a1, gap, edge)) for (const [s, e] of cut(A.loc, along, at)) out.push({ at, s, e, len: e - s, along });
      return out;
    };
    const two = o.system === 'twoLevel';
    // every joint between two boards that runs along the omegas must fall on the CENTRE of an omega:
    // half of the omega face carries one board, the other half the next board
    const omegaW = Math.max(2, +o.omegaW || 5), joints = [];
    let furAts = null;
    if (o.alignJoints !== false) {
      const bp = o.boardPlan || boards(room, o), bA = boardA;
      // joint coordinate along the axis across the omegas
      const key = furAlong === 'u' ? 'v' : 'u', useA = key === bA, E = p => useA ? [[p.a0, p.b0, p.b1], [p.a1, p.b0, p.b1]] : [[p.b0, p.a0, p.a1], [p.b1, p.a0, p.a1]];
      const edges = []; bp.pieces.forEach((p, i) => E(p).forEach(([c, s0, s1], k) => edges.push({ c, s0, s1, i, k })));
      for (const e of edges) if (e.k === 1) for (const f of edges) if (f.k === 0 && f.i !== e.i && Math.abs(e.c - f.c) < 0.6 && Math.min(e.s1, f.s1) - Math.max(e.s0, f.s0) > 1) { if (!joints.some(x => Math.abs(x - e.c) < 0.6)) joints.push(e.c); break; }
      joints.sort((x, y) => x - y);
      const lo = key === 'u' ? A.u0 : A.v0, hi = key === 'u' ? A.u1 : A.v1, gap = o.furGap, ats = [];
      // between two fixed points place the fewest omegas that keep the spacing ≤ the chosen gap
      const fill = (x0, x1, inc0, inc1) => { const n = Math.max(1, Math.ceil((x1 - x0) / gap - 1e-6)); for (let i = inc0 ? 0 : 1; i <= (inc1 ? n : n - 1); i++) ats.push(x0 + (x1 - x0) * i / n); };
      // the omega next to a wall is skipped when a joint omega is already within 20 cm of it (the C-channel on the wall carries that edge)
      const mid = joints.filter(j => j > lo + 2 && j < hi - 2), pts = [];
      if (!mid.length || mid[0] - lo > 20) pts.push(lo + 5); pts.push(...mid); if (!mid.length || hi - mid[mid.length - 1] > 20) pts.push(hi - 5);
      if (pts.length === 1) ats.push(pts[0]);
      for (let i = 0; i < pts.length - 1; i++) fill(pts[i], pts[i + 1], i === 0, true);
      furAts = ats.filter((x, i) => !i || x - ats[i - 1] > 0.5);
    }
    const fur = lines(furAlong, o.furGap, 5, furAts), mains = two ? lines(mainAlong, o.mainGap, 30) : [];
    const spacings = []; { const ats = [...new Set(fur.map(l => Math.round(l.at * 10) / 10))].sort((x, y) => x - y); for (let i = 1; i < ats.length; i++) spacings.push(ats[i] - ats[i - 1]); }
    // hangers sit ON the profile that carries the load: on the omegas (direct system) or on the main channels (two-level)
    let hangers = 0; const hangPts = [];
    // near wall: a hanger close to each wall; otherwise the C-channel fixed on the wall carries the end and the first hanger is one spacing away
    const hEdge = m => o.hangNearWall === false ? Math.min(o.hangGap, m.len / 2) : Math.min(Math.max(15, o.hangGap / 3), m.len / 2);
    for (const m of (two ? mains : fur)) for (const p of evenly(m.s, m.e, o.hangGap, hEdge(m))) { hangers++; hangPts.push(m.along === 'u' ? A.toW(p, m.at) : A.toW(m.at, p)); }
    let steps = 0, curves = []; try { const ds = Cl().design(room); for (const sl of ds.slabs) { const rings = sl.attached && !sl.beam ? sl.holes : !sl.attached ? [sl.outer] : []; for (const h of rings) { steps += G.perimeter(h); if (h.length > 8) curves.push(G.perimeter(h)); } } } catch (e) { /* */ }
    const perim = G.perimeter(room.corners), angleLen = perim + 2 * steps;
    const pf = packBars(fur.map(l => l.len), o.bar), pm = packBars(mains.map(l => l.len), o.bar), pa = packBars([perim].concat(steps ? [steps, steps] : []), o.bar);
    const seg = l => l.along === 'u' ? [A.toW(l.s, l.at), A.toW(l.e, l.at)] : [A.toW(l.at, l.s), A.toW(l.at, l.e)];
    const lab = (l, p) => ({ seg: seg(l), len: l.len, full: p.full, rem: p.rem, bin: p.bin });
    const furLen = fur.reduce((t, l) => t + l.len, 0), mainLen = mains.reduce((t, l) => t + l.len, 0);
    // C-channel: hanger pieces cut from full bars + the angle around every wall (and the steps of the design)
    const hung = room.ceiling && room.ceiling.hung && room.ceiling.hung.on;
    const cchBar = +o.cchBar || 300, hangL = Math.min(cchBar, +o.hangL || (hung ? room.ceiling.hung.gap + 10 : 40)), perBar = Math.max(1, Math.floor(cchBar / hangL + 1e-6));
    const hBars = Math.ceil(hangers / perBar), lastN = hangers - (hBars - 1) * perBar;
    const wallLens = G.walls(room).map(w => ({ code: w.code, len: w.length })), pw = packBars(wallLens.map(w => w.len).concat(steps ? [steps] : []), cchBar);
    const cch = { bar: cchBar, hangL, perBar, hangers, hBars, left: cchBar - perBar * hangL, lastN, lastLeft: cchBar - lastN * hangL, walls: wallLens.map((w, i) => Object.assign(w, pw.lines[i])), steps, perim: perim + steps, wallBars: pw.bars, wallWaste: pw.waste, total: hBars + pw.bars, hung };
    const trackBar = +o.trackBar || 300, pt = packBars(curves.map(c => c * 1.03), trackBar), track = { bar: trackBar, len: curves.reduce((t, c) => t + c, 0), n: curves.length, bars: pt.bars, waste: pt.waste };
    const out = [];
    if (two) out.push({ key: 'mtMain', len: mainLen, bars: pm.bars, gap: o.mainGap, waste: pm.waste });
    out.push({ key: 'mtOmega', len: furLen, bars: pf.bars, gap: o.furGap, waste: pf.waste, n: fur.length });
    out.push({ key: 'mtCchWall', len: cch.perim, bars: cch.wallBars, waste: cch.wallWaste }, { key: 'mtCchHang', len: hangers * hangL, bars: hBars, count: hangers }, { key: 'mtStuds', count: Math.ceil(steps / 60) }, { key: 'mtHangers', count: hangers, gap: o.hangGap },
      { key: 'mtScrews', count: Math.ceil((o.boards || 0) * o.screwsPerBoard) }, { key: 'mtAnchors', count: hangers + Math.ceil(perim / 60) });
    if (track.len) out.push({ key: 'mtTrack', len: track.len, bars: track.bars, waste: track.waste });
    const cove = covePieces(room, { L: o.L || 240, W: o.W || 120 });
    if (cove.len) out.push({ key: 'coveTrack', len: cove.track, bars: cove.trackBars }, { key: 'coveStud', len: cove.stud, bars: cove.studBars });
    const jointSeg = c => furAlong === 'u' ? cut(A.loc, 'u', c).map(([s, e]) => [A.toW(s, c), A.toW(e, c)]) : cut(A.loc, 'v', c).map(([s, e]) => [A.toW(c, s), A.toW(c, e)]);
    const jlo = furAlong === 'u' ? A.v0 : A.u0;
    const align = { on: o.alignJoints !== false, para, omegaW, fromWall: joints.map(j => j - jlo), bearing: omegaW / 2, joints, jointSegs: joints.map(jointSeg), maxGap: spacings.length ? Math.max(...spacings) : 0, minGap: spacings.length ? Math.min(...spacings) : 0, spacings, onOmega: joints.filter(j => fur.some(l => Math.abs(l.at - j) < 0.6)).length };
    return { o, warn: chk.warn, two, cch, track, cove, angleLen, align, fur: fur.map((l, i) => Object.assign(lab(l, pf.lines[i]), { joint: joints.some(j => Math.abs(j - l.at) < 0.6) })), mains: mains.map((l, i) => lab(l, pm.lines[i])), hangPts, bins: { omega: pf.bins, main: pm.bins }, lines: out };
  }

  // ---------- waste optimiser: try board lengths, directions, joint pattern and start wall ----------
  function optimizeBoards(room, o0) {
    const base = Object.assign({ W: 120, waste: 0 }, o0 || {}), Ls = base.fewJoints ? [+base.L || 240] : [240, 250, 260, 270, 280, 300];
    if (base.customL > 0 && !Ls.includes(+base.customL)) Ls.push(+base.customL);
    const res = [];
    for (const L of Ls) for (const dir of [0, 1]) for (const stagger of base.fewJoints ? [base.stagger !== false] : [true, false]) for (const fromEnd of [false, true]) for (const shift of base.fewJoints ? [0, 1, 2, 3] : [0]) {
      // shift 1: balance the edge rows; 2: balance the edge boards; 3: both
      const A0 = axes(room), cross = dir ? A0.W : A0.H, span = dir ? A0.H : A0.W, W0 = base.W || 120;
      const remB = cross % W0, remA = span % L, shiftB = shift & 1 && remB > 0.5 && remB < 60 ? (W0 - remB) / 2 : 0, shiftA = shift & 2 && remA > 0.5 && remA < 60 ? (L - remA) / 2 : 0;
      if (shift && !shiftA && !shiftB) continue;
      const b = boards(room, Object.assign({}, base, { L, dir, stagger, fromEnd, shiftA, shiftB, waste: 0 }));
      const tiny = b.pieces.filter(p => !p.full && Math.min(p.len, p.wid) < (base.fewJoints ? 30 : 15)).length; // slivers are hard to fix
      const score = base.fewJoints ? b.seamLen * 10 + b.tiny * 400 + b.total : b.total * 100 + tiny * 15 + b.wastePct;
      res.push({ L, dir, stagger, fromEnd, shiftA, shiftB, sheets: b.total, waste: b.wastePct, cuts: b.pieces.filter(p => !p.full).length, tiny, seam: b.seamLen, score });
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

  // ---------- wiring: circuits per socket, cable size and breaker from the load ----------
  const LOADS = { socket: 300, socket2: 500, usb: 60, tvPoint: 200, netPoint: 0, acPoint: 2500, heaterPoint: 3000, ovenPoint: 4000, washerPoint: 2200, power3: 3500, switch: 0, switch2: 0 };
  const DEDICATED = ['acPoint', 'heaterPoint', 'ovenPoint', 'washerPoint', 'power3'];
  // design current = load / 230 V × 1.25 → smallest copper size and breaker that carry it
  const SIZES = [[10, 1.5, 10], [16, 2.5, 16], [20, 4, 20], [25, 4, 25], [32, 6, 32], [40, 10, 40], [63, 16, 63], [80, 25, 80], [100, 35, 100]];
  function sizeFor(watts, volt) { const I = watts / (volt || 230) * 1.25; const s = SIZES.find(x => I <= x[0]) || SIZES[SIZES.length - 1]; return { I: watts / (volt || 230), mm2: s[1], breaker: s[2] }; }
  function wiring(room, o) {
    o = Object.assign({ perCircuit: 8, volt: 230, slack: 30, cores: 3 }, o || {});
    const W = G.walls(room), n = room.corners.length, H = room.height, per = G.perimeter(room.corners);
    // position of a point along the room's perimeter (cm from corner A)
    const cum = [0]; W.forEach((w, i) => cum.push(cum[i] + w.length));
    const posOf = (wall, along) => cum[wall] + Math.max(0, Math.min(W[wall].length, along));
    const e = electric(room); // reuses the switch / feed point beside the door
    let feedPos = 0; { let best = Infinity; W.forEach((w, i) => { const ux = (w.b.x - w.a.x) / w.length, uy = (w.b.y - w.a.y) / w.length, a = (e.sw.x - w.a.x) * ux + (e.sw.y - w.a.y) * uy, px = w.a.x + ux * a, py = w.a.y + uy * a, d = Math.hypot(e.sw.x - px, e.sw.y - py); if (d < best && a >= -1 && a <= w.length + 1) { best = d; feedPos = posOf(i, a); } }); }
    const route = p => { const d = Math.abs(p - feedPos); return Math.min(d, per - d); }; // along the walls, the shorter way round
    const pts = (room.sockets || []).filter(so => W[so.wall] && (LOADS[so.kind] || so.load) && !/^switch/.test(so.kind)).map(so => ({ so, pos: posOf(so.wall, so.right), load: so.load != null && so.load !== '' ? +so.load : LOADS[so.kind] || 0, dedicated: so.dedicated || DEDICATED.includes(so.kind) }));
    const circuits = [];
    const general = pts.filter(p => !p.dedicated).sort((a, b) => route(a.pos) - route(b.pos));
    for (let i = 0; i < general.length; i += o.perCircuit) {
      const grp = general.slice(i, i + o.perCircuit), load = grp.reduce((t, p) => t + p.load, 0);
      const runH = Math.max(...grp.map(p => route(p.pos))) + (grp.length - 1) * 20, drops = grp.reduce((t, p) => t + (H - (p.so.z || 30)) * 2, 0);
      const sz = sizeFor(load, o.volt); // general socket circuits: at least 2.5 mm² on a 16 A breaker
      circuits.push({ key: 'wcSockets', n: circuits.length + 1, items: grp.map(p => p.so.code || p.so.kind), pos: grp.map(p => p.pos), load, mm2: Math.max(2.5, sz.mm2), breaker: Math.max(16, sz.breaker), route: runH + drops + o.slack });
    }
    for (const p of pts.filter(x => x.dedicated)) { const sz = sizeFor(p.load, o.volt); circuits.push({ key: 'wcDedicated', kind: p.so.kind, items: [p.so.code || p.so.kind], pos: [p.pos], load: p.load, mm2: Math.max(2.5, sz.mm2), breaker: sz.breaker, I: sz.I, route: route(p.pos) + (H - (p.so.z || 30)) + o.slack }); }
    // lighting circuits from the lighting calculation
    for (const c of e.circuits) circuits.push({ key: 'wcLight', sub: c.key, items: [c.codes || ''], load: c.watts, mm2: 1.5, breaker: 10, route: (c.cable || 300) + 100 });
    const byMm = {}; circuits.forEach(c => { byMm[c.mm2] = (byMm[c.mm2] || 0) + c.route * o.cores; });
    const load = circuits.reduce((t, c) => t + c.load, 0);
    return { o, circuits, load, wireByMm: byMm, conduit: circuits.reduce((t, c) => t + c.route, 0), feed: e.sw, feedPos, per, cum };
  }
  // the whole house: main feeder from the total load with a diversity factor
  function wiringHouse(rooms, o) {
    o = Object.assign({ diversity: 0.6, volt: 230 }, o || {});
    const per = rooms.filter(r => !r.outdoor).map(r => ({ room: r, w: wiring(r, o) }));
    const load = per.reduce((t, x) => t + x.w.load, 0), demand = load * o.diversity, m0 = sizeFor(demand, o.volt), main = { I: m0.I, mm2: Math.max(10, m0.mm2), breaker: Math.max(40, m0.breaker) }; // a dwelling's main line: at least 10 mm² / 40 A
    const byMm = {}; per.forEach(x => Object.entries(x.w.wireByMm).forEach(([k, v]) => { byMm[k] = (byMm[k] || 0) + v; }));
    const breakers = {}; per.forEach(x => x.w.circuits.forEach(c => { breakers[c.breaker] = (breakers[c.breaker] || 0) + 1; }));
    return { per, load, demand, main, wireByMm: byMm, breakers, circuits: per.reduce((t, x) => t + x.w.circuits.length, 0) };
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
  function drawBoards(ctx, w, h, room, res, fs, met) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs), path = base(ctx, room, V, fs);
    for (const p of res.pieces) {
      path(p.corners); ctx.fillStyle = p.full ? 'rgba(148,163,184,.35)' : 'rgba(251,191,36,.35)'; ctx.fill(); ctx.strokeStyle = p.full ? '#475569' : '#b45309'; ctx.lineWidth = 1.5 * fs; ctx.stroke();
      const c = G.centroid(p.corners), [x, y] = V.X(c); ctx.fillStyle = '#0f172a'; ctx.font = `bold ${13 * fs}px system-ui`; ctx.fillText('#' + p.no, x, y - 8 * fs);
      ctx.font = `${11 * fs}px system-ui`; ctx.fillStyle = p.full ? '#334155' : '#92400e'; ctx.fillText('\u2066' + (p.full ? res.o.L + '×' + res.o.W : Math.round(p.len) + '×' + Math.round(p.wid)) + '\u2069', x, y + 8 * fs);
    }
    // the omegas under the boards (true width), so you can see every joint sits on the middle of one
    if (met && met.fur) { ctx.save(); for (const l of met.fur.slice().sort((x, y) => x.joint - y.joint)) { const [a, b] = l.seg.map(V.X); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = l.joint ? 'rgba(219,39,119,.9)' : 'rgba(13,148,136,.55)'; ctx.lineWidth = Math.max((l.joint ? 3.5 : 2) * fs, met.align.omegaW * V.s); ctx.stroke(); } ctx.restore(); }
  }
  function drawMetal(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs); base(ctx, room, V, fs);
    const line = (seg, col, lw) => { ctx.beginPath(); const [a, b] = seg.map(V.X); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = col; ctx.lineWidth = lw * fs; ctx.stroke(); };
    const label = (l, col, k) => { // how many stock pieces this line uses
      const [a, b] = l.seg.map(V.X), mx = a[0] + (b[0] - a[0]) * 0.5, my = a[1] + (b[1] - a[1]) * 0.5, txt = (l.full ? (l.full > 1 ? l.full + '×' : '') + Math.round(res.o.bar) : '') + (l.rem > 1 ? (l.full ? ' + ' : '') + Math.round(l.rem) : '');
      ctx.save(); ctx.translate(mx, my); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); ctx.rotate(Math.abs(ang) > Math.PI / 2 ? ang + Math.PI : ang);
      ctx.direction = 'ltr'; ctx.font = `bold ${10 * fs}px system-ui`; const tw = ctx.measureText(txt).width + 8 * fs; ctx.fillStyle = '#fff'; ctx.fillRect(-tw / 2, -7 * fs + (k % 2 ? 9 * fs : -9 * fs), tw, 14 * fs);
      ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 0, k % 2 ? 9 * fs : -9 * fs); ctx.restore();
    };
    // C-channel angle on the walls
    if (res.cch) { ctx.save(); ctx.beginPath(); G.offsetPoly(room.corners, -6).forEach((p, i) => { const [x, y] = V.X(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 3 * fs; ctx.setLineDash([10 * fs, 4 * fs]); ctx.stroke(); ctx.restore(); }
    // a line longer than one bar: whole bars, then the added piece in orange with a joint mark
    const spliced = (l, col, lw) => {
      const [a, b] = l.seg, L = l.len || 1, bar = l.bar || res.o.bar, at = k => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
      if (!l.full || l.rem <= 1) { line(l.seg, col, lw); return; }
      for (let i = 0; i < l.full; i++) line([at(i * bar / L), at(Math.min(1, (i + 1) * bar / L))], col, lw);
      line([at(l.full * bar / L), b], '#f97316', lw + 1);
      for (let i = 1; i <= l.full; i++) { const [x, y] = V.X(at(Math.min(1, i * bar / L))); ctx.beginPath(); ctx.arc(x, y, 3.5 * fs, 0, 7); ctx.fillStyle = '#111827'; ctx.fill(); }
    };
    res.mains.forEach(l => spliced(l, '#2563eb', 4));
    // omegas drawn at their real face width; board joints as a thin dashed line that must run along an omega centre
    const ow = res.align ? Math.max(3, res.align.omegaW * V.s / fs) : 3;
    res.fur.forEach(l => spliced(l, l.joint ? '#db2777' : res.two ? '#64748b' : '#0d9488', l.joint ? ow + 1.5 : ow));
    if (res.align && res.align.on) { ctx.save(); ctx.setLineDash([6 * fs, 4 * fs]); for (const sg of res.align.jointSegs.flat()) line(sg, '#db2777', 1.6); ctx.restore(); }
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

  // circuits drawn along the walls from the feed point (the shorter way round)
  function drawWiring(ctx, w, h, room, res, fs) {
    fs = fs || 1; const V = frameView(room, w, h, 60 * fs); base(ctx, room, V, fs);
    const W = G.walls(room), n = W.length, cum = res.cum, per = res.per;
    const at = pos => { pos = ((pos % per) + per) % per; let i = 0; while (i < n - 1 && cum[i + 1] <= pos) i++; const wl = W[i], k = (pos - cum[i]) / wl.length; return { x: wl.a.x + (wl.b.x - wl.a.x) * k, y: wl.a.y + (wl.b.y - wl.a.y) * k }; };
    const route = (p0, p1) => { let d = p1 - p0; if (Math.abs(d) > per / 2) d -= Math.sign(d) * per; const pts = [at(p0)], step = Math.sign(d); for (let i = 0; i <= n; i++) { const c = cum[i] % per; const rel = ((c - p0) * step + per) % per; if (rel > 0.5 && rel < Math.abs(d) - 0.5) pts.push({ pos: rel }); } const out = [at(p0)].concat(pts.slice(1).sort((a, b) => a.pos - b.pos).map(q => at(p0 + step * q.pos))); out.push(at(p1)); return out; };
    const cols = ['#dc2626', '#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be185d'];
    const ins = (p, k) => { const c = G.centroid(room.corners), dx = c.x - p.x, dy = c.y - p.y, L = Math.hypot(dx, dy) || 1; return { x: p.x + dx / L * k, y: p.y + dy / L * k }; };
    res.circuits.filter(c => c.pos).forEach((c, ci) => {
      const col = cols[ci % cols.length], off = 8 + ci * 7, order = c.pos.slice().sort((a, b) => { const r = p => { const d = Math.abs(p - res.feedPos); return Math.min(d, per - d); }; return r(a) - r(b); });
      let prev = res.feedPos; ctx.strokeStyle = col; ctx.lineWidth = 2.5 * fs; ctx.setLineDash(c.key === 'wcDedicated' ? [] : [7 * fs, 4 * fs]);
      for (const p of order) { const pts = route(prev, p).map(q => ins(q, off)); ctx.beginPath(); pts.forEach((q, i) => { const [x, y] = V.X(q); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); prev = p; }
      ctx.setLineDash([]);
      order.forEach(p => { const [x, y] = V.X(at(p)); ctx.beginPath(); ctx.arc(x, y, 9 * fs, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 3 * fs; ctx.stroke(); });
      const lab = at(order[order.length - 1]), [lx, ly] = V.X(ins(lab, 40 + ci * 6)); ctx.font = `bold ${12 * fs}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = c.mm2 + 'mm² · ' + c.breaker + 'A'; const tw = ctx.measureText(txt).width + 10 * fs; ctx.fillStyle = col; ctx.fillRect(lx - tw / 2, ly - 10 * fs, tw, 20 * fs); ctx.fillStyle = '#fff'; ctx.fillText(txt, lx, ly);
    });
    const [x, y] = V.X(res.feed); ctx.fillStyle = '#7c3aed'; ctx.fillRect(x - 11 * fs, y - 11 * fs, 22 * fs, 22 * fs); ctx.fillStyle = '#fff'; ctx.font = `bold ${10 * fs}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('DB', x, y);
  }

  // take-off of a built-in unit made of gypsum board: board faces, frame, corner bead, shelves, LED, doors
  // gypsum for the hidden-light (LED) coves: the small dropped profile along the walls ("نازلة" for the hidden light),
  // the lip of a dropped frame that hides the LED, and the LED on top of floating panels.
  //   plain profile along the walls = soffit (offset from the wall) + vertical drop + lip that hides the LED
  //   cove of a dropped frame        = lip (upstand) on the inner edge of the frame
  // metal: an angle on the wall (C-channel already counted), a track at the drop edge, short studs/hangers every 60 cm
  function covePieces(room, cfg) {
    cfg = Object.assign({ L: 240, W: 120, lip: 6, trackBar: 300, studBar: 300 }, cfg || {});
    const out = { items: [], len: 0, stripArea: 0, boards: 0, track: 0, stud: 0, bead: 0, hangers: 0 };
    let cs = []; try { cs = Cl().coves(room) || []; } catch (e) { return out; }
    const st = (room.lights && room.lights.strip) || {};
    for (const c of cs) {
      const L = c.length || G.perimeter(c.line); if (!L) continue;
      if (c.kind === 'plain') { const soffit = Math.max(8, st.offset || 15), drop = c.drop || 12, width = soffit + drop + cfg.lip;
        out.items.push({ kind: 'plain', len: L, soffit, drop, lip: cfg.lip, width }); out.stripArea += width * L; out.track += 2 * L; out.stud += Math.ceil(L / 60) * (drop + soffit); out.hangers += Math.ceil(L / 90); out.bead += L; }
      else if (c.kind === 'cove') { const width = cfg.lip + 4; out.items.push({ kind: 'cove', len: L, lip: cfg.lip, width }); out.stripArea += width * L; out.track += L; out.stud += Math.ceil(L / 60) * cfg.lip; out.bead += L; }
      else continue;
      out.len += L;
    }
    // strips are cut along the board length: how many strips of each width fit across one board
    for (const it of out.items) { const per = Math.max(1, Math.floor(cfg.W / it.width)), n = Math.ceil(it.len * 1.05 / cfg.L); it.strips = n; it.perBoard = per; it.boards = Math.ceil(n / per); out.boards += it.boards; }
    out.stripArea /= 1e4; out.trackBars = Math.ceil(out.track * 1.05 / cfg.trackBar); out.studBars = Math.ceil(out.stud * 1.05 / cfg.studBar); out.beadBars = Math.ceil(out.bead * 1.05 / 300);
    return out;
  }
  // Built-in unit of gypsum board, built like a drywall partition:
  //  every side/divider = a stud wall: U-track at floor + ceiling, C-studs at the front edge and against the wall (and every ≤60 cm),
  //  wall track against the wall, two board faces (left + right) and a front strip, corner bead on the two front corners.
  //  top (when the unit is lower than the ceiling) and gypsum shelves = horizontal frames: track front + back, studs across.
  //  every face is cut from whole boards (L×W) → real board count + cut plan.
  function builtTakeoff(f, cfg) {
    cfg = Object.assign({ L: 240, W: 120, thick: 1.25, roomH: 0, studBar: 300, trackBar: 300, beadBar: 300, angleBar: 300 }, cfg || {});
    const op = Object.assign({ mat: 'wood', T: 10, sections: 0, secKinds: '', shelves: 4, shelfMat: 'wood', drawers: 0, doorType: f.type === 'builtin' || f.type === 'bookshelf' ? 'none' : 'hinged', led: false, ledShelves: false }, f.opt || {});
    const w = f.w, d = f.d, h = f.h, gyp = op.mat === 'gypsum', T = gyp ? Math.max(4, +op.T || 10) : 1.8;
    const n = Math.max(1, op.sections || Math.max(1, Math.round(w / (f.type === 'wardrobe' ? 80 : 90))));
    const a = String(op.secKinds || '').split(',').filter(Boolean);
    const kinds = Array.from({ length: n }, (_, i) => a[i] || (f.type === 'wardrobe' ? (i === 0 ? 'hang' : i === n - 1 && n > 2 ? 'drawers' : i % 2 ? 'shelves' : 'hang') : f.type === 'tvUnit' ? (i === Math.floor(n / 2) ? 'tv' : 'shelves') : 'shelves'));
    const sw = Math.max(5, (w - 2 * T - (n - 1) * T) / n);
    let shelves = 0, rods = 0; kinds.forEach(k => { const m = Math.max(1, op.shelves | 0); shelves += k === 'shelves' ? m : k === 'hang' ? 1 : k === 'drawers' ? 3 : k === 'tv' ? 1 : k === 'hang2' ? 2 : k === 'hangShelves' ? 1 + Math.min(4, m) : k === 'drawersHang' ? 2 : k === 'drawersShelves' ? 1 + m : 0; rods += k === 'hang' || k === 'hangShelves' || k === 'drawersHang' ? 1 : k === 'hang2' ? 2 : 0; });
    const out = { gyp, n, sw, T, kinds, shelves, rods, shelfMat: op.shelfMat, area: 0, frame: 0, bead: 0, led: 0, doorType: op.doorType, doorArea: op.doorType === 'none' ? 0 : w * h / 1e4,
      track: 0, stud: 0, wallTrack: 0, angle: 0, pieces: [], panels: [], boards: 0, sheets: [], cfg };
    if (op.led) out.led += n * sw; if (op.ledShelves) out.led += shelves * sw;
    if (!gyp) return out;
    const toCeil = cfg.roomH && h >= cfg.roomH - 3, BL = cfg.L, BW = cfg.W;
    const face = (name, a1, b1, qty) => { // a face bigger than a board is cut into pieces; every joint gets a noggin (track) behind it
      const big = Math.max(a1, b1), small = Math.min(a1, b1);
      if (small > BW && big > BL) { // both sides too big: split along the short side too
        const nb = Math.ceil(small / BW); for (let i = 0; i < nb; i++) face(name, big, Math.min(BW, small - i * BW), qty); return; }
      const nseg = Math.ceil(big / (small <= BW ? BL : BW) - 1e-6), seg = small <= BW ? BL : BW;
      for (let i = 0; i < nseg; i++) for (let q = 0; q < qty; q++) out.pieces.push({ name, a: Math.min(seg, big - i * seg), b: small });
      if (nseg > 1 && small > 20) out.track += (nseg - 1) * small * qty; // noggins behind the joints
    };
    const vert = n + 1;
    // 1) sides and dividers
    out.panels.push({ key: 'bpSides', n: vert, size: Math.round(h) + '×' + Math.round(d) + '×' + T });
    face('bpFaceSide', h, d, vert * 2);      // left + right faces
    face('bpFront', h, T, vert);              // front strip
    out.track += vert * 2 * d;                // floor + top tracks
    out.wallTrack += vert * h;                // against the wall
    const studsPer = 2 + Math.max(0, Math.ceil(d / 60) - 1); out.stud += vert * studsPer * h;
    out.bead += vert * 2 * h;                 // two front corners
    // 2) top of the unit (only when it doesn't reach the ceiling)
    if (!toCeil) { out.panels.push({ key: 'bpTop', n: 1, size: Math.round(w) + '×' + Math.round(d) });
      face('bpTopFace', w, d, 2); face('bpFront', w, T, 1); out.track += 2 * w; out.stud += (Math.ceil(w / 60) + 1) * d; out.bead += 2 * w; }
    else out.track += 2 * w; // ceiling track along the front and the wall
    // 3) gypsum shelves = small horizontal frames; wood/glass shelves sit on metal angles
    if (op.shelfMat === 'gypsum') { out.panels.push({ key: 'bpShelf', n: shelves, size: Math.round(sw) + '×' + Math.round(d) });
      face('bpShelfFace', sw, d, shelves * 2); face('bpFront', sw, T, shelves); out.track += shelves * 2 * sw; out.stud += shelves * (Math.ceil(sw / 40) + 1) * d; out.bead += shelves * 2 * sw; }
    else out.angle += shelves * 2 * d;
    // pack the pieces into whole boards (guillotine shelves, pieces may rotate)
    const P2 = out.pieces.map(p => ({ name: p.name, a: Math.max(p.a, p.b), b: Math.min(p.a, p.b) })).sort((x, y) => y.b - x.b || y.a - x.a), sheets = [];
    for (const p of P2) {
      let placed = false;
      for (const s of sheets) { for (const sh of s.shelves) if (p.b <= sh.h + 0.01 && sh.x + p.a <= BL + 0.01) { sh.items.push({ name: p.name, x: sh.x, y: sh.y, w: p.a, h: p.b }); sh.x += p.a; placed = true; break; }
        if (placed) break; if (s.y + p.b <= BW + 0.01 && p.a <= BL) { const sh = { y: s.y, h: p.b, x: p.a, items: [{ name: p.name, x: 0, y: s.y, w: p.a, h: p.b }] }; s.shelves.push(sh); s.y += p.b; placed = true; break; } }
      if (!placed) { const sh = { y: 0, h: p.b, x: p.a, items: [{ name: p.name, x: 0, y: 0, w: p.a, h: p.b }] }; sheets.push({ y: p.b, shelves: [sh] }); }
    }
    out.sheets = sheets; out.boards = sheets.length;
    out.area = out.pieces.reduce((t, p) => t + p.a * p.b, 0) / 1e4;
    out.waste = out.boards ? Math.max(0, 100 - out.area * 1e4 / (out.boards * BL * BW) * 100) : 0;
    out.frame = out.track + out.stud + out.wallTrack;
    out.trackBars = Math.ceil((out.track + out.wallTrack) * 1.05 / cfg.trackBar); out.studBars = Math.ceil(out.stud * 1.05 / cfg.studBar);
    out.beadBars = Math.ceil(out.bead * 1.05 / cfg.beadBar); out.angleBars = out.angle ? Math.ceil(out.angle * 1.05 / cfg.angleBar) : 0;
    out.screwsG = Math.ceil(out.area * 30); out.screwsM = Math.ceil(out.stud / 30 * 2 + 4 * vert * studsPer);
    return out;
  }
  // shop drawings of a gypsum built-in: front elevation of the metal frame, side section, and the board layout on the faces
  function drawBuiltFrame(ctx, w, h, f, B, t, fs, mode) {
    fs = fs || 1; mode = mode || 'metal';
    const W0 = f.w, H0 = f.h, D0 = f.d, T = B.T, n = B.n, sw = B.sw, pad = 70 * fs, gap = 60 * fs;
    // left: front elevation (W0 × H0) · right: side section (D0 × H0)
    const s = Math.min((w - 2 * pad - gap) / (W0 + D0), (h - 2 * pad - 20 * fs) / H0), ox = pad, oy = pad + 20 * fs + (h - 2 * pad - 20 * fs - H0 * s) / 2, sx = ox + W0 * s + gap;
    const X = x => ox + x * s, Y = y => oy + (H0 - y) * s, SX = x => sx + x * s;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    const col = { track: '#2563eb', stud: '#0d9488', bead: '#7c3aed', angle: '#f97316', board: '#cbd5e1', strip: '#fde68a', nog: '#1d4ed8' };
    const rect = (x, y, ww, hh, fill, stroke, lw) => { ctx.fillStyle = fill; ctx.fillRect(x, y, ww, hh); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = (lw || 1) * fs; ctx.strokeRect(x, y, ww, hh); } };
    const label = (txt, x, y, c, sz) => { ctx.save(); ctx.direction = 'ltr'; ctx.font = `bold ${(sz || 12) * fs}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const tw = ctx.measureText(txt).width + 8 * fs; ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(x - tw / 2, y - 9 * fs, tw, 18 * fs); ctx.fillStyle = c || '#0f172a'; ctx.fillText(txt, x, y); ctx.restore(); };
    const dimH = (x0, x1, y, txt) => { ctx.strokeStyle = '#475569'; ctx.lineWidth = 1 * fs; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.moveTo(x0, y - 5 * fs); ctx.lineTo(x0, y + 5 * fs); ctx.moveTo(x1, y - 5 * fs); ctx.lineTo(x1, y + 5 * fs); ctx.stroke(); label(txt, (x0 + x1) / 2, y, '#334155', 11); };
    const dimV = (x, y0, y1, txt) => { ctx.strokeStyle = '#475569'; ctx.lineWidth = 1 * fs; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.moveTo(x - 5 * fs, y0); ctx.lineTo(x + 5 * fs, y0); ctx.moveTo(x - 5 * fs, y1); ctx.lineTo(x + 5 * fs, y1); ctx.stroke(); ctx.save(); ctx.translate(x, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2); label(txt, 0, 0, '#334155', 11); ctx.restore(); };
    const toCeil = B.cfg.roomH && H0 >= B.cfg.roomH - 3, topT = toCeil ? 0 : T, xs = [];
    for (let i = 0; i <= n; i++) xs.push(i * (sw + T));
    // ---- front elevation ----
    rect(X(0), Y(H0), W0 * s, H0 * s, '#f8fafc', '#0f172a', 2);
    xs.forEach((x0, i) => {
      if (mode === 'metal') { rect(X(x0), Y(H0 - topT), T * s, (H0 - topT) * s, 'rgba(13,148,136,.35)', col.stud, 2); rect(X(x0), Y(4), T * s, 4 * s, col.track, null); rect(X(x0), Y(H0 - topT), T * s, 4 * s, col.track, null);
        ctx.strokeStyle = col.bead; ctx.lineWidth = 1.6 * fs; ctx.setLineDash([6 * fs, 4 * fs]); ctx.beginPath(); ctx.moveTo(X(x0) + 1, Y(0)); ctx.lineTo(X(x0) + 1, Y(H0 - topT)); ctx.moveTo(X(x0 + T) - 1, Y(0)); ctx.lineTo(X(x0 + T) - 1, Y(H0 - topT)); ctx.stroke(); ctx.setLineDash([]); }
      else { rect(X(x0), Y(H0 - topT), T * s, (H0 - topT) * s, col.strip, '#92400e', 1); for (let y = B.cfg.L; y < H0 - topT; y += B.cfg.L) { ctx.strokeStyle = '#dc2626'; ctx.setLineDash([4 * fs, 3 * fs]); ctx.beginPath(); ctx.moveTo(X(x0), Y(y)); ctx.lineTo(X(x0 + T), Y(y)); ctx.stroke(); ctx.setLineDash([]); } }
    });
    if (!toCeil) { if (mode === 'metal') { rect(X(0), Y(H0), W0 * s, T * s, 'rgba(13,148,136,.18)', col.stud, 1.5); rect(X(0), Y(H0), W0 * s, 3 * s, col.track, null); rect(X(0), Y(H0 - T + 3), W0 * s, 3 * s, col.track, null); } else rect(X(0), Y(H0), W0 * s, T * s, col.strip, '#92400e', 1); }
    else if (mode === 'metal') rect(X(0), Y(H0), W0 * s, 3 * s, col.track, null);
    // shelves, rails, drawers inside each section
    const y0 = 0, y1 = H0 - topT;
    B.kinds.forEach((k, i) => {
      const xa = xs[i] + T, xb = xa + sw, sh = (yy, gyp) => { if (gyp || B.shelfMat === 'gypsum') rect(X(xa), Y(yy + 3), sw * s, 6 * s, mode === 'metal' ? 'rgba(13,148,136,.25)' : col.strip, mode === 'metal' ? col.stud : '#92400e', 1); else { rect(X(xa), Y(yy + 1), sw * s, 1.8 * s, '#c8a97e', '#7c5a2a', 1); if (mode === 'metal') { rect(X(xa), Y(yy), 3 * s, 3 * s, col.angle, null); rect(X(xb - 3), Y(yy), 3 * s, 3 * s, col.angle, null); } } };
      const rail = yy => { ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3 * fs; ctx.beginPath(); ctx.moveTo(X(xa + 2), Y(yy)); ctx.lineTo(X(xb - 2), Y(yy)); ctx.stroke(); };
      const H = y1 - y0, m = Math.max(1, (f.opt && f.opt.shelves) | 0 || 4);
      if (k === 'shelves') for (let j = 1; j <= m; j++) sh(y0 + j * H / (m + 1));
      else if (k === 'hang') { sh(y1 - 32); rail(y1 - 40); }
      else if (k === 'hang2') { sh(y1 - 30); rail(y1 - 38); sh(y0 + H * 0.5); rail(y0 + H * 0.5 - 8); }
      else if (k === 'hangShelves') { sh(y1 - 30); rail(y1 - 38); const top = y0 + H * 0.45, mm = Math.min(4, m); for (let j = 1; j <= mm; j++) sh(y0 + j * (top - y0) / (mm + 1)); sh(top); }
      else if (k === 'drawers' || k === 'drawersHang' || k === 'drawersShelves') { const nd = Math.max(2, (f.opt && f.opt.drawers) || 3), dh = Math.min(22, H * 0.4 / nd); for (let j = 0; j < nd; j++) rect(X(xa + 1), Y(y0 + (j + 1) * dh - 0.5), (sw - 2) * s, (dh - 1) * s, '#e7dcc8', '#7c5a2a', 1); const yt = y0 + nd * dh; sh(yt);
        if (k === 'drawersHang') { sh(y1 - 30); rail(y1 - 38); } else if (k !== 'drawers') for (let j = 1; j <= m; j++) sh(yt + j * (y1 - yt) / (m + 1)); else for (let j = 1; j <= 2; j++) sh(yt + j * (y1 - yt) / 3); }
      label(String(i + 1), X(xa + sw / 2), Y(y1) + 14 * fs, '#0f766e', 12);
    });
    dimH(X(0), X(W0), Y(0) + 28 * fs, Math.round(W0) + ' cm'); dimV(X(0) - 28 * fs, Y(0), Y(H0), Math.round(H0) + ' cm');
    xs.slice(0, n).forEach((x0, i) => dimH(X(x0 + T), X(x0 + T + sw), Y(0) + 12 * fs, Math.round(sw)));
    // ---- side section of one side/divider ----
    rect(SX(0), Y(H0 - topT), D0 * s, (H0 - topT) * s, mode === 'metal' ? '#f8fafc' : col.board, '#0f172a', 2);
    if (mode === 'metal') {
      rect(SX(0), Y(4), D0 * s, 4 * s, col.track, null); rect(SX(0), Y(H0 - topT), D0 * s, 4 * s, col.track, null);
      const nst = 2 + Math.max(0, Math.ceil(D0 / 60) - 1); for (let i = 0; i < nst; i++) { const x = i === 0 ? 0 : i === nst - 1 ? D0 - 5 : i * D0 / (nst - 1) - 2.5; rect(SX(x), Y(H0 - topT - 4), 5 * s, (H0 - topT - 8) * s, col.stud, null); }
      for (let y = B.cfg.L; y < H0 - topT - 5; y += B.cfg.L) rect(SX(0), Y(y + 2), D0 * s, 4 * s, col.nog, null);
      label(t('wallW'), SX(0) - 16 * fs, Y(H0 / 2), '#475569', 10); label(t('frontW'), SX(D0) + 18 * fs, Y(H0 / 2), '#475569', 10);
    } else {
      for (let y = 0; y < H0 - topT; y += B.cfg.L) { const hh = Math.min(B.cfg.L, H0 - topT - y); rect(SX(0), Y(y + hh), D0 * s, hh * s, '#bfdbfe', '#1e40af', 1.2); label(Math.round(hh) + '×' + Math.round(D0), SX(D0 / 2), Y(y + hh / 2), '#1e3a8a', 11); }
    }
    dimH(SX(0), SX(D0), Y(0) + 28 * fs, Math.round(D0) + ' cm');
    // legend
    const lg = mode === 'metal' ? [[col.track, t('builtInTrack')], [col.stud, t('builtInStud')], [col.nog, t('nogginW')], [col.bead, t('cornerBead')], [col.angle, t('shelfAngles')]] : [['#bfdbfe', t('bpFaceSide')], [col.strip, t('bpFront')], ['#dc2626', t('jointW')]];
    ctx.save(); ctx.direction = 'ltr'; ctx.font = `${11 * fs}px system-ui`; ctx.textBaseline = 'middle'; let lx = 16 * fs, ly = 16 * fs; lg.forEach(([c, tx]) => { const tw = ctx.measureText(tx).width + 44 * fs; if (lx + tw > w - 10 * fs) { lx = 16 * fs; ly += 18 * fs; } ctx.fillStyle = c; ctx.fillRect(lx, ly - 4 * fs, 16 * fs, 8 * fs); ctx.fillStyle = '#334155'; ctx.direction = /[\u0600-\u06FF]/.test(tx) ? 'rtl' : 'ltr'; ctx.textAlign = 'left'; ctx.fillText(tx, lx + 20 * fs, ly); lx += tw; }); ctx.restore();
  }
  // board cut plan of a built-in unit
  function drawBuiltSheets(ctx, w, h, B, t, fs) {
    fs = fs || 1; const L = B.cfg.L, W = B.cfg.W, n = B.sheets.length, cols = Math.min(3, n) || 1, rows = Math.ceil(n / cols), pad = 14 * fs;
    const cw = (w - pad * (cols + 1)) / cols, s = Math.min(cw / L, ((h - pad * (rows + 1)) / rows - 18 * fs) / W);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const col = { bpFaceSide: '#bfdbfe', bpFront: '#fde68a', bpTopFace: '#bbf7d0', bpShelfFace: '#fbcfe8' };
    B.sheets.forEach((sh, i) => {
      const x0 = pad + (i % cols) * (cw + pad), y0 = pad + Math.floor(i / cols) * ((h - pad) / rows) + 16 * fs;
      ctx.fillStyle = '#334155'; ctx.font = `bold ${12 * fs}px system-ui`; ctx.fillText('#' + (i + 1) + '  ' + L + '×' + W, x0 + L * s / 2, y0 - 9 * fs);
      ctx.fillStyle = '#f1f5f9'; ctx.fillRect(x0, y0, L * s, W * s);
      for (const sv of sh.shelves) for (const it of sv.items) { ctx.fillStyle = col[it.name] || '#e2e8f0'; ctx.fillRect(x0 + it.x * s, y0 + it.y * s, it.w * s, it.h * s); ctx.strokeStyle = '#475569'; ctx.lineWidth = 1; ctx.strokeRect(x0 + it.x * s, y0 + it.y * s, it.w * s, it.h * s);
        if (it.w * s > 30 * fs && it.h * s > 12 * fs) { ctx.fillStyle = '#0f172a'; ctx.font = `${Math.min(11, it.h * s / 2) * fs}px system-ui`; ctx.fillText('⁦' + Math.round(it.w) + '×' + Math.round(it.h) + '⁩', x0 + (it.x + it.w / 2) * s, y0 + (it.y + it.h / 2) * s); } }
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, L * s, W * s);
    });
  }

  const api = { drawBuiltFrame, covePieces, drawBuiltSheets, builtTakeoff, drawWiring, LOADS, DEDICATED, sizeFor, wiring, wiringHouse, axes, boards, metal, packBars, checkMetal, optimizeBoards, tiles, optimizeTiles, drawTiles, electric, drawBoards, drawMetal, drawElectric };
  if (node) module.exports = api; else root.Pro = Object.assign(root.Pro || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);

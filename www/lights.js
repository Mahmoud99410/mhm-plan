// MHM Plan — ceiling lighting layout (spotlights, hidden LED strip) — pure functions
(function (root) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : root.Geom;

  function defaults() {
    return {
      spots: { on: false, where: 'auto', skipCorners: [], mode: 'count', count: 6, corners: false, cornerMargin: 40, rows: 2, cols: 3, perWall: 3, offset: 60, margin: 0, shape: 'round', size: 9, color: 'warm', codes: true, price: 0 },
      strip: { on: false, offset: 15, color: 'warm', profile: 'cove', price: 0, profilePrice: 0 },
      magnetic: { on: false, layout: 'perimeter', offset: 40, lines: 2, mount: 'recessed', color: '#111827', spots: 0, linear: 0, grille: 0, spotW: 10, linearW: 20, grilleW: 12, lightColor: 'warm' },
      profile: { on: false, type: 'trimless16', where: 'gyp', inset: 8, offset: 30, width: 3, color: 'cool' },
    };
  }

  // Bounding box of the room aligned with its first wall (so rotated rooms work too)
  function frame(room) {
    const P = room.corners, a = P[0], b = P[1];
    const L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const loc = P.map(p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy }));
    const u0 = Math.min(...loc.map(p => p.u)), u1 = Math.max(...loc.map(p => p.u)), v0 = Math.min(...loc.map(p => p.v)), v1 = Math.max(...loc.map(p => p.v));
    const toW = (u, v) => ({ x: a.x + ux * u + vx * v, y: a.y + uy * u + vy * v });
    return { u0, u1, v0, v1, toW, W: u1 - u0, H: v1 - v0 };
  }

  const Cmod = () => (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
  // box of any polygon aligned with the room's first wall
  function frameOf(poly, room) {
    const a = room.corners[0], b = room.corners[1], L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const loc = poly.map(p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy }));
    const u0 = Math.min(...loc.map(p => p.u)), u1 = Math.max(...loc.map(p => p.u)), v0 = Math.min(...loc.map(p => p.v)), v1 = Math.max(...loc.map(p => p.v));
    return { u0, u1, v0, v1, W: u1 - u0, H: v1 - v0, toW: (u, v) => ({ x: a.x + ux * u + vx * v, y: a.y + uy * u + vy * v }) };
  }
  // n points evenly along a closed loop: per side in proportion to its length (symmetric on rectangles), by arc length on curves
  function alongLoop(lp, n) {
    if (n <= 0) return [];
    const segs = lp.map((p, i) => [p, lp[(i + 1) % lp.length]]).map(([p, q]) => ({ p, q, L: G.dist(p, q) })).filter(x => x.L > 1);
    const P = segs.reduce((a, x) => a + x.L, 0), out = [];
    if (segs.length <= 8 && n >= segs.length) {
      let k = segs.map(x => Math.max(1, Math.round(n * x.L / P))), diff = n - k.reduce((a, b) => a + b, 0);
      while (diff !== 0) { // fix rounding on the longest / shortest sides
        const order = segs.map((x, i) => [x.L / k[i], i]).sort((a, b) => diff > 0 ? b[0] - a[0] : a[0] - b[0]);
        const i = order.find(([, j]) => diff > 0 || k[j] > 1); if (!i) break; k[i[1]] += diff > 0 ? 1 : -1; diff += diff > 0 ? -1 : 1;
      }
      segs.forEach((x, i) => { for (let j = 0; j < k[i]; j++) { const f = (j + 0.5) / k[i]; out.push({ x: G.r2(x.p.x + (x.q.x - x.p.x) * f), y: G.r2(x.p.y + (x.q.y - x.p.y) * f) }); } });
      return out;
    }
    for (let j = 0; j < n; j++) {
      let d = (j + 0.5) * P / n;
      for (const x of segs) { if (d <= x.L) { const f = d / x.L; out.push({ x: G.r2(x.p.x + (x.q.x - x.p.x) * f), y: G.r2(x.p.y + (x.q.y - x.p.y) * f) }); break; } d -= x.L; }
    }
    return out;
  }
  // n points spread evenly over a polygon (Lloyd relaxation on a fine sample), at least `margin` from its edges
  function spread(poly, n, margin, fixed) {
    fixed = fixed || [];
    const A = G.area(poly); if (n <= 0 || A <= 0) return [];
    const inner = margin > 0 ? G.offsetPoly(poly, -margin) : poly;
    const base = G.area(inner) > A * 0.2 ? inner : poly;
    const xs = base.map(p => p.x), ys = base.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const step = Math.max(4, Math.sqrt(G.area(base) / (n * 60))), cand = [];
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (G.pointInPoly({ x, y }, base)) cand.push({ x, y });
    if (!cand.length) return [G.centroid(poly)];
    // farthest-point start
    const c0 = G.centroid(base), nf = fixed.length; let seeds = nf ? fixed.slice() : [cand.reduce((b, p) => G.dist(p, c0) < G.dist(b, c0) ? p : b, cand[0])];
    while (seeds.length < n + nf) { let best = null, bd = -1; for (const p of cand) { const d = Math.min(...seeds.map(q => G.dist(p, q))); if (d > bd) { bd = d; best = p; } } seeds.push(best); }
    for (let it = 0; it < 40; it++) {
      const acc = seeds.map(() => ({ x: 0, y: 0, n: 0 }));
      for (const p of cand) { let bi = 0, bd = Infinity; seeds.forEach((q, i) => { const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (d < bd) { bd = d; bi = i; } }); acc[bi].x += p.x; acc[bi].y += p.y; acc[bi].n++; }
      seeds = seeds.map((q, i) => i < nf ? q : acc[i].n ? { x: acc[i].x / acc[i].n, y: acc[i].y / acc[i].n } : q);
    }
    return seeds.slice(nf).map(q => G.pointInPoly(q, base) ? q : cand.reduce((b, p) => G.dist(p, q) < G.dist(b, q) ? p : b, cand[0]));
  }
  // rectilinear rooms (L, T, U…): cut into rectangles and give each its own even grid, so rows stay aligned
  function rectSplit(poly, room, n) {
    const f = frameOf(poly, room), a = room.corners[0], b = room.corners[1], L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const loc = poly.map(p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy }));
    const ortho = loc.every((p, i) => { const q = loc[(i + 1) % loc.length]; return Math.abs(p.u - q.u) < 0.5 || Math.abs(p.v - q.v) < 0.5; });
    if (!ortho) return null;
    const vs = [...new Set(loc.map(p => Math.round(p.v * 10) / 10))].sort((x, y) => x - y);
    let rects = [];
    for (let i = 0; i < vs.length - 1; i++) {
      const vm = (vs[i] + vs[i + 1]) / 2, xs = [];
      loc.forEach((p, k) => { const q = loc[(k + 1) % loc.length]; if ((p.v > vm) !== (q.v > vm)) xs.push(p.u + (vm - p.v) / (q.v - p.v) * (q.u - p.u)); });
      xs.sort((x, y) => x - y);
      for (let k = 0; k + 1 < xs.length; k += 2) rects.push({ u0: xs[k], u1: xs[k + 1], v0: vs[i], v1: vs[i + 1] });
    }
    // merge stacked strips with the same span
    for (let changed = true; changed;) { changed = false;
      for (let i = 0; i < rects.length && !changed; i++) for (let j = 0; j < rects.length && !changed; j++) { const A = rects[i], B = rects[j]; if (i !== j && Math.abs(A.u0 - B.u0) < 0.5 && Math.abs(A.u1 - B.u1) < 0.5 && Math.abs(A.v1 - B.v0) < 0.5) { A.v1 = B.v1; rects.splice(j, 1); changed = true; } } }
    rects = rects.filter(r => r.u1 - r.u0 > 20 && r.v1 - r.v0 > 20);
    const area = rects.reduce((s2, r) => s2 + (r.u1 - r.u0) * (r.v1 - r.v0), 0) || 1;
    let k = rects.map(r => Math.max(0, Math.round(n * (r.u1 - r.u0) * (r.v1 - r.v0) / area))), diff = n - k.reduce((x, y) => x + y, 0);
    while (diff) { const order = rects.map((r, i) => [(r.u1 - r.u0) * (r.v1 - r.v0) / Math.max(1, k[i]), i]).sort((x, y) => diff > 0 ? y[0] - x[0] : x[0] - y[0]); const j = order.find(([, i]) => diff > 0 || k[i] > 0); if (!j) break; k[j[1]] += diff > 0 ? 1 : -1; diff += diff > 0 ? -1 : 1; }
    const out = [];
    rects.forEach((r, i) => { if (!k[i]) return; const W = r.u1 - r.u0, H = r.v1 - r.v0, g = bestGrid(k[i], W, H);
      for (let a2 = 0; a2 < g.rows; a2++) for (let c = 0; c < g.cols; c++) out.push(f.toW(r.u0 + (c + 0.5) * W / g.cols, r.v0 + (a2 + 0.5) * H / g.rows)); });
    return out.map(p => ({ x: G.r2(p.x), y: G.r2(p.y) }));
  }
  // "spots in the corners" is a hard rule: one spot in every corner (each corner = a column), at the corner margin from both walls,
  // unless the user excluded that corner; the remaining spots are laid out between them, measured from those corner spots
  function cornerLayout(room, s, where, want, ds, holes) {
    const m = Math.max(10, s.cornerMargin || 40), inner = G.offsetPoly(room.corners, -m), labels = room.labels || [];
    const skip = new Set(s.skipCorners || []);
    const cpts = []; inner.forEach((p, i) => { if (!skip.has(labels[i]) && G.pointInPoly(p, room.corners)) cpts.push({ x: G.r2(p.x), y: G.r2(p.y), corner: labels[i] || String(i + 1) }); });
    let rest = Math.max(0, want - cpts.length), more = [];
    if (s.betweenOn) { // a fixed number of spots between every two corner spots, evenly spaced from corner spot to corner spot
      inner.forEach((p, i) => { const q = inner[(i + 1) % inner.length], k = Math.max(0, Math.round(s.perWall && s.perWall[i] != null && s.betweenMode === 'perWall' ? s.perWall[i] : (s.between || 0)));
        for (let j = 1; j <= k; j++) { const f = j / (k + 1); more.push({ x: G.r2(p.x + (q.x - p.x) * f), y: G.r2(p.y + (q.y - p.y) * f), wallI: i }); } });
      rest = 0;
    }
    if (rest && where === 'frame') {
      const segs = inner.map((p, i) => [p, inner[(i + 1) % inner.length]]), P = segs.reduce((a, [p, q]) => a + G.dist(p, q), 0) || 1;
      let k = segs.map(([p, q]) => Math.floor(rest * G.dist(p, q) / P)), left = rest - k.reduce((a, b) => a + b, 0);
      const rem = segs.map(([p, q], i) => [rest * G.dist(p, q) / P - k[i], i]).sort((a, b) => b[0] - a[0]); for (let j = 0; j < left; j++) k[rem[j % rem.length][1]]++;
      segs.forEach(([p, q], i) => { for (let j = 0; j < k[i]; j++) { const f = (j + 1) / (k[i] + 1); more.push({ x: G.r2(p.x + (q.x - p.x) * f), y: G.r2(p.y + (q.y - p.y) * f) }); } });
    } else if (rest) {
      const F = frame(room), rectLike = G.area(room.corners) > 0.97 * F.W * F.H && room.corners.length === 4;
      let grid = null;
      if (rectLike && (where === 'room' || where === 'auto')) { // whole grid with the corner spots as its corners
        let best = null; for (const total of [want + (4 - cpts.length), want, want + (4 - cpts.length) + 1]) { for (let r = 2; r <= total; r++) { if (total % r) continue; const c = total / r; if (c < 2) continue; const e = Math.abs(Math.log(((F.W - 2 * m) / (c - 1)) / ((F.H - 2 * m) / (r - 1)))); if (!best || e < best.e) best = { r, c, e }; } if (best) break; }
        if (best) { grid = []; for (let i = 0; i < best.r; i++) for (let j = 0; j < best.c; j++) { const edgeI = i === 0 || i === best.r - 1, edgeJ = j === 0 || j === best.c - 1; if (edgeI && edgeJ) continue; const p = F.toW(F.u0 + m + j * (F.W - 2 * m) / (best.c - 1), F.v0 + m + i * (F.H - 2 * m) / (best.r - 1)); grid.push({ x: G.r2(p.x), y: G.r2(p.y) }); } }
      }
      if (grid) more = grid;
      else {
        const isl = ds.slabs.find(x => !x.attached && !x.tablo && !x.beam);
        const area = where === 'recess' && holes.length ? holes.reduce((a, h) => G.area(h) > G.area(a) ? h : a, holes[0]) : where === 'island' && isl ? isl.outer : room.corners;
        more = spread(area, rest, area === room.corners ? m : 20, area === room.corners ? cpts : []).map(p => ({ x: G.r2(p.x), y: G.r2(p.y) }));
      }
    }
    const pts = cpts.concat(more); pts.forEach((p, i) => { p.code = 'S' + (i + 1); });
    return { pts, info: { mode: 'corners', count: pts.length, margin: m, corners: cpts.length, skipped: [...skip], where, between: !!s.betweenOn, gaps: s.betweenOn ? inner.map((p, i) => { const q = inner[(i + 1) % inner.length], k = Math.max(0, Math.round(s.betweenMode === 'perWall' && s.perWall && s.perWall[i] != null ? s.perWall[i] : (s.between || 0))); return G.dist(p, q) / (k + 1); }) : null } };
  }
  // problems a technician would hit on site
  function check(room) {
    const C = Cmod(), sp = allSpots(room), out = []; if (!sp.length) return out;
    const n = room.corners.length, segD = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1; const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)); return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy); };
    const polyD = (p, poly, closed) => { let m = Infinity; const N = poly.length; for (let i = 0; i < (closed === false ? N - 1 : N); i++) m = Math.min(m, segD(p, poly[i], poly[(i + 1) % N])); return m; };
    const ds = C ? C.design(room) : { slabs: [] };
    const edges = []; for (const sl of ds.slabs) { if (!sl.attached || sl.beam) edges.push(sl.outer); (sl.holes || []).forEach(h => edges.push(h)); if (sl.beam) edges.push(sl.outer); }
    const leds = C ? C.coves(room, ds).map(c => [c.line, true]).concat(C.profiles(room, ds).map(c => [c.line, c.closed])) : [];
    for (const p of sp) {
      if (!G.pointInPoly(p, room.corners)) { out.push({ code: p.code, key: 'wOutside' }); continue; }
      const dw = polyD(p, room.corners); if (dw < 25) out.push({ code: p.code, key: 'wNearWall', v: dw });
      const de = Math.min(Infinity, ...edges.map(e => polyD(p, e))); if (de < 10) out.push({ code: p.code, key: 'wOnEdge', v: de });
      const dl = Math.min(Infinity, ...leds.map(([l, c]) => polyD(p, l, c))); if (dl < 12) out.push({ code: p.code, key: 'wNearLed', v: dl });
    }
    for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) { const d = G.dist(sp[i], sp[j]); if (d < 40) out.push({ code: sp[i].code + '/' + sp[j].code, key: 'wTooClose', v: d }); }
    void n; return out;
  }
  // Grid: evenly spaced — distance between spots = s, distance to the wall = s/2 (or a fixed margin)
  function spots(room) {
    const L = room.lights; if (!L || !L.spots || !L.spots.on) return { pts: [], info: null };
    const s = L.spots;
    if (s.mode === 'perimeter') {
      // n spots on each wall line, at `offset` from the wall, evenly spaced along it
      const inner = G.offsetPoly(room.corners, -s.offset); const pts = [];
      inner.forEach((p, i) => {
        const q = inner[(i + 1) % inner.length], n = Math.max(0, Math.round(s.perWall));
        for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; pts.push({ x: G.r2(p.x + (q.x - p.x) * f), y: G.r2(p.y + (q.y - p.y) * f), wall: i, code: 'S' + (pts.length + 1) }); }
      });
      const walls = inner.map((p, i) => { const q = inner[(i + 1) % inner.length], len = G.dist(p, q), n = Math.max(1, Math.round(s.perWall)); return { len, gap: len / n, edge: len / n / 2 }; });
      return { pts, info: { mode: 'perimeter', count: pts.length, offset: s.offset, walls } };
    }
    // where do the spots go? auto: on the dropped gypsum band when the ceiling has one, otherwise the whole room
    const C = Cmod();
    let where = s.where || 'auto';
    const ds = C ? C.design(room) : { slabs: [] };
    const holes = ds.slabs.filter(x => x.attached && !x.beam).flatMap(x => x.holes);
    if (where === 'auto') where = holes.length && s.mode === 'count' ? 'frame' : 'room';
    if ((where === 'frame' || where === 'recess') && !holes.length) where = 'room';
    const want = s.mode === 'count' ? Math.max(1, Math.round(s.count || 1)) : Math.max(1, Math.round(s.rows)) * Math.max(1, Math.round(s.cols));
    if (s.mode === 'count' && s.corners) return cornerLayout(room, s, where, want, ds, holes);
    if (where === 'frame') {
      // the spots run along the middle of the dropped band between the walls and the first cut-out
      const outerHoles = ds.slabs.filter(x => x.attached && !x.beam && x.outer === room.corners).flatMap(x => x.holes);
      const hs = outerHoles.length ? outerHoles : holes, n0 = room.corners.length;
      let band = Infinity;
      for (const h of hs) for (const p of h) for (let i = 0; i < n0; i++) { const A = room.corners[i], B = room.corners[(i + 1) % n0], dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy) / L2)); band = Math.min(band, Math.hypot(p.x - A.x - k * dx, p.y - A.y - k * dy)); }
      const cw = (room.ceiling && room.ceiling.width) || 60;
      if (!isFinite(band)) band = cw; else band = Math.max(band, Math.min(cw, band * 2));
      const loop = G.offsetPoly(room.corners, -band / 2);
      const pts = alongLoop(loop, want);
      pts.forEach((p, i) => { p.code = 'S' + (i + 1); });
      const P2 = G.perimeter(loop) / Math.max(1, pts.length);
      return { pts, info: { mode: 'frame', count: pts.length, fromWall: band / 2, gap: P2, where } };
    }
    const island = ds.slabs.find(x => !x.attached && !x.tablo && !x.beam);
    if (where === 'room' && (s.where || 'auto') === 'auto' && island) where = 'island';
    const area = where === 'island' ? island.outer : where === 'recess' ? holes.reduce((m, h) => G.area(h) > G.area(m) ? h : m, holes[0]) : room.corners;
    const f = where === 'recess' || where === 'island' ? frameOf(area, room) : frame(room);
    const rectLike = G.area(area) > 0.97 * f.W * f.H;
    let rows = Math.max(1, Math.round(s.rows)), cols = Math.max(1, Math.round(s.cols));
    if (s.mode === 'count') { const b = bestGrid(want, f.W, f.H); rows = b.rows; cols = b.cols; }
    if (!rectLike) {
      // L-shaped / odd rooms: spread the spots evenly over the real shape (centroidal Voronoi), keeping off the walls
      const m0 = s.mode === 'count' ? (s.corners ? (s.cornerMargin || 40) : 0) : (s.margin || 0);
      const pts = (rectSplit(area, room, s.mode === 'count' ? want : rows * cols) || spread(area, s.mode === 'count' ? want : rows * cols, m0)).map((p, i) => ({ x: G.r2(p.x), y: G.r2(p.y), code: 'S' + (i + 1) }));
      return { pts, info: { mode: 'spread', count: pts.length, where } };
    }
    const m = s.mode === 'count' ? (s.corners ? (s.cornerMargin || 40) : null) : (s.margin > 0 ? s.margin : null);
    const gu = m != null ? (cols > 1 ? (f.W - 2 * m) / (cols - 1) : 0) : f.W / cols;
    const gv = m != null ? (rows > 1 ? (f.H - 2 * m) / (rows - 1) : 0) : f.H / rows;
    const eu = m != null ? (cols > 1 ? m : f.W / 2) : gu / 2, ev = m != null ? (rows > 1 ? m : f.H / 2) : gv / 2;
    const pts = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = f.toW(f.u0 + eu + c * gu, f.v0 + ev + r * gv);
      if (G.pointInPoly(p, area)) pts.push({ x: G.r2(p.x), y: G.r2(p.y), code: 'S' + (pts.length + 1), du: G.r2(eu + c * gu), dv: G.r2(ev + r * gv), row: r + 1, col: c + 1 });
    }
    return { pts, info: { mode: 'grid', where, count: pts.length, rows, cols, gapU: gu, gapV: gv, edgeU: eu, edgeV: ev, W: f.W, H: f.H } };
  }

  // rows × cols = n with cell shape closest to square for a W × H room
  function bestGrid(n, W, H) {
    let best = { rows: 1, cols: n, err: Infinity };
    for (let r = 1; r <= n; r++) { if (n % r) continue; const c = n / r, e = Math.abs(Math.log((W / c) / (H / r))); if (e < best.err) best = { rows: r, cols: c, err: e }; }
    return best;
  }

  // hidden LED: follows the gypsum design (coves, floating parts, tablos) — see ceiling.js
  function strip(room) {
    const C = (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
    const L = room.lights;
    if (!C) { if (!L || !L.strip || !L.strip.on) return null; const line = G.offsetPoly(room.corners, -L.strip.offset); return { line, lines: [{ line }], length: G.perimeter(line), profileLength: G.perimeter(room.corners) }; }
    const cv = C.coves(room); if (!cv.length) return null;
    const length = cv.reduce((a, c) => a + c.length, 0);
    return { line: cv[0].line, lines: cv, length, profileLength: length };
  }
  // engraved LED profile lines (separate from the hidden light)
  function profile(room) {
    const C = (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
    if (!C) return null; const lines = C.profiles(room); if (!lines.length) return null;
    return { lines, length: lines.reduce((a, c) => a + c.length, 0) };
  }
  // every spotlight of the room: the main layout + those under tablos
  function allSpots(room) {
    const C = (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
    const a = spots(room).pts; return C ? a.concat(C.tabloSpots(room)) : a;
  }

  const KELVIN = { warm: { k: 3000, hex: '#ffd08a' }, neutral: { k: 4000, hex: '#fff1d6' }, cool: { k: 6500, hex: '#e6f0ff' } };
  const api = { check, spread, alongLoop, defaults, spots, strip, profile, allSpots, frame, KELVIN, bestGrid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lights = api;
})(typeof window !== 'undefined' ? window : globalThis);

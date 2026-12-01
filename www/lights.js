// MHM Plan — ceiling lighting layout (spotlights, hidden LED strip) — pure functions
(function (root) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : root.Geom;

  function defaults() {
    return {
      spots: { on: false, mode: 'count', count: 6, corners: false, cornerMargin: 40, rows: 2, cols: 3, perWall: 3, offset: 60, margin: 0, shape: 'round', size: 9, color: 'warm', codes: true, price: 0 },
      strip: { on: false, offset: 15, color: 'warm', profile: 'recessed', inset: 8, width: 3, price: 0, profilePrice: 0 },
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
    const f = frame(room);
    let rows = Math.max(1, Math.round(s.rows)), cols = Math.max(1, Math.round(s.cols));
    if (s.mode === 'count') { const b = bestGrid(Math.max(1, Math.round(s.count || 1)), f.W, f.H); rows = b.rows; cols = b.cols; }
    const m = s.mode === 'count' ? (s.corners ? (s.cornerMargin || 40) : null) : (s.margin > 0 ? s.margin : null);
    const gu = m != null ? (cols > 1 ? (f.W - 2 * m) / (cols - 1) : 0) : f.W / cols;
    const gv = m != null ? (rows > 1 ? (f.H - 2 * m) / (rows - 1) : 0) : f.H / rows;
    const eu = m != null ? (cols > 1 ? m : f.W / 2) : gu / 2, ev = m != null ? (rows > 1 ? m : f.H / 2) : gv / 2;
    const pts = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = f.toW(f.u0 + eu + c * gu, f.v0 + ev + r * gv);
      if (G.pointInPoly(p, room.corners)) pts.push({ x: G.r2(p.x), y: G.r2(p.y), code: 'S' + (pts.length + 1), du: G.r2(eu + c * gu), dv: G.r2(ev + r * gv), row: r + 1, col: c + 1 });
    }
    return { pts, info: { mode: 'grid', count: pts.length, rows, cols, gapU: gu, gapV: gv, edgeU: eu, edgeV: ev, W: f.W, H: f.H } };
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
  // every spotlight of the room: the main layout + those under tablos
  function allSpots(room) {
    const C = (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
    const a = spots(room).pts; return C ? a.concat(C.tabloSpots(room)) : a;
  }

  const KELVIN = { warm: { k: 3000, hex: '#ffd08a' }, neutral: { k: 4000, hex: '#fff1d6' }, cool: { k: 6500, hex: '#e6f0ff' } };
  const api = { defaults, spots, strip, allSpots, frame, KELVIN, bestGrid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lights = api;
})(typeof window !== 'undefined' ? window : globalThis);

// MHM Plan — ceiling lighting layout (spotlights, hidden LED strip) — pure functions
(function (root) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : root.Geom;

  function defaults() {
    return {
      spots: { on: false, mode: 'grid', rows: 2, cols: 3, perWall: 3, offset: 60, margin: 0, shape: 'round', size: 9, color: 'warm', price: 0 },
      strip: { on: false, offset: 15, color: 'warm', profile: 'cove', price: 0, profilePrice: 0 },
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
        for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; pts.push({ x: G.r2(p.x + (q.x - p.x) * f), y: G.r2(p.y + (q.y - p.y) * f), wall: i }); }
      });
      const walls = inner.map((p, i) => { const q = inner[(i + 1) % inner.length], len = G.dist(p, q), n = Math.max(1, Math.round(s.perWall)); return { len, gap: len / n, edge: len / n / 2 }; });
      return { pts, info: { mode: 'perimeter', count: pts.length, offset: s.offset, walls } };
    }
    const f = frame(room), rows = Math.max(1, Math.round(s.rows)), cols = Math.max(1, Math.round(s.cols));
    const m = s.margin > 0 ? s.margin : null;
    const gu = m != null ? (cols > 1 ? (f.W - 2 * m) / (cols - 1) : 0) : f.W / cols;
    const gv = m != null ? (rows > 1 ? (f.H - 2 * m) / (rows - 1) : 0) : f.H / rows;
    const eu = m != null ? (cols > 1 ? m : f.W / 2) : gu / 2, ev = m != null ? (rows > 1 ? m : f.H / 2) : gv / 2;
    const pts = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = f.toW(f.u0 + eu + c * gu, f.v0 + ev + r * gv);
      if (G.pointInPoly(p, room.corners)) pts.push({ x: G.r2(p.x), y: G.r2(p.y) });
    }
    return { pts, info: { mode: 'grid', count: pts.length, rows, cols, gapU: gu, gapV: gv, edgeU: eu, edgeV: ev, W: f.W, H: f.H } };
  }

  function strip(room) {
    const L = room.lights; if (!L || !L.strip || !L.strip.on) return null;
    const line = G.offsetPoly(room.corners, -L.strip.offset);
    return { line, length: G.perimeter(line), profileLength: G.perimeter(room.corners) };
  }

  const KELVIN = { warm: { k: 3000, hex: '#ffd08a' }, neutral: { k: 4000, hex: '#fff1d6' }, cool: { k: 6500, hex: '#e6f0ff' } };
  const api = { defaults, spots, strip, frame, KELVIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lights = api;
})(typeof window !== 'undefined' ? window : globalThis);

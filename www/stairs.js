// MHM Plan — stair geometry shared by the plan and the 3D view (pure functions, cm)
// f.stair = {shape: straight|L|U|spiral|floating, steps, rise, run, width, landing, led:{on,color}, rail}
(function (root) {
  'use strict';
  const SHAPES = ['straight', 'floating', 'L', 'U', 'spiral', 'entrance'];
  function defaults() { return { shape: 'straight', steps: 16, rise: 17, run: 28, width: 100, led: { on: false, color: 'warm' }, rail: true, material: 'marble' }; }

  // steps in local coords (x right, y "up the stairs" in plan), before centring: [{x, y, w, d, rot, z (top), turn}]
  function raw(st) {
    const n = Math.max(2, Math.round(st.steps || 16)), R = st.rise || 17, T = st.run || 28, W = st.width || 100;
    const out = [];
    switch (st.shape) {
      case 'L': {
        const n1 = Math.ceil(n / 2), n2 = n - n1;
        for (let i = 0; i < n1; i++) out.push({ x: 0, y: i * T + T / 2, w: W, d: T, rot: 0, z: (i + 1) * R });
        out.push({ x: 0, y: n1 * T + W / 2, w: W, d: W, rot: 0, z: (n1 + 1) * R, landing: true });
        for (let i = 0; i < n2 - 1; i++) out.push({ x: -W / 2 - i * T - T / 2, y: n1 * T + W / 2, w: T, d: W, rot: 0, z: (n1 + 2 + i) * R });
        break;
      }
      case 'U': {
        const n1 = Math.ceil(n / 2), n2 = n - n1, gap = 10;
        for (let i = 0; i < n1; i++) out.push({ x: 0, y: i * T + T / 2, w: W, d: T, rot: 0, z: (i + 1) * R });
        out.push({ x: -(W + gap) / 2, y: n1 * T + W / 2, w: 2 * W + gap, d: W, rot: 0, z: (n1 + 1) * R, landing: true });
        for (let i = 0; i < n2 - 1; i++) out.push({ x: -W - gap, y: n1 * T - i * T - T / 2, w: W, d: T, rot: 0, z: (n1 + 2 + i) * R });
        break;
      }
      case 'spiral': {
        const ang = (st.turn || 22.5) * Math.PI / 180, Rr = W;
        for (let i = 0; i < n; i++) { const a = i * ang + ang / 2; out.push({ x: Math.cos(a) * Rr / 2, y: Math.sin(a) * Rr / 2, w: Rr, d: Math.max(18, Rr * ang * 0.9), rot: a * 180 / Math.PI, z: (i + 1) * R, spiral: true }); }
        break;
      }
      case 'entrance': { // wide outdoor entrance steps, each a little wider than the next
        for (let i = 0; i < n; i++) out.push({ x: 0, y: i * T + T / 2, w: W + (n - 1 - i) * 30, d: T, rot: 0, z: (i + 1) * R });
        break;
      }
      default: for (let i = 0; i < n; i++) out.push({ x: 0, y: i * T + T / 2, w: W, d: T, rot: 0, z: (i + 1) * R });
    }
    return out;
  }
  function corners(s) {
    const a = s.rot * Math.PI / 180, c = Math.cos(a), si = Math.sin(a), hw = s.w / 2, hd = s.d / 2;
    return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({ x: s.x + x * c - y * si, y: s.y + x * si + y * c }));
  }
  // centred steps + footprint size
  function layout(st) {
    const steps = raw(st); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of steps) for (const p of corners(s)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    steps.forEach(s => { s.x -= cx; s.y -= cy; });
    return { steps, w: x1 - x0, d: y1 - y0, h: steps.length ? Math.max(...steps.map(s => s.z)) : 0, spiral: st.shape === 'spiral', pole: st.shape === 'spiral' ? { x: -cx, y: -cy } : null };
  }
  const api = { SHAPES, defaults, layout, corners };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Stairs = api;
})(typeof window !== 'undefined' ? window : globalThis);

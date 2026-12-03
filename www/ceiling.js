// MHM Plan — gypsum ceiling geometry: whole-ceiling designs + standalone "tablo" panels (pure functions)
// Everything is polygons in plan coordinates (cm). A slab = gypsum volume {outer, holes, top, depth, attached}.
(function (root) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : root.Geom;
  const Lt = () => (typeof module !== 'undefined' && module.exports) ? require('./lights.js') : root.Lights;

  const DESIGNS = ['none', 'frame', 'double', 'stepped3', 'rect', 'frameRound', 'stadium', 'chamfer', 'notched', 'cornersCurved', 'curvedSides', 'island', 'circle', 'ring2', 'oval', 'ovalStep', 'octagon', 'hexCenter', 'diamond', 'starCenter', 'frameCircle', 'twin', 'coffered', 'cross', 'bulkhead', 'twoSides', 'beams', 'waves', 'grooves', 'diagonal'];
  const TABLOS = ['rect', 'round', 'oval', 'ring', 'frameRect', 'cross', 'lshape', 'octagon', 'hexagon', 'diamond', 'star', 'wave', 'cloud', 'arc'];

  const ccw = pts => G.ensureCCW(pts);
  function ellipse(cx, cy, a, b, n, rot) { const out = []; n = n || 48; const c = Math.cos(rot || 0), s = Math.sin(rot || 0); for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, x = Math.cos(t) * a, y = Math.sin(t) * b; out.push({ x: cx + x * c - y * s, y: cy + x * s + y * c }); } return out; }
  function regular(n, a, b, phase) { const out = []; for (let i = 0; i < n; i++) { const t = phase + i / n * Math.PI * 2; out.push({ x: Math.cos(t) * a, y: Math.sin(t) * b }); } return out; }
  const rectPts = (w, d) => [{ x: -w / 2, y: -d / 2 }, { x: w / 2, y: -d / 2 }, { x: w / 2, y: d / 2 }, { x: -w / 2, y: d / 2 }];
  function place(pts, x, y, rotDeg) { const a = (rotDeg || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return pts.map(p => ({ x: G.r2(x + p.x * c - p.y * s), y: G.r2(y + p.x * s + p.y * c) })); }

  // local outline of a tablo (centred at 0,0)
  function tabloLocal(it) {
    const w = it.w || 120, d = it.d || 80;
    switch (it.shape) {
      case 'custom': { const sc = p => ({ x: p[0] * w, y: p[1] * d }); return { outer: (it.pts || [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]).map(sc), holes: (it.hp || []).map(h => h.map(sc)) }; }
      case 'round': return { outer: ellipse(0, 0, w / 2, w / 2) };
      case 'oval': return { outer: ellipse(0, 0, w / 2, d / 2) };
      case 'ring': return { outer: ellipse(0, 0, w / 2, d / 2), holes: [ellipse(0, 0, w / 2 * 0.62, d / 2 * 0.62)] };
      case 'frameRect': { const k = Math.min(w, d) * 0.22; return { outer: rectPts(w, d), holes: [rectPts(w - 2 * k, d - 2 * k)] }; }
      case 'cross': { const a = w / 2, b = d / 2, t = Math.min(w, d) / 6; return { outer: [{ x: -t, y: -b }, { x: t, y: -b }, { x: t, y: -t }, { x: a, y: -t }, { x: a, y: t }, { x: t, y: t }, { x: t, y: b }, { x: -t, y: b }, { x: -t, y: t }, { x: -a, y: t }, { x: -a, y: -t }, { x: -t, y: -t }] }; }
      case 'lshape': { const a = w / 2, b = d / 2, tw = w * 0.4, td = d * 0.4; return { outer: [{ x: -a, y: -b }, { x: a, y: -b }, { x: a, y: -b + td }, { x: -a + tw, y: -b + td }, { x: -a + tw, y: b }, { x: -a, y: b }] }; }
      case 'octagon': return { outer: regular(8, w / 2 / Math.cos(Math.PI / 8), d / 2 / Math.cos(Math.PI / 8), Math.PI / 8) };
      case 'hexagon': return { outer: regular(6, w / 2, d / 2 / Math.cos(Math.PI / 6), 0) };
      case 'diamond': return { outer: [{ x: 0, y: -d / 2 }, { x: w / 2, y: 0 }, { x: 0, y: d / 2 }, { x: -w / 2, y: 0 }] };
      case 'star': { const out = []; for (let i = 0; i < 10; i++) { const t = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.45 : 1; out.push({ x: Math.cos(t) * w / 2 * r, y: Math.sin(t) * d / 2 * r }); } return { outer: out }; }
      case 'wave': { const out = [], n = 24; for (let i = 0; i <= n; i++) { const x = -w / 2 + i * w / n; out.push({ x, y: -d / 2 + Math.sin(i / n * Math.PI * 3) * d * 0.12 }); } for (let i = n; i >= 0; i--) { const x = -w / 2 + i * w / n; out.push({ x, y: d / 2 + Math.sin(i / n * Math.PI * 3) * d * 0.12 }); } return { outer: out }; }
      case 'cloud': { const out = [], n = 60; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, r = 1 + 0.12 * Math.sin(t * 5) + 0.05 * Math.sin(t * 9); out.push({ x: Math.cos(t) * w / 2 * r / 1.15, y: Math.sin(t) * d / 2 * r / 1.15 }); } return { outer: out }; }
      case 'arc': { const out = [], n = 30, R = w / 2, r2 = R - Math.min(d, R * 0.8); for (let i = 0; i <= n; i++) { const t = Math.PI + i / n * Math.PI; out.push({ x: Math.cos(t) * R, y: Math.sin(t) * R + R / 2 }); } for (let i = n; i >= 0; i--) { const t = Math.PI + i / n * Math.PI; out.push({ x: Math.cos(t) * r2, y: Math.sin(t) * r2 + R / 2 }); } return { outer: out }; }
      default: return { outer: rectPts(w, d) };
    }
  }
  function tabloOutline(it) {
    const l = tabloLocal(it);
    return { outer: ccw(place(l.outer, it.x, it.y, it.rot)), holes: (l.holes || []).map(h => ccw(place(h, it.x, it.y, it.rot))) };
  }

  // the rectangle a centred design is laid out in: the whole room when it is a rectangle,
  // otherwise its biggest rectangular part (an L-shaped room gets the design in its main arm, never across the notch)
  function designFrame(r) {
    const F = Lt().frame(r);
    if (G.area(r.corners) > 0.97 * F.W * F.H) return F;
    const a = r.corners[0], b = r.corners[1], L = G.dist(a, b) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, vx = -uy, vy = ux;
    const loc = r.corners.map(p => ({ u: (p.x - a.x) * ux + (p.y - a.y) * uy, v: (p.x - a.x) * vx + (p.y - a.y) * vy }));
    const us = [...new Set(loc.map(p => Math.round(p.u)))].sort((x, y) => x - y), vs = [...new Set(loc.map(p => Math.round(p.v)))].sort((x, y) => x - y);
    const inside = (u, v) => G.pointInPoly(F.toW(u, v), r.corners);
    let best = null;
    // try every rectangle on the grid of corner coordinates; keep the biggest that lies fully inside the room
    for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) for (let k = 0; k < vs.length; k++) for (let l = k + 1; l < vs.length; l++) {
      const u0 = us[i], u1 = us[j], v0 = vs[k], v1 = vs[l], A = (u1 - u0) * (v1 - v0); if (best && A <= best.A) continue;
      let ok = true; const n = 8;
      for (let x = 0; x <= n && ok; x++) for (let y = 0; y <= n && ok; y++) ok = inside(u0 + (u1 - u0) * (0.02 + 0.96 * x / n), v0 + (v1 - v0) * (0.02 + 0.96 * y / n));
      if (ok) best = { u0, u1, v0, v1, A };
    }
    if (!best) return F;
    return { u0: best.u0, u1: best.u1, v0: best.v0, v1: best.v1, W: best.u1 - best.u0, H: best.v1 - best.v0, toW: F.toW };
  }
  // keep every cut-out inside the room: shrink any hole that pokes through a wall
  function fitHoles(slabs, P) {
    const inner = G.offsetPoly(P, -8);
    for (const sl of slabs) sl.holes = (sl.holes || []).map(h => {
      if (h.every(p => G.pointInPoly(p, inner))) return h;
      const c = G.centroid(h); let k = 1, q = h;
      for (let i = 0; i < 40 && !q.every(p => G.pointInPoly(p, inner)); i++) { k *= 0.95; q = h.map(p => ({ x: G.r2(c.x + (p.x - c.x) * k), y: G.r2(c.y + (p.y - c.y) * k) })); }
      return q;
    });
  }
  // whole-ceiling design → slabs + groove lines
  function design(r) {
    const c = r.ceiling || {}, H = r.height, d = c.drop || 20, w = c.width || 60, P = r.corners;
    const slabs = [], grooves = [];
    const ins = k => G.offsetPoly(P, -k);
    const F = designFrame(r), toW = (u, v) => F.toW(u, v);
    const frameRect = (u0, v0, u1, v1) => ccw([toW(u0, v0), toW(u1, v0), toW(u1, v1), toW(u0, v1)]);
    const cu = (F.u0 + F.u1) / 2, cv = (F.v0 + F.v1) / 2;
    const uvPoly = arr => ccw(arr.map(([u, v]) => toW(u, v)));
    const rrect = (u0, v0, u1, v1, R) => { const out = [], n = 8; R = Math.max(1, Math.min(R, (u1 - u0) / 2, (v1 - v0) / 2)); const arc = (cx, cy, a0) => { for (let i = 0; i <= n; i++) { const t = a0 + i / n * Math.PI / 2; out.push([cx + Math.cos(t) * R, cy + Math.sin(t) * R]); } };
      arc(u1 - R, v0 + R, -Math.PI / 2); arc(u1 - R, v1 - R, 0); arc(u0 + R, v1 - R, Math.PI / 2); arc(u0 + R, v0 + R, Math.PI); return out; };
    const att = (holes, depth, outer) => slabs.push({ outer: outer || P, holes, top: H, depth: depth || d, attached: true });
    switch (c.design) {
      case 'frame': att([ins(w)]); break;
      case 'double': att([ins(w)]); att([ins(w * 1.5)], d / 2, ins(w)); break;
      case 'stepped3': att([ins(w)]); att([ins(w * 1.5)], d * 0.66, ins(w)); att([ins(w * 2)], d * 0.33, ins(w * 1.5)); break;
      case 'rect': att([ins(w)]); att([ins(w + 12)], d * 0.4, ins(w)); break;
      case 'island': slabs.push({ outer: ins(w), holes: [], top: H - d, depth: 6, attached: false }); break;
      case 'circle': { const R = Math.max(30, Math.min(F.W, F.H) / 2 - w); const cc = toW(cu, cv); att([ccw(ellipse(cc.x, cc.y, R, R, 64))]); break; }
      case 'oval': { const cc = toW(cu, cv), a = Math.max(30, F.W / 2 - w), b = Math.max(30, F.H / 2 - w), ang = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x); att([ccw(ellipse(cc.x, cc.y, a, b, 72, ang))]); break; }
      case 'octagon': { const a = Math.max(30, F.W / 2 - w), b = Math.max(30, F.H / 2 - w), k = Math.min(a, b) * 0.42;
        att([ccw([toW(cu - a + k, cv - b), toW(cu + a - k, cv - b), toW(cu + a, cv - b + k), toW(cu + a, cv + b - k), toW(cu + a - k, cv + b), toW(cu - a + k, cv + b), toW(cu - a, cv + b - k), toW(cu - a, cv - b + k)])]); break; }
      case 'coffered': {
        const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, beam = Math.max(12, w * 0.35);
        const nx = Math.max(1, Math.round((iu1 - iu0) / 110)), ny = Math.max(1, Math.round((iv1 - iv0) / 110)), sx = (iu1 - iu0 + beam) / nx, sy = (iv1 - iv0 + beam) / ny;
        const holes = []; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) holes.push(frameRect(iu0 + i * sx, iv0 + j * sy, iu0 + i * sx + sx - beam, iv0 + j * sy + sy - beam));
        att(holes); break;
      }
      case 'cross': {
        const b = Math.max(20, w * 0.6), iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w;
        att([frameRect(iu0, iv0, cu - b / 2, cv - b / 2), frameRect(cu + b / 2, iv0, iu1, cv - b / 2), frameRect(iu0, cv + b / 2, cu - b / 2, iv1), frameRect(cu + b / 2, cv + b / 2, iu1, iv1)]); break;
      }
      case 'beams': {
        const bw = Math.max(15, w * 0.5), n = Math.max(2, Math.round(F.W / 100)), step = F.W / n;
        for (let i = 1; i < n; i++) { const u = F.u0 + i * step; slabs.push({ outer: frameRect(u - bw / 2, F.v0, u + bw / 2, F.v1), holes: [], top: H, depth: d, attached: true, beam: true }); }
        break;
      }
      case 'waves': {
        const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, n = 40, amp = Math.min(20, w * 0.35), hole = [];
        for (let i = 0; i <= n; i++) { const u = iu0 + (iu1 - iu0) * i / n; hole.push(toW(u, iv0 + amp * Math.sin(i / n * Math.PI * 4))); }
        for (let i = n; i >= 0; i--) { const u = iu0 + (iu1 - iu0) * i / n; hole.push(toW(u, iv1 + amp * Math.sin(i / n * Math.PI * 4))); }
        att([ccw(hole)]); break;
      }
      case 'frameRound': att([uvPoly(rrect(F.u0 + w, F.v0 + w, F.u1 - w, F.v1 - w, Math.min(F.W, F.H) * 0.18))]); break;
      case 'stadium': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, R = (iv1 - iv0) / 2; att([uvPoly(rrect(iu0, iv0, iu1, iv1, Math.min(R, (iu1 - iu0) / 2)))]); break; }
      case 'chamfer': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, k = Math.min(iu1 - iu0, iv1 - iv0) * 0.2; att([uvPoly([[iu0 + k, iv0], [iu1 - k, iv0], [iu1, iv0 + k], [iu1, iv1 - k], [iu1 - k, iv1], [iu0 + k, iv1], [iu0, iv1 - k], [iu0, iv0 + k]])]); break; }
      case 'notched': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, k = Math.min(iu1 - iu0, iv1 - iv0) * 0.15;
        att([uvPoly([[iu0 + k, iv0], [iu1 - k, iv0], [iu1 - k, iv0 + k], [iu1, iv0 + k], [iu1, iv1 - k], [iu1 - k, iv1 - k], [iu1 - k, iv1], [iu0 + k, iv1], [iu0 + k, iv1 - k], [iu0, iv1 - k], [iu0, iv0 + k], [iu0 + k, iv0 + k]])]); break; }
      case 'cornersCurved': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, R = Math.min(iu1 - iu0, iv1 - iv0) * 0.22, out = [], n = 10;
        const corner = (cx, cy, a0) => { for (let i = 0; i <= n; i++) { const t = a0 - i / n * Math.PI / 2; out.push([cx + Math.cos(t) * R, cy + Math.sin(t) * R]); } };
        corner(iu0, iv0, Math.PI / 2); corner(iu1, iv0, Math.PI); corner(iu1, iv1, Math.PI * 1.5); corner(iu0, iv1, 0);
        att([uvPoly(out)]); break; }
      case 'curvedSides': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, bulge = Math.min(w * 0.8, (iv1 - iv0) * 0.15), n = 24, out = [];
        for (let i = 0; i <= n; i++) { const u = iu0 + (iu1 - iu0) * i / n; out.push([u, iv0 + bulge * Math.sin(i / n * Math.PI)]); }
        for (let i = n; i >= 0; i--) { const u = iu0 + (iu1 - iu0) * i / n; out.push([u, iv1 - bulge * Math.sin(i / n * Math.PI)]); }
        att([uvPoly(out)]); break; }
      case 'ring2': { const R = Math.max(40, Math.min(F.W, F.H) / 2 - w), cc = toW(cu, cv), R2 = Math.max(25, R * 0.62); att([ccw(ellipse(cc.x, cc.y, R, R, 64))]); att([ccw(ellipse(cc.x, cc.y, R2, R2, 64))], d / 2, ccw(ellipse(cc.x, cc.y, R, R, 64))); break; }
      case 'ovalStep': { const cc = toW(cu, cv), a = Math.max(40, F.W / 2 - w), b = Math.max(30, F.H / 2 - w), ang = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x); const o1 = ccw(ellipse(cc.x, cc.y, Math.max(40, a - w * 0.4), Math.max(30, b - w * 0.4), 72, ang)); att([ins(w)]); att([o1], d / 2, ins(w)); break; }
      case 'hexCenter': { const a = Math.max(40, F.W / 2 - w), b = Math.max(30, F.H / 2 - w), k = a * 0.3; att([uvPoly([[cu - a + k, cv - b], [cu + a - k, cv - b], [cu + a, cv], [cu + a - k, cv + b], [cu - a + k, cv + b], [cu - a, cv]])]); break; }
      case 'diamond': { const a = Math.max(40, F.W / 2 - w), b = Math.max(30, F.H / 2 - w); att([ins(w)]); att([uvPoly([[cu, cv - b * 0.8], [cu + a * 0.8, cv], [cu, cv + b * 0.8], [cu - a * 0.8, cv]])], d / 2, ins(w)); break; }
      case 'starCenter': { const R = Math.max(40, Math.min(F.W, F.H) / 2 - w), out = []; for (let i = 0; i < 16; i++) { const t = -Math.PI / 2 + i * Math.PI / 8, rr = i % 2 ? R * 0.62 : R; out.push([cu + Math.cos(t) * rr, cv + Math.sin(t) * rr]); } att([uvPoly(out)]); break; }
      case 'frameCircle': { att([ins(w)]); const cc = toW(cu, cv), R = Math.max(30, Math.min(F.W, F.H) / 2 - w * 2.2); slabs.push({ outer: ccw(ellipse(cc.x, cc.y, R, R, 64)), holes: [], top: H - d * 0.6, depth: 8, attached: false }); break; }
      case 'twin': { const iu0 = F.u0 + w, iu1 = F.u1 - w, iv0 = F.v0 + w, iv1 = F.v1 - w, b = Math.max(20, w * 0.6), mid = (iu0 + iu1) / 2; att([frameRect(iu0, iv0, mid - b / 2, iv1), frameRect(mid + b / 2, iv0, iu1, iv1)]); break; }
      case 'bulkhead': { const bw = Math.max(40, w * 1.4); slabs.push({ outer: frameRect(F.u0, F.v0, F.u1, F.v0 + bw), holes: [], top: H, depth: d * 1.5, attached: true, beam: true }); break; }
      case 'twoSides': { const bw = Math.max(40, w * 1.2); slabs.push({ outer: frameRect(F.u0, F.v0, F.u1, F.v0 + bw), holes: [], top: H, depth: d, attached: true, beam: true }); slabs.push({ outer: frameRect(F.u0, F.v1 - bw, F.u1, F.v1), holes: [], top: H, depth: d, attached: true, beam: true }); break; }
      case 'grooves': { const n = Math.max(2, Math.round(F.W / 80)); for (let i = 1; i < n; i++) grooves.push([toW(F.u0 + i * F.W / n, F.v0 + 10), toW(F.u0 + i * F.W / n, F.v1 - 10)]); break; }
      case 'diagonal': { for (let k = -F.H; k < F.W; k += 70) { const t0 = Math.max(10 - k, 10), t1 = Math.min(F.W - 10 - k, F.H - 10); if (t1 - t0 > 20) grooves.push([toW(F.u0 + k + t0, F.v0 + t0), toW(F.u0 + k + t1, F.v0 + t1)]); } break; }
    }
    fitHoles(slabs, P);
    // standalone tablos
    for (const it of r.ceilItems || []) { const o = tabloOutline(it); slabs.push({ outer: o.outer, holes: o.holes, top: H - (it.drop || 0), depth: it.thick || 10, attached: false, tablo: it }); }
    return { slabs, grooves };
  }

  // height of the gypsum surface above a point (where a spotlight would sit)
  function heightAt(r, p, ds) {
    ds = ds || design(r); let h = r.height;
    for (const s of ds.slabs) if (G.pointInPoly(p, s.outer) && !s.holes.some(hh => G.pointInPoly(p, hh))) h = Math.min(h, s.top - s.depth);
    return h;
  }

  // where hidden LED light comes out of the gypsum:
  // [{line, closed, y, top, kind, glow: 'in'|'out'|'both', drop, color, length}]
  //  cove  – light escapes from the inner edge of a dropped frame and washes the recessed ceiling (glow 'in')
  //  top   – LED hidden on top of a floating tablo/island, light spills around it onto the ceiling (glow 'out')
  //  plain – LED in a small profile along the walls, washing ceiling and wall (glow 'out' towards the wall)
  //  line  – a profile line drawn by the user on the ceiling plan: light comes straight out of the gypsum slot
  // HIDDEN light (إنارة مخفية): the LED sits out of sight on top of / behind the gypsum and washes the ceiling
  // [{line, closed, y, top, kind: cove|top|plain, glow, drop, color, length}]
  function coves(r, ds) {
    ds = ds || design(r); const out = [], s = r.lights && r.lights.strip, c = r.ceiling || {};
    if (s && s.on) {
      const att = ds.slabs.filter(x => x.attached && !x.beam);
      if (att.length) for (const sl of att) for (const h of sl.holes) out.push({ line: h, closed: true, y: sl.top - sl.depth, top: sl.top, kind: 'cove', glow: 'in', drop: sl.depth });
      else if (c.design === 'island') { const sl = ds.slabs.find(x => !x.attached && !x.tablo); if (sl) out.push({ line: sl.outer, closed: true, y: sl.top, top: r.height, kind: 'top', glow: 'out', drop: r.height - sl.top }); }
      else out.push({ line: G.offsetPoly(r.corners, -(s.offset || 15)), closed: true, y: r.height - 12, top: r.height, kind: 'plain', glow: 'out', drop: 12 });
    }
    for (const sl of ds.slabs) if (sl.tablo && sl.tablo.led && sl.tablo.led.on && sl.tablo.led.mode !== 'profile') out.push({ line: sl.outer, closed: true, y: sl.top, top: r.height, kind: 'top', glow: 'out', drop: r.height - sl.top, color: sl.tablo.led.color });
    out.forEach(o => { o.length = G.perimeter(o.line); });
    return out;
  }
  // engraved LED profile types (aluminium channels cut into the gypsum) — widths in cm
  //  place: line = normal line on the gypsum face · wallCorner = in the wall/ceiling corner · wallWash = near the wall, lights the wall
  //         stepEdge = on the outer edge of a gypsum step · stepFace = in the vertical face of the step
  const PROFILE_TYPES = {
    trimless10: { w: 1.0, place: 'line' }, trimless16: { w: 1.6, place: 'line' }, wide25: { w: 2.5, place: 'line' }, wide50: { w: 5, place: 'line' },
    twin: { w: 1.2, lines: 2, gap: 6, place: 'line' }, triple: { w: 1, lines: 3, gap: 5, place: 'line' },
    flange: { w: 1.6, flange: 1.2, place: 'line' }, shadow: { w: 1.4, dark: 2.2, place: 'line' }, black: { w: 1.6, flange: 0.6, body: '#111827', place: 'line' },
    dome: { w: 2.2, dome: true, place: 'line' }, roundCorners: { w: 1.6, round: true, place: 'line' },
    wallCorner: { w: 1.6, place: 'wallCorner' }, wallWash: { w: 1.8, place: 'wallWash' }, stepEdge: { w: 1.6, place: 'stepEdge' }, stepFace: { w: 1.6, place: 'stepFace' }, floorUp: { w: 1.2, lines: 2, gap: 10, place: 'line' },
  };
  const ptype = pf => PROFILE_TYPES[(pf && pf.type) || 'trimless16'] || PROFILE_TYPES.trimless16;
  // rounded copy of a closed loop (for bendable channels)
  function roundLoop(lp, R) {
    const out = [], n = lp.length;
    for (let i = 0; i < n; i++) {
      const a = lp[(i + n - 1) % n], b = lp[i], c = lp[(i + 1) % n], l1 = G.dist(a, b), l2 = G.dist(b, c), r = Math.min(R, l1 / 2, l2 / 2);
      if (r < 2) { out.push(b); continue; }
      const p1 = { x: b.x + (a.x - b.x) * r / l1, y: b.y + (a.y - b.y) * r / l1 }, p2 = { x: b.x + (c.x - b.x) * r / l2, y: b.y + (c.y - b.y) * r / l2 };
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push({ x: u * u * p1.x + 2 * u * t * b.x + t * t * p2.x, y: u * u * p1.y + 2 * u * t * b.y + t * t * p2.y }); }
    }
    return out;
  }
  // LED PROFILE (بروفايل): an aluminium profile set into a groove cut in the gypsum — the light is a flush line on the gypsum face
  // [{line, closed, y, color, width, length, src: gyp|wall|tablo|drawn, id}]
  function profiles(r, ds) {
    ds = ds || design(r); const out = [], pf = r.lights && r.lights.profile;
    const inset = pf ? Math.max(3, pf.inset || 8) : 8;
    const ty = ptype(pf);
    if (pf && pf.on) {
      const att = ds.slabs.filter(x => x.attached && !x.beam), holes = att.flatMap(sl => sl.holes.map(h => ({ h: G.ensureCCW(h), sl })));
      if (ty.place === 'wallCorner') out.push({ line: G.offsetPoly(r.corners, -0.8), closed: true, y: heightAt(r, G.offsetPoly(r.corners, -2)[0], ds), src: 'wall', face: 'corner' });
      else if (ty.place === 'wallWash') { const ln = G.offsetPoly(r.corners, -10); out.push({ line: ln, closed: true, y: heightAt(r, ln[0], ds), src: 'wall', face: 'wash' }); }
      else if ((ty.place === 'stepEdge' || ty.place === 'stepFace') && holes.length) for (const { h, sl } of holes) out.push({ line: ty.place === 'stepEdge' ? G.offsetPoly(h, 1) : h, closed: true, y: sl.top - sl.depth, top: sl.top, src: 'gyp', face: ty.place === 'stepFace' ? 'face' : 'edge' });
      else if (pf.where === 'gyp' && holes.length) {
        for (const { h, sl } of holes) out.push({ line: G.offsetPoly(h, inset), closed: true, y: sl.top - sl.depth, src: 'gyp' });
      } else {
        const ln = G.offsetPoly(r.corners, -Math.max(5, pf.offset || 30));
        out.push({ line: ln, closed: true, y: heightAt(r, ln[0], ds), src: 'wall' });
      }
      out.forEach(o => { o.color = pf.color; o.width = ty.w; });
    }
    for (const sl of ds.slabs) if (sl.tablo && sl.tablo.led && sl.tablo.led.on && sl.tablo.led.mode === 'profile') {
      const o = G.ensureCCW(sl.outer), xs = o.map(p => p.x), ys = o.map(p => p.y), span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      out.push({ line: span > 3 * inset ? G.offsetPoly(o, -inset) : o, closed: true, y: sl.top - sl.depth, src: 'tablo', color: sl.tablo.led.color, width: ty.w });
    }
    for (const ln of r.ledLines || []) if (ln.pts && ln.pts.length > 1) out.push({ line: ln.pts, closed: !!ln.closed, y: heightAt(r, G.centroid(ln.pts), ds), src: 'drawn', color: ln.color, width: ln.width || 3, id: ln.id });
    out.forEach(o => { if (ty.round && o.closed && o.src !== 'drawn') o.line = roundLoop(o.line, 25); o.type = (pf && pf.type) || 'trimless16'; o.lines = ty.lines || 1; o.gap = ty.gap || 0; o.style = ty;
      o.length = o.closed ? G.perimeter(o.line) : o.line.reduce((a, p, i) => i ? a + G.dist(o.line[i - 1], p) : 0, 0); });
    return out;
  }

  // MAGNETIC track lighting (ماجنتك): black/white low-voltage track set into or onto the ceiling, with spot / linear / grille modules
  function magnetic(r, ds) {
    const mg = r.lights && r.lights.magnetic; if (!mg || !mg.on) return [];
    ds = ds || design(r); const out = [];
    if (mg.layout === 'drawn') for (const ln of r.magLines || []) { if (ln.pts && ln.pts.length > 1) out.push({ line: ln.pts, closed: !!ln.closed, id: ln.id }); }
    else if (mg.layout === 'lines') {
      const F = Lt().frame(r), n = Math.max(1, Math.round(mg.lines || 2)), off = Math.max(20, mg.offset || 40), along = F.W >= F.H ? 'u' : 'v';
      for (let i = 0; i < n; i++) {
        const t0 = (i + 1) / (n + 1);
        if (along === 'u') { const v = F.v0 + F.H * t0; out.push({ line: [F.toW(F.u0 + off, v), F.toW(F.u1 - off, v)], closed: false }); }
        else { const u = F.u0 + F.W * t0; out.push({ line: [F.toW(u, F.v0 + off), F.toW(u, F.v1 - off)], closed: false }); }
      }
    } else out.push({ line: G.offsetPoly(r.corners, -Math.max(15, mg.offset || 40)), closed: true });
    out.forEach(o => { o.y = heightAt(r, G.centroid(o.line), ds); o.length = o.closed ? G.perimeter(o.line) : o.line.reduce((a, p, i) => i ? a + G.dist(o.line[i - 1], p) : 0, 0); });
    return out;
  }
  // modules along the magnetic lines: explicit counts spread by length, or automatic (one every ~80 cm, alternating spot / linear)
  function magneticModules(r) {
    const mg = r.lights.magnetic, lines = magnetic(r); if (!lines.length) return { lines, mods: [] };
    const total = lines.reduce((t, l) => t + l.length, 0), mods = [];
    const want = { spot: +mg.spots || 0, linear: +mg.linear || 0, grille: +mg.grille || 0 };
    const auto = !want.spot && !want.linear && !want.grille;
    if (auto) { const n = Math.max(1, Math.floor(total / 80)); want.spot = Math.ceil(n / 2); want.linear = Math.floor(n / 2); }
    // kinds alternate along the line (round robin)
    const kinds = [], pools = Object.assign({}, want), total0 = want.spot + want.linear + want.grille;
    while (kinds.length < total0) for (const k of ['spot', 'linear', 'grille']) if (pools[k]-- > 0) kinds.push(k);
    let idx = 0; const N = kinds.length;
    lines.forEach(l => {
      const n = Math.round(N * l.length / total) || (idx < N ? 1 : 0);
      const segs = []; const P = l.closed ? l.line.concat([l.line[0]]) : l.line; let acc = 0;
      for (let i = 1; i < P.length; i++) { const L = G.dist(P[i - 1], P[i]); segs.push({ a: P[i - 1], b: P[i], s: acc, L }); acc += L; }
      for (let j = 0; j < n && idx < N; j++, idx++) { const d = (j + 0.5) * acc / n, sg = segs.find(x => d <= x.s + x.L) || segs[segs.length - 1], f = (d - sg.s) / (sg.L || 1);
        mods.push({ kind: kinds[idx], x: sg.a.x + (sg.b.x - sg.a.x) * f, y: sg.a.y + (sg.b.y - sg.a.y) * f, ang: Math.atan2(sg.b.y - sg.a.y, sg.b.x - sg.a.x), lineY: l.y }); }
    });
    return { lines, mods, total };
  }

  // spotlights placed under each tablo (evenly inside its shape)
  function tabloSpots(r) {
    const pts = [];
    (r.ceilItems || []).forEach((it, k) => {
      const n = Math.round((it.spots && it.spots.n) || 0); if (!n) return;
      const o = tabloOutline(it), loc = tabloLocal(it);
      let cand = [];
      if (it.shape === 'round' || it.shape === 'ring' || it.shape === 'oval' || it.shape === 'cloud') {
        const rr = it.shape === 'ring' ? 0.81 : n === 1 ? 0 : 0.6;
        for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; cand.push({ x: Math.cos(t) * (it.w / 2) * rr, y: Math.sin(t) * ((it.shape === 'round' ? it.w : it.d) / 2) * rr }); }
      } else {
        const b = Lt().bestGrid(n, it.w, it.d); for (let i = 0; i < b.rows; i++) for (let j = 0; j < b.cols; j++) cand.push({ x: -it.w / 2 + (j + 0.5) * it.w / b.cols, y: -it.d / 2 + (i + 0.5) * it.d / b.rows });
      }
      place(cand, it.x, it.y, it.rot).forEach((p, i) => { if (G.pointInPoly(p, o.outer) && !o.holes.some(h => G.pointInPoly(p, h))) pts.push({ x: p.x, y: p.y, code: 'T' + (k + 1) + '-S' + (i + 1), tablo: it.id, h: r.height - (it.drop || 0) - (it.thick || 10) }); });
      void loc;
    });
    return pts;
  }

  // gypsum area added by the design (vertical faces + undersides of floating parts), cm²
  function extraArea(r) {
    const ds = design(r); let a = 0;
    for (const s of ds.slabs) {
      if (s.attached && !s.beam) a += s.holes.reduce((t, h) => t + G.perimeter(h), 0) * s.depth;
      else { a += G.perimeter(s.outer) * s.depth + s.holes.reduce((t, h) => t + G.perimeter(h), 0) * s.depth; a += G.area(s.outer) - s.holes.reduce((t, h) => t + G.area(h), 0); if (s.beam) a += 0; }
    }
    return a;
  }

  const api = { magnetic, magneticModules, PROFILE_TYPES, profiles, DESIGNS, TABLOS, design, tabloOutline, tabloLocal, heightAt, coves, tabloSpots, extraArea };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ceil = api;
})(typeof window !== 'undefined' ? window : globalThis);

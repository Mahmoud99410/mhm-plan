// MHM Plan — geometry, units, labels and opening validation (pure functions, no DOM)
// World units are centimetres. x → right, y → up. Rooms are stored counter-clockwise.
(function (root) {
  'use strict';

  // ---------- units ----------
  // Smart length parser. Returns centimetres or NaN.
  //  mode 'auto': "1.80" → 180 cm (a decimal number below 30 is read as metres), "180" → 180 cm
  //  mode 'm'   : every number is metres;  mode 'cm': every number is centimetres
  //  explicit suffixes always win: 180cm / 180 سم / 1.8m / 1.8 م / 1800mm / 1800 مم
  function parseLen(input, mode) {
    if (input == null) return NaN;
    let s = String(input).trim()
      .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/[٫,]/g, '.').replace(/\s+/g, '').toLowerCase();
    if (!s) return NaN;
    let unit = null;
    const m = s.match(/^(-?\d*\.?\d+)(mm|مم|cm|سم|m|م)?$/);
    if (!m) return NaN;
    const v = parseFloat(m[1]);
    if (m[2]) unit = { mm: 'mm', 'مم': 'mm', cm: 'cm', 'سم': 'cm', m: 'm', 'م': 'm' }[m[2]];
    if (!unit) {
      if (mode === 'm') unit = 'm';
      else if (mode === 'cm') unit = 'cm';
      else unit = (m[1].includes('.') && Math.abs(v) < 30) ? 'm' : 'cm';
    }
    const cm = unit === 'm' ? v * 100 : unit === 'mm' ? v / 10 : v;
    return Math.round(cm * 100) / 100;
  }

  const r2 = v => Math.round(v * 100) / 100;
  function fmtNum(v, dec) {
    if (!isFinite(v)) return '—';
    const p = Math.pow(10, dec == null ? 2 : dec);
    let s = (Math.round(v * p) / p).toFixed(dec == null ? 2 : dec);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  // length in cm → display string in the chosen unit
  function fmtLen(cm, unit) {
    if (unit === 'm') return fmtNum(cm / 100, 2) + ' m';
    return fmtNum(cm, 1) + ' cm';
  }

  // ---------- labels ----------
  // 0→A … 25→Z, 26→AA, 27→AB …
  function letter(i) {
    let s = '';
    i = i + 1;
    while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  // ---------- polygons ----------
  function signedArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
    return a / 2;
  }
  const area = pts => Math.abs(signedArea(pts));
  function ensureCCW(pts) { return signedArea(pts) < 0 ? pts.slice().reverse() : pts.slice(); }
  function perimeter(pts) { let s = 0; for (let i = 0; i < pts.length; i++) s += dist(pts[i], pts[(i + 1) % pts.length]); return s; }
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function centroid(pts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], f = p.x * q.y - q.x * p.y;
      a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
    }
    if (Math.abs(a) < 1e-9) { const n = pts.length || 1; return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n }; }
    return { x: cx / (3 * a), y: cy / (3 * a) };
  }
  function pointInPoly(pt, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  // Offset a CCW polygon outward by d (negative = inward), mitred corners
  function offsetPoly(pts, d) {
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
      const n1 = outward(p0, p1), n2 = outward(p1, p2);
      // intersect the two offset lines
      const a1 = { x: p0.x + n1.x * d, y: p0.y + n1.y * d }, d1 = { x: p1.x - p0.x, y: p1.y - p0.y };
      const a2 = { x: p1.x + n2.x * d, y: p1.y + n2.y * d }, d2 = { x: p2.x - p1.x, y: p2.y - p1.y };
      const den = d1.x * d2.y - d1.y * d2.x;
      if (Math.abs(den) < 1e-9) { out.push({ x: p1.x + n1.x * d, y: p1.y + n1.y * d }); continue; }
      const t = ((a2.x - a1.x) * d2.y - (a2.y - a1.y) * d2.x) / den;
      out.push({ x: a1.x + d1.x * t, y: a1.y + d1.y * t });
    }
    return out;
  }
  // outward unit normal of edge a→b for a CCW polygon (the right-hand side)
  function outward(a, b) { const L = dist(a, b) || 1; return { x: (b.y - a.y) / L, y: -(b.x - a.x) / L }; }

  // ---------- walls ----------
  // Wall i goes from corner i to corner i+1 (CCW). Standing inside the room and facing the wall,
  // the RIGHT end is corner i and the LEFT end is corner i+1.
  function walls(room) {
    const P = room.corners, n = P.length, res = [];
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      res.push({
        index: i, a, b, length: dist(a, b),
        from: room.labels[i], to: room.labels[(i + 1) % n],
        code: room.labels[i] + room.labels[(i + 1) % n],
        rightEnd: a, leftEnd: b,
      });
    }
    return res;
  }

  // Position of an opening's left edge along the wall measured from the wall's RIGHT end (corner i)
  // Opening: { right, width, left } — right = distance from the right corner to the opening's right edge.
  function openingSpan(op, wallLen) {
    const right = isFinite(op.right) ? op.right : wallLen - op.width - op.left;
    return { start: right, end: right + op.width };
  }

  // Solve and check "a + width + b = total" style triples. vals: {a, w, b} (NaN = empty), total.
  // Returns { a, w, b, ok, computed: key|null, error: diff|0, missing: n }
  function solveTriple(vals, total, tol) {
    tol = tol == null ? 0.5 : tol;
    const keys = ['a', 'w', 'b'];
    const empty = keys.filter(k => !isFinite(vals[k]));
    const out = { a: vals.a, w: vals.w, b: vals.b, ok: false, computed: null, error: 0, missing: empty.length };
    if (!isFinite(total) || total <= 0) return out;
    if (empty.length === 1) {
      const k = empty[0];
      const sum = keys.filter(x => x !== k).reduce((s, x) => s + vals[x], 0);
      out[k] = r2(total - sum);
      out.computed = k;
      out.ok = out[k] >= 0 && out.w > 0;
      if (out[k] < 0) out.error = out[k];
      return out;
    }
    if (empty.length === 0) {
      const diff = r2(vals.a + vals.w + vals.b - total);
      out.error = diff;
      out.ok = Math.abs(diff) <= tol && vals.w > 0 && vals.a >= 0 && vals.b >= 0;
      return out;
    }
    return out;
  }

  // Validate a full opening (window or door) on a wall of a room.
  // op: { right, width, left, top, height, bottom } (cm, NaN allowed for the one to compute)
  function solveOpening(op, wallLen, roomHeight) {
    const h = solveTriple({ a: op.right, w: op.width, b: op.left }, wallLen);
    const v = solveTriple({ a: op.top, w: op.height, b: op.bottom }, roomHeight);
    return {
      right: h.a, width: h.w, left: h.b, top: v.a, height: v.w, bottom: v.b,
      horiz: h, vert: v, ok: h.ok && v.ok,
    };
  }

  // Codes: windows use lower-case wall letters, doors upper-case.
  // n-th window on wall CD → right distance "cd{2n-1}", left distance "cd{2n}"  (W1: cd1/cd2, W2: cd3/cd4)
  // n-th door   on wall CD → right distance "CD{2n-1}", left distance "CD{2n}"  (D1: CD1/CD2)
  function openingCodes(kind, wallCode, n) {
    const base = kind === 'door' ? wallCode.toUpperCase() : wallCode.toLowerCase();
    return {
      name: (kind === 'door' ? 'D' : 'W') + n + '-' + wallCode.toUpperCase(),
      right: base + (2 * n - 1),
      left: base + (2 * n),
    };
  }

  // Template shapes (CCW, origin at 0,0)
  function rectCorners(L, W, x, y) {
    x = x || 0; y = y || 0;
    return [{ x, y }, { x: x + L, y }, { x: x + L, y: y + W }, { x, y: y + W }];
  }
  // L-shape: total L×W with a notch nL×nW removed from the top-right corner
  function lCorners(L, W, nL, nW, x, y) {
    x = x || 0; y = y || 0;
    return [{ x, y }, { x: x + L, y }, { x: x + L, y: y + W - nW }, { x: x + L - nL, y: y + W - nW }, { x: x + L - nL, y: y + W }, { x, y: y + W }];
  }
  // Walk a sequence of walls: [{len, turn}] where turn is the angle (deg, + = left) applied after each wall
  function walkCorners(seq, x, y) {
    let px = x || 0, py = y || 0, ang = 0; const pts = [];
    for (const s of seq) {
      pts.push({ x: px, y: py });
      px += Math.cos(ang * Math.PI / 180) * s.len; py += Math.sin(ang * Math.PI / 180) * s.len;
      ang += (s.turn == null ? 90 : s.turn);
    }
    const gap = Math.hypot(px - pts[0].x, py - pts[0].y);
    return { corners: pts.map(p => ({ x: r2(p.x), y: r2(p.y) })), closeGap: r2(gap) };
  }

  // Stretch: change wall i length to newLen by moving every corner on the far side of its end along the wall direction.
  function setWallLength(corners, i, newLen) {
    const n = corners.length, a = corners[i], b = corners[(i + 1) % n];
    const L = dist(a, b); if (L < 1e-6) return corners;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, delta = newLen - L;
    const pb = b.x * u.x + b.y * u.y;
    return corners.map((p, k) => {
      if (k === i) return { x: p.x, y: p.y };
      const pr = p.x * u.x + p.y * u.y;
      if (k === (i + 1) % n || pr >= pb - 0.5) return { x: r2(p.x + u.x * delta), y: r2(p.y + u.y * delta) };
      return { x: p.x, y: p.y };
    });
  }

  // Snap a point relative to an anchor: angle to multiples of 45°, length to step
  function snapFrom(anchor, p, step, angleSnap) {
    let dx = p.x - anchor.x, dy = p.y - anchor.y;
    let len = Math.hypot(dx, dy);
    if (len < 1e-6) return { x: anchor.x, y: anchor.y };
    let ang = Math.atan2(dy, dx);
    if (angleSnap) { const s = Math.PI / 4; ang = Math.round(ang / s) * s; }
    if (step) len = Math.max(step, Math.round(len / step) * step);
    return { x: r2(anchor.x + Math.cos(ang) * len), y: r2(anchor.y + Math.sin(ang) * len) };
  }
  const snapGrid = (p, step) => ({ x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step });

  // Interior angle at corner i (deg)
  function cornerAngle(pts, i) {
    const n = pts.length, p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const a1 = Math.atan2(p0.y - p1.y, p0.x - p1.x), a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    let d = (a1 - a2) * 180 / Math.PI; while (d < 0) d += 360; while (d >= 360) d -= 360;
    return d;
  }

  const api = {
    parseLen, fmtNum, fmtLen, letter, signedArea, area, ensureCCW, perimeter, dist, centroid, pointInPoly,
    offsetPoly, outward, walls, openingSpan, solveTriple, solveOpening, openingCodes, rectCorners, lCorners,
    walkCorners, setWallLength, snapFrom, snapGrid, cornerAngle, r2,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Geom = api;
})(typeof window !== 'undefined' ? window : globalThis);

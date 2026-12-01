// MHM Plan — read a hand-drawn plan from a photo (offline computer vision) + wall-length solver.
// Every closed region drawn on the paper becomes a room. Image coords: x right, y down.
(function (root) {
  'use strict';

  // ---------- image → rooms ----------
  // img: {data (RGBA), width, height}; opts: {sens 0..1}
  function analyze(img, opts) {
    opts = opts || {};
    const W = img.width, H = img.height, N = W * H, d = img.data;
    const gray = new Float32Array(N);
    for (let i = 0; i < N; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    // local background (box blur via integral image)
    const r = Math.max(8, Math.round(Math.max(W, H) / 28));
    const bg = boxMean(gray, W, H, r);
    const sens = opts.sens == null ? 0.5 : opts.sens; // higher = picks fainter lines
    const rel = 0.88 - 0.12 * sens, abs = 30 - 18 * sens;
    let dark = new Uint8Array(N);
    for (let i = 0; i < N; i++) dark[i] = (gray[i] < bg[i] * rel && gray[i] < bg[i] - abs) ? 1 : 0;
    // close small gaps in pen lines
    const k = Math.max(1, Math.round(Math.max(W, H) / 400));
    dark = dilate(dark, W, H, k);
    // flood the non-line pixels: regions not touching the border are enclosed areas
    const lab = new Int32Array(N).fill(-1);
    const regions = [];
    const q = new Int32Array(N);
    for (let s = 0; s < N; s++) {
      if (dark[s] || lab[s] !== -1) continue;
      const id = regions.length; let head = 0, tail = 0, area = 0, border = false, x0 = W, y0 = H, x1 = 0, y1 = 0;
      q[tail++] = s; lab[s] = id;
      while (head < tail) {
        const p = q[head++], x = p % W, y = (p / W) | 0; area++;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !dark[p - 1] && lab[p - 1] === -1) { lab[p - 1] = id; q[tail++] = p - 1; }
        if (x < W - 1 && !dark[p + 1] && lab[p + 1] === -1) { lab[p + 1] = id; q[tail++] = p + 1; }
        if (y > 0 && !dark[p - W] && lab[p - W] === -1) { lab[p - W] = id; q[tail++] = p - W; }
        if (y < H - 1 && !dark[p + W] && lab[p + W] === -1) { lab[p + W] = id; q[tail++] = p + W; }
      }
      regions.push({ id, area, border, box: [x0, y0, x1, y1], seed: s });
    }
    const minArea = N * (opts.minFrac || 0.004);
    const rooms = [];
    for (const g of regions) {
      if (g.border || g.area < minArea) continue;
      const bw = g.box[2] - g.box[0], bh = g.box[3] - g.box[1];
      if (bw < 12 || bh < 12) continue;
      if (g.area < 0.25 * bw * bh) continue; // thin/odd blobs (text strokes)
      const contour = trace(lab, W, H, g.id, g.seed);
      if (contour.length < 8) continue;
      const diag = Math.hypot(bw, bh);
      let poly = simplifyClosed(contour, Math.max(3, diag * (opts.eps || 0.025)));
      poly = cleanPoly(poly, diag * 0.04);
      if (poly.length < 3) continue;
      rooms.push({ pts: poly, area: g.area, box: g.box });
    }
    rooms.sort((a, b) => b.area - a.area);
    // a region fully inside the hole of a letter is tiny and filtered; also drop rooms nested in others' bbox with tiny area ratio
    return { width: W, height: H, rooms: rooms.slice(0, 30), lineWidth: k * 2 + 1 };
  }

  function boxMean(a, W, H, r) {
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { s += a[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const ya = Math.max(0, y - r), yb = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const xa = Math.max(0, x - r), xb = Math.min(W, x + r + 1);
        const s = I[yb * (W + 1) + xb] - I[ya * (W + 1) + xb] - I[yb * (W + 1) + xa] + I[ya * (W + 1) + xa];
        out[y * W + x] = s / ((yb - ya) * (xb - xa));
      }
    }
    return out;
  }
  function dilate(m, W, H, k) {
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0; for (let i = Math.max(0, x - k); i <= Math.min(W - 1, x + k) && !v; i++) v = m[y * W + i]; tmp[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0; for (let j = Math.max(0, y - k); j <= Math.min(H - 1, y + k) && !v; j++) v = tmp[j * W + x]; out[y * W + x] = v;
    }
    return out;
  }
  // Moore-neighbour boundary tracing of region `id`, starting from its top-left pixel
  function trace(lab, W, H, id, seed) {
    let start = seed; // seed is the first pixel in raster order → top-left boundary pixel
    const inR = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === id;
    const dx = [1, 1, 0, -1, -1, -1, 0, 1], dy = [0, 1, 1, 1, 0, -1, -1, -1];
    let x = start % W, y = (start / W) | 0, dir = 7;
    const out = []; const sx = x, sy = y; let guard = 0;
    do {
      out.push({ x, y });
      let found = false;
      for (let i = 0; i < 8; i++) {
        const nd = (dir + 6 + i) % 8; // start looking from the left-back
        const nx = x + dx[nd], ny = y + dy[nd];
        if (inR(nx, ny)) { x = nx; y = ny; dir = nd; found = true; break; }
      }
      if (!found) break;
      if (++guard > 400000) break;
    } while (!(x === sx && y === sy));
    return out;
  }
  function dpSeg(pts, a, b, eps, keep) {
    let maxD = 0, idx = -1; const A = pts[a], B = pts[b];
    const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i]; const dd = Math.abs((B.x - A.x) * (A.y - P.y) - (A.x - P.x) * (B.y - A.y)) / L;
      if (dd > maxD) { maxD = dd; idx = i; }
    }
    if (maxD > eps && idx > 0) { keep[idx] = 1; dpSeg(pts, a, idx, eps, keep); dpSeg(pts, idx, b, eps, keep); }
  }
  function simplifyClosed(pts, eps) {
    // split at the two farthest-apart points, simplify each half
    let i0 = 0, i1 = 0, best = 0;
    const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, y: s.y + p.y / pts.length }), { x: 0, y: 0 });
    pts.forEach((p, i) => { const dd = Math.hypot(p.x - c.x, p.y - c.y); if (dd > best) { best = dd; i0 = i; } });
    best = 0; pts.forEach((p, i) => { const dd = Math.hypot(p.x - pts[i0].x, p.y - pts[i0].y); if (dd > best) { best = dd; i1 = i; } });
    const rot = pts.slice(i0).concat(pts.slice(0, i0)); const j = (i1 - i0 + pts.length) % pts.length;
    const ring = rot.concat([rot[0]]);
    const keep = new Uint8Array(ring.length); keep[0] = keep[j] = keep[ring.length - 1] = 1;
    dpSeg(ring, 0, j, eps, keep); dpSeg(ring, j, ring.length - 1, eps, keep);
    const out = []; for (let i = 0; i < ring.length - 1; i++) if (keep[i]) out.push({ x: ring[i].x, y: ring[i].y });
    return out;
  }
  // drop very short edges and nearly-straight vertices
  function cleanPoly(p, minEdge) {
    let pts = p.slice(), changed = true;
    while (changed && pts.length > 3) {
      changed = false;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
        const ang = Math.abs(angDiff(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
        const short = Math.hypot(c.x - b.x, c.y - b.y) < minEdge;
        if (ang < 0.22) { pts.splice(i, 1); changed = true; break; }
        if (short && pts.length > 3) { // merge b and c into their midpoint
          const m = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }; pts.splice(i, 2, m); if (i + 1 >= pts.length + 1) pts.shift(); changed = true; break;
        }
      }
    }
    return pts;
  }
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

  // image polygon → plan shape: y-up, CCW, start at bottom-left, wall directions snapped (deg)
  function toShape(pts, snapDeg) {
    let P = pts.map(p => ({ x: p.x, y: -p.y }));
    let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; }
    if (a < 0) P.reverse();
    // start at bottom-left
    let k = 0, best = Infinity; P.forEach((p, i) => { const s = p.x + p.y; if (s < best) { best = s; k = i; } });
    P = P.slice(k).concat(P.slice(0, k));
    const walls = P.map((p, i) => {
      const q = P[(i + 1) % P.length]; let ang = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
      const raw = ((ang % 360) + 360) % 360;
      if (snapDeg) ang = Math.round(ang / snapDeg) * snapDeg;
      ang = ((ang % 360) + 360) % 360;
      return { px: Math.hypot(q.x - p.x, q.y - p.y), ang, raw };
    });
    return { pts: P, walls };
  }

  // Lengths (cm, NaN = unknown) + directions → corners. Up to two unknown non-parallel walls are solved
  // so the shape closes; with everything known the closing gap is reported.
  function solveWalls(walls, lens) {
    const n = walls.length, u = walls.map(w => ({ x: Math.cos(w.ang * Math.PI / 180), y: Math.sin(w.ang * Math.PI / 180) }));
    const unknown = []; let sx = 0, sy = 0;
    lens.forEach((L, i) => { if (isFinite(L) && L > 0) { sx += L * u[i].x; sy += L * u[i].y; } else unknown.push(i); });
    const res = { lens: lens.slice(), unknown, gap: 0, ok: false, solved: [], error: null };
    if (unknown.length === 0) { res.gap = Math.hypot(sx, sy); res.ok = res.gap < 1; if (!res.ok) res.error = 'gap'; }
    else if (unknown.length === 1) {
      const i = unknown[0], L = -(sx * u[i].x + sy * u[i].y); const perp = Math.abs(sx * u[i].y - sy * u[i].x);
      res.lens[i] = L; res.solved = [i]; res.gap = perp; res.ok = L > 0 && perp < 1; if (!res.ok) res.error = L <= 0 ? 'neg' : 'gap';
    } else if (unknown.length === 2) {
      const [i, j] = unknown, det = u[i].x * u[j].y - u[i].y * u[j].x;
      if (Math.abs(det) < 1e-6) { res.error = 'parallel'; return res; }
      const Li = (-sx * u[j].y + sy * u[j].x) / det, Lj = (-sy * u[i].x + sx * u[i].y) / det;
      res.lens[i] = Li; res.lens[j] = Lj; res.solved = [i, j]; res.ok = Li > 0 && Lj > 0; if (!res.ok) res.error = 'neg';
    } else res.error = 'more';
    if (res.ok) {
      const pts = []; let x = 0, y = 0;
      for (let i = 0; i < n; i++) { pts.push({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }); x += res.lens[i] * u[i].x; y += res.lens[i] * u[i].y; }
      res.corners = pts;
    }
    return res;
  }

  // ---------- handwriting: numbers → nearest wall, letters → nearest corner ----------
  // polys: [[{x,y}…]] image coords, wall i = pts[i]→pts[i+1]; elements: [{text, box:{left,top,right,bottom}}]
  function cleanNum(t) {
    let s = String(t).trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, '');
    const unit = (s.match(/(cm|mm|m|سم|م)$/i) || [])[1] || '';
    s = s.slice(0, s.length - unit.length);
    if (!/\d/.test(s)) return null;
    s = s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Ss]/g, '5').replace(/[Bb]/g, '8').replace(/[Zz]/g, '2').replace(',', '.');
    if (!/^\d{1,4}(\.\d{1,3})?$/.test(s)) return null;
    const v = parseFloat(s); if (!(v > 0)) return null;
    const u = unit.toLowerCase();
    let cm = u === 'm' || u === 'م' ? v * 100 : u === 'mm' ? v / 10 : (s.includes('.') && v < 30 ? v * 100 : v);
    if (cm < 10 || cm > 5000) return null; return Math.round(cm * 100) / 100;
  }
  function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1; let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
  function assignText(polys, elements, diag) {
    const lens = polys.map(p => p.map(() => NaN)), labels = polys.map(p => p.map(() => null));
    const best = polys.map(p => p.map(() => Infinity)), bestL = polys.map(p => p.map(() => Infinity));
    let nNum = 0, nLab = 0;
    for (const e of elements) {
      const c = { x: (e.box.left + e.box.right) / 2, y: (e.box.top + e.box.bottom) / 2 }, txt = String(e.text).trim();
      const num = cleanNum(txt);
      if (num != null) {
        let br = -1, bw = -1, bd = Infinity;
        polys.forEach((P, ri) => P.forEach((a, i) => { const b = P[(i + 1) % P.length], d = segDist(c, a, b); if (d < bd) { bd = d; br = ri; bw = i; } }));
        if (br >= 0 && bd < diag * 0.14 && bd < best[br][bw]) { best[br][bw] = bd; lens[br][bw] = num; }
        continue;
      }
      if (/^[A-Za-z]{1,2}\d{0,2}$/.test(txt)) {
        let br = -1, bk = -1, bd = Infinity;
        polys.forEach((P, ri) => P.forEach((a, k) => { const d = Math.hypot(c.x - a.x, c.y - a.y); if (d < bd) { bd = d; br = ri; bk = k; } }));
        if (br >= 0 && bd < diag * 0.1 && bd < bestL[br][bk]) { bestL[br][bk] = bd; labels[br][bk] = txt.toUpperCase(); }
      }
    }
    lens.forEach(r => r.forEach(v => { if (isFinite(v)) nNum++; })); labels.forEach(r => r.forEach(v => { if (v) nLab++; }));
    return { lens, labels, nNum, nLab };
  }
  // flatten ML Kit blocks → word elements
  function elementsFrom(res) { const out = []; for (const b of (res && res.blocks) || []) for (const l of b.lines || []) { const els = l.elements && l.elements.length ? l.elements : [l]; for (const e of els) if (e.boundingBox) out.push({ text: e.text, box: e.boundingBox }); } return out; }

  const api = { analyze, toShape, solveWalls, simplifyClosed, assignText, cleanNum, elementsFrom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sketch = api;
})(typeof window !== 'undefined' ? window : globalThis);

// MHM Plan — procedural material textures (tiles, marble, wood, cladding) drawn on canvases
(function (root) {
  'use strict';
  // ---- value noise ----
  function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const sm = t => t * t * (3 - 2 * t);
  function noise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    const u = sm(xf), v = sm(yf); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, s, oct) { let v = 0, amp = 0.5, f = 1; for (let i = 0; i < (oct || 5); i++) { v += amp * noise(x * f, y * f, s + i * 17); f *= 2; amp *= 0.5; } return v; }
  const hex2 = h => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function pixels(w, h, fn) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    const id = ctx.createImageData(w, h), d = id.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = fn(x / w, y / h); const i = (y * w + x) * 4; d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255; }
    ctx.putImageData(id, 0, 0); return c;
  }
  function marble(base, vein, seed, opts) {
    const b = hex2(base), v = hex2(vein), o = opts || {};
    return (x, y) => {
      const n = fbm(x * 3, y * 3, seed, 6);
      const t = Math.abs(Math.sin((x * (o.a || 4) + y * (o.b || 7)) + n * (o.turb || 9)));
      const vein1 = Math.pow(1 - t, o.p || 9);
      const n2 = fbm(x * 9, y * 9, seed + 5, 4);
      let c = mix(b, mix(b, [b[0] * 0.92, b[1] * 0.92, b[2] * 0.92], 1), n2 * 0.5);
      c = mix(c, v, Math.min(1, vein1 * (o.strength || 1) + Math.pow(1 - t, (o.p || 9) / 4) * 0.22));
      if (o.gold) { const g = Math.pow(1 - Math.abs(Math.sin(x * 2 + y * 5 + n * 6)), 22); c = mix(c, hex2(o.gold), g * 0.9); }
      return c;
    };
  }
  const P = {
    plain: { ar: 'سادة', en: 'Plain', color: '#d8cfc4' },
    carrara: { ar: 'رخام كرارا أبيض', en: 'Carrara marble', fn: (s) => marble('#eeeeec', '#8a8f96', s, { turb: 8, p: 10 }) },
    calacatta: { ar: 'رخام كلاكاتا ذهبي', en: 'Calacatta gold', fn: (s) => marble('#f4f1ea', '#9a8f80', s, { turb: 7, p: 12, gold: '#c8a25a' }) },
    nero: { ar: 'رخام أسود (نيرو)', en: 'Nero marquina', fn: (s) => marble('#1b1c1f', '#e8e8e8', s, { turb: 10, p: 14 }) },
    emperador: { ar: 'رخام إمبرادور بني', en: 'Emperador', fn: (s) => marble('#6b4a36', '#d8c3a5', s, { turb: 11, p: 9, a: 9, b: 3 }) },
    onyx: { ar: 'أونكس عسلي', en: 'Honey onyx', fn: (s) => marble('#e8b66a', '#fff1d0', s, { turb: 5, p: 4, a: 2, b: 9, strength: 0.8 }) },
    greenMarble: { ar: 'رخام أخضر', en: 'Verde marble', fn: (s) => marble('#1f3b2e', '#cfe3d6', s, { turb: 12, p: 12 }) },
    travertine: { ar: 'ترافرتين بيج', en: 'Travertine', fn: (s) => (x, y) => { const n = fbm(x * 2, y * 18, s, 5); return mix(hex2('#d9c7a6'), hex2('#b89f78'), n * 0.9); } },
    granite: { ar: 'جرانيت', en: 'Granite', fn: (s) => (x, y) => { const r = hash(Math.floor(x * 120), Math.floor(y * 120), s); const n = fbm(x * 6, y * 6, s, 3); return r > 0.82 ? [30, 30, 32] : r > 0.7 ? [200, 196, 190] : mix(hex2('#8c8a88'), hex2('#5f5d5b'), n); } },
    terrazzo: { ar: 'تيرازو', en: 'Terrazzo', fn: (s) => (x, y) => { const cx = Math.floor(x * 22), cy = Math.floor(y * 22), r = hash(cx, cy, s), fx = x * 22 - cx - 0.5, fy = y * 22 - cy - 0.5; if (r > 0.55 && fx * fx + fy * fy < 0.09 * r) { const k = hash(cx, cy, s + 3); return k > 0.66 ? [214, 104, 80] : k > 0.33 ? [70, 90, 110] : [230, 220, 200]; } return mix([235, 232, 226], [215, 210, 204], noise(x * 30, y * 30, s)); } },
    concrete: { ar: 'إسمنتي', en: 'Concrete', fn: (s) => (x, y) => mix(hex2('#9a9a98'), hex2('#c2c1bd'), fbm(x * 5, y * 5, s, 6)) },
    slate: { ar: 'سليت حجري', en: 'Slate', fn: (s) => (x, y) => mix(hex2('#2e3338'), hex2('#55606a'), fbm(x * 3, y * 12, s, 6)) },
    oak: { ar: 'خشب بلوط فاتح', en: 'Light oak', wood: true, fn: (s) => wood('#c8a273', '#9c7449', s) },
    walnut: { ar: 'خشب جوز غامق', en: 'Walnut', wood: true, fn: (s) => wood('#6b4428', '#3e2716', s) },
    greyWood: { ar: 'خشب رمادي', en: 'Grey wood', wood: true, fn: (s) => wood('#a39e97', '#77726b', s) },
    herringbone: { ar: 'باركيه سمكة (هيرينغبون)', en: 'Herringbone', draw: drawHerring },
    checker: { ar: 'شطرنج أبيض وأسود', en: 'Checkerboard', draw: (ctx, w, h) => { const n = 2; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { ctx.fillStyle = (i + j) % 2 ? '#1f2937' : '#f3f4f6'; ctx.fillRect(i * w / n, j * h / n, w / n, h / n); } } },
    hexagon: { ar: 'سداسي', en: 'Hexagon', draw: drawHex },
    moroccan: { ar: 'مغربي (إسمنت ملوّن)', en: 'Moroccan cement', draw: drawMoroccan },
    mosaic: { ar: 'موزاييك أزرق', en: 'Blue mosaic', draw: (ctx, w, h, s) => { const n = 8; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const r = hash(i, j, s); ctx.fillStyle = `hsl(${195 + r * 25},${45 + r * 30}%,${35 + r * 30}%)`; ctx.fillRect(i * w / n + 1, j * h / n + 1, w / n - 2, h / n - 2); } } },
    grass: { ar: 'عشب', en: 'Grass', fn: (s) => (x, y) => { const n = fbm(x * 6, y * 6, s, 5), b = noise(x * 160, y * 40, s + 2); return mix(hex2('#3f6212'), hex2('#84cc16'), Math.min(1, n * 0.9 + b * 0.35)); } },
    pavers: { ar: 'إنترلوك', en: 'Pavers', draw: (ctx, w, h, s) => { ctx.fillStyle = '#6b6259'; ctx.fillRect(0, 0, w, h); const rows = 4; for (let r = 0; r < rows; r++) for (let c = -1; c < 3; c++) { const off = r % 2 ? w / 4 : 0, x = c * w / 2 + off, y = r * h / rows; ctx.fillStyle = `hsl(${25 + hash(r, c, s) * 15},${18 + hash(c, r, s) * 15}%,${48 + hash(r + 3, c, s) * 14}%)`; ctx.fillRect(x + 2, y + 2, w / 2 - 4, h / rows - 4); } } },
    pebbles: { ar: 'حصى', en: 'Pebbles', draw: (ctx, w, h, s) => { ctx.fillStyle = '#78716c'; ctx.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { const r = 4 + hash(i, 1, s) * 9; ctx.beginPath(); ctx.ellipse(hash(i, 2, s) * w, hash(i, 3, s) * h, r, r * 0.75, hash(i, 4, s) * 3, 0, 7); const l = 55 + hash(i, 5, s) * 35; ctx.fillStyle = `hsl(30,8%,${l}%)`; ctx.fill(); } } },
    deck: { ar: 'خشب ديك خارجي', en: 'Deck', draw: (ctx, w, h, s) => { const n = 5; for (let i = 0; i < n; i++) { ctx.fillStyle = `hsl(25,${35 + hash(i, 0, s) * 15}%,${32 + hash(i, 1, s) * 10}%)`; ctx.fillRect(0, i * h / n + 1, w, h / n - 2); } } },
    subway: { ar: 'سابواي (طوب أبيض)', en: 'Subway', draw: (ctx, w, h) => { ctx.fillStyle = '#f5f5f4'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#cfcac3'; ctx.lineWidth = 3; for (let r = 0; r < 4; r++) { const y = r * h / 4; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); const off = r % 2 ? w / 4 : 0; for (let x = off; x < w; x += w / 2) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + h / 4); ctx.stroke(); } } } },
  };
  function wood(a, b, s) {
    const A = hex2(a), B = hex2(b);
    return (x, y) => { const n = fbm(x * 1.2, y * 5, s, 4); const g = Math.abs(Math.sin(y * 36 + n * 5)); const fine = noise(x * 200, y * 6, s + 9) * 0.25; return mix(A, B, Math.min(1, Math.pow(g, 3) * 0.7 + fine)); };
  }
  function drawHerring(ctx, w, h, s) {
    const cols = ['#b88a5a', '#a87a4b', '#c39668', '#9c6f43'];
    const pw = w / 2, ph = w / 8;
    ctx.fillStyle = '#7a5532'; ctx.fillRect(0, 0, w, h);
    for (let k = -8; k < 16; k++) for (let j = 0; j < 2; j++) {
      ctx.save(); ctx.translate(j * pw + (k % 2) * 0, k * ph); ctx.rotate(j ? -Math.PI / 4 : Math.PI / 4);
      ctx.fillStyle = cols[Math.floor(hash(k, j, s) * 4)]; ctx.fillRect(0, 0, pw * 0.98, ph * 0.94); ctx.restore();
    }
  }
  function drawHex(ctx, w, h) {
    ctx.fillStyle = '#9ca3af'; ctx.fillRect(0, 0, w, h);
    const r = w / 4, hh = Math.sqrt(3) * r;
    for (let i = -1; i < 4; i++) for (let j = -1; j < 4; j++) {
      const cx = i * 1.5 * r, cy = j * hh + (i % 2 ? hh / 2 : 0);
      ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2)); } ctx.closePath();
      ctx.fillStyle = (i + j) % 3 === 0 ? '#e5e7eb' : '#f8fafc'; ctx.fill();
    }
  }
  function drawMoroccan(ctx, w, h) {
    ctx.fillStyle = '#f1ece2'; ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.fillStyle = '#1e3a5f'; star(ctx, 8, w * 0.42, w * 0.25); ctx.fillStyle = '#f1ece2'; star(ctx, 8, w * 0.3, w * 0.18);
    ctx.fillStyle = '#c2410c'; star(ctx, 4, w * 0.16, w * 0.07);
    for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]]) { ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#1e3a5f'; star(ctx, 4, w * 0.2, w * 0.1); ctx.restore(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  function star(ctx, n, R, r) { ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, rr = i % 2 ? r : R; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }

  const memo = new Map();
  // One tile (or panel/plank) with grout seam. opts: {L, W, color, photo (Image), grout, seam}
  function tile(id, opts) {
    opts = opts || {}; const def = P[id] || P.plain;
    const L = opts.L || 60, W = opts.W || 60, px = opts.px || 384;
    const w = px, h = Math.max(24, Math.round(px * W / L));
    const key = [id, L, W, opts.color || '', opts.photoKey || '', opts.grout || '', px, opts.seed || 0].join('|');
    if (memo.has(key)) return memo.get(key);
    let c;
    const seed = opts.seed || 1;
    if (opts.photo) { c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(opts.photo, 0, 0, w, h); }
    else if (def.fn) c = pixels(w, h, def.fn(seed));
    else { c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); ctx.fillStyle = opts.color || def.color || '#ddd'; ctx.fillRect(0, 0, w, h); if (def.draw) def.draw(ctx, w, h, seed); }
    if (id === 'plain' && !opts.photo) { const ctx = c.getContext('2d'); ctx.fillStyle = opts.color || def.color; ctx.fillRect(0, 0, w, h); const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0.06)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
    if (opts.seam !== false) { const ctx = c.getContext('2d'); ctx.strokeStyle = opts.grout || 'rgba(70,60,50,0.55)'; ctx.lineWidth = Math.max(2, w / 110); ctx.strokeRect(0, 0, w, h); }
    memo.set(key, c); return c;
  }
  const previews = new Map();
  function preview(id, color) {
    const k = id + (color || ''); if (previews.has(k)) return previews.get(k);
    const c = tile(id, { L: 60, W: 60, px: 96, color }); const u = c.toDataURL('image/jpeg', 0.8); previews.set(k, u); return u;
  }
  const list = () => Object.keys(P).map(id => ({ id, ar: P[id].ar, en: P[id].en, wood: !!P[id].wood }));
  // veneer sheet texture from a catalogue entry {kind, color, color2}
  const vMemo = new Map();
  function veneer(v) {
    const k = v.code + v.color + (v.color2 || ''); if (vMemo.has(k)) return vMemo.get(k);
    let c;
    if (v.kind === 'wood') c = pixels(256, 256, wood(v.color, v.color2 || v.color, 7));
    else if (v.kind === 'marble') c = pixels(256, 256, marble(v.color, v.color === '#1b1c1f' ? '#e8e8e8' : '#8a8f96', 3, { turb: 8, p: 10 }));
    else { c = document.createElement('canvas'); c.width = c.height = 64; const ctx = c.getContext('2d'); ctx.fillStyle = v.color; ctx.fillRect(0, 0, 64, 64); }
    vMemo.set(k, c); return c;
  }
  root.Tex = { tile, preview, list, P, fbm, noise, veneer };
})(window);

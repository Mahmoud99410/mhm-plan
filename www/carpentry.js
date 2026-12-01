// MHM Plan — carpentry designer: wardrobes, cabinets, TV units, dressers, tables, desks, beds.
// One parametric design → parts (boxes in cm) → 3D model, front/side drawings, cut list and hardware for the carpenter.
(function (root) {
  'use strict';

  // ---- veneer / board catalogue (app codes — the carpenter can match them by name and colour) ----
  const VENEERS = [
    ['MP-W01', 'بلوط طبيعي', 'Natural oak', '#c8a273', '#9c7449', 'wood'], ['MP-W02', 'بلوط فاتح', 'Light oak', '#dcc29a', '#b8976a', 'wood'], ['MP-W03', 'بلوط مدخّن', 'Smoked oak', '#7d5a3c', '#523822', 'wood'],
    ['MP-W04', 'بلوط أبيض', 'White oak', '#e6dccb', '#c7b79c', 'wood'], ['MP-W05', 'جوز أمريكي', 'American walnut', '#6b4428', '#3e2716', 'wood'], ['MP-W06', 'جوز غامق', 'Dark walnut', '#4a2e1b', '#2a190e', 'wood'],
    ['MP-W07', 'تيك', 'Teak', '#a8723e', '#7a4f26', 'wood'], ['MP-W08', 'ماهوجني', 'Mahogany', '#7b3b24', '#4e2212', 'wood'], ['MP-W09', 'كرز', 'Cherry', '#9c5a3c', '#6d3921', 'wood'],
    ['MP-W10', 'قيقب (ميبل)', 'Maple', '#e8d1a7', '#c9ad7f', 'wood'], ['MP-W11', 'زان', 'Beech', '#d8a878', '#b07f50', 'wood'], ['MP-W12', 'دردار أبيض (آش)', 'White ash', '#e3d6c0', '#bfae90', 'wood'],
    ['MP-W13', 'وينجي', 'Wenge', '#3b2a20', '#1d140f', 'wood'], ['MP-W14', 'زيبرانو', 'Zebrano', '#d9b77d', '#5b4226', 'wood'], ['MP-W15', 'أبنوس مكاسار', 'Macassar ebony', '#4a3426', '#160e0a', 'wood'],
    ['MP-W16', 'روزوود', 'Rosewood', '#6e3426', '#3a1810', 'wood'], ['MP-W17', 'دردار (إلم)', 'Elm', '#b88a5e', '#80593a', 'wood'], ['MP-W18', 'بتولا', 'Birch', '#efdfc0', '#d4bf96', 'wood'],
    ['MP-W19', 'صنوبر', 'Pine', '#e5c48c', '#c09356', 'wood'], ['MP-W20', 'بلوط رمادي', 'Grey oak', '#a39e97', '#77726b', 'wood'],
    ['MP-C01', 'أبيض ناصع', 'Pure white', '#f8f8f6', '', 'plain'], ['MP-C02', 'كريمي', 'Cream', '#f1e9d8', '', 'plain'], ['MP-C03', 'عاجي', 'Ivory', '#ece3cc', '', 'plain'],
    ['MP-C04', 'كشمير', 'Cashmere', '#d6c7b2', '', 'plain'], ['MP-C05', 'رمادي فاتح', 'Light grey', '#cfd2d4', '', 'plain'], ['MP-C06', 'أنثراسيت', 'Anthracite', '#3c4043', '', 'plain'],
    ['MP-C07', 'أسود مطفي', 'Matte black', '#1d1d1f', '', 'plain'], ['MP-C08', 'موكا', 'Mocha', '#6f5446', '', 'plain'], ['MP-C09', 'زيتي', 'Olive', '#6b6b47', '', 'plain'],
    ['MP-C10', 'كحلي', 'Navy', '#22304a', '', 'plain'], ['MP-C11', 'أخضر غامق', 'Forest green', '#2f4a3a', '', 'plain'], ['MP-C12', 'وردي باهت', 'Dusty pink', '#d9b4ad', '', 'plain'],
    ['MP-G01', 'هاي جلوس أبيض', 'High-gloss white', '#ffffff', '', 'gloss'], ['MP-G02', 'هاي جلوس أسود', 'High-gloss black', '#0c0c0d', '', 'gloss'], ['MP-G03', 'هاي جلوس بيج', 'High-gloss beige', '#e5d3b3', '', 'gloss'],
    ['MP-G04', 'هاي جلوس رمادي', 'High-gloss grey', '#9aa0a6', '', 'gloss'], ['MP-M01', 'رخامي أبيض', 'White marble look', '#eeeeec', '', 'marble'], ['MP-M02', 'رخامي أسود', 'Black marble look', '#1b1c1f', '', 'marble'],
  ].map(([code, ar, en, c1, c2, kind]) => ({ code, ar, en, color: c1, color2: c2, kind }));
  const byCode = (code, custom) => (custom || []).find(v => v.code === code) || VENEERS.find(v => v.code === code) || VENEERS[0];

  const KINDS = ['wardrobe', 'cabinet', 'tvUnit', 'dresser', 'nightstand', 'kitchen', 'shelf', 'table', 'desk', 'bed'];
  function defaults(kind) {
    const base = { kind, name: '', board: 1.8, back: 0.6, plinth: 8, handle: 'bar', handleColor: '#c0c4c8', veneer: 'MP-W01', doorVeneer: 'MP-W01', edge: 'same', notes: '' };
    const sec = (o) => Object.assign({ w: 0, shelves: 2, drawers: 0, hang: false, door: 'hinged', doors: 1, drawerH: 18 }, o);
    switch (kind) {
      case 'wardrobe': return Object.assign(base, { W: 200, H: 240, D: 60, doorType: 'hinged', sections: [sec({ hang: true, shelves: 1, doors: 2 }), sec({ shelves: 4, drawers: 2, doors: 2 })] });
      case 'cabinet': return Object.assign(base, { W: 120, H: 90, D: 45, doorType: 'hinged', sections: [sec({ shelves: 1, doors: 2 })] });
      case 'tvUnit': return Object.assign(base, { W: 180, H: 50, D: 45, plinth: 0, doorType: 'hinged', sections: [sec({ shelves: 0, drawers: 1, door: 'none', drawerH: 20 }), sec({ shelves: 1, door: 'none' }), sec({ shelves: 0, drawers: 1, door: 'none', drawerH: 20 })] });
      case 'dresser': return Object.assign(base, { W: 120, H: 80, D: 45, plinth: 6, mirror: true, mirrorW: 80, mirrorH: 90, doorType: 'none', sections: [sec({ shelves: 0, drawers: 4, door: 'none', drawerH: 17 }), sec({ shelves: 0, drawers: 4, door: 'none', drawerH: 17 })] });
      case 'nightstand': return Object.assign(base, { W: 50, H: 55, D: 40, plinth: 5, doorType: 'none', sections: [sec({ shelves: 0, drawers: 2, door: 'none', drawerH: 20 })] });
      case 'kitchen': return Object.assign(base, { W: 240, H: 90, D: 60, plinth: 10, top: 4, topVeneer: 'MP-M01', doorType: 'hinged', sections: [sec({ shelves: 1, doors: 1 }), sec({ shelves: 0, drawers: 3, door: 'none', drawerH: 24 }), sec({ shelves: 1, doors: 2 }), sec({ shelves: 1, doors: 1 })] });
      case 'shelf': return Object.assign(base, { W: 100, H: 200, D: 35, plinth: 0, back: 0.6, doorType: 'none', sections: [sec({ shelves: 4, door: 'none' }), sec({ shelves: 4, door: 'none' })] });
      case 'table': return Object.assign(base, { W: 160, H: 75, D: 90, top: 4, legs: 'square', legSize: 7, apron: 8, sections: [] });
      case 'desk': return Object.assign(base, { W: 140, H: 75, D: 70, top: 3, legs: 'panel', legSize: 7, apron: 0, deskDrawers: 3, sections: [] });
      case 'bed': return Object.assign(base, { W: 170, H: 45, D: 210, mattressW: 160, mattressL: 200, mattressH: 22, headH: 110, headStyle: 'panels', bedDrawers: 0, sections: [] });
    }
    return Object.assign(base, { W: 100, H: 100, D: 50, sections: [sec({})] });
  }
  const isCarcass = d => !['table', 'desk', 'bed'].includes(d.kind);

  // section widths (clear inside widths) and x positions of their inner faces
  function sectionsX(d) {
    const t = d.board, n = d.sections.length, inner = d.W - 2 * t - (n - 1) * t;
    const fixed = d.sections.reduce((a, s) => a + (s.w > 0 ? s.w : 0), 0), free = d.sections.filter(s => !(s.w > 0)).length;
    const each = free ? Math.max(5, (inner - fixed) / free) : 0;
    let x = t; return d.sections.map(s => { const w = s.w > 0 ? s.w : each; const r = { x0: x, x1: x + w, w }; x += w + t; return r; });
  }

  // ---- parts: {name, x0,x1, y0,y1, z0,z1, mat, cut:{L,W,T,qty,edge}, door, drawer, …}  x: width, y: height, z: depth (0 = front of carcass)
  function parts(d) {
    const out = [], t = d.board, P = d.plinth || 0, add = (o) => { out.push(o); return o; };
    if (isCarcass(d)) {
      const H = d.H, W = d.W, D = d.D, top = d.top || 0, Hc = H - top;
      add({ name: 'side', x0: 0, x1: t, y0: P, y1: Hc, z0: 0, z1: D, mat: 'carcass' });
      add({ name: 'side', x0: W - t, x1: W, y0: P, y1: Hc, z0: 0, z1: D, mat: 'carcass' });
      add({ name: 'bottom', x0: t, x1: W - t, y0: P, y1: P + t, z0: 0, z1: D, mat: 'carcass' });
      add({ name: 'topPanel', x0: t, x1: W - t, y0: Hc - t, y1: Hc, z0: 0, z1: D, mat: 'carcass' });
      if (d.back > 0) add({ name: 'back', x0: t, x1: W - t, y0: P + t, y1: Hc - t, z0: D - d.back, z1: D, mat: 'back' });
      if (P > 0) { add({ name: 'plinth', x0: t, x1: W - t, y0: 0, y1: P, z0: 4, z1: 4 + t, mat: 'carcass' }); add({ name: 'plinth', x0: t, x1: W - t, y0: 0, y1: P, z0: D - 6 - t, z1: D - 6, mat: 'carcass' }); }
      if (top) add({ name: 'worktop', x0: -1, x1: W + 1, y0: Hc, y1: H, z0: -2, z1: D, mat: 'top' });
      const X = sectionsX(d), y0 = P + t, y1 = Hc - t, ih = y1 - y0, dd = D - (d.back || 0);
      X.forEach((sx, i) => {
        if (i > 0) add({ name: 'partition', x0: sx.x0 - t, x1: sx.x0, y0, y1, z0: 0, z1: dd, mat: 'carcass' });
        const s = d.sections[i];
        let yy = y0;
        for (let k = 0; k < (s.drawers || 0); k++) { const h = s.drawerH || 18; add({ name: 'drawerFront', x0: sx.x0 + 0.2, x1: sx.x1 - 0.2, y0: yy + 0.15, y1: yy + h - 0.15, z0: -t, z1: 0, mat: 'door', drawer: true, sec: i }); add({ name: 'drawerBox', x0: sx.x0 + 1.3, x1: sx.x1 - 1.3, y0: yy + 2, y1: yy + h - 3, z0: 1, z1: dd - 5, mat: 'inner', box: true, sec: i }); yy += h; }
        if (s.drawers > 0 && yy < y1 - 2) { add({ name: 'shelf', x0: sx.x0, x1: sx.x1, y0: yy, y1: yy + t, z0: 0, z1: dd - 1, mat: 'carcass', sec: i }); yy += t; }
        const free = y1 - yy, top0 = s.hang ? y1 - 12 : y1;
        const n = s.shelves || 0;
        if (s.hang) add({ name: 'rod', x0: sx.x0, x1: sx.x1, y0: y1 - 7, y1: y1 - 5, z0: dd / 2 - 1, z1: dd / 2 + 1, mat: 'metal', sec: i });
        const spanTop = s.hang ? Math.min(top0, yy + free * 0.45) : top0;
        for (let k = 1; k <= n; k++) { const y = yy + (spanTop - yy) * k / (n + 1); add({ name: 'shelf', x0: sx.x0, x1: sx.x1, y0: y, y1: y + t, z0: 0, z1: dd - 1, mat: 'carcass', sec: i }); }
        // hinged / glass doors per section (above the drawers)
        if (d.doorType !== 'sliding' && s.door !== 'none' && (s.doors || 0) > 0) {
          const dh0 = (s.drawers > 0 ? yy : y0 - t), dw = (sx.w + (i === 0 ? t : t / 2) + (i === X.length - 1 ? t : t / 2)) / s.doors;
          const xs = sx.x0 - (i === 0 ? t : t / 2);
          for (let k = 0; k < s.doors; k++) {
            const hingeLeft = s.doors === 1 ? (i % 2 === 0) : k === 0;
            add({ name: s.door === 'glass' ? 'glassDoor' : 'door', x0: xs + k * dw + 0.15, x1: xs + (k + 1) * dw - 0.15, y0: dh0 + 0.15, y1: Hc - 0.15, z0: -t, z1: 0, mat: s.door === 'glass' ? 'glass' : 'door', door: 'hinged', hinge: hingeLeft ? 'left' : 'right', sec: i });
          }
        }
      });
      if (d.doorType === 'sliding') {
        const n = Math.max(2, d.slideDoors || Math.min(3, X.length) || 2), w = (W + (n - 1) * 3) / n;
        for (let k = 0; k < n; k++) add({ name: 'slidingDoor', x0: k * (w - 3), x1: k * (w - 3) + w, y0: P + 0.3, y1: Hc - 0.3, z0: k % 2 ? -5.5 : -3, z1: k % 2 ? -3.7 : -1.2, mat: 'door', door: 'sliding' });
      }
      if (d.kind === 'dresser' && d.mirror) add({ name: 'mirror', x0: (W - d.mirrorW) / 2, x1: (W + d.mirrorW) / 2, y0: H + 5, y1: H + 5 + d.mirrorH, z0: D - 3, z1: D - 1, mat: 'mirror' });
    } else if (d.kind === 'table' || d.kind === 'desk') {
      const T = d.top || 4, L = d.legSize || 7, H = d.H;
      add({ name: 'tableTop', x0: 0, x1: d.W, y0: H - T, y1: H, z0: 0, z1: d.D, mat: 'top' });
      if (d.legs === 'panel') { add({ name: 'legPanel', x0: 2, x1: 2 + t * 2, y0: 0, y1: H - T, z0: 2, z1: d.D - 2, mat: 'carcass' }); add({ name: 'legPanel', x0: d.W - 2 - t * 2, x1: d.W - 2, y0: 0, y1: H - T, z0: 2, z1: d.D - 2, mat: 'carcass' }); add({ name: 'modesty', x0: 2 + 2 * t, x1: d.W - 2 - 2 * t, y0: H - T - 35, y1: H - T, z0: d.D - 8, z1: d.D - 8 + t, mat: 'carcass' }); }
      else for (const [x, z] of [[3, 3], [d.W - 3 - L, 3], [3, d.D - 3 - L], [d.W - 3 - L, d.D - 3 - L]]) add({ name: 'leg', x0: x, x1: x + L, y0: 0, y1: H - T, z0: z, z1: z + L, mat: d.legs === 'metal' ? 'metal' : 'carcass', round: d.legs === 'round' });
      if (d.apron > 0) { add({ name: 'apron', x0: 3 + L, x1: d.W - 3 - L, y0: H - T - d.apron, y1: H - T, z0: 4, z1: 4 + 2, mat: 'carcass' }); add({ name: 'apron', x0: 3 + L, x1: d.W - 3 - L, y0: H - T - d.apron, y1: H - T, z0: d.D - 6, z1: d.D - 4, mat: 'carcass' }); }
      if (d.kind === 'desk' && d.deskDrawers > 0) { const bw = 42, x1 = d.W - 2 - 2 * t, x0 = x1 - bw, hh = Math.min(60, H - T - 5), dh = hh / d.deskDrawers; add({ name: 'side', x0: x0 - t, x1: x0, y0: H - T - hh, y1: H - T, z0: 2, z1: d.D - 10, mat: 'carcass' }); for (let k = 0; k < d.deskDrawers; k++) add({ name: 'drawerFront', x0: x0 + 0.2, x1: x1 - 0.2, y0: H - T - (k + 1) * dh + 0.15, y1: H - T - k * dh - 0.15, z0: 0, z1: t, mat: 'door', drawer: true }); }
    } else if (d.kind === 'bed') {
      const W = d.W, Lb = d.D, h = d.H;
      add({ name: 'bedSide', x0: 0, x1: 3, y0: 10, y1: h - d.mattressH + 8, z0: 0, z1: Lb, mat: 'door' }); add({ name: 'bedSide', x0: W - 3, x1: W, y0: 10, y1: h - d.mattressH + 8, z0: 0, z1: Lb, mat: 'door' });
      add({ name: 'bedEnd', x0: 3, x1: W - 3, y0: 10, y1: h - d.mattressH + 8, z0: 0, z1: 3, mat: 'door' });
      add({ name: 'headboard', x0: 0, x1: W, y0: 0, y1: d.headH, z0: Lb - 6, z1: Lb, mat: 'door', head: true });
      add({ name: 'slatBase', x0: 3, x1: W - 3, y0: h - d.mattressH - 2, y1: h - d.mattressH, z0: 3, z1: Lb - 6, mat: 'carcass' });
      add({ name: 'mattress', x0: (W - d.mattressW) / 2, x1: (W + d.mattressW) / 2, y0: h - d.mattressH, y1: h, z0: (Lb - 6 - d.mattressL) / 2 + 1.5, z1: (Lb - 6 + d.mattressL) / 2 + 1.5, mat: 'mattress' });
      for (let k = 0; k < (d.bedDrawers || 0); k++) { const dw = (Lb - 20) / Math.max(1, d.bedDrawers); add({ name: 'drawerFront', x0: -0.5, x1: 1.3, y0: 12, y1: h - d.mattressH + 4, z0: 10 + k * dw, z1: 10 + (k + 1) * dw - 1, mat: 'door', drawer: true, sideFace: true }); }
      for (let k = 0; k < 4; k++) add({ name: 'leg', x0: k % 2 ? W - 9 : 3, x1: k % 2 ? W - 3 : 9, y0: 0, y1: 10, z0: k < 2 ? 3 : Lb - 12, z1: k < 2 ? 9 : Lb - 6, mat: 'metal' });
    }
    return out;
  }

  // ---- cut list (board parts only) + hardware ----
  const cutName = { side: 'جانب', bottom: 'قاعدة', topPanel: 'سقف الخزانة', back: 'ظهر', plinth: 'قاعدة أمامية (بلنث)', partition: 'قاطع', shelf: 'رف', door: 'باب مفصلي', glassDoor: 'باب زجاج (إطار)', slidingDoor: 'باب سحّاب', drawerFront: 'وجه جارور', worktop: 'سطح (رخامي)', tableTop: 'سطح الطاولة', legPanel: 'رجل لوح', leg: 'رجل', modesty: 'لوح خلفي', apron: 'حزام تحت السطح', bedSide: 'جانب السرير', bedEnd: 'طرف السرير', headboard: 'ظهر السرير', slatBase: 'قاعدة المرتبة', mirror: 'مرآة' };
  function cutList(d) {
    const ps = parts(d), rows = new Map();
    for (const p of ps) {
      if (['mattress', 'rod'].includes(p.name) || p.mat === 'metal') continue;
      if (p.box) continue;
      const dims = [p.x1 - p.x0, p.y1 - p.y0, p.z1 - p.z0].map(v => Math.round(v * 10) / 10).sort((a, b) => b - a);
      const [L, Wd, T] = dims;
      const ven = p.mat === 'door' || p.mat === 'glass' ? d.doorVeneer : p.mat === 'top' ? (d.topVeneer || d.veneer) : p.mat === 'back' ? 'MDF' : d.veneer;
      const edge = p.mat === 'door' ? 4 : p.name === 'back' || p.name === 'plinth' ? 0 : p.name === 'shelf' || p.name === 'partition' ? 1 : p.name === 'side' || p.name === 'bottom' || p.name === 'topPanel' ? 1 : 4;
      const key = [p.name, L, Wd, T, ven].join('|');
      const r = rows.get(key) || { name: p.name, ar: cutName[p.name] || p.name, L, W: Wd, T, qty: 0, veneer: ven, edge };
      r.qty++; rows.set(key, r);
    }
    // drawer boxes as separate parts
    const drawers = ps.filter(p => p.box);
    for (const b of drawers) {
      const w = Math.round((b.x1 - b.x0) * 10) / 10, h = Math.round((b.y1 - b.y0) * 10) / 10, dep = Math.round((b.z1 - b.z0) * 10) / 10;
      for (const [nm, ar, L, W, q] of [['drawerSide', 'جانب جارور', dep, h, 2], ['drawerBack', 'ظهر/أمام جارور داخلي', w - 2 * d.board, h, 2], ['drawerBottom', 'قاع جارور', w, dep, 1]]) {
        const key = [nm, L, W].join('|'); const r = rows.get(key) || { name: nm, ar, L: Math.max(L, W), W: Math.min(L, W), T: nm === 'drawerBottom' ? 0.6 : 1.6, qty: 0, veneer: 'MDF', edge: 1 }; r.qty += q; rows.set(key, r);
      }
    }
    return [...rows.values()];
  }
  function hardware(d) {
    const ps = parts(d), hw = [];
    const doors = ps.filter(p => p.door === 'hinged'), drawers = ps.filter(p => p.drawer), sliding = ps.filter(p => p.door === 'sliding');
    const hinges = doors.reduce((a, p) => { const h = p.y1 - p.y0; return a + (h < 100 ? 2 : h < 160 ? 3 : h < 210 ? 4 : 5); }, 0);
    if (hinges) hw.push(['hinges', 'مفصلات (كبس 35 ملم)', hinges]);
    const handles = d.handle === 'none' || d.handle === 'push' ? 0 : doors.length + drawers.length + sliding.length;
    if (handles) hw.push(['handles', 'مقابض (' + ({ bar: 'طولية', knob: 'زر', profile: 'بروفايل', push: 'ضغط' }[d.handle] || d.handle) + ')', handles]);
    if (d.handle === 'push') hw.push(['push', 'فتّاحات ضغط (Push)', doors.length + drawers.length]);
    if (drawers.length) { const depth = Math.max(25, Math.min(55, Math.floor(((d.D || 50) - 8) / 5) * 5)); hw.push(['slides', 'مجاري جوارير ' + depth + ' سم (أزواج)', drawers.length]); }
    if (sliding.length) hw.push(['track', 'سكة أبواب سحّاب (متر)', Math.round(d.W) / 100], ['rollers', 'عجلات سحّاب (أطقم)', sliding.length]);
    const rods = ps.filter(p => p.name === 'rod'); if (rods.length) hw.push(['rods', 'عمود تعليق ملابس (سم)', Math.round(rods.reduce((a, p) => a + (p.x1 - p.x0), 0))]);
    const shelves = ps.filter(p => p.name === 'shelf').length; if (shelves) hw.push(['pins', 'حاملات رفوف', shelves * 4]);
    if ((d.plinth || 0) > 0 && isCarcass(d)) hw.push(['feet', 'أرجل قابلة للتعديل', Math.max(4, Math.ceil(d.W / 60) * 2)]);
    if (d.kind === 'dresser' && d.mirror) hw.push(['mirror', 'مرآة ' + d.mirrorW + '×' + d.mirrorH + ' سم', 1]);
    if (d.kind === 'bed') hw.push(['slats', 'شرائح خشب للقاعدة', Math.ceil((d.mattressL || 200) / 7)]);
    return hw;
  }
  // board sheets per material (244×122 cm, +15% waste)
  function sheets(d) {
    const by = {};
    for (const r of cutList(d)) { const k = r.veneer + ' · ' + r.T + ' cm'; by[k] = (by[k] || 0) + r.L * r.W * r.qty; }
    return Object.entries(by).map(([k, a]) => ({ material: k, area: a / 10000, sheets: Math.ceil(a * 1.15 / (244 * 122)) }));
  }

  // ---- drawings ----
  // front elevation; opts: {veneers, fs, showDims}
  function drawFront(ctx, cw, ch, d, opts) {
    opts = opts || {}; const fs = opts.fs || 1, ps = parts(d);
    const isBed = d.kind === 'bed';
    const W = isBed ? d.W : d.W, H = isBed ? Math.max(d.headH, d.H) : d.H + (d.kind === 'dresser' && d.mirror ? 5 + d.mirrorH : 0);
    const pad = 60 * fs, sc = Math.min((cw - 2 * pad) / W, (ch - 2 * pad) / H), X0 = (cw - W * sc) / 2, Y0 = ch - pad - (ch - 2 * pad - H * sc) / 2;
    const X = x => X0 + x * sc, Y = y => Y0 - y * sc;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
    const ven = c => byCode(c, opts.veneers);
    // back to front: carcass, inner, then fronts
    const order = { back: 0, carcass: 1, top: 2, metal: 3, inner: 1, door: 4, glass: 4, mirror: 2, mattress: 3 };
    const front = ps.filter(p => !p.box && !(isBed && p.name === 'bedSide')).sort((a, b) => (order[a.mat] || 0) - (order[b.mat] || 0));
    for (const p of front) {
      const v = p.mat === 'door' || p.mat === 'glass' ? ven(d.doorVeneer) : p.mat === 'top' ? ven(d.topVeneer || d.veneer) : ven(d.veneer);
      const fill = p.mat === 'glass' ? 'rgba(186,230,253,.55)' : p.mat === 'mirror' ? '#dbeafe' : p.mat === 'metal' ? '#9ca3af' : p.mat === 'mattress' ? '#f8fafc' : p.mat === 'back' ? '#e5e7eb' : v.color;
      const x0 = X(p.x0), x1 = X(p.x1), y0 = Y(p.y1), y1 = Y(p.y0);
      if (isBed && p.name === 'headboard') { ctx.fillStyle = fill; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); if (d.headStyle === 'panels') { const n = 4; for (let k = 1; k < n; k++) { ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * k / n, y0); ctx.lineTo(x0 + (x1 - x0) * k / n, y1); ctx.stroke(); } } continue; }
      ctx.fillStyle = fill; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = '#111827'; ctx.lineWidth = p.mat === 'door' || p.mat === 'glass' ? 1.4 : 1; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      if (p.door === 'hinged') { // opening symbol: lines meet at the hinge side
        ctx.setLineDash([5, 4]); ctx.beginPath(); const hx = p.hinge === 'left' ? x0 : x1, ox = p.hinge === 'left' ? x1 : x0;
        ctx.moveTo(ox, y0); ctx.lineTo(hx, (y0 + y1) / 2); ctx.lineTo(ox, y1); ctx.stroke(); ctx.setLineDash([]);
      }
      if (p.door === 'sliding') { ctx.beginPath(); const yy = (y0 + y1) / 2; ctx.moveTo(x0 + 10, yy); ctx.lineTo(x1 - 10, yy); ctx.stroke(); for (const [a, b] of [[x0 + 10, 1], [x1 - 10, -1]]) { ctx.beginPath(); ctx.moveTo(a, yy); ctx.lineTo(a + 8 * b, yy - 6); ctx.moveTo(a, yy); ctx.lineTo(a + 8 * b, yy + 6); ctx.stroke(); } }
      if ((p.door || p.drawer) && d.handle !== 'none' && d.handle !== 'push') {
        ctx.fillStyle = '#374151';
        if (p.drawer) { const cx = (x0 + x1) / 2, cy = y0 + (y1 - y0) * 0.35; if (d.handle === 'knob') { ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 7); ctx.fill(); } else ctx.fillRect(cx - 12 * sc / 2.5, cy - 1.5, 24 * sc / 2.5, 3); }
        else { const hx = p.door === 'sliding' ? (p.x0 < d.W / 2 ? x1 - 12 : x0 + 8) : (p.hinge === 'left' ? x1 - 8 : x0 + 5), cy = (y0 + y1) / 2; if (d.handle === 'knob') { ctx.beginPath(); ctx.arc(hx + 1.5, cy, 3, 0, 7); ctx.fill(); } else ctx.fillRect(hx, cy - 15 * sc / 2, 3, 30 * sc / 2); }
      }
    }
    // dimensions
    ctx.strokeStyle = '#b91c1c'; ctx.fillStyle = '#b91c1c'; ctx.lineWidth = 1; ctx.font = 'bold ' + Math.round(12 * fs) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const dimH = (x0, x1, y, txt) => { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.moveTo(x0, y - 5); ctx.lineTo(x0, y + 5); ctx.moveTo(x1, y - 5); ctx.lineTo(x1, y + 5); ctx.stroke(); ctx.fillStyle = '#fff'; const tw = ctx.measureText(txt).width + 6; ctx.fillRect((x0 + x1) / 2 - tw / 2, y - 8 * fs, tw, 16 * fs); ctx.fillStyle = '#b91c1c'; ctx.fillText(txt, (x0 + x1) / 2, y); };
    const dimV = (x, y0, y1, txt) => { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.moveTo(x - 5, y0); ctx.lineTo(x + 5, y0); ctx.moveTo(x - 5, y1); ctx.lineTo(x + 5, y1); ctx.stroke(); ctx.save(); ctx.translate(x, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2); ctx.fillStyle = '#fff'; const tw = ctx.measureText(txt).width + 6; ctx.fillRect(-tw / 2, -8 * fs, tw, 16 * fs); ctx.fillStyle = '#b91c1c'; ctx.fillText(txt, 0, 0); ctx.restore(); };
    const f1 = v => String(Math.round(v * 10) / 10);
    dimH(X(0), X(d.W), Y(0) + 24 * fs, f1(d.W));
    dimV(X(d.W) + 26 * fs, Y(0), Y(isBed ? d.headH : d.H), f1(isBed ? d.headH : d.H));
    if (isCarcass(d)) {
      const xs = sectionsX(d); if (xs.length > 1) xs.forEach(sx => dimH(X(sx.x0), X(sx.x1), Y(d.H) - 16 * fs, f1(sx.w)));
      if (d.plinth > 0) dimV(X(0) - 22 * fs, Y(0), Y(d.plinth), f1(d.plinth));
      ps.filter(p => p.name === 'shelf' && p.sec === 0).forEach(p => { ctx.fillStyle = '#1d4ed8'; ctx.font = Math.round(10 * fs) + 'px system-ui'; ctx.textAlign = 'left'; ctx.fillText('↑' + f1(p.y0), X(p.x0) + 3, Y(p.y1) - 6 * fs); });
    }
    if (isBed) dimV(X(0) - 22 * fs, Y(0), Y(d.H), f1(d.H));
  }
  // side view (depth)
  function drawSide(ctx, cw, ch, d, opts) {
    opts = opts || {}; const fs = opts.fs || 1, ps = parts(d), D = d.D, H = d.kind === 'bed' ? Math.max(d.headH, d.H) : d.H;
    const pad = 46 * fs, sc = Math.min((cw - 2 * pad) / D, (ch - 2 * pad) / H), X0 = (cw - D * sc) / 2, Y0 = ch - pad - (ch - 2 * pad - H * sc) / 2;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
    for (const p of ps) {
      if (p.box) continue;
      const v = byCode(p.mat === 'door' ? d.doorVeneer : d.veneer, opts.veneers);
      ctx.fillStyle = p.mat === 'mattress' ? '#f8fafc' : p.mat === 'metal' ? '#9ca3af' : p.mat === 'back' ? '#e5e7eb' : v.color;
      ctx.globalAlpha = p.name === 'side' || p.name === 'bedSide' ? 0.35 : 1;
      const x0 = X0 + p.z0 * sc, x1 = X0 + p.z1 * sc, y0 = Y0 - p.y1 * sc, y1 = Y0 - p.y0 * sc;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1; ctx.strokeStyle = '#111827'; ctx.lineWidth = 0.8; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.strokeStyle = '#b91c1c'; ctx.fillStyle = '#b91c1c'; ctx.font = 'bold ' + Math.round(12 * fs) + 'px system-ui'; ctx.textAlign = 'center';
    const y = Y0 + 20 * fs; ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X0 + D * sc, y); ctx.stroke(); ctx.fillText(String(Math.round(D * 10) / 10), X0 + D * sc / 2, y - 6 * fs);
  }

  // ---- 3D (THREE passed in by the viewer) ----
  function build3D(THREE, d, opts) {
    opts = opts || {}; const g = new THREE.Group(), ps = parts(d);
    const mats = {}, mat = (code, kind) => {
      const k = code + kind; if (mats[k]) return mats[k];
      const v = byCode(code, opts.veneers); let m;
      if (kind === 'glass') m = new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.35, roughness: 0.05 });
      else if (kind === 'mirror') m = new THREE.MeshStandardMaterial({ color: '#e5eef7', metalness: 0.95, roughness: 0.03 });
      else if (kind === 'metal') m = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.8, roughness: 0.3 });
      else if (kind === 'mattress') m = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.95 });
      else if (kind === 'back' || kind === 'inner') m = new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.8 });
      else if (v.photo && opts.photoTex) m = new THREE.MeshStandardMaterial({ map: opts.photoTex(v.photo), roughness: 0.6 });
      else if (v.kind === 'wood' && opts.woodTex) m = new THREE.MeshStandardMaterial({ map: opts.woodTex(v), roughness: 0.55 });
      else if (v.kind === 'marble' && opts.marbleTex) m = new THREE.MeshStandardMaterial({ map: opts.marbleTex(v), roughness: 0.15 });
      else m = new THREE.MeshStandardMaterial({ color: v.color, roughness: v.kind === 'gloss' ? 0.08 : 0.7, metalness: v.kind === 'gloss' ? 0.05 : 0 });
      return (mats[k] = m);
    };
    const cx = d.W / 2, cz = d.D / 2;
    for (const p of ps) {
      const code = p.mat === 'door' || p.mat === 'glass' ? d.doorVeneer : p.mat === 'top' ? (d.topVeneer || d.veneer) : d.veneer;
      const m = mat(code, p.mat === 'door' || p.mat === 'carcass' || p.mat === 'top' ? 'board' : p.mat);
      const w = p.x1 - p.x0, h = p.y1 - p.y0, dd = p.z1 - p.z0;
      const geo = p.round ? new THREE.CylinderGeometry(w / 2, w / 2, h, 16) : new THREE.BoxGeometry(w, h, dd);
      const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true;
      // world: x across, y up, z towards the room (front at +z)
      mesh.position.set((p.x0 + p.x1) / 2 - cx, (p.y0 + p.y1) / 2, cz - (p.z0 + p.z1) / 2);
      g.add(mesh);
      if ((p.door || p.drawer) && d.handle !== 'none' && d.handle !== 'push') {
        const hm = new THREE.MeshStandardMaterial({ color: d.handleColor || '#c0c4c8', metalness: 0.85, roughness: 0.25 });
        let hw = 2, hh = 30, hd = 2.5, hx, hy = (p.y0 + p.y1) / 2;
        if (p.drawer) { hw = 24; hh = 2; hx = (p.x0 + p.x1) / 2; hy = p.y0 + (p.y1 - p.y0) * 0.65; }
        else if (p.door === 'sliding') hx = p.x0 < d.W / 2 ? p.x1 - 6 : p.x0 + 6;
        else hx = p.hinge === 'left' ? p.x1 - 5 : p.x0 + 5;
        if (d.handle === 'knob') { hw = 3; hh = 3; }
        if (d.handle === 'profile') { hh = p.drawer ? 2 : h * 0.9; hw = p.drawer ? w * 0.9 : 1.5; }
        const hmesh = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), hm);
        if (p.sideFace) hmesh.position.set(p.x0 - cx - 1.5, hy, cz - (p.z0 + p.z1) / 2);
        else hmesh.position.set(hx - cx, hy, cz - p.z0 + hd / 2);
        g.add(hmesh);
      }
    }
    return g;
  }

  const api = { VENEERS, KINDS, byCode, defaults, parts, sectionsX, cutList, hardware, sheets, drawFront, drawSide, build3D, isCarcass };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Carp = api;
})(typeof window !== 'undefined' ? window : globalThis);

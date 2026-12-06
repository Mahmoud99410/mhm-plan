// MHM Plan — material quantities (pure functions, no DOM). All lengths in cm, areas reported in m².
(function (root) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : root.Geom;
  const Lt = (typeof module !== 'undefined' && module.exports) ? require('./lights.js') : root.Lights;
  const M2 = 10000; // cm² per m²
  const ceil = v => Math.ceil(v - 1e-9);

  function defaults() {
    return {
      tiles: {
        on: true, mode: 'piece', tileL: 60, tileW: 60, waste: 7, pattern: 'straight', boxM2: 0, price: 0, priceUnit: 'm2',
        skirting: { on: true, pieceL: 60, price: 0 },
        adhesive: { on: false, rate: 5, bag: 25, price: 0 },
        grout: { on: false, rate: 0.3, bag: 5, price: 0 },
        sel: {},
      },
      gypsum: {
        on: true, boardL: 240, boardW: 120, layers: 1, waste: 10, deduct: true, price: 0,
        profiles: { on: true, spacing: 60, ceilRate: 3.3, barL: 300, price: 0 },
        screws: { on: true, rate: 25, box: 1000, price: 0 },
        tape: { on: true, rate: 1.5, roll: 75, price: 0 },
        compound: { on: true, rate: 0.5, bag: 20, price: 0 },
        hangers: { on: false, rate: 1, price: 0 },
        installPrice: 0, materials: true,
        // exact take-off from each room's board plan and metal frame (site tools) instead of per-m² estimates
        detailed: false, thick: 12.5, builtIn: { beadPrice: 0, shelfPrice: 0, woodT: 18, trackPrice: 0, studPrice: 0, anglePrice: 0, trackBar: 300, studBar: 300, studW: 'C50', gauge: 't05', studPrices: { t04: 0, t05: 0, t06: 0 }, trackPrices: { t04: 0, t05: 0, t06: 0 }, boardType: 'regular' }, boardType: 'regular', boardTypes: { regular: { price: 0 }, moisture: { price: 0 }, fire: { price: 0 } },
        omega: { type: 't05', bar: 300, prices: { t04: 0, t05: 0, t06: 0 } },
        cch: { bar: 300, cut: 40, price: 0 },            // C-channel: hangers cut from bars + the angle round the walls
        track: { bar: 300, price: 0 },                   // bendable track for curved designs
        screwTypes: { gypsum: { per: 1000, price: 0 }, metal: { per: 1000, price: 0 }, anchor: { per: 100, price: 0 } },
        sel: {},
      },
      paint: {
        on: true, coats: 2, coverage: 10, can: 3.78, deduct: true, price: 0,
        primer: { on: false, coverage: 12, can: 3.78, price: 0 },
        // work prices per m² (labour + putty), each optional
        putty: { on: false, coats: 2, price: 0 },    // معجونة: price per m² for all its coats
        sealer: { on: false, coats: 1, price: 0 },   // دراسة / سيلر
        labor: { on: false, price: 0 },              // دهان (شغل) per m²
        combined: { on: false, price: 1.5 },         // one price per m² that covers everything (e.g. 1.5 JD with putty)
        gypsum: { on: false, price: 0, merge: false }, // painting the gypsum board: separate or merged into the paint area
        sel: {},
      },
      ceramic: { on: false, tileL: 30, tileW: 60, from: 0, to: 240, waste: 10, deduct: true, price: 0, priceUnit: 'm2', sel: {} },
      plaster: { on: false, thick: 2, deduct: true, price: 0, sel: {} },
      lighting: { on: true, spotPrice: 0, stripPrice: 0, profilePrice: 0, engravedPrice: 0, engravedLedPrice: 0, magTrackPrice: 0, magSpotPrice: 0, magLinearPrice: 0, magGrillePrice: 0, magDriverPrice: 0 },
      // labour only, per unit; can be shown apart from materials or merged into one total
      labor: { on: false, merge: false, gypsumM2: 0, paintM2: 0, tilesM2: 0, ceramicM2: 0, spotPc: 0, hiddenM: 0, profileM: 0, magneticM: 0, socketPc: 0, wireM: 0 },
      view: 'all',
      cladding: { on: true, installPrice: 0 },
      electric: { on: true, prices: {}, wiring: { on: false, diversity: 0.6, prices: { m1_5: 0, m2_5: 0, m4: 0, m6: 0, m10: 0, m16: 0 }, conduitPrice: 0, breakerPrice: 0 } },
      blocks: { on: false, blockL: 40, blockH: 20, joint: 1, waste: 5, deduct: true, price: 0, sel: {} },
    };
  }

  // Default per-room selection for each material
  function defaultSel(mat, room) {
    const nW = room.corners.length;
    const all = Array(nW).fill(true), none = Array(nW).fill(false);
    switch (mat) {
      case 'tiles': return { on: true };
      case 'gypsum': return { on: true, ceiling: true, walls: none };
      case 'paint': return { on: true, ceiling: true, walls: all };
      case 'ceramic': return { on: room.type === 'bath' || room.type === 'kitchen', walls: all };
      case 'plaster': return { on: true, ceiling: true, walls: all };
      case 'blocks': return { on: false, walls: all };
    }
    return { on: true };
  }
  function sel(calc, mat, room) {
    const m = calc[mat];
    let s = m.sel[room.id];
    if (!s) s = m.sel[room.id] = defaultSel(mat, room);
    if (s.walls && s.walls.length !== room.corners.length) {
      const d = defaultSel(mat, room).walls; s.walls = d.map((v, i) => (s.walls[i] != null ? s.walls[i] : v));
    }
    return s;
  }

  // Openings on wall i, area overlapping the vertical band [from, to] (cm from floor)
  function openingsArea(room, i, from, to) {
    let a = 0;
    for (const op of room.openings || []) {
      if (op.wall !== i) continue;
      const lo = op.bottom, hi = op.bottom + op.height;
      const ov = Math.max(0, Math.min(hi, to) - Math.max(lo, from));
      a += ov * op.width;
    }
    return a;
  }
  function doorWidths(room) {
    return (room.openings || []).filter(o => o.kind === 'door' && (o.bottom || 0) < 1).reduce((s, o) => s + o.width, 0);
  }
  // wall surface area (cm²) of selected walls in a band
  function wallsArea(room, wallsSel, from, to, deduct) {
    const W = G.walls(room); let a = 0; const parts = [];
    W.forEach((w, i) => {
      if (!wallsSel[i]) return;
      const band = Math.max(0, Math.min(to, room.height) - from);
      let s = w.length * band;
      if (deduct) s -= openingsArea(room, i, from, Math.min(to, room.height));
      a += s; parts.push({ code: w.code, area: s, length: w.length, height: band });
    });
    return { area: a, parts };
  }

  function line(section, key, qty, unit, price, extra) {
    return Object.assign({ section, key, qty, unit, price: price || 0, cost: (price || 0) * (isFinite(qty) ? qty : 0) }, extra || {});
  }

  // Main calculation → { lines:[], sections:{}, total }
  function compute(project) {
    const calc = project.calc;
    const rooms = project.rooms, indoor = rooms.filter(r => !r.outdoor);
    const lines = [];
    const info = {};

    // ---- floor tiles ----
    if (calc.tiles.on) {
      const t = calc.tiles; let a = 0, skirt = 0; const per = [];
      for (const r of rooms) {
        if (!sel(calc, 'tiles', r).on) continue;
        const ar = G.area(r.corners); a += ar;
        const sk = r.outdoor ? 0 : Math.max(0, G.perimeter(r.corners) - doorWidths(r)); skirt += sk;
        per.push({ room: r.name, area: ar / M2, skirting: sk / 100 });
      }
      const withWaste = a * (1 + t.waste / 100);
      info.tiles = { area: a / M2, areaWaste: withWaste / M2, per };
      if (t.mode === 'piece') {
        const pieces = ceil(withWaste / (t.tileL * t.tileW));
        const priceIsPiece = t.priceUnit === 'piece';
        lines.push(line('tiles', 'tilesPieces', pieces, 'pc', priceIsPiece ? t.price : 0, { note: G.fmtNum(t.tileL) + '×' + G.fmtNum(t.tileW) + ' cm' }));
        lines.push(line('tiles', 'tilesArea', +(pieces * t.tileL * t.tileW / M2).toFixed(2), 'm2', priceIsPiece ? 0 : t.price));
        if (t.boxM2 > 0) lines.push(line('tiles', 'tilesBoxes', ceil(pieces * t.tileL * t.tileW / M2 / t.boxM2), 'box', 0));
      } else {
        lines.push(line('tiles', 'tilesArea', +(withWaste / M2).toFixed(2), 'm2', t.price));
        if (t.boxM2 > 0) lines.push(line('tiles', 'tilesBoxes', ceil(withWaste / M2 / t.boxM2), 'box', 0));
      }
      if (t.skirting.on) {
        const m = skirt / 100;
        lines.push(line('tiles', 'skirtingM', +m.toFixed(2), 'm', t.skirting.price));
        if (t.skirting.pieceL > 0) lines.push(line('tiles', 'skirtingPcs', ceil(skirt * 1.05 / t.skirting.pieceL), 'pc', 0));
      }
      if (t.adhesive.on) lines.push(line('tiles', 'adhesive', ceil(a / M2 * t.adhesive.rate / t.adhesive.bag), 'bag', t.adhesive.price, { note: t.adhesive.bag + ' kg' }));
      if (t.grout.on) lines.push(line('tiles', 'grout', ceil(a / M2 * t.grout.rate / t.grout.bag), 'bag', t.grout.price, { note: t.grout.bag + ' kg' }));
    }

    // ---- gypsum board ----
    if (calc.gypsum.on) {
      const g = calc.gypsum; let ceilA = 0, wallA = 0, studs = 0; const per = [];
      for (const r of indoor) {
        const s = sel(calc, 'gypsum', r); if (!s.on) continue;
        let c = s.ceiling ? G.area(r.corners) : 0;
        if (s.ceiling) c += designExtra(r);
        const w = wallsArea(r, s.walls, 0, r.height, g.deduct);
        ceilA += c; wallA += w.area;
        // wall studs: ceil(L/spacing)+1 studs of room height + top/bottom tracks
        G.walls(r).forEach((wl, i) => {
          if (!s.walls[i]) return;
          studs += (ceil(wl.length / g.profiles.spacing) + 1) * r.height + 2 * wl.length;
        });
        if (c || w.area) per.push({ room: r.name, ceiling: c / M2, walls: w.area / M2, wallCodes: w.parts.map(p => p.code) });
      }
      const total = (ceilA + wallA) / M2;
      info.gypsum = { ceiling: ceilA / M2, walls: wallA / M2, total, per };
      // rooms set to "fewest joints" take their real board count from the layout (whole boards, no pieced off-cuts)
      let fjA = 0, fjB = 0;
      if (Pro()) for (const r of indoor) { const s = sel(calc, 'gypsum', r); if (!s.on || !s.ceiling || !(r.pro && r.pro.fewJoints)) continue;
        const b = Pro().boards(r, Object.assign({}, PRO_DEF, r.pro, { L: (r.pro && r.pro.L) || g.boardL, W: (r.pro && r.pro.W) || g.boardW, waste: 0 })); fjA += G.area(r.corners); fjB += b.total; }
      const boards = ceil((ceilA - fjA + wallA) * g.layers * (1 + g.waste / 100) / (g.boardL * g.boardW)) + fjB * g.layers;
      const mp = v => (g.materials === false ? 0 : v);
      const gStart = lines.length;
      const sheetA = total * g.layers;
      if (g.detailed && Pro()) detailedGypsum(project, calc, lines, indoor, mp);
      else {
        lines.push(line('gypsum', 'gypsumBoards', boards, 'pc', mp(g.price), { note: G.fmtNum(g.boardL) + '×' + G.fmtNum(g.boardW) + ' cm · ' + (g.thick || 12.5) + ' mm · ' + g.layers + 'x' }));
        if (g.profiles.on) {
          const m = ceilA / M2 * g.profiles.ceilRate + studs / 100;
          lines.push(line('gypsum', 'profilesM', +m.toFixed(1), 'm', 0));
          lines.push(line('gypsum', 'profilesBars', ceil(m * 100 / g.profiles.barL), 'bar', g.profiles.price, { note: G.fmtNum(g.profiles.barL) + ' cm' }));
        }
        if (g.screws.on) lines.push(line('gypsum', 'screws', ceil(sheetA * g.screws.rate / g.screws.box), 'box', g.screws.price, { note: g.screws.box + ' pc' }));
        if (g.hangers.on && ceilA > 0) lines.push(line('gypsum', 'hangers', ceil(ceilA / M2 * g.hangers.rate), 'pc', g.hangers.price));
      }
      // hidden-light coves (the small dropped gypsum along the walls / the lip of a frame)
      if (Pro()) { const cv = { boards: 0, len: 0, track: 0, stud: 0, bead: 0, hangers: 0 };
        for (const r of indoor) { const s = sel(calc, 'gypsum', r); if (!s.on || !s.ceiling) continue; const C = Pro().covePieces(r, { L: g.boardL, W: g.boardW }); cv.boards += C.boards; cv.len += C.len; cv.track += C.track; cv.stud += C.stud; cv.bead += C.bead; cv.hangers += C.hangers; }
        if (cv.boards) { const bi = g.builtIn || {};
          lines.push(line('gypsum', 'coveBoards', cv.boards, 'pc', mp(g.price), { note: G.fmtNum(cv.len / 100, 1) + ' m' }));
          lines.push(line('gypsum', 'coveTrack', ceil(cv.track * 1.05 / (bi.trackBar || 300)), 'bar', bi.trackPrice || 0, { note: G.fmtNum(cv.track / 100, 1) + ' m' }));
          lines.push(line('gypsum', 'coveStud', ceil(cv.stud * 1.05 / (bi.studBar || 300)), 'bar', bi.studPrice || 0, { note: G.fmtNum(cv.stud / 100, 1) + ' m · ⟂ ' + cv.hangers }));
          lines.push(line('gypsum', 'cornerBead', ceil(cv.bead * 1.05 / 300), 'bar', bi.beadPrice || 0, { note: G.fmtNum(cv.bead / 100, 1) + ' m' }));
        } }
      // built-in units of gypsum board (wardrobes, shelves, TV units, niches…) — framed like a drywall partition
      if (Pro()) { const bi = g.builtIn || {}, acc = { boards: 0, area: 0, track: 0, stud: 0, bead: 0, angle: 0, sg: 0, sm: 0 }, ws = {};
        for (const r of indoor) for (const f of r.furniture || []) { if (f.hidden || !['wardrobe', 'bookshelf', 'tvUnit', 'builtin'].includes(f.type)) continue;
          const B = Pro().builtTakeoff(f, { L: g.boardL, W: g.boardW, roomH: r.height, studBar: bi.studBar || 300, trackBar: bi.trackBar || 300 });
          if (B.gyp) { acc.boards += B.boards; acc.area += B.area; acc.track += B.track + B.wallTrack; acc.stud += B.stud; acc.bead += B.bead; acc.angle += B.angle; acc.sg += B.screwsG; acc.sm += B.screwsM; }
          if (B.shelfMat === 'wood' && (B.gyp || f.type === 'builtin')) { const k = Math.round(B.sw) + '×' + Math.round(f.d - 3); ws[k] = (ws[k] || 0) + B.shelves; } }
        if (acc.boards) {
          lines.push(line('gypsum', 'builtInBoards', acc.boards, 'pc', mp(((g.boardTypes || {})[bi.boardType || 'regular'] || {}).price || g.price), { note: G.fmtNum(g.boardL) + '×' + G.fmtNum(g.boardW) + ' · ' + G.fmtNum(acc.area, 2) + ' m²' }));
          const gz = bi.gauge || 't05', gzT = String(gz).replace('t0', '0.') + ' mm', sT = (bi.studW || 'C50');
          lines.push(line('gypsum', 'builtInTrack', ceil(acc.track * 1.05 / (bi.trackBar || 300)), 'bar', ((bi.trackPrices || {})[gz]) || bi.trackPrice || 0, { note: 'U' + sT.slice(1) + ' · ' + gzT + ' · ' + G.fmtNum(acc.track / 100, 1) + ' m' }));
          lines.push(line('gypsum', 'builtInStud', ceil(acc.stud * 1.05 / (bi.studBar || 300)), 'bar', ((bi.studPrices || {})[gz]) || bi.studPrice || 0, { note: sT + ' · ' + gzT + ' · ' + G.fmtNum(acc.stud / 100, 1) + ' m' }));
          lines.push(line('gypsum', 'cornerBead', ceil(acc.bead * 1.05 / 300), 'bar', bi.beadPrice || 0, { note: G.fmtNum(acc.bead / 100, 1) + ' m' }));
          if (acc.angle) lines.push(line('gypsum', 'shelfAngles', ceil(acc.angle * 1.05 / 300), 'bar', bi.anglePrice || 0, { note: G.fmtNum(acc.angle / 100, 1) + ' m' }));
          lines.push(line('gypsum', 'builtInScrews', acc.sg + acc.sm, 'pc', 0, { note: acc.sg + ' + ' + acc.sm }));
        }
        Object.keys(ws).forEach(k => lines.push(line('gypsum', 'woodShelves', ws[k], 'pc', bi.shelfPrice || 0, { note: k + ' cm · ' + (bi.woodT || 18) + ' mm' })));
      }
      lines.push(line('gypsum', 'gypsumArea', +total.toFixed(2), 'm2', 0));
      if (g.tape.on) lines.push(line('gypsum', 'tape', ceil(total * g.tape.rate / g.tape.roll), 'roll', g.tape.price, { note: g.tape.roll + ' m' }));
      if (g.compound.on) lines.push(line('gypsum', 'compound', ceil(total * g.compound.rate / g.compound.bag), 'bag', g.compound.price, { note: g.compound.bag + ' kg' }));
      if (g.materials === false) for (let k = gStart; k < lines.length; k++) { lines[k].price = 0; lines[k].cost = 0; }
      const matCost = lines.slice(gStart).reduce((a, l) => a + l.cost, 0);
      const nb = lines.slice(gStart).filter(l => /^gypsumBoards/.test(l.key)).reduce((a, l) => a + l.qty, 0);
      if (matCost > 0 && nb > 0) lines.push(line('gypsum', 'costPerBoard', +(matCost / nb).toFixed(2), 'money', 0));
      if (g.installPrice > 0) lines.push(line('gypsum', 'gypsumInstall', +total.toFixed(2), 'm2', g.installPrice, { kind: 'lab' }));
    }

    // ---- paint ----
    if (calc.paint.on) {
      const p = calc.paint; let a = 0; const per = [];
      for (const r of indoor) {
        const s = sel(calc, 'paint', r); if (!s.on) continue;
        const c = s.ceiling ? G.area(r.corners) : 0;
        const w = wallsArea(r, s.walls, 0, r.height, p.deduct);
        a += c + w.area; per.push({ room: r.name, ceiling: c / M2, walls: w.area / M2 });
      }
      const gyp = info.gypsum ? info.gypsum.total : 0;
      if (p.gypsum && p.gypsum.on && p.gypsum.merge) a += gyp * M2;
      const m2 = a / M2, liters = m2 * p.coats / p.coverage;
      info.paint = { area: m2, per, gypsum: gyp };
      lines.push(line('paint', 'paintArea', +m2.toFixed(2), 'm2', 0));
      lines.push(line('paint', 'paintLiters', +liters.toFixed(1), 'L', 0, { note: p.coats + 'x' }));
      lines.push(line('paint', 'paintCans', ceil(liters / p.can), 'can', p.price, { note: p.can + ' L' }));
      if (p.primer.on) {
        const pl = m2 / p.primer.coverage;
        lines.push(line('paint', 'primerCans', ceil(pl / p.primer.can), 'can', p.primer.price, { note: G.fmtNum(pl, 1) + ' L' }));
      }
      const A = +m2.toFixed(2);
      if (p.combined && p.combined.on) lines.push(line('paint', 'paintCombined', A, 'm2', p.combined.price, { note: p.coats + 'x' + (p.putty && p.putty.on ? ' + ' + p.putty.coats + 'x' : '') }));
      else {
        if (p.putty && p.putty.on) lines.push(line('paint', 'puttyWork', A, 'm2', p.putty.price, { note: p.putty.coats + 'x', kind: 'lab' }));
        if (p.sealer && p.sealer.on) lines.push(line('paint', 'sealerWork', A, 'm2', p.sealer.price, { note: p.sealer.coats + 'x', kind: 'lab' }));
        if (p.labor && p.labor.on) lines.push(line('paint', 'paintLabor', A, 'm2', p.labor.price, { note: p.coats + 'x', kind: 'lab' }));
      }
      if (p.gypsum && p.gypsum.on && !p.gypsum.merge && gyp > 0) lines.push(line('paint', 'gypsumPaint', +gyp.toFixed(2), 'm2', p.gypsum.price));
    }

    // ---- wall ceramics ----
    if (calc.ceramic.on) {
      const c = calc.ceramic; let a = 0; const per = [];
      for (const r of indoor) {
        const s = sel(calc, 'ceramic', r); if (!s.on) continue;
        const w = wallsArea(r, s.walls, c.from, c.to, c.deduct);
        a += w.area; per.push({ room: r.name, walls: w.area / M2 });
      }
      const ww = a * (1 + c.waste / 100);
      info.ceramic = { area: a / M2, per };
      const pcs = ceil(ww / (c.tileL * c.tileW));
      lines.push(line('ceramic', 'ceramicPieces', pcs, 'pc', c.priceUnit === 'piece' ? c.price : 0, { note: G.fmtNum(c.tileL) + '×' + G.fmtNum(c.tileW) + ' cm' }));
      lines.push(line('ceramic', 'ceramicArea', +(ww / M2).toFixed(2), 'm2', c.priceUnit === 'piece' ? 0 : c.price));
    }

    // ---- plaster ----
    if (calc.plaster.on) {
      const p = calc.plaster; let a = 0;
      for (const r of indoor) {
        const s = sel(calc, 'plaster', r); if (!s.on) continue;
        a += (s.ceiling ? G.area(r.corners) : 0) + wallsArea(r, s.walls, 0, r.height, p.deduct).area;
      }
      lines.push(line('plaster', 'plasterArea', +(a / M2).toFixed(2), 'm2', p.price));
      lines.push(line('plaster', 'plasterVolume', +(a / M2 * p.thick / 100).toFixed(2), 'm3', 0, { note: p.thick + ' cm' }));
    }

    // ---- blocks ----
    if (calc.blocks.on) {
      const b = calc.blocks; let a = 0;
      for (const r of indoor) {
        const s = sel(calc, 'blocks', r); if (!s.on) continue;
        a += wallsArea(r, s.walls, 0, r.height, b.deduct).area;
      }
      const perM2 = M2 / ((b.blockL + b.joint) * (b.blockH + b.joint));
      lines.push(line('blocks', 'blocksArea', +(a / M2).toFixed(2), 'm2', 0));
      lines.push(line('blocks', 'blocksCount', ceil(a / M2 * perM2 * (1 + b.waste / 100)), 'pc', b.price, { note: G.fmtNum(b.blockL) + '×' + G.fmtNum(b.blockH) + ' cm' }));
    }

    // ---- wall cladding (marble sheets) — per room, panels are not shared between rooms ----
    if (calc.cladding && calc.cladding.on) {
      let area = 0, panels = 0, cost = 0; const per = [];
      for (const r of indoor) {
        const c = r.cladding; if (!c || !c.on || !c.walls || !c.walls.some(Boolean)) continue;
        const wa = wallsArea(r, c.walls, c.from || 0, c.to || r.height, c.deduct !== false);
        const pa = (c.panelL || 244) * (c.panelW || 122), n = ceil(wa.area * (1 + (c.waste == null ? 10 : c.waste) / 100) / pa);
        area += wa.area; panels += n; cost += n * (c.price || 0);
        per.push({ room: r.name, area: wa.area / M2, panels: n, walls: wa.parts.map(p => p.code), size: G.fmtNum(c.panelL || 244) + '×' + G.fmtNum(c.panelW || 122) });
      }
      if (per.length) {
        info.cladding = { per };
        lines.push(line('cladding', 'claddingArea', +(area / M2).toFixed(2), 'm2', 0));
        lines.push(Object.assign(line('cladding', 'claddingPanels', panels, 'pc', 0), { cost, note: per.map(p => p.size).filter((v, i, a) => a.indexOf(v) === i).join(', ') }));
        if (calc.cladding.installPrice > 0) lines.push(line('cladding', 'claddingInstall', +(area / M2).toFixed(2), 'm2', calc.cladding.installPrice, { kind: 'lab' }));
      }
    }
    // ---- electrical points ----
    if (calc.electric && calc.electric.on) {
      const cnt = {};
      for (const r of rooms) for (const so of r.sockets || []) cnt[so.kind || 'socket'] = (cnt[so.kind || 'socket'] || 0) + 1;
      for (const k of Object.keys(cnt)) lines.push(line('electric', 'el_' + k, cnt[k], 'pc', (calc.electric.prices || {})[k] || 0));
      // detail: switches by number of buttons and what they control, sockets by outlets, USB and outdoor
      const det = {}, add = (k, note) => { const id = k + '|' + (note || ''); det[id] = det[id] || { k, note, n: 0 }; det[id].n++; };
      for (const r of rooms) for (const so of r.sockets || []) {
        if (String(so.kind).startsWith('switch') && (so.gangs || so.ctrl)) add('swGangs', (so.gangs || (so.kind === 'switch2' ? 2 : 1)) + 'G' + (so.swType && so.swType !== 'normal' ? ' · ' + so.swType : '') + (so.outdoor ? ' · IP65' : ''));
        if (so.outlets > 1 || so.usbA || so.usbC || so.outdoor) if (!String(so.kind).startsWith('switch')) add('sockDetail', (so.outlets || 1) + '×' + (so.plug || 'uk') + (so.usbA || so.usbC ? ' + USB ' + [so.usbA ? so.usbA + 'A' : '', so.usbC ? so.usbC + 'C' : ''].filter(Boolean).join('+') : '') + (so.outdoor ? ' · IP65' : ''));
      }
      Object.values(det).forEach(d => lines.push(line('electric', d.k, d.n, 'pc', 0, { note: d.note })));
    }
    // ---- lighting (from each room's own lighting design) ----
    if (calc.lighting && calc.lighting.on) {
      const li = calc.lighting; let n = 0, strip = 0, prof = 0, eng = 0, engLed = 0; const per = [];
      for (const r of indoor) {
        const sp = { pts: Lt.allSpots(r) }, st = Lt.strip(r);
        n += sp.pts.length; if (st) { strip += st.length; prof += st.profileLength; } const pf = Lt.profile ? Lt.profile(r) : null; if (pf) { eng += pf.length; engLed += pf.lines.reduce((a, l) => a + l.length * (l.lines || 1), 0); }
        if (sp.pts.length || st || pf) per.push({ room: r.name, spots: sp.pts.length, strip: st ? st.length / 100 : 0, profile: pf ? pf.length / 100 : 0 });
      }
      info.lighting = { per };
      if (n) lines.push(line('lighting', 'spotsCount', n, 'pc', li.spotPrice));
      if (strip) { lines.push(line('lighting', 'stripM', +(strip / 100).toFixed(2), 'm', li.stripPrice)); lines.push(line('lighting', 'lightProfileM', +(prof / 100).toFixed(2), 'm', li.profilePrice)); }
      if (eng) { lines.push(line('lighting', 'engravedM', +(eng / 100).toFixed(2), 'm', li.engravedPrice || 0)); lines.push(line('lighting', 'engravedLedM', +(engLed / 100).toFixed(2), 'm', li.engravedLedPrice || 0)); }
    }

    // ---- magnetic track lighting ----
    if (calc.lighting && calc.lighting.on && Cl() && Cl().magneticModules) {
      const li = calc.lighting; let tr = 0, sp = 0, ln = 0, gr = 0, W = 0;
      for (const r of indoor) { if (!(r.lights && r.lights.magnetic && r.lights.magnetic.on)) continue; const M = Cl().magneticModules(r), mg = r.lights.magnetic; tr += M.total || 0;
        for (const m of M.mods) { if (m.kind === 'spot') { sp++; W += mg.spotW; } else if (m.kind === 'linear') { ln++; W += mg.linearW; } else { gr++; W += mg.grilleW; } } }
      if (tr) {
        lines.push(line('lighting', 'magTrackM', +(tr / 100).toFixed(2), 'm', li.magTrackPrice || 0));
        if (sp) lines.push(line('lighting', 'magSpots', sp, 'pc', li.magSpotPrice || 0));
        if (ln) lines.push(line('lighting', 'magLinear', ln, 'pc', li.magLinearPrice || 0));
        if (gr) lines.push(line('lighting', 'magGrille', gr, 'pc', li.magGrillePrice || 0));
        lines.push(line('lighting', 'magDrivers', Math.max(1, Math.ceil(W / 160)), 'pc', li.magDriverPrice || 0, { note: '48V 200W · ' + Math.round(W) + ' W' }));
      }
    }
    // ---- LED inside furniture ----
    if (calc.lighting && calc.lighting.on && Pro()) { let L = 0; for (const r of indoor) for (const f of r.furniture || []) if (!f.hidden && ['wardrobe', 'bookshelf', 'tvUnit', 'builtin'].includes(f.type)) L += Pro().builtTakeoff(f).led;
      if (L) lines.push(line('lighting', 'furnLed', +(L / 100).toFixed(2), 'm', calc.lighting.stripPrice || 0)); }
    // ---- wiring: cable per size, conduit, breakers ----
    if (calc.electric && calc.electric.on && calc.electric.wiring && calc.electric.wiring.on && Pro()) {
      const wc = calc.electric.wiring, H = Pro().wiringHouse(rooms, { diversity: wc.diversity || 0.6 });
      info.wiring = H;
      Object.keys(H.wireByMm).sort((a, b) => a - b).forEach(mm => lines.push(line('electric', 'wireMm', +(H.wireByMm[mm] / 100).toFixed(1), 'm', (wc.prices || {})['m' + String(mm).replace('.', '_')] || 0, { note: mm + ' mm²' })));
      const conduit = H.per.reduce((a, x) => a + x.w.conduit, 0);
      lines.push(line('electric', 'conduitM', +(conduit / 100).toFixed(1), 'm', wc.conduitPrice || 0));
      Object.keys(H.breakers).sort((a, b) => a - b).forEach(A => lines.push(line('electric', 'breakers', H.breakers[A], 'pc', wc.breakerPrice || 0, { note: A + ' A' })));
      lines.push(line('electric', 'mainFeeder', 1, 'pc', 0, { note: H.main.mm2 + ' mm² · ' + H.main.breaker + ' A · ' + Math.round(H.demand) + ' W' }));
    }
    // ---- labour only (per unit) ----
    if (calc.labor && calc.labor.on) {
      const lb = calc.labor, L = (key, qty, unit, price) => { if (qty > 0 && price > 0) lines.push(line('labor', key, +qty.toFixed(2), unit, price, { kind: 'lab' })); };
      L('labGypsum', info.gypsum ? info.gypsum.total : 0, 'm2', lb.gypsumM2);
      L('labPaint', info.paint ? info.paint.area : 0, 'm2', lb.paintM2);
      L('labTiles', info.tiles ? info.tiles.area : 0, 'm2', lb.tilesM2);
      L('labCeramic', info.ceramic ? (info.ceramic.area || 0) : 0, 'm2', lb.ceramicM2);
      let spots = 0, hid = 0, prof = 0, mag = 0, sockets = 0;
      for (const r of indoor) { spots += Lt.allSpots(r).length; const st = Lt.strip(r); if (st) hid += st.length; const pf = Lt.profile && Lt.profile(r); if (pf) prof += pf.length; if (Cl() && r.lights && r.lights.magnetic && r.lights.magnetic.on) mag += Cl().magneticModules(r).total || 0; sockets += (r.sockets || []).length; }
      L('labSpots', spots, 'pc', lb.spotPc); L('labHidden', hid / 100, 'm', lb.hiddenM); L('labProfile', prof / 100, 'm', lb.profileM); L('labMagnetic', mag / 100, 'm', lb.magneticM); L('labSockets', sockets, 'pc', lb.socketPc);
      if (info.wiring) L('labWire', info.wiring.per.reduce((a, x) => a + x.w.conduit, 0) / 100, 'm', lb.wireM);
    }
    lines.forEach(l => { if (!l.kind) l.kind = 'mat'; });
    const matTotal = lines.filter(l => l.kind === 'mat').reduce((s, l) => s + l.cost, 0), labTotal = lines.filter(l => l.kind === 'lab').reduce((s, l) => s + l.cost, 0);
    const total = lines.reduce((s, l) => s + l.cost, 0);
    return { lines, info, total, matTotal, labTotal };
  }

  const Pro = () => (typeof module !== 'undefined' && module.exports) ? require('./pro.js') : root.Pro;
  const Cl = () => (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
  const PRO_DEF = { L: 240, W: 120, dir: 0, stagger: true, waste: 5, system: 'omega', mainGap: 120, furGap: 40, hangGap: 120, bar: 300, screwsPerBoard: 25 };
  // exact gypsum take-off: board plan + omega frame per room, C-channel for hangers and wall angle, track for curves
  function detailedGypsum(project, calc, lines, indoor, mp) {
    const g = calc.gypsum, P = Pro(), byType = {}; let omegaLines = [], cchBars = 0, trackBars = 0, track = 0, hangers = 0, boardsTot = 0, wallLen = 0, hangNote = {};
    for (const r of indoor) {
      const s = sel(calc, 'gypsum', r); if (!s.on || !s.ceiling) continue;
      const o = Object.assign({}, PRO_DEF, r.pro || {}, { bar: g.omega.bar || (r.pro && r.pro.bar) || 300, cchBar: g.cch.bar || 300, trackBar: g.track.bar || 300 }); if (!(r.pro && r.pro.hangL) && g.cch.cut && !(r.ceiling && r.ceiling.hung && r.ceiling.hung.on)) o.hangL = g.cch.cut;
      const b = P.boards(r, o), m = P.metal(r, Object.assign({}, o, { boards: b.total }));
      const type = (r.pro && r.pro.boardType) || (['bath', 'kitchen'].includes(r.type) ? 'moisture' : g.boardType || 'regular');
      byType[type] = (byType[type] || 0) + b.total * (g.layers || 1); boardsTot += b.total * (g.layers || 1);
      omegaLines = omegaLines.concat(m.fur.map(l => l.len)).concat(m.mains.map(l => l.len));
      hangers += m.cch.hangers; cchBars += m.cch.total; wallLen += m.cch.perim; trackBars += m.track.bars; track += m.track.len; hangNote[m.cch.hangL] = (hangNote[m.cch.hangL] || 0) + m.cch.hangers;
    }
    if (!boardsTot) return;
    for (const k of ['regular', 'moisture', 'fire']) if (byType[k]) lines.push(line('gypsum', 'gypsumBoards_' + k, byType[k], 'pc', mp((g.boardTypes[k] || {}).price || g.price), { note: G.fmtNum(g.boardL) + '×' + G.fmtNum(g.boardW) }));
    const om = P.packBars(omegaLines, g.omega.bar || 300);
    lines.push(line('gypsum', 'omegaBars', om.bars, 'bar', mp(g.omega.prices[g.omega.type] || 0), { note: String(g.omega.type).replace('t0', '0.') + ' mm · ' + (g.omega.bar || 300) + ' cm' }));
    lines.push(line('gypsum', 'cchBars', cchBars, 'bar', mp(g.cch.price), { note: (g.cch.bar || 300) + ' cm · ⟂ ' + Object.keys(hangNote).map(k => hangNote[k] + '×' + k).join(' + ') + ' · ▭ ' + G.fmtNum(wallLen / 100, 1) + ' m' }));
    if (track) lines.push(line('gypsum', 'trackBars', trackBars, 'bar', mp(g.track.price), { note: G.fmtNum(track / 100, 1) + ' m' }));
    const st = g.screwTypes, gS = boardsTot * 25, mS = hangers * 2 + Math.ceil(omegaLines.reduce((a, x) => a + x, 0) / 60), aS = hangers + Math.ceil(wallLen / 50);
    lines.push(line('gypsum', 'screwsGypsum', ceil(gS / (st.gypsum.per || 1000)), 'box', mp(st.gypsum.price), { note: gS + ' pc' }));
    lines.push(line('gypsum', 'screwsMetal', ceil(mS / (st.metal.per || 1000)), 'box', mp(st.metal.price), { note: mS + ' pc' }));
    lines.push(line('gypsum', 'anchors', ceil(aS / (st.anchor.per || 100)), 'box', mp(st.anchor.price), { note: aS + ' pc' }));
  }

  // extra gypsum area of a ceiling design: the vertical faces of its drops (cm²)
  function designExtra(r) {
    const C = (typeof module !== 'undefined' && module.exports) ? require('./ceiling.js') : root.Ceil;
    return C ? C.extraArea(r) : 0;
  }

  // Room summary: net/gross floor area, perimeter, wall areas
  function roomSummary(room) {
    const net = G.area(room.corners);
    const gross = G.area(G.offsetPoly(room.corners, (room.wallT || 0) / 2));
    const W = G.walls(room);
    const walls = W.map((w, i) => {
      const gross = w.length * room.height;
      const op = openingsArea(room, i, 0, room.height);
      return { code: w.code, length: w.length, gross: gross / M2, openings: op / M2, net: (gross - op) / M2 };
    });
    return {
      net: net / M2, gross: gross / M2, perimeter: G.perimeter(room.corners) / 100,
      volume: net * room.height / 1e6,
      wallsGross: walls.reduce((s, w) => s + w.gross, 0), wallsNet: walls.reduce((s, w) => s + w.net, 0), walls,
    };
  }

  const api = { defaults, defaultSel, sel, compute, roomSummary, openingsArea, wallsArea, designExtra };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Quant = api;
})(typeof window !== 'undefined' ? window : globalThis);

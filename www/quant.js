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
      lighting: { on: true, spotPrice: 0, stripPrice: 0, profilePrice: 0, engravedPrice: 0, engravedLedPrice: 0 },
      cladding: { on: true, installPrice: 0 },
      electric: { on: true, prices: {} },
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
      const boards = ceil((ceilA + wallA) * g.layers * (1 + g.waste / 100) / (g.boardL * g.boardW));
      const mp = v => (g.materials === false ? 0 : v);
      const gStart = lines.length;
      lines.push(line('gypsum', 'gypsumBoards', boards, 'pc', mp(g.price), { note: G.fmtNum(g.boardL) + '×' + G.fmtNum(g.boardW) + ' cm · ' + g.layers + 'x' }));
      lines.push(line('gypsum', 'gypsumArea', +total.toFixed(2), 'm2', 0));
      const sheetA = total * g.layers;
      if (g.profiles.on) {
        const m = ceilA / M2 * g.profiles.ceilRate + studs / 100;
        lines.push(line('gypsum', 'profilesM', +m.toFixed(1), 'm', 0));
        lines.push(line('gypsum', 'profilesBars', ceil(m * 100 / g.profiles.barL), 'bar', g.profiles.price, { note: G.fmtNum(g.profiles.barL) + ' cm' }));
      }
      if (g.screws.on) lines.push(line('gypsum', 'screws', ceil(sheetA * g.screws.rate / g.screws.box), 'box', g.screws.price, { note: g.screws.box + ' pc' }));
      if (g.tape.on) lines.push(line('gypsum', 'tape', ceil(total * g.tape.rate / g.tape.roll), 'roll', g.tape.price, { note: g.tape.roll + ' m' }));
      if (g.compound.on) lines.push(line('gypsum', 'compound', ceil(total * g.compound.rate / g.compound.bag), 'bag', g.compound.price, { note: g.compound.bag + ' kg' }));
      if (g.hangers.on && ceilA > 0) lines.push(line('gypsum', 'hangers', ceil(ceilA / M2 * g.hangers.rate), 'pc', g.hangers.price));
      if (g.materials === false) for (let k = gStart; k < lines.length; k++) { lines[k].price = 0; lines[k].cost = 0; }
      const matCost = lines.slice(gStart).reduce((a, l) => a + l.cost, 0);
      if (matCost > 0 && boards > 0) lines.push(line('gypsum', 'costPerBoard', +(matCost / boards).toFixed(2), 'money', 0));
      if (g.installPrice > 0) lines.push(line('gypsum', 'gypsumInstall', +total.toFixed(2), 'm2', g.installPrice));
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
        if (p.putty && p.putty.on) lines.push(line('paint', 'puttyWork', A, 'm2', p.putty.price, { note: p.putty.coats + 'x' }));
        if (p.sealer && p.sealer.on) lines.push(line('paint', 'sealerWork', A, 'm2', p.sealer.price, { note: p.sealer.coats + 'x' }));
        if (p.labor && p.labor.on) lines.push(line('paint', 'paintLabor', A, 'm2', p.labor.price, { note: p.coats + 'x' }));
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
        if (calc.cladding.installPrice > 0) lines.push(line('cladding', 'claddingInstall', +(area / M2).toFixed(2), 'm2', calc.cladding.installPrice));
      }
    }
    // ---- electrical points ----
    if (calc.electric && calc.electric.on) {
      const cnt = {};
      for (const r of rooms) for (const so of r.sockets || []) cnt[so.kind || 'socket'] = (cnt[so.kind || 'socket'] || 0) + 1;
      for (const k of Object.keys(cnt)) lines.push(line('electric', 'el_' + k, cnt[k], 'pc', (calc.electric.prices || {})[k] || 0));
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

    const total = lines.reduce((s, l) => s + l.cost, 0);
    return { lines, info, total };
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

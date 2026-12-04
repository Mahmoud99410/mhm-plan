// Basic checks for units, geometry, opening validation and quantities
const assert = require('assert');
const G = require('../www/geom.js');
const Q = require('../www/quant.js');
const eq = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} != ${b}`);

eq(G.parseLen('1.80'), 180, 'auto m'); eq(G.parseLen('180'), 180, 'auto cm');
eq(G.parseLen('1.070'), 107, '1.070'); eq(G.parseLen('0.45'), 45, '0.45');
eq(G.parseLen('١٫٢'), 120, 'arabic digits'); eq(G.parseLen('2.5', 'cm'), 2.5, 'cm mode');
eq(G.parseLen('3', 'm'), 300, 'm mode'); eq(G.parseLen('1800mm'), 180, 'mm'); eq(G.parseLen('320 سم'), 320, 'سم');
assert.ok(isNaN(G.parseLen('abc')));
assert.strictEqual(G.letter(0), 'A'); assert.strictEqual(G.letter(25), 'Z'); assert.strictEqual(G.letter(26), 'AA');

const sq = G.rectCorners(400, 300);
eq(G.area(sq), 120000, 'area'); eq(G.perimeter(sq), 1400, 'perim');
eq(G.area(G.offsetPoly(sq, 10)), 420 * 320, 'offset');
eq(G.area(G.lCorners(500, 400, 200, 150)), 500 * 400 - 200 * 150, 'L area');
const w = G.walkCorners([{ len: 400 }, { len: 300 }, { len: 400 }, { len: 300 }]);
eq(w.closeGap, 0, 'walk closes'); eq(G.area(w.corners), 120000, 'walk area');
const st = G.setWallLength(sq, 0, 500); eq(G.area(st), 150000, 'stretch');
eq(G.cornerAngle(sq, 0), 90, 'angle');

// opening triple: right 100 + width 120 + left ? = 400 → 180
let s = G.solveOpening({ right: 100, width: 120, left: NaN, top: 50, height: 130, bottom: NaN }, 400, 300);
eq(s.left, 180, 'left computed'); eq(s.bottom, 120, 'bottom computed'); assert.ok(s.ok);
s = G.solveOpening({ right: 100, width: 120, left: 150, top: 50, height: 130, bottom: 120 }, 400, 300);
assert.ok(!s.ok); eq(s.horiz.error, -30, 'mismatch');
assert.deepStrictEqual(G.openingCodes('window', 'CD', 1), { name: 'W1-CD', right: 'cd1', left: 'cd2' });
assert.deepStrictEqual(G.openingCodes('door', 'CD', 2), { name: 'D2-CD', right: 'CD3', left: 'CD4' });

// quantities: 4×3 m room, h 300, one window 120×130 on wall 0, one door 90×210 on wall 1
const room = { id: 'r1', name: 'R', type: 'room', height: 300, wallT: 15, corners: sq, labels: ['A', 'B', 'C', 'D'],
  openings: [{ kind: 'window', wall: 0, right: 100, width: 120, left: 180, top: 50, height: 130, bottom: 120 },
             { kind: 'door', wall: 1, right: 50, width: 90, left: 160, top: 90, height: 210, bottom: 0 }] };
const p = { rooms: [room], calc: Q.defaults() };
p.calc.tiles.waste = 0; p.calc.gypsum.waste = 0;
const r = Q.compute(p);
const get = k => r.lines.find(l => l.key === k);
eq(get('tilesPieces').qty, Math.ceil(120000 / 3600), 'tiles');
eq(get('skirtingM').qty, 13.1, 'skirting minus door');
eq(get('gypsumBoards').qty, Math.ceil(120000 / (240 * 120)), 'gypsum ceiling only');
const paintArea = (120000 + 1400 * 300 - 120 * 130 - 90 * 210) / 10000;
eq(get('paintArea').qty, +paintArea.toFixed(2), 'paint area');
const sum = Q.roomSummary(room); eq(sum.net, 12, 'net'); eq(sum.gross, 415 * 315 / 10000, 'gross');
console.log('all tests passed');
// lighting
const Lt = require('../www/lights.js');
const lr = { corners: G.rectCorners(400, 300), lights: Lt.defaults() };
lr.lights.spots.on = true; lr.lights.spots.mode = 'grid'; lr.lights.spots.rows = 2; lr.lights.spots.cols = 4;
let sp = Lt.spots(lr); eq(sp.pts.length, 8, 'grid count'); eq(sp.info.gapU, 100, 'gap u'); eq(sp.info.edgeU, 50, 'edge u'); eq(sp.info.gapV, 150, 'gap v');
lr.lights.spots.margin = 40; sp = Lt.spots(lr); eq(sp.info.gapU, 320 / 3, 'margin gap'); eq(sp.pts[0].x, 40, 'margin x');
lr.lights.spots.mode = 'perimeter'; lr.lights.spots.perWall = 2; sp = Lt.spots(lr); eq(sp.pts.length, 8, 'perimeter count');
lr.lights.strip.on = true; eq(Lt.strip(lr).length, 2 * (370 + 270), 'strip length');
console.log('lighting tests passed');
const C0 = require('../www/ceiling.js');
const lr2 = { corners: G.rectCorners(400, 300), lights: Lt.defaults() }; lr2.lights.spots.on = true; lr2.lights.spots.count = 6;
let s6 = Lt.spots(lr2); eq(s6.pts.length, 6, 'count 6'); eq(s6.info.cols, 3, '3 cols'); eq(s6.info.gapU, 400 / 3, 'even'); assert.strictEqual(s6.pts[5].code, 'S6');
lr2.labels = ['A', 'B', 'C', 'D']; lr2.lights.spots.corners = true; s6 = Lt.spots(lr2); eq(s6.pts[0].x, 40, 'corner margin'); eq(s6.pts.length, 6, 'corners + rest'); assert.ok(s6.pts.some(p => p.x === 200 && p.y === 40), 'middle spot between corner spots');
['A', 'B', 'C', 'D'].forEach(c => assert.ok(s6.pts.some(p => p.corner === c), 'corner spot ' + c));
lr2.lights.spots.skipCorners = ['C']; s6 = Lt.spots(lr2); assert.ok(!s6.pts.some(p => p.corner === 'C'), 'excluded corner'); lr2.lights.spots.skipCorners = [];
{ const Lr = { corners: [{x:0,y:0},{x:400,y:0},{x:400,y:250},{x:200,y:250},{x:200,y:450},{x:0,y:450}], labels: ['A','B','C','D','E','F'], height: 300, lights: Lt.defaults(), ceiling: { design: 'frameRound', width: 60, drop: 20 }, openings: [] };
  Lr.lights.spots.on = true; Lr.lights.spots.count = 8; let q = Lt.spots(Lr); eq(q.pts.length, 8, 'L room count'); eq(Lt.check(Lr).length, 0, 'L room no warnings');
  const ds = C0.design(Lr); assert.ok(ds.slabs.every(sl => sl.holes.every(h => h.every(p => G.pointInPoly(p, Lr.corners)))), 'L room design inside'); }
console.log('spot count tests passed');
// ceiling designs & tablos
const C = require('../www/ceiling.js');
const cr = { corners: G.rectCorners(500, 400), height: 300, labels: ['A','B','C','D'], openings: [], lights: Lt.defaults(), ceiling: { design: 'frame', width: 60, drop: 20 } };
let ds = C.design(cr); eq(ds.slabs.length, 1, 'frame slab'); eq(C.heightAt(cr, { x: 30, y: 30 }), 280, 'under frame'); eq(C.heightAt(cr, { x: 250, y: 200 }), 300, 'recess');
eq(C.extraArea(cr), (380 + 280) * 2 * 20, 'frame extra');
cr.lights.strip.on = true; eq(Lt.strip(cr).length, (380 + 280) * 2, 'hidden cove along the frame edge');
cr.lights.profile.on = true; eq(Lt.profile(cr).length, (396 + 296) * 2, 'engraved profile 8cm into the gypsum frame'); cr.lights.profile.where = 'wall'; eq(Lt.profile(cr).length, (440 + 340) * 2, 'engraved profile 30cm from walls'); cr.lights.profile.on = false;
{ const k = C.tabloLocal({ shape: 'custom', w: 200, d: 100, pts: [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]] }); eq(Math.round(G.area(k.outer)), 20000, 'custom tablo from photo'); }
for (const d of C.DESIGNS) { cr.ceiling.design = d; const x = C.design(cr); assert.ok(x.slabs.every(s => s.outer.length >= 3), d); }
cr.ceiling.design = 'none'; cr.ceilItems = [{ id: 't1', shape: 'rect', w: 200, d: 100, x: 250, y: 200, rot: 0, drop: 30, thick: 10, led: { on: true }, spots: { n: 4 } }];
eq(C.tabloSpots(cr).length, 4, 'tablo spots'); eq(C.heightAt(cr, { x: 250, y: 200 }), 260, 'under tablo');
for (const sh of C.TABLOS) { cr.ceilItems[0].shape = sh; const o = C.tabloOutline(cr.ceilItems[0]); assert.ok(o.outer.length >= 3 && G.area(o.outer) > 100, sh); }
console.log('ceiling tests passed');
// handwriting mapping
const SK = require('../www/sketch.js');
eq(SK.cleanNum('412'), 412, 'num'); eq(SK.cleanNum('4.12'), 412, 'm'); eq(SK.cleanNum('4,5m'), 450, 'm unit'); eq(SK.cleanNum('3O0'), 300, 'O→0'); assert.strictEqual(SK.cleanNum('AB'), null);
const poly = [[{ x: 100, y: 500 }, { x: 500, y: 500 }, { x: 500, y: 100 }, { x: 100, y: 100 }]];
const res = SK.assignText(poly, [{ text: '412', box: { left: 280, top: 510, right: 320, bottom: 530 } }, { text: '3.6', box: { left: 510, top: 290, right: 540, bottom: 310 } }, { text: 'A', box: { left: 80, top: 505, right: 92, bottom: 520 } }, { text: 'c', box: { left: 505, top: 85, right: 515, bottom: 98 } }], 700);
eq(res.lens[0][0], 412, 'wall AB'); eq(res.lens[0][1], 360, 'wall BC'); assert.strictEqual(res.labels[0][0], 'A'); assert.strictEqual(res.labels[0][2], 'C');
console.log('handwriting tests passed');
// every browser script must at least parse (catches unbalanced braces before a release)
const { execSync } = require('child_process'), fsx = require('fs'), px = require('path'), os = require('os');
for (const f of fsx.readdirSync(px.join(__dirname, '..', 'www')).filter(f => f.endsWith('.js'))) {
  const src = px.join(__dirname, '..', 'www', f), tmp = px.join(os.tmpdir(), 'chk-' + f.replace(/\.js$/, f === 'view3d.js' ? '.mjs' : '.js'));
  fsx.copyFileSync(src, tmp); execSync('node --check "' + tmp + '"');
}
console.log('syntax check passed');
// carpentry
const CP = require('../www/carpentry.js');
for (const k of CP.KINDS) { const d = CP.defaults(k); const ps = CP.parts(d); assert.ok(ps.length > 2, k); assert.ok(CP.cutList(d).every(r => r.L > 0 && r.W > 0 && r.qty > 0), k + ' cut'); CP.hardware(d); CP.sheets(d); }
const wd = CP.defaults('wardrobe'); const cl = CP.cutList(wd);
assert.strictEqual(cl.find(r => r.name === 'side').qty, 2); eq(cl.find(r => r.name === 'side').L, 232, 'side length = H - plinth');
assert.strictEqual(CP.parts(wd).filter(p => p.door === 'hinged').length, 4, '4 doors');
const hw = CP.hardware(wd); assert.ok(hw.find(h => h[0] === 'hinges')[2] >= 16, 'hinges');
wd.doorType = 'sliding'; assert.strictEqual(CP.parts(wd).filter(p => p.door === 'sliding').length, 2, 'sliding');
console.log('carpentry tests passed');
// ---- site tools ----
{
  const Pro = require('../www/pro.js'), Lt2 = require('../www/lights.js');
  const r = { corners: G.rectCorners(480, 360), labels: ['A', 'B', 'C', 'D'], height: 300, lights: Lt2.defaults(), ceiling: { design: 'none' }, openings: [], sockets: [] };
  const b = Pro.boards(r, { L: 240, W: 120, stagger: false, waste: 0 });
  eq(b.full, 6, 'boards: 480x360 = 6 full boards'); eq(b.pieces.length, 6, 'no cuts'); eq(b.total, 6, 'sheets');
  const b2 = Pro.boards(r, { L: 240, W: 120, stagger: true, waste: 0 }); assert.ok(b2.total >= 6 && b2.total <= 8, 'staggered sheets');
  const m = Pro.metal(r, { boards: 6 }); assert.ok(m.lines.find(l => l.key === 'mtCchWall').len === 1680, 'wall angle = perimeter');
  r.lights.spots.on = true; r.lights.spots.count = 6; const e = Pro.electric(r); eq(e.circuits[0].items, 6, 'one spot circuit'); eq(e.watts, 42, '6 x 7W');
  console.log('site tools tests passed');
}

// ---- 3.2: detailed gypsum, labour, wiring, magnetic ----
{
  const L = require('../www/lights.js');
  const rm = JSON.parse(JSON.stringify(room)); rm.lights = L.defaults(); rm.type = 'bath';
  rm.lights.magnetic = Object.assign({}, rm.lights.magnetic, { on: true, layout: 'perimeter' });
  rm.sockets = [{ kind: 'socket', wall: 0, right: 50, z: 30 }, { kind: 'socket2', wall: 2, right: 100, z: 30 }, { kind: 'heaterPoint', wall: 1, right: 200, z: 180 }];
  const p2 = { rooms: [rm], calc: Q.defaults() };
  p2.calc.gypsum.detailed = true; p2.calc.gypsum.boardTypes.moisture.price = 7; p2.calc.gypsum.cch.price = 2;
  p2.calc.labor.on = true; p2.calc.labor.gypsumM2 = 3; p2.calc.labor.paintM2 = 1.5; p2.calc.labor.spotPc = 1;
  p2.calc.electric.on = true; p2.calc.electric.wiring.on = true; p2.calc.electric.wiring.prices.m2_5 = 0.4;
  p2.calc.lighting.on = true; p2.calc.lighting.magTrackPrice = 10;
  const r2 = Q.compute(p2), k = x => r2.lines.find(l => l.key === x);
  assert.ok(k('gypsumBoards_moisture') && k('gypsumBoards_moisture').qty > 0, 'bath → moisture boards');
  assert.ok(k('omegaBars').qty > 0 && k('cchBars').qty > 0, 'omega + C-channel');
  assert.ok(k('cchBars').qty >= Math.ceil(1400 / 300), 'C-channel covers the perimeter');
  assert.ok(k('labGypsum') && k('labGypsum').kind === 'lab', 'labour line');
  assert.ok(k('wireMm') && k('breakers'), 'wiring lines');
  assert.ok(k('magTrackM') && k('magTrackM').qty > 0, 'magnetic track');
  eq(r2.matTotal + r2.labTotal, r2.total, 'mat + lab = total');
  console.log('3.2 quantities passed', r2.lines.length, 'lines, total', r2.total.toFixed(2));
}

// ---- fewest joints ----
{
  const Pro = require('../www/pro.js');
  const rm = { corners: G.rectCorners(530, 370), height: 300, ceiling: { design: 'none' }, ceilItems: [], openings: [] };
  const a = Pro.boards(rm, { L: 240, W: 120, stagger: true }), b = Pro.boards(rm, { L: 240, W: 120, stagger: true, fewJoints: true });
  assert.ok(b.total >= a.total, 'whole boards never use fewer sheets');
  assert.ok(b.sheets.length === b.pieces.filter(p => !p.full).length, 'one fresh board per cut piece');
  const best = Pro.optimizeBoards(rm, { L: 240, W: 120, fewJoints: true })[0];
  assert.ok(best.seam <= a.seamLen + 0.5, 'suggestion has the shortest joints');
  console.log('fewest joints passed', a.total, '→', b.total, 'boards, joints', (a.seamLen / 100).toFixed(1), '→', (best.seam / 100).toFixed(1), 'm');
}

// ---- C-channel hangers + perimeter ----
{
  const Pro = require('../www/pro.js');
  const rm = { corners: G.rectCorners(500, 400), labels: ['A', 'B', 'C', 'D'], height: 300, ceiling: { design: 'none', hung: { on: true, gap: 30 } }, ceilItems: [], openings: [] };
  const m = Pro.metal(rm, { cchBar: 300, hangGap: 120 });
  eq(m.cch.hangL, 40, 'hanger = drop + 10'); eq(m.cch.perBar, 7, '7 hangers from one 300 bar'); eq(m.cch.hBars, Math.ceil(m.cch.hangers / 7), 'hanger bars');
  eq(m.cch.wallBars, 6, 'perimeter 1800 → 6 bars');
  const near = Pro.metal(rm, { hangNearWall: true }), far = Pro.metal(rm, { hangNearWall: false });
  assert.ok(far.cch.hangers < near.cch.hangers, 'no hanger near the wall → fewer hangers');
  console.log('C-channel passed', near.cch.hangers, '→', far.cch.hangers, 'hangers');
}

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
const lr2 = { corners: G.rectCorners(400, 300), lights: Lt.defaults() }; lr2.lights.spots.on = true; lr2.lights.spots.count = 6;
let s6 = Lt.spots(lr2); eq(s6.pts.length, 6, 'count 6'); eq(s6.info.cols, 3, '3 cols'); eq(s6.info.gapU, 400 / 3, 'even'); assert.strictEqual(s6.pts[5].code, 'S6');
lr2.lights.spots.corners = true; s6 = Lt.spots(lr2); eq(s6.pts[0].x, 40, 'corner margin'); eq(s6.info.gapU, 160, 'corner gap');
console.log('spot count tests passed');

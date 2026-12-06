// MHM Plan — realistic 3D view (Three.js). Built in cm, shown in metres (root scale 0.01).
// Plan (x, y) → world (x, −y) on the floor; height is world y.
import * as THREE from 'three';
import { OrbitControls } from './lib/OrbitControls.js';
import { RoomEnvironment } from './lib/RoomEnvironment.js';

const G = window.Geom;
const KEL = { warm: '#ffc982', neutral: '#fff0d8', cool: '#e4eeff' };
const lightHex = c => KEL[c] || (typeof c === 'string' && c[0] === '#' ? c : KEL.warm);

// ---------- helpers ----------
function textSprite(text, color, bg, size) {
  const c = document.createElement('canvas'); const ctx = c.getContext('2d');
  const fs = 48; ctx.font = 'bold ' + fs + 'px system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + 28, h = fs + 20; c.width = w; c.height = h;
  ctx.font = 'bold ' + fs + 'px system-ui, sans-serif'; ctx.fillStyle = bg;
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(0, 0, w, h, 14); ctx.fill(); } else ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const s = size || 22; sp.scale.set(s * w / h, s, 1); sp.renderOrder = 10; return sp;
}
const texMemo = new Map();
function canvasTex(canvas, repU, repV, key) {
  if (key && texMemo.has(key)) return texMemo.get(key);
  const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repU, repV); t.anisotropy = 8; if (key) texMemo.set(key, t); return t;
}
const imgMemo = new Map();
function loadImg(src, cb) { let im = imgMemo.get(src); if (!im) { im = new Image(); im.src = src; imgMemo.set(src, im); } if (im.complete && im.naturalWidth) return im; im.addEventListener('load', cb, { once: true }); return null; }
// material for a tiled surface (floor, cladding). spec: {pattern, L, W, color, photo}
function tiledMat(spec, onReady, rough) {
  const L = spec.L || 60, W = spec.W || 60;
  const photo = spec.photo ? loadImg(spec.photo, onReady) : null;
  const can = window.Tex.tile(spec.pattern || 'plain', { L, W, color: spec.color, photo, photoKey: spec.photo ? spec.photo.length + spec.photo.slice(-30) : '', px: 384 });
  const key = 'f|' + (spec.pattern || '') + L + 'x' + W + (spec.color || '') + (photo ? spec.photo.length : '');
  const map = canvasTex(can, 1 / L, 1 / W, key);
  const pat = spec.pattern || '';
  const r = rough != null ? rough : /marble|carrara|calacatta|nero|emperador|onyx|greenMarble|checker/.test(pat) ? 0.18 : /oak|walnut|wood|herring/i.test(pat) ? 0.55 : 0.4;
  return new THREE.MeshStandardMaterial({ map, roughness: r, metalness: 0.0, envMapIntensity: 0.9 });
}
function std(color, rough, extra) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough == null ? 0.8 : rough }, extra || {})); }
function box(w, h, d, mat, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; if (parent) parent.add(m); return m; }

// wall basis: local u along the wall from corner i, v up, w = outward normal
function wallMatrix(w) {
  const L = w.length, ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(ux, 0, -uy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(uy, 0, ux));
  m.setPosition(w.a.x, 0, -w.a.y); return m;
}
function polyShape(pts) { return new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y))); }
function flatMesh(shape, mat, y, faceDown) {
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), mat); m.rotation.x = -Math.PI / 2;
  if (faceDown) mat.side = THREE.DoubleSide;
  m.position.y = y; m.receiveShadow = true; return m;
}
// shape → horizontal slab (thickness t) whose bottom is at y
function slab(shape, t, mat, y) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 32 });
  const m = new THREE.Mesh(g, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; m.castShadow = true; m.receiveShadow = true; return m;
}

// ---------- furniture models ----------
function furniture(f, o) {
  const g = new THREE.Group(), c = new THREE.Color(f.color || '#a78bfa');
  const w = f.w, d = f.d, h = f.h, body = std(c, 0.7);
  const dark = std(c.clone().multiplyScalar(0.6), 0.6), white = std('#f8fafc', 0.6), black = std('#0b0f17', 0.25, { metalness: 0.3 });
  const legs = (top, th, inset, mat) => { const lw = Math.min(5, w / 10); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(lw, top - th, lw, mat || dark, sx * (w / 2 - inset), (top - th) / 2, sz * (d / 2 - inset), g); };
  let photoMat = null;
  if (f.photo) { const t = new THREE.TextureLoader().load(f.photo); t.colorSpace = THREE.SRGBColorSpace; photoMat = std('#ffffff', 0.6, { map: t }); }
  const fo = f.opt || {};
  if (f.type === 'builtin' || (['wardrobe', 'bookshelf', 'tvUnit'].includes(f.type) && (fo.mat || fo.secKinds || fo.sections || fo.led || fo.shelfMat || ['accordion', 'curtain'].includes(fo.doorType) || o.inside))) { builtUnit(f, o, g, c); return finishFurn(g, f, null, w, h, d); }
  switch (f.type) {
    case 'bedDouble': case 'bedSingle': {
      box(w, 30, d, body, 0, 15, 0, g); box(w - 6, 22, d - 8, white, 0, 41, 3, g);
      box(w, 100, 8, dark, 0, 50, -d / 2 + 4, g);
      const two = f.type === 'bedDouble', pw = two ? w / 2 - 12 : w - 20;
      for (let i = 0; i < (two ? 2 : 1); i++) box(pw, 11, 38, std('#fffdf7', 0.9), two ? (i ? 1 : -1) * (w / 4 - 2) : 0, 58, -d / 2 + 34, g);
      box(w - 2, 4, d * 0.55, std(c.clone().lerp(new THREE.Color('#ffffff'), 0.35), 0.95), 0, 54, d * 0.2, g); break;
    }
    case 'wardrobe': {
      const op = Object.assign({ doors: Math.max(2, Math.round(w / 50)), doorType: 'hinged', drawers: 0 }, f.opt || {}), metal = std('#cbd5e1', 0.3, { metalness: 0.8 });
      box(w, h, d - 2, body, 0, h / 2, -1, g);
      const dr = Math.max(0, op.drawers | 0), drH = 20, base = dr * drH;
      for (let i = 0; i < dr; i++) { box(w - 2, drH - 1.2, 1.6, body, 0, i * drH + drH / 2, d / 2 - 0.8, g); box(Math.min(40, w * 0.3), 1.4, 2, metal, 0, i * drH + drH / 2 + 4, d / 2 + 0.6, g); }
      const H2 = h - base, n = Math.max(1, op.doors | 0);
      if (op.doorType === 'sliding') { // big panels on two rails
        for (let i = 0; i < n; i++) { const pw = w / n + (n > 1 ? 4 : 0), x = -w / 2 + (i + 0.5) * w / n, z = d / 2 - (i % 2 ? 3.5 : 0.8); box(pw - 1, H2 - 2, 1.6, i % 2 ? body : dark, x, base + H2 / 2, z, g); box(1.5, H2 * 0.5, 2, metal, x + (i % 2 ? -1 : 1) * (pw / 2 - 4), base + H2 / 2, z + 1.2, g); }
        box(w, 3, d * 0.15, metal, 0, h - 1.5, d / 2 - 2, g);
      } else if (op.doorType === 'none') {
        const sh = Math.max(2, Math.round(H2 / 40)); for (let i = 1; i < sh; i++) box(w - 4, 1.8, d - 6, std(c.clone().multiplyScalar(1.1), 0.7), 0, base + i * H2 / sh, 0, g);
        box(w - 6, 2.4, 2.4, metal, 0, h - 30, 0, g);
      } else {
        for (let i = 0; i < n; i++) { const dw = w / n, x = -w / 2 + (i + 0.5) * dw; box(dw - 0.8, H2 - 1, 1.6, body, x, base + H2 / 2, d / 2 - 0.8, g); box(1.5, Math.min(30, H2 * 0.25), 2, metal, x + (i % 2 ? -dw / 2 + 5 : dw / 2 - 5), base + H2 / 2, d / 2 + 0.9, g); }
      }
      break;
    }
    case 'dresser': case 'chestDrawers': {
      const op = Object.assign({ drawers: f.type === 'dresser' ? 4 : 5, mirror: f.type === 'dresser' }, f.opt || {}), metal = std('#cbd5e1', 0.3, { metalness: 0.8 });
      const n = Math.max(1, op.drawers | 0), cols = f.type === 'dresser' && n > 3 && w >= 90 ? 2 : 1, rows = Math.ceil(n / cols), pl = 8;
      box(w, h - pl, d - 2, body, 0, pl + (h - pl) / 2, -1, g); box(w - 4, pl, d - 6, dark, 0, pl / 2, -2, g);
      for (let i = 0; i < n; i++) { const cI = i % cols, rI = Math.floor(i / cols), dw = w / cols, dh = (h - pl) / rows, x = -w / 2 + (cI + 0.5) * dw, y = pl + (rI + 0.5) * dh;
        box(dw - 1, dh - 1, 1.6, body, x, y, d / 2 - 0.8, g); box(Math.min(30, dw * 0.4), 1.4, 2, metal, x, y + dh * 0.15, d / 2 + 0.6, g); }
      if (op.mirror) { box(Math.min(w * 0.8, 90), 80, 2, std('#1f2937', 0.5), 0, h + 45, -d / 2 + 3, g); box(Math.min(w * 0.8, 90) - 6, 74, 0.6, std('#dbeafe', 0.04, { metalness: 0.95 }), 0, h + 45, -d / 2 + 4.4, g); }
      break;
    }
    case 'sofa': case 'armchair': {
      box(w, 40, d, body, 0, 20, 0, g); box(w, h - 40, 18, body, 0, 40 + (h - 40) / 2, -d / 2 + 9, g);
      box(16, 58, d, dark, -w / 2 + 8, 29, 0, g); box(16, 58, d, dark, w / 2 - 8, 29, 0, g);
      const n = Math.max(1, Math.round((w - 32) / 60));
      for (let i = 0; i < n; i++) box((w - 32) / n - 3, 12, d - 24, std(c.clone().multiplyScalar(1.15), 0.95), -w / 2 + 16 + (i + 0.5) * (w - 32) / n, 46, 6, g);
      break;
    }
    case 'diningTable': case 'desk': case 'computerDesk': case 'coffeeTable': {
      box(w, 4, d, f.type === 'diningTable' ? std(c, 0.35) : body, 0, h - 2, 0, g); legs(h, 4, 4);
      if (f.type === 'computerDesk' || f.type === 'desk') box(w * 0.35, 18, d - 6, dark, w / 2 - w * 0.175 - 2, h - 13, 0, g);
      if (f.type === 'computerDesk') {
        box(60, 36, 3, black, 0, h + 30, -d / 2 + 14, g); box(6, 14, 6, black, 0, h + 7, -d / 2 + 14, g); box(20, 1, 14, black, 0, h + 0.5, -d / 2 + 14, g);
        box(44, 2, 14, std('#e5e7eb', 0.5), -8, h + 1, 6, g);
      }
      break;
    }
    case 'chair': case 'officeChair': {
      const sh = 46; box(w, 5, d, body, 0, sh, 0, g); box(w, h - sh, 4, body, 0, sh + (h - sh) / 2, -d / 2 + 2, g);
      if (f.type === 'officeChair') { box(6, sh - 8, 6, black, 0, (sh - 8) / 2 + 4, 0, g); box(w, 3, d, black, 0, 3, 0, g); } else legs(sh, 2, 3); break;
    }
    case 'tv': {
      const dd = Math.max(3, d); box(w, h, dd, black, 0, h / 2, 0, g);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 3, h - 3), std('#111827', 0.15, { metalness: 0.4, emissive: '#1e3a8a', emissiveIntensity: 0.25 }));
      scr.position.set(0, h / 2, dd / 2 + 0.1); g.add(scr); break;
    }
    case 'tvWall': {
      const gyp = std(f.color || '#f5f5f4', 0.9);
      box(w, h, d, gyp, 0, h / 2, 0, g);
      box(w * 0.55, h * 0.36, 4, black, 0, h * 0.5, d / 2 + 2, g);
      const led = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false })); led.position.set(0, h * 0.7, d / 2 + 1); g.add(led);
      box(w, 6, d + 10, gyp, 0, h * 0.18, 5, g); break;
    }
    case 'laptop': {
      const al = std('#9ca3af', 0.3, { metalness: 0.7 });
      box(w, 1.5, d, al, 0, 0.75, 0, g); const s = box(w, d * 0.95, 0.8, al, 0, d * 0.45, -d / 2, g); s.rotation.x = -0.25;
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(w - 2, d * 0.85), std('#0b1220', 0.2, { emissive: '#1d4ed8', emissiveIntensity: 0.35 })); sc.position.set(0, d * 0.45, -d / 2 + 0.6); sc.rotation.x = -0.25; g.add(sc); break;
    }
    case 'monitor': { box(w, h - 12, 3, black, 0, 12 + (h - 12) / 2, 0, g); box(5, 12, 5, black, 0, 6, 0, g); break; }
    case 'tvUnit': case 'wallCabinet': {
      const op = Object.assign(f.type === 'tvUnit' ? { drawers: 2, doors: 2 } : { doors: 1, drawers: 0 }, f.opt || {}), metal = std('#cbd5e1', 0.3, { metalness: 0.8 });
      box(w, h, d - 2, body, 0, h / 2, -1, g);
      const nd = Math.max(0, op.drawers | 0), no = Math.max(0, op.doors | 0), cells = nd + no || 1, cw = w / cells;
      for (let i = 0; i < cells; i++) { const x = -w / 2 + (i + 0.5) * cw, isDr = i < nd; box(cw - 1, h - 2, 1.6, isDr ? dark : body, x, h / 2, d / 2 - 0.8, g); if (isDr || no) box(isDr ? Math.min(24, cw * 0.4) : 1.4, isDr ? 1.4 : Math.min(18, h * 0.3), 2, metal, isDr ? x : x + (i % 2 ? -cw / 2 + 4 : cw / 2 - 4), isDr ? h * 0.7 : h / 2, d / 2 + 0.6, g); }
      break;
    }
    case 'bookshelf': {
      box(w, h, 2, body, 0, h / 2, -d / 2 + 1, g); for (const sx of [-1, 1]) box(2, h, d, body, sx * (w / 2 - 1), h / 2, 0, g);
      const bo = Object.assign({ shelves: 0, doors: 0 }, f.opt || {});
      if (bo.doors > 0) { const nd = bo.doors | 0, dh = Math.min(h * 0.4, 90); for (let i = 0; i < nd; i++) box(w / nd - 1, dh, 1.6, dark, -w / 2 + (i + 0.5) * w / nd, dh / 2 + 1, d / 2 - 0.8, g); }
      const n = bo.shelves > 0 ? Math.max(1, bo.shelves | 0) : Math.max(2, Math.round(h / 38)); for (let i = 0; i <= n; i++) box(w, 2, d, body, 0, i * (h - 2) / n + 1, 0, g);
      for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) box(3, 22 + (k % 3) * 3, d - 8, std(['#b91c1c', '#1d4ed8', '#15803d', '#a16207', '#6d28d9'][(i + k) % 5], 0.8), -w / 2 + 8 + k * (w - 16) / 6, i * (h - 2) / n + 14, 0, g);
      break;
    }
    case 'plant': { box(Math.min(w, 34), 32, Math.min(d, 34), std('#9a3412', 0.8), 0, 16, 0, g); const s = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) / 2, 16, 12), std('#15803d', 0.9)); s.position.y = 32 + (h - 32) / 2; s.scale.y = (h - 32) / Math.min(w, d); s.castShadow = true; g.add(s); break; }
    case 'rug': { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), photoMat || std(c, 1)); m.position.y = 0.5; m.receiveShadow = true; g.add(m); photoMat = null; break; }
    case 'fridge': { box(w, h, d, std(c, 0.3, { metalness: 0.5 }), 0, h / 2, 0, g); box(w - 1, 0.5, 0.5, dark, 0, h * 0.62, d / 2 + 0.3, g); box(2, 40, 3, std('#cbd5e1', 0.3, { metalness: 0.8 }), w / 2 - 6, h * 0.8, d / 2 + 1.5, g); break; }
    case 'kitchenBase': { const op = Object.assign({ doors: 1, drawers: 0 }, f.opt || {}), metal = std('#cbd5e1', 0.3, { metalness: 0.8 }); box(w, h - 4, d - 2, body, 0, (h - 4) / 2, 0, g); box(w, 4, d, std('#e5e7eb', 0.25), 0, h - 2, 1, g);
      const nd = Math.max(0, op.drawers | 0), dh = 18; for (let i = 0; i < nd; i++) { box(w - 1, dh - 1, 1.6, body, 0, h - 4 - (i + 0.5) * dh, d / 2, g); box(w * 0.4, 1.4, 2, metal, 0, h - 4 - (i + 0.5) * dh, d / 2 + 1.2, g); }
      const no = Math.max(0, op.doors | 0), top = h - 4 - nd * dh; for (let i = 0; i < no; i++) { const dw = w / no; box(dw - 1, top - 10, 1.6, body, -w / 2 + (i + 0.5) * dw, 10 + (top - 10) / 2, d / 2, g); box(1.4, 14, 2, metal, -w / 2 + (i + 0.5) * dw + (i % 2 ? -dw / 2 + 4 : dw / 2 - 4), top - 14, d / 2 + 1.2, g); } break; }
    case 'bathtub': { box(w, h, d, white, 0, h / 2, 0, g); const wtr = box(w - 12, 2, d - 12, std('#7dd3fc', 0.05, { transparent: true, opacity: 0.6 }), 0, h - 6, 0, g); wtr.castShadow = false; break; }
    case 'toilet': { box(w, 40, d * 0.6, white, 0, 20, d * 0.1, g); box(w, h - 40, 18, white, 0, 40 + (h - 40) / 2, -d / 2 + 9, g); break; }
    case 'washbasin': { box(w, 15, d, white, 0, h - 7.5, 0, g); box(w * 0.4, h - 15, d * 0.4, white, 0, (h - 15) / 2, -d * 0.2, g); box(3, 18, 3, std('#cbd5e1', 0.2, { metalness: 0.9 }), 0, h + 9, -d / 2 + 6, g); break; }
    case 'shower': { box(w, 4, d, white, 0, 2, 0, g); const gl = std('#bae6fd', 0.05, { transparent: true, opacity: 0.25 }); box(w, h, 1, gl, 0, h / 2, d / 2, g); box(1, h, d, gl, w / 2, h / 2, 0, g); break; }
    case 'nightstand': {
      const op = Object.assign({ drawers: 2, lamp: false }, f.opt || {}), n = Math.max(0, op.drawers | 0), metal = std('#cbd5e1', 0.3, { metalness: 0.8 });
      box(w, h, d - 2, body, 0, h / 2, -1, g);
      for (let i = 0; i < n; i++) { const dh = (h - 4) / n, y = 2 + (i + 0.5) * dh; box(w - 2, dh - 1, 1.6, body, 0, y, d / 2 - 0.8, g); box(Math.min(20, w * 0.4), 1.2, 2, metal, 0, y, d / 2 + 0.6, g); }
      if (op.lamp) { box(4, 22, 4, metal, 0, h + 11, 0, g); const lamp = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, 18, 20), std('#fef3c7', 0.9, { emissive: '#fde68a', emissiveIntensity: 0.6 })); lamp.position.y = h + 30; g.add(lamp); }
      break;
    }
    case 'curtain': { const geo = new THREE.PlaneGeometry(w, h, 40, 1); const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) / 7) * 4); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, std(c, 0.95, { side: THREE.DoubleSide })); m.position.y = h / 2; g.add(m); break; }
    case 'stairs': buildStairs(f, g, o); break;
    case 'cabinet': if (f.design && window.Carp) { const cg = window.Carp.build3D(THREE, f.design, carpOpts(o)); g.add(cg); } break;
    case 'treeRound': case 'palm': case 'cypress': case 'bush': case 'flowerBed': case 'rosePot': case 'vaseTall': case 'planter': case 'gardenLight': case 'bench': buildPlant(f, g); break;
    default: box(w, h, d, photoMat || body, 0, h / 2, 0, g); photoMat = null;
  }
  return finishFurn(g, f, photoMat, w, h, d);
}
function finishFurn(g, f, photoMat, w, h, d) {
  if (photoMat) { const fr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.96, Math.max(5, h) * 0.9), photoMat); fr.position.set(0, h / 2, d / 2 + 0.6); g.add(fr); }
  g.position.set(f.x, f.z || 0, -f.y); g.rotation.y = (f.rot || 0) * Math.PI / 180;
  g.traverse(m => { m.userData.furn = f.id; });
  return g;
}
// built-in unit (wardrobe, shelves, TV unit, niche) in wood or gypsum board, with sections, shelves, rod, drawers, LED and doors
const LEDC = { warm: '#ffc887', neutral: '#fff1d6', cool: '#dbeafe' };
function builtUnit(f, o, g, c) {
  const w = f.w, d = f.d, h = f.h;
  const op = Object.assign({ mat: 'wood', T: 10, sections: 0, secKinds: '', shelves: 4, shelfMat: 'wood', drawers: 0, doorType: f.type === 'builtin' ? 'none' : f.type === 'bookshelf' ? 'none' : 'hinged', doors: 0, led: false, ledShelves: false, ledColor: 'warm', plinth: 8 }, f.opt || {});
  const gyp = op.mat === 'gypsum', T = gyp ? Math.max(4, +op.T || 10) : 1.8, Tt = gyp ? Math.min(T, 8) : 1.8, pl = gyp ? 0 : (op.plinth || 0);
  const bodyM = gyp ? std('#f4f1ec', 0.95) : std(c, 0.7), inM = gyp ? std('#efe9e1', 0.95) : std(c.clone().multiplyScalar(1.08), 0.75), metal = std('#cbd5e1', 0.3, { metalness: 0.85 });
  const n = Math.max(1, op.sections || Math.max(1, Math.round(w / (f.type === 'wardrobe' ? 80 : 90))));
  const a = String(op.secKinds || '').split(',').filter(Boolean);
  const kinds = Array.from({ length: n }, (_, i) => a[i] || (f.type === 'wardrobe' ? (i === 0 ? 'hang' : i === n - 1 && n > 2 ? 'drawers' : i % 2 ? 'shelves' : 'hang') : f.type === 'tvUnit' ? (i === Math.floor(n / 2) ? 'tv' : 'shelves') : 'shelves'));
  const sw = Math.max(5, (w - 2 * T - (n - 1) * T) / n), y0 = Math.max(pl, gyp ? 0 : 1.8), y1 = h - Tt;
  // carcass: sides and dividers, top, plinth, back
  for (let i = 0; i <= n; i++) box(T, h, d, bodyM, -w / 2 + T / 2 + i * (sw + T), h / 2, 0, g);
  box(w, Tt, d, bodyM, 0, h - Tt / 2, 0, g);
  if (pl) box(w - 2 * T, pl, d - 5, std(c.clone().multiplyScalar(0.6), 0.6), 0, pl / 2, -2.5, g); else if (!gyp) box(w, 1.8, d, bodyM, 0, 0.9, 0, g);
  box(w - 2 * T, h - Tt - y0, 0.8, inM, 0, y0 + (h - Tt - y0) / 2, -d / 2 + 0.4, g);
  const shT = op.shelfMat === 'gypsum' ? 6 : op.shelfMat === 'glass' ? 0.8 : 1.8;
  const shM = op.shelfMat === 'gypsum' ? bodyM : op.shelfMat === 'glass' ? std('#cfe8ef', 0.05, { transparent: true, opacity: 0.35, metalness: 0.1 }) : std(gyp ? '#c8a97e' : c.clone().multiplyScalar(1.05), 0.7);
  const ledM = std('#ffffff', 0.4, { emissive: new THREE.Color(LEDC[op.ledColor] || LEDC.warm), emissiveIntensity: 2.2 });
  const shelf = (cx, y) => { box(sw, shT, d - 3, shM, cx, y, -1, g); if (op.ledShelves) box(sw - 2, 0.6, 1.2, ledM, cx, y - shT / 2 - 0.4, d / 2 - 5, g); };
  const cloth = ['#1e3a8a', '#9f1239', '#374151', '#a16207', '#e5e7eb', '#065f46'];
  kinds.forEach((k, i) => {
    const cx = -w / 2 + T + sw / 2 + i * (sw + T), H = y1 - y0;
    if (k === 'shelves') { const m = Math.max(1, op.shelves | 0); for (let j = 1; j <= m; j++) shelf(cx, y0 + j * H / (m + 1)); }
    else if (k === 'hang') {
      shelf(cx, y1 - 32);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, sw - 2, 12), metal); rod.rotation.z = Math.PI / 2; rod.position.set(cx, y1 - 40, 0); g.add(rod);
      const nc = Math.max(2, Math.floor(sw / 9)); for (let j = 0; j < nc; j++) box(1.8, Math.min(100, H * 0.5), d * 0.55, std(cloth[(i + j) % cloth.length], 0.95), cx - sw / 2 + 5 + j * (sw - 10) / Math.max(1, nc - 1), y1 - 42 - Math.min(100, H * 0.5) / 2, 0, g);
    } else if (k === 'drawers') {
      const nd = Math.max(2, op.drawers || 3), dh = Math.min(22, H * 0.5 / nd);
      for (let j = 0; j < nd; j++) { box(sw - 1, dh - 1.2, 1.8, std(c, 0.65), cx, y0 + j * dh + dh / 2, d / 2 - 1, g); box(Math.min(20, sw * 0.35), 1.2, 1.8, metal, cx, y0 + j * dh + dh / 2 + dh * 0.2, d / 2 + 0.4, g); }
      shelf(cx, y0 + nd * dh + 1); const rest = y1 - (y0 + nd * dh); for (let j = 1; j <= 2; j++) shelf(cx, y0 + nd * dh + j * rest / 3);
    } else if (k === 'hang2' || k === 'hangShelves' || k === 'drawersHang' || k === 'drawersShelves') {
      // stacked zones inside one section
      const rail = (yTop, len) => { shelf(cx, yTop); const rod = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, sw - 2, 12), metal); rod.rotation.z = Math.PI / 2; rod.position.set(cx, yTop - 8, 0); g.add(rod);
        const nc = Math.max(2, Math.floor(sw / 9)); for (let j = 0; j < nc; j++) box(1.8, len, d * 0.55, std(cloth[(i + j) % cloth.length], 0.95), cx - sw / 2 + 5 + j * (sw - 10) / Math.max(1, nc - 1), yTop - 10 - len / 2, 0, g); };
      const drw = (n2) => { const dh = Math.min(22, H * 0.4 / n2); for (let j = 0; j < n2; j++) { box(sw - 1, dh - 1.2, 1.8, std(c, 0.65), cx, y0 + j * dh + dh / 2, d / 2 - 1, g); box(Math.min(20, sw * 0.35), 1.2, 1.8, metal, cx, y0 + j * dh + dh / 2 + dh * 0.2, d / 2 + 0.4, g); } shelf(cx, y0 + n2 * dh + 1); return y0 + n2 * dh; };
      if (k === 'hang2') { rail(y1 - 30, Math.min(85, H * 0.4)); rail(y0 + H * 0.5, Math.min(85, H * 0.4)); }
      else if (k === 'hangShelves') { rail(y1 - 30, Math.min(95, H * 0.42)); const top = y0 + H * 0.45, m = Math.max(1, Math.min(4, op.shelves | 0)); for (let j = 1; j <= m; j++) shelf(cx, y0 + j * (top - y0) / (m + 1)); shelf(cx, top); }
      else if (k === 'drawersHang') { const yt = drw(Math.max(2, op.drawers || 3)); rail(y1 - 30, Math.min(100, (y1 - 40 - yt) * 0.9)); }
      else { const yt = drw(Math.max(2, op.drawers || 3)), m = Math.max(1, op.shelves | 0); for (let j = 1; j <= m; j++) shelf(cx, yt + j * (y1 - yt) / (m + 1)); }
    } else if (k === 'tv') { box(sw, H, 0.6, std(c.clone().multiplyScalar(0.5), 0.6), cx, y0 + H / 2, -d / 2 + 1, g); shelf(cx, y0 + Math.min(45, H * 0.25)); }
    if (op.led) { box(sw - 2, 1, 1.6, ledM, cx, y1 - 1.2, d / 2 - 4, g);
      // soft light wash running down the back of the section
      const wash = new THREE.Mesh(new THREE.PlaneGeometry(sw - 1, Math.min(H, 120)), glowMat(LEDC[op.ledColor] || LEDC.warm, 0.55, true)); wash.position.set(cx, y1 - Math.min(H, 120) / 2, -d / 2 + 1); g.add(wash);
      const wash2 = new THREE.Mesh(new THREE.PlaneGeometry(sw - 1, Math.min(H, 60)), glowMat(LEDC[op.ledColor] || LEDC.warm, 0.35, true)); wash2.rotation.y = 0; wash2.position.set(cx, y1 - Math.min(H, 60) / 2, d / 2 - 6); g.add(wash2); }
  });
  if (gyp) { // finishing details: shadow gap at the floor, rounded corner beads, slightly darker inside
    const sh = std('#1f2937', 0.9);
    box(w, 1.2, 0.6, sh, 0, 0.6, d / 2 + 0.31, g);
    const beadM = std('#ffffff', 0.85);
    for (let i = 0; i <= n; i++) { const x0 = -w / 2 + i * (sw + T); for (const xx of [x0 + 0.3, x0 + T - 0.3]) { const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, h - (gyp ? Tt : 0), 6), beadM); cyl.position.set(xx, (h - Tt) / 2, d / 2 - 0.1); g.add(cyl); } }
    if (!o.inside) { const inner = std('#e9e3da', 0.95); kinds.forEach((k, i) => { const cx = -w / 2 + T + sw / 2 + i * (sw + T); box(sw, 0.4, d - 2, inner, cx, y0 + 0.2, 0, g); }); }
  }
  if (op.led && o.lightsOn !== false) { const L = new THREE.PointLight(LEDC[op.ledColor] || LEDC.warm, 0.6, Math.max(w, h) * 1.2, 2); L.position.set(0, h * 0.8, d / 2 - 6); g.add(L); }
  // doors — see-through when “inside view” is on
  const seeIn = !!o.inside, doorM = seeIn ? std(c, 0.6, { transparent: true, opacity: 0.12, depthWrite: false }) : std(gyp ? new THREE.Color(f.color || '#d6c7b2') : c, 0.6);
  const H2 = h - y0 - (gyp ? Tt : 0), yc = y0 + H2 / 2, dt = op.doorType;
  if (dt === 'hinged') { const nd = op.doors || (f.type === 'wardrobe' ? n * 2 : n); for (let i = 0; i < nd; i++) { const dw = w / nd, x = -w / 2 + (i + 0.5) * dw; box(dw - 0.6, H2 - 0.6, 1.8, doorM, x, yc, d / 2 + 0.9, g); if (!seeIn) box(1.5, Math.min(30, H2 * 0.25), 2, metal, x + (i % 2 ? -dw / 2 + 5 : dw / 2 - 5), yc, d / 2 + 2.4, g); } }
  else if (dt === 'sliding') { const nd = op.doors || Math.max(2, Math.round(w / 100)); for (let i = 0; i < nd; i++) { const x = -w / 2 + (i + 0.5) * w / nd; box(w / nd + (nd > 1 ? 4 : 0) - 1, H2 - 1, 1.6, doorM, x, yc, d / 2 + (i % 2 ? 3.5 : 0.9), g); } box(w, 3, 5, metal, 0, h - 1.5, d / 2 + 2, g); }
  else if (dt === 'accordion') { // folding leaves, zig-zag
    const nl = op.doors || Math.max(4, Math.round(w / 14)) * 1, lw = w / nl;
    for (let i = 0; i < nl; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(lw * 1.02, H2 - 1, 1.2), doorM); m.position.set(-w / 2 + (i + 0.5) * lw, yc, d / 2 + 2); m.rotation.y = (i % 2 ? 1 : -1) * 0.28; m.castShadow = true; g.add(m); }
    box(w, 2.5, 4, metal, 0, h - 1.2, d / 2 + 2, g);
  } else if (dt === 'curtain') {
    const nf = Math.max(6, Math.round(w / 9)), fm = seeIn ? doorM : std(new THREE.Color(f.color || '#e9e2d6').lerp(new THREE.Color('#ffffff'), 0.25), 0.95);
    for (let i = 0; i < nf; i++) box(w / nf + 0.6, H2 - 2, 1.2, fm, -w / 2 + (i + 0.5) * w / nf, yc - 1, d / 2 + 3 + (i % 2 ? 2 : 0), g);
    box(w, 2, 2, metal, 0, h - 1, d / 2 + 3, g);
  }
}

// textures for carpentry designs
const vTexMemo = new Map();
function carpOpts(o) {
  return {
    veneers: (o && o.lib && o.lib.veneers) || (window.App && window.App.customVeneers && window.App.customVeneers()) || [],
    woodTex: v => { const k = 'w' + v.code + v.color; if (!vTexMemo.has(k)) { const t = new THREE.CanvasTexture(window.Tex.veneer(v)); t.colorSpace = THREE.SRGBColorSpace; vTexMemo.set(k, t); } return vTexMemo.get(k); },
    marbleTex: v => { const k = 'm' + v.code; if (!vTexMemo.has(k)) { const t = new THREE.CanvasTexture(window.Tex.veneer(v)); t.colorSpace = THREE.SRGBColorSpace; vTexMemo.set(k, t); } return vTexMemo.get(k); },
    photoTex: src => { if (!vTexMemo.has(src)) { const t = new THREE.TextureLoader().load(src); t.colorSpace = THREE.SRGBColorSpace; vTexMemo.set(src, t); } return vTexMemo.get(src); },
  };
}
// seeded random per item so plants look the same every time
function rng(seed) { let h = 2166136261; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function buildStairs(f, g, o) {
  const st = Object.assign(window.Stairs.defaults(), f.stair || {}), L = window.Stairs.layout(st);
  const floating = st.shape === 'floating', spiral = st.shape === 'spiral';
  const mat = st.material === 'wood' ? tiledMat({ pattern: 'oak', L: 120, W: 20 }, () => {}, 0.5) : st.material === 'concrete' ? tiledMat({ pattern: 'concrete', L: 100, W: 100 }, () => {}, 0.8) : st.material === 'color' ? std(f.color || '#a8a29e', 0.6) : tiledMat({ pattern: 'carrara', L: 80, W: 40 }, () => {}, 0.2);
  const ledCol = lightHex(st.led && st.led.color), led = st.led && st.led.on ? new THREE.MeshBasicMaterial({ color: ledCol, toneMapped: false }) : null;
  const posts = [];
  L.steps.forEach((s, i) => {
    const th = floating || spiral ? 5 : s.z, m = box(s.w, th, s.d, mat, s.x, s.z - th / 2, -s.y, g); m.rotation.y = s.rot * Math.PI / 180;
    if (led) { const l = new THREE.Mesh(new THREE.BoxGeometry(s.w * 0.92, 0.8, s.d * 0.8), led); l.position.set(s.x, s.z - (floating || spiral ? 5.6 : 0) - (floating || spiral ? 0 : 0.2), -s.y); if (!(floating || spiral)) { l.scale.set(1, 1, 0.05); l.position.y = s.z - 3; } l.rotation.y = m.rotation.y; g.add(l); }
    if (st.rail && !s.landing) { const a = s.rot * Math.PI / 180, ex = spiral ? Math.cos(a) * s.w / 2 : s.w / 2 - 4; posts.push({ x: s.x + (spiral ? ex : ex * Math.cos(a)), y: s.y + (spiral ? Math.sin(a) * s.w / 2 : ex * Math.sin(a)), z: s.z }); }
  });
  if (spiral) { const p = L.pole; const c = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, L.h + 100, 16), std('#475569', 0.3, { metalness: 0.8 })); c.position.set(p.x, (L.h + 100) / 2, -p.y); g.add(c); }
  if (posts.length > 1) {
    const metal = std('#334155', 0.3, { metalness: 0.8 });
    posts.forEach((p, i) => { if (i % 2 === 0 || i === posts.length - 1) { const r = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 90, 8), metal); r.position.set(p.x, p.z + 45, -p.y); g.add(r); } });
    for (let i = 1; i < posts.length; i++) { const a = posts[i - 1], b = posts[i]; const v = new THREE.Vector3(b.x - a.x, b.z - a.z, -(b.y - a.y)); const len = v.length(); if (len < 1) continue; const r = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, len, 8), metal); r.position.set((a.x + b.x) / 2, (a.z + b.z) / 2 + 90, -(a.y + b.y) / 2); r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); g.add(r); }
  }
  void o;
}
function buildPlant(f, g) {
  const R = rng(f.id), w = f.w, d = f.d, h = f.h;
  const leaf = k => std(new THREE.Color().setHSL(0.27 + R() * 0.08, 0.45 + R() * 0.25, 0.22 + R() * 0.14 + (k || 0)), 0.85);
  const bark = std('#6b4f3a', 0.95), pot = std('#b45309', 0.7);
  const blob = (r0, x, y, z, mat, sy) => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r0, 2), mat); m.position.set(x, y, z); m.scale.y = sy || 1; m.castShadow = true; m.receiveShadow = true; const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i++) { const k = 0.88 + R() * 0.24; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k); } m.geometry.computeVertexNormals(); g.add(m); return m; };
  const flower = (x, y, z, col, s) => { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, y, 5), std('#3f6212', 0.8)); st.position.set(x, y / 2, z); g.add(st); for (let k = 0; k < 5; k++) { const p = new THREE.Mesh(new THREE.SphereGeometry(s * 0.55, 8, 6), std(col, 0.6)); const a = k / 5 * Math.PI * 2; p.position.set(x + Math.cos(a) * s * 0.5, y, z + Math.sin(a) * s * 0.5); p.scale.y = 0.5; g.add(p); } const c = new THREE.Mesh(new THREE.SphereGeometry(s * 0.35, 8, 6), std('#facc15', 0.5)); c.position.set(x, y + 1, z); g.add(c); };
  const FL = ['#e11d48', '#f472b6', '#facc15', '#a855f7', '#ffffff', '#fb923c', '#dc2626'];
  switch (f.type) {
    case 'treeRound': {
      const th = h * 0.45; const tr = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.05, w * 0.08, th, 12), bark); tr.position.y = th / 2; tr.castShadow = true; g.add(tr);
      for (let i = 0; i < 8; i++) { const a = R() * Math.PI * 2, rr = R() * w * 0.25; blob(w * (0.2 + R() * 0.12), Math.cos(a) * rr, th + (h - th) * (0.25 + R() * 0.5), Math.sin(a) * rr, leaf(), 0.85); }
      break;
    }
    case 'palm': {
      let y = 0, x = 0; const segs = 10, sh = h * 0.85 / segs, lean = (R() - 0.5) * 3;
      for (let i = 0; i < segs; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.045, w * 0.055, sh, 10), std(i % 2 ? '#8a6a4a' : '#7a5c3e', 0.95)); m.position.set(x, y + sh / 2, 0); g.add(m); y += sh; x += lean; }
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, L = w * 0.55; const fr = new THREE.Mesh(new THREE.BoxGeometry(L, 1, w * 0.09), leaf(0.04)); fr.position.set(x + Math.cos(a) * L / 2, y - 10, Math.sin(a) * L / 2); fr.rotation.y = -a; fr.rotation.z = -0.45; fr.castShadow = true; g.add(fr); }
      break;
    }
    case 'cypress': { const tr = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, h * 0.15, 8), bark); tr.position.y = h * 0.075; g.add(tr); blob(w / 2, 0, h * 0.15 + (h * 0.85) / 2, 0, leaf(-0.04), (h * 0.85) / w); break; }
    case 'bush': for (let i = 0; i < 5; i++) blob(Math.min(w, d) * (0.28 + R() * 0.12), (R() - 0.5) * w * 0.5, h * 0.35 + R() * h * 0.2, (R() - 0.5) * d * 0.5, leaf()); break;
    case 'flowerBed': {
      box(w, 12, d, std('#57534e', 0.9), 0, 6, 0, g); box(w - 8, 2, d - 8, std('#3b2a1e', 1), 0, 12, 0, g);
      const n = Math.min(80, Math.round(w * d / 250));
      for (let i = 0; i < n; i++) { const x = (R() - 0.5) * (w - 14), z = (R() - 0.5) * (d - 14); if (R() < 0.35) blob(5 + R() * 4, x, 16, z, leaf()); else flower(x, 14 + R() * (h - 14), z, FL[Math.floor(R() * FL.length)], 3 + R() * 2); }
      break;
    }
    case 'rosePot': {
      const pg = new THREE.LatheGeometry([new THREE.Vector2(w * 0.28, 0), new THREE.Vector2(w * 0.36, h * 0.3), new THREE.Vector2(w * 0.4, h * 0.32)], 24); const pm = new THREE.Mesh(pg, pot); pm.castShadow = true; g.add(pm);
      blob(w * 0.38, 0, h * 0.55, 0, leaf(), 0.8); for (let i = 0; i < 9; i++) { const a = R() * Math.PI * 2, rr = R() * w * 0.3; const ro = new THREE.Mesh(new THREE.IcosahedronGeometry(4 + R() * 2, 1), std(FL[i % 2 ? 0 : 6], 0.55)); ro.position.set(Math.cos(a) * rr, h * 0.55 + w * 0.25 + R() * 8, Math.sin(a) * rr); g.add(ro); }
      break;
    }
    case 'vaseTall': {
      const prof = [[0.28, 0], [0.42, 0.18], [0.46, 0.35], [0.3, 0.62], [0.2, 0.8], [0.26, 0.95], [0.27, 1]].map(([r, y]) => new THREE.Vector2(r * w, y * h * 0.75));
      const v = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), std(f.color || '#e7e5e4', 0.15, { metalness: 0.1 })); v.castShadow = true; g.add(v);
      for (let i = 0; i < 7; i++) { const a = R() * Math.PI * 2, tilt = 0.15 + R() * 0.25, L = h * 0.35 + R() * h * 0.15; const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, L, 5), std('#a16207', 0.8)); stem.position.set(Math.sin(tilt) * Math.cos(a) * L / 2, h * 0.75 + L / 2 * Math.cos(tilt), Math.sin(tilt) * Math.sin(a) * L / 2); stem.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt); g.add(stem); const tip = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 6), std('#e7d7b8', 0.9)); tip.position.set(Math.sin(tilt) * Math.cos(a) * L, h * 0.75 + L * Math.cos(tilt), Math.sin(tilt) * Math.sin(a) * L); tip.scale.y = 2.2; g.add(tip); }
      break;
    }
    case 'planter': box(w, h * 0.45, d, std('#78716c', 0.9), 0, h * 0.225, 0, g); for (let i = 0; i < 4; i++) blob(Math.min(w, d) * 0.3, (R() - 0.5) * w * 0.5, h * 0.55 + R() * h * 0.15, (R() - 0.5) * d * 0.3, leaf()); break;
    case 'gardenLight': { const p = new THREE.Mesh(new THREE.CylinderGeometry(2, 3, h, 10), std('#1f2937', 0.4, { metalness: 0.6 })); p.position.y = h / 2; g.add(p); const b = new THREE.Mesh(new THREE.SphereGeometry(Math.max(8, w / 2), 16, 12), new THREE.MeshBasicMaterial({ color: '#ffe8b0', toneMapped: false })); b.position.y = h + 6; g.add(b); break; }
    case 'bench': { for (let i = 0; i < 4; i++) box(w, 3, d / 5, std('#92400e', 0.7), 0, 44, -d / 2 + (i + 0.5) * d / 4, g); for (let i = 0; i < 3; i++) box(w, d / 6, 3, std('#92400e', 0.7), 0, 60 + i * 12, -d / 2 + 2, g); for (const sx of [-1, 1]) box(5, 44, d, std('#1f2937', 0.4, { metalness: 0.6 }), sx * (w / 2 - 6), 22, 0, g); break; }
  }
}

// ---------- windows: styles, glass & frame colours ----------
const WIN_GLASS = { clear: ['#cfe8ff', 0.25], blue: ['#7cb7e6', 0.45], green: ['#9fd8b8', 0.45], bronze: ['#8a6a4a', 0.55], grey: ['#6b7280', 0.55], mirror: ['#c9d6e3', 0.85], frosted: ['#f1f5f9', 0.8] };
function openingPath(op, u0, u1, v0, v1) {
  const st = op.kind === 'window' ? (op.style || 'casement') : '';
  const p = new THREE.Path();
  if (st === 'round') { const r = Math.min(u1 - u0, v1 - v0) / 2; p.absarc((u0 + u1) / 2, (v0 + v1) / 2, r, 0, Math.PI * 2, true); return p; }
  if (st === 'arched') { const r = (u1 - u0) / 2, top = Math.max(v0 + 5, v1 - r); p.moveTo(u0, v0); p.lineTo(u1, v0); p.lineTo(u1, top); p.absarc((u0 + u1) / 2, top, r, 0, Math.PI, false); p.lineTo(u0, v0); return p; }
  p.moveTo(u0, v0); p.lineTo(u0, v1); p.lineTo(u1, v1); p.lineTo(u1, v0); p.lineTo(u0, v0); return p;
}
function buildWindow(op, local, t, onTex) {
  const st = op.style || 'casement', W = op.width, H = op.height, cu = op.right + W / 2, cv = op.bottom + H / 2, z = t / 2;
  const fc = op.frameColor || '#334155', frame = std(fc, 0.4, { metalness: /#(c0c0c0|d4af37|b8b8b8)/i.test(fc) ? 0.8 : 0.3 });
  const gk = op.glassColor && op.glassColor[0] === '#' ? [op.glassColor, 0.45] : (WIN_GLASS[op.glassColor || 'clear'] || WIN_GLASS.clear);
  const glass = op.photo ? std('#ffffff', 0.4, { side: THREE.DoubleSide, map: (() => { const tx = new THREE.TextureLoader().load(op.photo, onTex); tx.colorSpace = THREE.SRGBColorSpace; return tx; })() }) : new THREE.MeshStandardMaterial({ color: gk[0], emissive: gk[0], emissiveIntensity: op.glassColor === 'mirror' ? 0.2 : 0.35, side: THREE.DoubleSide, roughness: op.glassColor === 'frosted' ? 0.6 : 0.05, metalness: op.glassColor === 'mirror' ? 0.9 : 0.1, transparent: true, opacity: Math.max(0.5, gk[1]) });
  const fw = 5, bar = (sx, sy, px, py, d) => box(sx, sy, d || 6, frame, px, py, z, local);
  if (st === 'round') {
    const r = Math.min(W, H) / 2; const g = new THREE.Mesh(new THREE.CircleGeometry(r - 2, 40), glass); g.position.set(cu, cv, z); local.add(g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r - 2, 2.5, 8, 40), frame); ring.position.set(cu, cv, z); local.add(ring);
    bar(2, 2 * r - 4, cu, cv); bar(2 * r - 4, 2, cu, cv); return;
  }
  if (st === 'arched') {
    const r = W / 2, top = Math.max(op.bottom + 5, op.bottom + H - r);
    const sh = new THREE.Shape(); sh.moveTo(op.right, op.bottom); sh.lineTo(op.right + W, op.bottom); sh.lineTo(op.right + W, top); sh.absarc(cu, top, r, 0, Math.PI, false); sh.lineTo(op.right, op.bottom);
    const g = new THREE.Mesh(new THREE.ShapeGeometry(sh, 32), glass); g.position.z = z; local.add(g);
    bar(W, fw, cu, op.bottom + fw / 2); bar(fw, top - op.bottom, op.right + fw / 2, (op.bottom + top) / 2); bar(fw, top - op.bottom, op.right + W - fw / 2, (op.bottom + top) / 2);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r - fw / 2, fw / 2, 8, 32, Math.PI), frame); arc.position.set(cu, top, z); local.add(arc);
    bar(3, top - op.bottom, cu, (op.bottom + top) / 2); bar(W, 3, cu, top); return;
  }
  const pane = (x0, x1, y0, y1, dz) => { const g = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.6), glass); g.position.set((x0 + x1) / 2, (y0 + y1) / 2, z + (dz || 0)); local.add(g); };
  const outer = () => { bar(W, fw, cu, op.bottom + fw / 2); bar(W, fw, cu, op.bottom + H - fw / 2); bar(fw, H, op.right + fw / 2, cv); bar(fw, H, op.right + W - fw / 2, cv); };
  if (st === 'sliding') {
    outer(); const half = W / 2 + 3;
    for (const [x0, dz] of [[op.right + fw, -1.5], [op.right + W - fw - half, 1.5]]) { pane(x0 + 3, x0 + half - 3, op.bottom + fw + 3, op.bottom + H - fw - 3, dz); for (const [sx, sy, px, py] of [[half, 3, x0 + half / 2, op.bottom + fw + 1.5], [half, 3, x0 + half / 2, op.bottom + H - fw - 1.5], [3, H - 2 * fw, x0 + 1.5, cv], [3, H - 2 * fw, x0 + half - 1.5, cv]]) box(sx, sy, 2, frame, px, py, z + dz, local); }
    return;
  }
  if (st === 'louver') { outer(); const n = Math.max(4, Math.round(H / 12)); for (let i = 0; i < n; i++) { const sl = box(W - 2 * fw, 1.2, 9, frame, cu, op.bottom + fw + (i + 0.5) * (H - 2 * fw) / n, z, local); sl.rotation.x = 0.6; } return; }
  pane(op.right + fw, op.right + W - fw, op.bottom + fw, op.bottom + H - fw, 0);
  outer();
  if (st === 'casement') bar(3, H, cu, cv);
  if (st === 'single') box(2, 12, 3, std('#d4d4d8', 0.2, { metalness: 0.9 }), op.right + W - fw - 6, cv, z - 4, local);
  if (st === 'french') { bar(3, H, cu, cv); for (let i = 1; i < 3; i++) bar(W, 2, cu, op.bottom + H * i / 3, 4); }
  if (st === 'tilt') { bar(W, 3, cu, op.bottom + H * 0.72); }
}

// ---------- gypsum ceiling (designs + tablos from ceiling.js) ----------
function ceilingMeshes(r, mat) {
  const ds = window.Ceil.design(r), out = [];
  const hp = pts => new THREE.Path(pts.slice().reverse().map(p => new THREE.Vector2(p.x, p.y)));
  for (const sl of ds.slabs) {
    const sh = polyShape(sl.outer); for (const h of sl.holes) sh.holes.push(hp(h));
    const m = slab(sh, sl.depth, sl.tablo && sl.tablo.color ? std(sl.tablo.color, 0.9) : mat, sl.top - sl.depth);
    if (sl.tablo) m.userData = { tablo: sl.tablo.id }; out.push(m);
  }
  for (const [a, b] of ds.grooves) { const L = Math.hypot(b.x - a.x, b.y - a.y); const m = new THREE.Mesh(new THREE.BoxGeometry(L, 1, 2), std('#1f2937', 0.9)); m.position.set((a.x + b.x) / 2, r.height - 0.6, -(a.y + b.y) / 2); m.rotation.y = Math.atan2(b.y - a.y, b.x - a.x); out.push(m); }
  return { meshes: out, ds };
}
// light glow textures/materials: bright at the light line, fading away from it
const glowMemo = new Map();
function glowMat(col, op, vertical) {
  const key = col + '|' + op + '|' + !!vertical; if (glowMemo.has(key)) return glowMemo.get(key);
  const c = document.createElement('canvas'); c.width = 4; c.height = 128; const ctx = c.getContext('2d'), cc = new THREE.Color(col);
  const rgb = `${Math.round(cc.r * 255)},${Math.round(cc.g * 255)},${Math.round(cc.b * 255)}`;
  const g = ctx.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.25, `rgba(${rgb},0.55)`); g.addColorStop(0.6, `rgba(${rgb},0.15)`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 4, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
  glowMemo.set(key, m); return m;
}
// horizontal band along a plan polyline at height y; side: left/right of travel or centre.
// Built from the line and its mitred offset so neighbouring pieces never overlap (no streaks at curves).
function offsetLine(pts, closed, d) { // d > 0 = to the left of travel
  if (closed) return G.offsetPoly(pts, -d);
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(n - 1, i + 1)];
    const n1 = i > 0 ? norm(a, b) : norm(b, c), n2 = i < n - 1 ? norm(b, c) : norm(a, b);
    let mx = n1.x + n2.x, my = n1.y + n2.y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = 1 / Math.max(0.35, mx * n2.x + my * n2.y); out.push({ x: b.x + mx * d * k, y: b.y + my * d * k });
  }
  return out;
}
function norm(a, b) { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }; }
function ribbon(pts, closed, width, side, y, mat) {
  if (closed && G.signedArea(pts) < 0) pts = pts.slice().reverse();
  const k = side === 'left' ? 1 : side === 'right' ? -1 : 0;
  let A, B;
  if (side === 'center') { A = offsetLine(pts, closed, -width / 2); B = offsetLine(pts, closed, width / 2); }
  else { A = pts; B = offsetLine(pts, closed, width * k); }
  const pos = [], uv = [], idx = [], n = pts.length, segs = closed ? n : n - 1;
  for (let i = 0; i < n; i++) { pos.push(A[i].x, y, -A[i].y); uv.push(0.5, side === 'center' ? 0.02 : 0); }
  for (let i = 0; i < n; i++) { pos.push(B[i].x, y, -B[i].y); uv.push(0.5, side === 'center' ? 0.02 : 1); }
  for (let i = 0; i < segs; i++) { const j = (i + 1) % n; idx.push(i, j, n + j, i, n + j, n + i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.renderOrder = 5; return m;
}
// vertical band along a closed outline between heights y0..y1 (bright at the top), nudged sideways by off
function wallRibbon(pts, y0, y1, off, mat) {
  const pos = [], uv = [], idx = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 0.5) continue;
    const nx = -(b.y - a.y) / L * off, ny = (b.x - a.x) / L * off, base = pos.length / 3;
    for (const [p, y, v] of [[a, y1, 0], [b, y1, 0], [b, y0, 1], [a, y0, 1]]) { pos.push(p.x + nx, y, -(p.y + ny)); uv.push(0.5, v); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.renderOrder = 5; return m;
}
function glowTexture(col) {
  const c = document.createElement('canvas'); c.width = 8; c.height = 128; const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128); const cc = new THREE.Color(col);
  const rgb = `${Math.round(cc.r * 255)},${Math.round(cc.g * 255)},${Math.round(cc.b * 255)}`;
  g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(0.5, `rgba(${rgb},0.45)`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- room builder ----------
function buildRooms(rooms, o, onTex) {
  const grp = new THREE.Group();
  let colIdx = 0, dyn = 0; const DYN_MAX = o.mobile ? 10 : 18;
  const frameMat = std('#334155', 0.4, { metalness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: '#cfe8ff', roughness: 0.05, transparent: true, opacity: 0.28, metalness: 0.1 });
  for (const r of rooms) {
    const H = r.height, t = r.wallT || 15, W = G.walls(r), fShape = polyShape(r.corners);
    // floor
    const fl = r.floor || {}; const libT = r.floorTile && o.lib && (o.lib.tiles || []).find(x => x.id === r.floorTile);
    const spec = libT ? { pattern: libT.pattern || 'plain', L: libT.L, W: libT.W, color: libT.color, photo: libT.photo }
      : { pattern: fl.pattern || 'plain', L: fl.L || (o.calc && o.calc.tiles.tileL) || 60, W: fl.W || (o.calc && o.calc.tiles.tileW) || 60, color: fl.color || '#d8cfc4', photo: fl.photo };
    const floor = flatMesh(fShape, tiledMat(spec, onTex), 0); floor.userData.floor = r.id; grp.add(floor);
    // ceiling + gypsum design
    if (r.outdoor) { // garden / entrance: floor + optional low fence, no walls or ceiling
      if (r.fence) W.forEach(w => { const L = w.length; const m = wallMatrix(w); const lg = new THREE.Group(); lg.applyMatrix4(m); grp.add(lg); box(L, 100, 8, std('#e7e5e4', 0.8), L / 2, 50, 4, lg); box(L, 6, 14, std('#a8a29e', 0.7), L / 2, 103, 4, lg); });
      if (o.furniture !== false) for (const f of r.furniture || []) if (!f.hidden) grp.add(furniture(f, o));
      if (o.labels) { const c = G.centroid(r.corners); const sp = textSprite(r.name, '#0f172a', 'rgba(255,255,255,0.85)', 20); sp.position.set(c.x, 8, -c.y); grp.add(sp); }
      continue;
    }
    const ceilMat = std(r.ceilColor || '#ffffff', 0.95);
    const cm = window.Ceil ? ceilingMeshes(r, ceilMat) : { meshes: [], ds: { slabs: [], grooves: [] } };
    if (o.ceiling) { grp.add(flatMesh(fShape, ceilMat, H, true)); for (const m of cm.meshes) grp.add(m); }
    else for (const m of cm.meshes) if (m.userData.tablo) grp.add(m);
    // walls with openings
    const wallMat = std(r.wallColor || '#f5f0e6', 0.92);
    W.forEach((w, i) => {
      const L = w.length; if (L < 1) return;
      const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(L, 0); shape.lineTo(L, H); shape.lineTo(0, H); shape.lineTo(0, 0);
      const ops = (r.openings || []).filter(op => op.wall === i);
      for (const op of ops) {
        const u0 = Math.max(0.1, op.right), u1 = Math.min(L - 0.1, op.right + op.width), v0 = Math.max(0.1, op.bottom), v1 = Math.min(H - 0.1, op.bottom + op.height);
        if (u1 - u0 < 1 || v1 - v0 < 1) continue;
        shape.holes.push(openingPath(op, u0, u1, v0, v1));
      }
      const m = wallMatrix(w);
      const hl = o.highlight && o.highlight.roomId === r.id && o.highlight.wall === i;
      const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false }), hl ? std('#bae6fd', 0.9) : wallMat);
      mesh.applyMatrix4(m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData = { roomId: r.id, wall: i, pick: true }; grp.add(mesh);
      const local = new THREE.Group(); local.applyMatrix4(m); grp.add(local);
      // skirting (stops at doors)
      { let u = 0; const segs = []; for (const dd of ops.filter(op => op.kind === 'door' && op.bottom < 1).sort((a, b) => a.right - b.right)) { if (dd.right > u) segs.push([u, dd.right]); u = dd.right + dd.width; } if (u < L) segs.push([u, L]);
        for (const [a, b] of segs) box(b - a, 8, 1.2, std('#e7e5e4', 0.5), (a + b) / 2, 4, -0.6, local); }
      // cladding (marble sheets) on the inner face
      const cl = r.cladding && r.cladding.on && r.cladding.walls && r.cladding.walls[i] ? r.cladding : null;
      if (cl) {
        const from = cl.from || 0, to = Math.min(H, cl.to || H);
        const cs = new THREE.Shape(); cs.moveTo(0, from); cs.lineTo(L, from); cs.lineTo(L, to); cs.lineTo(0, to); cs.lineTo(0, from);
        for (const op of ops) { const v0 = Math.max(from + 0.1, op.bottom), v1 = Math.min(to - 0.1, op.bottom + op.height); if (v1 - v0 < 1) continue; const hp = new THREE.Path(); hp.moveTo(op.right, v0); hp.lineTo(op.right, v1); hp.lineTo(op.right + op.width, v1); hp.lineTo(op.right + op.width, v0); hp.lineTo(op.right, v0); cs.holes.push(hp); }
        const lib = cl.libId && o.lib && (o.lib.cladding || []).find(x => x.id === cl.libId);
        const mat = tiledMat({ pattern: lib ? (lib.pattern || 'plain') : (cl.pattern || 'carrara'), L: lib ? lib.L : (cl.panelW || 122), W: lib ? lib.W : (cl.panelL || 244), color: lib ? lib.color : cl.color, photo: lib ? lib.photo : '' }, onTex, 0.15);
        mat.side = THREE.DoubleSide;
        const cm = new THREE.Mesh(new THREE.ShapeGeometry(cs), mat); cm.position.z = -0.5; cm.receiveShadow = true; local.add(cm);
      }
      // openings
      let nW = 0, nD = 0;
      const ordered = window.App ? window.App.orderedOpenings(r, i) : ops;
      for (const op of ordered) {
        const isDoor = op.kind === 'door'; const n = isDoor ? ++nD : ++nW;
        if ((isDoor && !o.doors) || (!isDoor && !o.windows)) continue;
        const cu = op.right + op.width / 2, cv = op.bottom + op.height / 2;
        if (isDoor) {
          box(op.width - 4, op.height - 2, 4, std('#8b5a2b', 0.55), cu, cv - 1, 3, local);
          box(2, 2, 6, std('#d4d4d8', 0.2, { metalness: 0.9 }), op.right + op.width - 12, op.bottom + 100, 6, local);
          for (const [sx, sy, px, py] of [[op.width + 8, 6, cu, op.bottom + op.height + 3], [6, op.height, op.right - 3, cv], [6, op.height, op.right + op.width + 3, cv]]) box(sx, sy, 3, std('#f5f5f4', 0.5), px, py, -1.5, local);
        } else {
          buildWindow(op, local, t, onTex);
          box(op.width + 6, 3, 8, std('#e7e5e4', 0.3), cu, op.bottom - 1.5, -2, local);
          if (dyn < DYN_MAX) { const L2 = new THREE.PointLight('#dbeafe', 0.6, 0, 2); L2.position.set(cu, cv, -30); local.add(L2); dyn++; }
        }
        if (o.labels) { const codes = G.openingCodes(op.kind, w.code, n); const sp = textSprite(codes.name, '#fff', isDoor ? '#c2410c' : '#0284c7', 14); sp.position.set(cu, op.bottom + op.height + 14, -8); local.add(sp); }
      }
      // sockets / switches
      for (const so of (r.sockets || []).filter(s => s.wall === i)) {
        const dbl = /2$/.test(so.kind || '');
        box(dbl ? 15 : 8.5, 8.5, 1, std('#fafafa', 0.4), so.right, so.z, -0.6, local);
        if ((so.kind || '').startsWith('switch')) box(dbl ? 10 : 4, 5, 0.6, std('#d4d4d8', 0.4), so.right, so.z, -1.3, local);
        else box(4, 1.4, 0.6, std('#334155', 0.5), so.right, so.z, -1.3, local);
        if (o.labels) { const sp = textSprite(so.code || '', '#fff', '#7c3aed', 8); sp.position.set(so.right, so.z + 12, -4); local.add(sp); }
      }
    });
    // corners / columns
    const outer = G.offsetPoly(r.corners, t);
    r.corners.forEach((p, i) => {
      const q = outer[i], size = o.columns ? Math.max(t, o.columnSize || 30) : t;
      const cx = (p.x + q.x) / 2, cy = (p.y + q.y) / 2;
      if (!o.columns && G.cornerAngle(r.corners, i) > 180) { colIdx++; return; }
      const mat = o.columns ? std(o.colMode === 'distinct' ? window.Draw.COLS[colIdx % window.Draw.COLS.length] : (o.colColor || '#f59e0b'), 0.7) : wallMat;
      colIdx++;
      const b = box(size, H + (o.columns ? 1 : 0), size, mat, cx, H / 2, -cy, grp); b.rotation.y = Math.atan2(W[i].b.y - W[i].a.y, W[i].b.x - W[i].a.x);
      if (o.labels) { const sp = textSprite(r.labels[i], '#fff', '#be185d', 22); sp.position.set(cx, H + 26, -cy); grp.add(sp); }
    });
    // lighting
    let lit = false;
    if (o.lightsOn !== false && window.Lights) {
      const spPts = window.Lights.allSpots(r);
      if (spPts.length) {
        lit = true;
        const s = r.lights.spots, col = lightHex(s.color), R = (s.size || 9) / 2;
        const lamp = new THREE.MeshBasicMaterial({ color: col, toneMapped: false }), rim = std('#e5e7eb', 0.3, { metalness: 0.6 });
        spPts.forEach((p, k) => {
          const y = window.Ceil ? window.Ceil.heightAt(r, p, cm.ds) : H;
          const rg = s.shape === 'square' ? new THREE.BoxGeometry(R * 2 + 3, 1, R * 2 + 3) : new THREE.CylinderGeometry(R + 1.5, R + 1.5, 1, 24);
          const m0 = new THREE.Mesh(rg, rim); m0.position.set(p.x, y - 0.5, -p.y); grp.add(m0);
          const lg = s.shape === 'square' ? new THREE.BoxGeometry(R * 2, 1, R * 2) : new THREE.CylinderGeometry(R, R, 1, 24);
          const m = new THREE.Mesh(lg, lamp); m.position.set(p.x, y - 1, -p.y); grp.add(m);
          if (dyn < DYN_MAX) { const L = new THREE.SpotLight(col, 7, 0, 0.75, 0.85, 2); L.position.set(p.x, y - 2, -p.y); L.target.position.set(p.x, 0, -p.y); grp.add(L); grp.add(L.target); dyn++; }
          if (o.labels && s.codes !== false) { const ts = textSprite(p.code || ('S' + (k + 1)), '#111827', '#fde68a', 10); ts.position.set(p.x, y - 12, -p.y); grp.add(ts); }
        });
      }
      const coves = window.Ceil ? window.Ceil.coves(r, cm.ds) : [];
      const show = o.ceiling; // the light needs a ceiling to wash; without it only the profile lines are drawn
      for (const cv of coves) {
        lit = true;
        const col = lightHex(cv.color || (r.lights.strip && r.lights.strip.color));
        if (show) {
          // HIDDEN light: the strip sits on top of the gypsum, out of sight; only its glow is seen past the gypsum edge
          const lineDir = cv.glow === 'in' ? 'left' : 'right'; // CCW outlines: left = inside, right = outside
          const reach = cv.kind === 'cove' ? Math.min(30, 12 + cv.drop) : cv.kind === 'plain' ? Math.max(10, (r.lights.strip.offset || 15)) : 24;
          grp.add(ribbon(cv.line, true, reach, lineDir, cv.top - 0.5, glowMat(col, 0.75)));
          if (cv.kind === 'cove') grp.add(wallRibbon(cv.line, cv.top - Math.min(cv.drop, 12), cv.top - 0.6, 0.4, glowMat(col, 0.8, true)));
          if (cv.kind === 'top') grp.add(wallRibbon(cv.line, cv.y, cv.top - 0.6, -0.4, glowMat(col, 0.35, true)));
          if (cv.kind === 'plain') { // the small gypsum profile that hides the strip
            cv.line.forEach((p, i) => { const q = cv.line[(i + 1) % cv.line.length], L = Math.hypot(q.x - p.x, q.y - p.y); if (L < 1) return; const dr = new THREE.Mesh(new THREE.BoxGeometry(L, 12, 2), std(r.ceilColor || '#ffffff', 0.9)); dr.position.set((p.x + q.x) / 2, H - 6, -(p.y + q.y) / 2); dr.rotation.y = Math.atan2(q.y - p.y, q.x - p.x); grp.add(dr); });
          }
        }
        if (show && dyn < DYN_MAX) { const cc = G.centroid(cv.line); const pl = new THREE.PointLight(col, 3, 0, 2); pl.position.set(cc.x, cv.y - 15, -cc.y); grp.add(pl); dyn++; }
      }
      // LED PROFILE: aluminium channel set flush into a groove in the gypsum — a bright line on the gypsum face
      const profs = window.Ceil && window.Ceil.profiles ? window.Ceil.profiles(r, cm.ds) : [];
      for (const pf of profs) {
        lit = true;
        const col = lightHex(pf.color || (r.lights.profile && r.lights.profile.color)), y = pf.y - 0.25, sw = pf.width || 1.6, st = pf.style || {};
        const led = new THREE.MeshBasicMaterial({ color: col, toneMapped: false, side: THREE.DoubleSide });
        if (pf.face === 'face') { // light line in the vertical face of the gypsum step
          const mid = pf.y + (pf.top - pf.y) * 0.45; grp.add(wallRibbon(pf.line, mid - sw / 2, mid + sw / 2, 0.35, led));
          if (show) grp.add(wallRibbon(pf.line, mid - 10, mid + 10, 0.3, glowMat(col, 0.35, true)));
        } else {
          const n = pf.lines || 1, lines = n === 1 ? [pf.line] : Array.from({ length: n }, (_, k) => offsetLine(pf.line, pf.closed, (k - (n - 1) / 2) * (pf.gap || 6)));
          for (const ln of lines) {
            if (st.dark) grp.add(ribbon(ln, pf.closed, sw + st.dark * 2, 'center', y + 0.08, std('#1f2937', 0.9)));
            grp.add(ribbon(ln, pf.closed, sw + 2 * (st.flange || 0.5), 'center', y + 0.05, std(st.body || '#9ca3af', 0.3, { metalness: st.body ? 0.2 : 0.8 })));
            grp.add(ribbon(ln, pf.closed, sw, 'center', y - (st.dome ? 0.6 : 0.05), led));
            if (show) { const gw = st.dome ? 12 : st.dark ? 4 : 7; grp.add(ribbon(ln, pf.closed, gw, 'left', y - 0.1, glowMat(col, 0.35))); grp.add(ribbon(ln, pf.closed, gw, 'right', y - 0.1, glowMat(col, 0.35))); }
          }
          if (show && pf.face === 'corner') grp.add(wallRibbon(G.ensureCCW(r.corners), y - 30, y - 0.3, 0.5, glowMat(col, 0.55, true)));
          if (show && pf.face === 'wash') grp.add(wallRibbon(G.ensureCCW(r.corners), y - 90, y - 0.3, 0.5, glowMat(col, 0.6, true)));
        }
        if (show && dyn < DYN_MAX) { const cc = G.centroid(pf.line); const pl = new THREE.PointLight(col, 2, 0, 2); pl.position.set(cc.x, pf.y - 70, -cc.y); grp.add(pl); dyn++; }
      }
    }
    // MAGNETIC track: black/white channel with spot, linear and grille modules
    if (o.lights !== false && window.Ceil && window.Ceil.magneticModules && r.lights && r.lights.magnetic && r.lights.magnetic.on) {
      const mg = r.lights.magnetic, M = window.Ceil.magneticModules(r), body = std(mg.color || '#111827', 0.35, { metalness: 0.4 }), col = lightHex(mg.lightColor || 'warm');
      const glow = new THREE.MeshBasicMaterial({ color: col, toneMapped: false }), drop = mg.mount === 'suspended' ? 45 : mg.mount === 'surface' ? 4 : 0;
      for (const l of M.lines) {
        lit = true; const y = l.y - drop;
        grp.add(ribbon(l.line, l.closed, 3, 'center', y - 0.2, std(mg.color || '#111827', 0.4)));
        if (drop) grp.add(ribbon(l.line, l.closed, 3, 'center', y - 0.5, body));
        if (mg.mount === 'suspended') { const P2 = l.closed ? l.line.concat([l.line[0]]) : l.line; for (let i = 0; i < P2.length; i++) { const p = P2[i]; box(0.3, drop, 0.3, body, p.x, y + drop / 2, -p.y, grp); } }
        if (o.ceiling && dyn < DYN_MAX) { const cc = G.centroid(l.line); const pl = new THREE.PointLight(col, 3, 0, 2); pl.position.set(cc.x, y - 40, -cc.y); grp.add(pl); dyn++; }
      }
      for (const m of M.mods) {
        const g2 = new THREE.Group(), y = m.lineY - drop; g2.position.set(m.x, y, -m.y); g2.rotation.y = m.ang;
        if (m.kind === 'spot') { const c = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 9, 16), body); c.position.y = -5; g2.add(c); const f = new THREE.Mesh(new THREE.CircleGeometry(2, 16), glow); f.rotation.x = Math.PI / 2; f.position.y = -9.6; g2.add(f); }
        else if (m.kind === 'linear') { box(60, 1.2, 2.4, body, 0, -0.8, 0, g2); box(58, 0.4, 1.6, glow, 0, -1.6, 0, g2); }
        else { box(28, 2, 2.6, body, 0, -1.2, 0, g2); for (let k = 0; k < 6; k++) box(2.6, 0.4, 1.6, glow, -11 + k * 4.4, -2.4, 0, g2); }
        grp.add(g2);
      }
    }
    if (!lit && dyn < DYN_MAX) { const cen = G.centroid(r.corners); const pl = new THREE.PointLight('#fff4e0', 6, 0, 2); pl.position.set(cen.x, H - 25, -cen.y); grp.add(pl); dyn++; }
    if (o.furniture !== false) for (const f of r.furniture || []) if (!f.hidden) grp.add(furniture(f, o));
    if (o.dims) { // measurements shown inside the room: walls, openings, furniture, ceiling, tablos
      const T = k => (window.t ? window.t(k) : k), fm = v => G.fmtNum(v);
      const lab = (txt, bg, size, x, y, z) => { const sp = textSprite(txt, '#fff', bg, size); sp.material.depthTest = true; sp.renderOrder = 5; sp.position.set(x, y, -z); grp.add(sp); };
      const W = G.walls(r), n0 = r.corners.length;
      W.forEach((w, i) => { const a = r.corners[i], b = r.corners[(i + 1) % n0], o2 = G.outward(a, b), mx = (a.x + b.x) / 2 - o2.x * 45, my = (a.y + b.y) / 2 - o2.y * 45; lab(w.code + '  ' + fm(w.length) + ' × ' + fm(H), '#0f766e', 13, mx, H * 0.62, my); });
      for (const op of r.openings || []) { const w = W[op.wall]; if (!w) continue; const ux = (w.b.x - w.a.x) / w.length, uy = (w.b.y - w.a.y) / w.length, o2 = G.outward(w.a, w.b), k = op.right + op.width / 2;
        lab(fm(op.width) + ' × ' + fm(op.height) + (op.bottom > 0 ? '  ↑' + fm(op.bottom) : ''), op.kind === 'door' ? '#c2410c' : '#0284c7', 10, w.a.x + ux * k - o2.x * 30, op.bottom + op.height + 10, w.a.y + uy * k - o2.y * 30); }
      for (const f of r.furniture || []) lab(fm(f.w) + '×' + fm(f.d) + '×' + fm(f.h), '#7c3aed', 9, f.x, (f.z || 0) + f.h + 10, f.y);
      for (const it of r.ceilItems || []) lab('▭ ' + fm(it.w) + '×' + fm(it.d), '#475569', 9, it.x, H - (it.drop || 20) - 14, it.y);
      const c = G.centroid(r.corners), fr = window.Lights ? window.Lights.frame(r) : null;
      lab(T('ceiling') + (fr ? '  ' + fm(fr.W) + '×' + fm(fr.H) : '') + '  ↕ ' + fm(H), '#334155', 12, c.x, H - 40, c.y);
    }
    if (o.labels && o.names !== false) { const c = G.centroid(r.corners); const s = textSprite(r.name, '#0f172a', 'rgba(255,255,255,0.85)', 20); s.position.set(c.x, 8, -c.y); grp.add(s); }
  }
  return { grp };
}

function dispose(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }

const View3D = {
  renderer: null, scene: null, camera: null, controls: null, root: null, el: null, onPick: null, onFurnMove: null, onFurnTap: null, raf: 0, mode: 'orbit',
  walk: { yaw: 0, pitch: 0, move: { x: 0, y: 0 }, room: null }, rooms: [], opts: {},
  mount(el) {
    this.el = el;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#0f172a');
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.35;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
    this.hemi = new THREE.HemisphereLight('#ffffff', '#b9a88f', 0.6); this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#fff7ed', 1.2); sun.position.set(8, 14, 6); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 }); this.sun = sun; this.scene.add(sun);
    const grid = new THREE.GridHelper(60, 60, '#334155', '#1e293b'); grid.position.y = -0.005; this.grid = grid; this.scene.add(grid);
    this.controls = new OrbitControls(this.camera, r.domElement); this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.495;
    this.bindPointer(); this.bindKeys();
    const loop = () => { this.raf = requestAnimationFrame(loop); if (el.offsetParent !== null) { this.resize(); this.step(); r.render(this.scene, this.camera); } };
    loop();
  },
  zoom(k) {
    if (this.mode === 'walk') { this.camera.fov = Math.max(30, Math.min(100, this.camera.fov / k)); this.camera.updateProjectionMatrix(); return; }
    const t = this.controls.target, p = this.camera.position; p.sub(t).multiplyScalar(1 / k).add(t); this.controls.update();
  },
  bindPointer() {
    const dom = this.renderer.domElement; let down = null, drag = null; const pts = new Map(); let pinch = null;
    dom.addEventListener('pointerdown', e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2 && this.mode === 'walk') { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: this.camera.fov }; down = null; } });
    dom.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()]; const dd = Math.hypot(a.x - b.x, a.y - b.y); this.camera.fov = Math.max(30, Math.min(100, pinch.fov * pinch.d / Math.max(10, dd))); this.camera.updateProjectionMatrix(); } });
    const lift = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    dom.addEventListener('pointerup', lift); dom.addEventListener('pointercancel', lift);
    const ndc = e => { const rc = dom.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1); };
    const ray = new THREE.Raycaster();
    dom.addEventListener('pointerdown', e => {
      down = { x: e.clientX, y: e.clientY, t: Date.now(), yaw: this.walk.yaw, pitch: this.walk.pitch };
      if (this.mode === 'orbit' && this.root && e.isPrimary) {
        ray.setFromCamera(ndc(e), this.camera);
        const hit = ray.intersectObjects(this.root.children, true).find(h => h.object.userData.furn && !h.object.isSprite);
        if (hit) { const f = this.findFurn(hit.object.userData.furn); if (f) { drag = { f, fid: f.id, moved: false, sx: e.clientX, sy: e.clientY }; this.controls.enabled = false; } }
      }
    });
    dom.addEventListener('pointermove', e => {
      if (!down) return;
      if (drag) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 && !drag.moved) return;
        ray.setFromCamera(ndc(e), this.camera); const pt = new THREE.Vector3();
        if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), pt)) { drag.moved = true; const c = window.App && window.App.clampFurnId ? window.App.clampFurnId(drag.fid, Math.round(pt.x * 100), Math.round(-pt.z * 100)) : { x: Math.round(pt.x * 100), y: Math.round(-pt.z * 100) }; drag.f.x = c.x; drag.f.y = c.y; this.rebuild(false); }
        return;
      }
      if (pinch) return;
      if (this.mode === 'walk') { this.walk.yaw = down.yaw + (e.clientX - down.x) * 0.005; this.walk.pitch = Math.max(-1.2, Math.min(1.2, down.pitch + (e.clientY - down.y) * 0.004)); }
    });
    const up = e => {
      if (drag) { this.controls.enabled = this.mode === 'orbit'; const d0 = drag; drag = null; down = null; if (d0.moved && this.onFurnMove) this.onFurnMove(d0.fid, d0.f.x, d0.f.y); else if (!d0.moved && this.onFurnTap) this.onFurnTap(d0.fid); return; }
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && Date.now() - down.t < 500 && this.root) {
        ray.setFromCamera(ndc(e), this.camera);
        const hits = ray.intersectObjects(this.root.children, true).filter(h => h.object.userData.pick);
        if (hits[0] && this.onPick) this.onPick(hits[0].object.userData);
      }
      down = null;
    };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', () => { down = null; drag = null; this.controls.enabled = this.mode === 'orbit'; });
    dom.addEventListener('wheel', e => { if (this.mode !== 'walk') return; e.preventDefault(); this.camera.fov = Math.max(35, Math.min(95, this.camera.fov + e.deltaY * 0.03)); this.camera.updateProjectionMatrix(); }, { passive: false });
  },
  bindKeys() {
    const keys = {}; this.keys = keys;
    window.addEventListener('keydown', e => { if (this.mode === 'walk' && !e.target.matches('input,select,textarea')) keys[e.key.toLowerCase()] = true; });
    window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
  },
  findFurn(id) { for (const r of this.rooms) for (const f of r.furniture || []) if (f.id === id) return f; return null; },
  step() {
    if (this.tourS) { // recorded walk-through: look all around the room, glide toward its middle, glance at the ceiling
      const T = this.tourS, p = Math.min(1, (performance.now() - T.t0) / T.ms), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      this.walk.yaw = T.yaw0 + e * Math.PI * 2; this.walk.pitch = -0.08 + 0.42 * Math.sin(Math.PI * Math.min(1, p * 1.25)) * (p > 0.55 && p < 0.8 ? 1 : 0.35);
      this.camera.position.x = T.x0 + (T.cx - T.x0) * Math.min(1, e * 1.6) * 0.55; this.camera.position.z = T.z0 + (T.cz - T.z0) * Math.min(1, e * 1.6) * 0.55;
      this.camera.rotation.set(this.walk.pitch, this.walk.yaw, 0, 'YXZ');
      if (p >= 1) { const f = T.done; this.tourS = null; f(); }
      return;
    }
    if (this.mode !== 'walk') { this.controls.update(); return; }
    if (this.glide) this.glide();
    const w = this.walk, k = this.keys || {};
    const fx = w.move.y + (k.w || k.arrowup ? 1 : 0) - (k.s || k.arrowdown ? 1 : 0), sx = w.move.x + (k.d || k.arrowright ? 1 : 0) - (k.a || k.arrowleft ? 1 : 0);
    const now = performance.now(), dtf = Math.min(3, Math.max(0.5, (now - (this.lastT || now)) / 16.7)); this.lastT = now;
    const sp = 0.045 * dtf; // frame-rate independent, a little faster
    if (fx || sx) {
      const dx = (-Math.sin(w.yaw) * fx + Math.cos(w.yaw) * sx) * sp, dz = (-Math.cos(w.yaw) * fx - Math.sin(w.yaw) * sx) * sp;
      const nx = this.camera.position.x + dx, nz = this.camera.position.z + dz;
      // walls and solid furniture (wardrobes, beds, doors of units…) stop you — slide along them instead of walking through
      const blocked = (x, z) => { const p = { x: x * 100, y: -z * 100 };
        if (!this.rooms.some(r => G.pointInPoly(p, G.offsetPoly(r.corners, -20)))) return true;
        for (const r of this.rooms) for (const f of r.furniture || []) { if (f.hidden || f.type === 'rug' || (f.z || 0) > 150 || (f.h || 0) + (f.z || 0) < 35) continue;
          const pad = ['wardrobe', 'builtin', 'bookshelf', 'tvUnit'].includes(f.type) && f.opt && f.opt.doorType && f.opt.doorType !== 'none' ? 22 : 15;
          if (G.pointInPoly(p, G.offsetPoly(window.Draw.furnCorners(f), pad))) return true; }
        return false; };
      const cx = this.camera.position.x, cz = this.camera.position.z;
      if (!blocked(nx, nz) || blocked(cx, cz)) { this.camera.position.x = nx; this.camera.position.z = nz; }
      else if (!blocked(nx, cz)) this.camera.position.x = nx;
      else if (!blocked(cx, nz)) this.camera.position.z = nz;
    }
    this.camera.rotation.set(w.pitch, w.yaw, 0, 'YXZ');
  },
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    const c = this.renderer.domElement, pr = this.renderer.getPixelRatio();
    if (c.width !== Math.floor(w * pr) || c.height !== Math.floor(h * pr)) { this.renderer.setSize(w, h, false); c.style.width = w + 'px'; c.style.height = h + 'px'; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  },
  show(rooms, o, refit) { this.rooms = rooms; this.opts = o; this.rebuild(refit); },
  rebuild(refit) {
    if (this.root) { this.scene.remove(this.root); dispose(this.root); }
    const o = Object.assign({}, this.opts, { mobile: /Android|iPhone/i.test(navigator.userAgent) });
    const walk = this.mode === 'walk';
    if (walk) { o.ceiling = true; o.labels = false; o.columns = false; } else o.dims = false;
    this.root = new THREE.Group(); this.root.add(buildRooms(this.rooms, o, () => this.rebuild(false)).grp); this.root.scale.setScalar(0.01); this.scene.add(this.root);
    const wr = walk && ((this.walk.room && this.rooms.find(x => x.id === this.walk.room)) || this.rooms[0]);
    const sky = walk && wr && wr.outdoor;
    const night = !!o.night && !sky; // night: only the room's own lights; day: daylight fills the room
    this.scene.background = new THREE.Color(sky ? '#9fcbf0' : night ? '#04060c' : walk ? '#cfe0f0' : '#0f172a');
    this.grid.visible = !walk; this.sun.intensity = sky ? 1.6 : night ? 0 : walk ? 0.5 : 1.2; this.hemi.intensity = sky ? 0.9 : night ? 0.07 : walk ? 0.6 : 0.6; this.scene.environmentIntensity = sky ? 0.5 : night ? 0.06 : walk ? 0.4 : 0.35;
    if (refit) this.frame();
  },
  frame() {
    this.resize();
    if (this.mode === 'walk') {
      const r = (this.walk.room && this.rooms.find(x => x.id === this.walk.room)) || this.rooms[0]; if (!r) return;
      const c = G.centroid(r.corners); this.camera.fov = 75; this.camera.updateProjectionMatrix();
      // stand in a corner (inside by 60 cm along the bisector) and look across the room, like an interior photo
      // pick the first corner that is free of furniture (with 40 cm clearance)
      const inner = G.offsetPoly(r.corners, -60), furn = (r.furniture || []).filter(f => f.type !== 'rug' && !f.z);
      const free = p => G.pointInPoly(p, r.corners) && !furn.some(f => G.pointInPoly(p, G.offsetPoly(window.Draw.furnCorners(f), 40)));
      let pos = inner.find(free) || (free(c) ? c : inner[0] || c);
      const m = c;
      this.camera.position.set(pos.x / 100, 1.6, -pos.y / 100);
      this.walk.yaw = Math.atan2(-(m.x - pos.x), (m.y - pos.y)); this.walk.pitch = -0.12; return;
    }
    const b = new THREE.Box3().setFromObject(this.root);
    if (b.isEmpty()) b.set(new THREE.Vector3(-2, 0, -2), new THREE.Vector3(2, 3, 2));
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
    this.camera.fov = 50; this.camera.updateProjectionMatrix();
    const d = new THREE.Vector3(0.7, 1.4, 1.0).normalize(), dist = (s * 0.55) / Math.tan(this.camera.fov * Math.PI / 360) / Math.min(1, this.camera.aspect || 1);
    this.camera.position.copy(c.clone().add(d.multiplyScalar(dist))); this.controls.target.copy(c); this.controls.update();
  },
  // jump straight to a corner of the room (or its middle) instead of walking there
  gotoCorner(dir) {
    if (this.mode !== 'walk') return;
    const r = (this.walk.room && this.rooms.find(x => x.id === this.walk.room)) || this.rooms[0]; if (!r) return;
    const n = r.corners.length, c = G.centroid(r.corners), inner = G.offsetPoly(r.corners, -45);
    let pos, look;
    if (!dir) { pos = G.pointInPoly(c, r.corners) ? c : inner[0]; look = null; this.walk.corner = -1; }
    else { const i = (((this.walk.corner == null || this.walk.corner < 0 ? (dir > 0 ? -1 : 0) : this.walk.corner) + dir) % n + n) % n; this.walk.corner = i; pos = inner[i] || r.corners[i]; look = c; }
    const from = { x: this.camera.position.x, z: this.camera.position.z, yaw: this.walk.yaw }, to = { x: pos.x / 100, z: -pos.y / 100, yaw: look ? Math.atan2(-(look.x - pos.x), (look.y - pos.y)) : this.walk.yaw };
    let dy = to.yaw - from.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const t0 = performance.now(), ms = 450; this.walk.pitch = -0.1;
    this.glide = () => { const k = Math.min(1, (performance.now() - t0) / ms), e = k * k * (3 - 2 * k); this.camera.position.x = from.x + (to.x - from.x) * e; this.camera.position.z = from.z + (to.z - from.z) * e; this.walk.yaw = from.yaw + dy * e; if (k >= 1) this.glide = null; };
    const lab = document.getElementById('v3CornerL'); if (lab) lab.textContent = this.walk.corner >= 0 ? ((r.labels && r.labels[this.walk.corner]) || String.fromCharCode(65 + this.walk.corner)) : '⊙';
  },
  setMode(m, roomId) { this.mode = m; this.walk.room = roomId || null; this.controls.enabled = m === 'orbit'; this.rebuild(true); },
  setMove(x, y) { this.walk.move.x = x; this.walk.move.y = y; },
  // record a walk-through video of the current room (mp4 when the device can, otherwise webm)
  recordTour(o) {
    return new Promise((resolve, reject) => {
      const c = this.renderer.domElement; if (!c.captureStream) return reject(new Error('captureStream'));
      const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const type = types.find(x => window.MediaRecorder.isTypeSupported(x)) || '';
      const prev = { mode: this.mode, enabled: this.controls.enabled, pos: this.camera.position.clone(), yaw: this.walk.yaw, pitch: this.walk.pitch };
      if (this.mode !== 'walk') { this.mode = 'walk'; this.controls.enabled = false; this.rebuild(true); } else this.frame();
      const r = (this.walk.room && this.rooms.find(x => x.id === this.walk.room)) || this.rooms[0]; if (!r) return reject(new Error('no room'));
      const cc = G.centroid(r.corners), chunks = [];
      const rec = new MediaRecorder(c.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 8e6 } : {});
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        if (prev.mode !== 'walk') { this.mode = prev.mode; this.controls.enabled = prev.enabled; this.rebuild(false); this.camera.position.copy(prev.pos); this.controls.update(); }
        else { this.walk.yaw = prev.yaw; this.walk.pitch = prev.pitch; }
        resolve(new Blob(chunks, { type: (type || 'video/webm').split(';')[0] }));
      };
      rec.start(250);
      this.tourS = { t0: performance.now(), ms: ((o && o.seconds) || 14) * 1000, yaw0: this.walk.yaw, x0: this.camera.position.x, z0: this.camera.position.z, cx: cc.x / 100, cz: -cc.y / 100, done: () => setTimeout(() => rec.stop(), 300) };
    });
  },
  snapshotView() { return this.renderer.domElement.toDataURL('image/jpeg', 0.92); },
  renderDesign(design, w, h, o) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(w, h, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#f8fafc');
    scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6;
    scene.add(new THREE.HemisphereLight('#ffffff', '#cbd5e1', 1.1)); const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(3, 5, 6); scene.add(sun);
    const g = window.Carp.build3D(THREE, design, carpOpts(o)); const root = new THREE.Group(); root.add(g); root.scale.setScalar(0.01); scene.add(root);
    const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
    const cam = new THREE.PerspectiveCamera(35, w / h, 0.01, 100); const dir = new THREE.Vector3(0.55, 0.35, 1).normalize();
    cam.position.copy(c.clone().add(dir.multiplyScalar(s * 0.5 / Math.tan(35 * Math.PI / 360) / Math.min(1, w / h)))); cam.lookAt(c);
    r.render(scene, cam); const url = r.domElement.toDataURL('image/jpeg', 0.92);
    dispose(root); r.dispose(); if (r.forceContextLoss) r.forceContextLoss(); return url;
  },
  // several views of the same rooms in one go: outside from 4 sides, top, inside facing each wall, ceiling
  renderViews(rooms, o, w, h, list) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(w, h, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    const scenes = {};
    const sceneFor = inside => {
      const key = inside ? 'in' : 'out'; if (scenes[key]) return scenes[key];
      const scene = new THREE.Scene(); scene.background = new THREE.Color(inside ? '#1e293b' : '#f1f5f9');
      scene.environment = env; scene.environmentIntensity = inside ? 0.25 : 0.4;
      scene.add(new THREE.HemisphereLight('#ffffff', '#b9a88f', inside ? 0.55 : 0.9));
      if (!inside) { const sun = new THREE.DirectionalLight('#fff7ed', 1.4); sun.position.set(8, 14, 6); scene.add(sun); }
      const root = new THREE.Group(); root.add(buildRooms(rooms, Object.assign({ mobile: true }, o, { ceiling: inside, labels: inside ? false : o.labels }), () => {}).grp); root.scale.setScalar(0.01); scene.add(root);
      return (scenes[key] = { scene, root });
    };
    const out = [];
    for (const v of list) {
      const inside = v.kind === 'in' || v.kind === 'ceil', { scene, root } = sceneFor(inside);
      const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()).length();
      let cam;
      if (!inside) {
        const fov = 40; cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 500);
        const d = v.kind === 'top' ? new THREE.Vector3(0, 1, 0.001) : new THREE.Vector3(Math.sin(v.az * Math.PI / 180), 0.75, Math.cos(v.az * Math.PI / 180)).normalize();
        cam.position.copy(c.clone().add(d.multiplyScalar((sz * 0.55) / Math.tan(fov * Math.PI / 360) / Math.min(1, w / h)))); cam.lookAt(c);
      } else {
        const rm = rooms[v.room || 0], cen = G.centroid(rm.corners), H = rm.height / 100;
        cam = new THREE.PerspectiveCamera(v.kind === 'ceil' ? 95 : 72, w / h, 0.02, 100);
        if (v.kind === 'ceil') { cam.position.set(cen.x / 100, Math.min(1.3, H * 0.45), -cen.y / 100); cam.up.set(0, 0, -1); cam.lookAt(cen.x / 100, H, -cen.y / 100); }
        else {
          const ws = G.walls(rm)[v.wall], a = rm.corners[v.wall], bb = rm.corners[(v.wall + 1) % rm.corners.length], mid = { x: (a.x + bb.x) / 2, y: (a.y + bb.y) / 2 };
          // stand on the far side of the room, looking at the middle of this wall
          const dx = mid.x - cen.x, dy = mid.y - cen.y, L = Math.hypot(dx, dy) || 1, back = Math.min(L * 0.9, L - 40);
          let pos = { x: mid.x - dx / L * (L + back), y: mid.y - dy / L * (L + back) };
          if (!G.pointInPoly(pos, rm.corners)) pos = { x: cen.x - dx / L * L * 0.6, y: cen.y - dy / L * L * 0.6 };
          if (!G.pointInPoly(pos, rm.corners)) pos = cen;
          cam.position.set(pos.x / 100, 1.5, -pos.y / 100); cam.lookAt(mid.x / 100, Math.min(1.4, H * 0.5), -mid.y / 100); void ws;
        }
      }
      r.render(scene, cam); out.push(r.domElement.toDataURL('image/jpeg', 0.88));
    }
    Object.values(scenes).forEach(x => dispose(x.root)); r.dispose(); if (r.forceContextLoss) r.forceContextLoss();
    return out;
  },
  render(rooms, o, w, h) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(w, h, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#f1f5f9');
    scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.4;
    scene.add(new THREE.HemisphereLight('#ffffff', '#b9a88f', 0.9)); const sun = new THREE.DirectionalLight('#fff7ed', 1.4); sun.position.set(8, 14, 6); scene.add(sun);
    const root = new THREE.Group(); root.add(buildRooms(rooms, Object.assign({ mobile: true }, o), () => {}).grp); root.scale.setScalar(0.01); scene.add(root);
    const cam = new THREE.PerspectiveCamera(45, w / h, 0.05, 500);
    const b = new THREE.Box3().setFromObject(root), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
    const d = new THREE.Vector3(0.7, 1.4, 1.0).normalize(); cam.position.copy(c.clone().add(d.multiplyScalar((s * 0.55) / Math.tan(45 * Math.PI / 360) / Math.min(1, w / h)))); cam.lookAt(c);
    r.render(scene, cam); const url = r.domElement.toDataURL('image/jpeg', 0.9);
    dispose(root); r.dispose(); if (r.forceContextLoss) r.forceContextLoss(); return url;
  },
};

window.View3D = View3D;
window.dispatchEvent(new Event('view3d-ready'));

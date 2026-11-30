// MHM Plan — 3D view (Three.js). World: x = plan x, z = −plan y, y = up. Units: cm.
import * as THREE from 'three';
import { OrbitControls } from './lib/OrbitControls.js';

const G = window.Geom;

function textSprite(text, color, bg, size) {
  const c = document.createElement('canvas'); const ctx = c.getContext('2d');
  const fs = 48; ctx.font = 'bold ' + fs + 'px system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + 28, h = fs + 20;
  c.width = w; c.height = h;
  ctx.font = 'bold ' + fs + 'px system-ui, sans-serif';
  ctx.fillStyle = bg; if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(0, 0, w, h, 14); ctx.fill(); } else ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const s = size || 22; sp.scale.set(s * w / h, s, 1); sp.renderOrder = 10;
  return sp;
}

// Build the scene contents for a set of rooms
function buildGroup(rooms, o) {
  const grp = new THREE.Group();
  const mats = {
    wall: new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.9, side: THREE.DoubleSide }),
    wallSel: new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.9, side: THREE.DoubleSide }),
    floor: new THREE.MeshStandardMaterial({ color: 0xc8b49a, roughness: 0.8, side: THREE.DoubleSide }),
    ceil: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    frame: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.1 }),
    door: new THREE.MeshStandardMaterial({ color: 0x9a5b2e, roughness: 0.7 }),
    col: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 }),
  };
  let colIdx = 0;
  for (const r of rooms) {
    const H = r.height, t = r.wallT || 15, W = G.walls(r);
    // floor
    const fShape = new THREE.Shape(r.corners.map(p => new THREE.Vector2(p.x, p.y)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(fShape), mats.floor);
    floor.rotation.x = -Math.PI / 2; grp.add(floor);
    if (o.ceiling) { const c = new THREE.Mesh(new THREE.ShapeGeometry(fShape), mats.ceil); c.rotation.x = -Math.PI / 2; c.position.y = H; grp.add(c); }
    if (o.walls !== false) W.forEach((w, i) => {
      const L = w.length; if (L < 1) return;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0); shape.lineTo(L, 0); shape.lineTo(L, H); shape.lineTo(0, H); shape.lineTo(0, 0);
      const ops = (r.openings || []).filter(op => op.wall === i);
      for (const op of ops) {
        const u0 = Math.max(0.1, op.right), u1 = Math.min(L - 0.1, op.right + op.width);
        const v0 = Math.max(0.1, op.bottom), v1 = Math.min(H - 0.1, op.bottom + op.height);
        if (u1 - u0 < 1 || v1 - v0 < 1) continue;
        const hole = new THREE.Path(); hole.moveTo(u0, v0); hole.lineTo(u0, v1); hole.lineTo(u1, v1); hole.lineTo(u1, v0); hole.lineTo(u0, v0);
        shape.holes.push(hole);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, o.highlight && o.highlight.roomId === r.id && o.highlight.wall === i ? mats.wallSel : mats.wall);
      const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(ux, 0, -uy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(uy, 0, ux));
      m.setPosition(w.a.x, 0, -w.a.y);
      mesh.applyMatrix4(m);
      mesh.userData = { roomId: r.id, wall: i, pick: true };
      grp.add(mesh);
      // openings
      let nW = 0, nD = 0;
      const ordered = window.App ? window.App.orderedOpenings(r, i) : ops;
      for (const op of ordered) {
        const isDoor = op.kind === 'door';
        if (isDoor && !o.doors) { if (isDoor) nD++; continue; }
        if (!isDoor && !o.windows) { nW++; continue; }
        const n = isDoor ? ++nD : ++nW;
        const cu = op.right + op.width / 2, cv = op.bottom + op.height / 2;
        const g = new THREE.Group();
        if (isDoor) {
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(op.width - 2, op.height - 1, 4), mats.door);
          leaf.position.set(cu, cv - 0.5, 4); g.add(leaf);
        } else {
          const glass = new THREE.Mesh(new THREE.BoxGeometry(op.width, op.height, 1), mats.glass);
          glass.position.set(cu, cv, t / 2); g.add(glass);
          const fw = 5;
          for (const [sx, sy, px, py] of [[op.width, fw, cu, op.bottom + fw / 2], [op.width, fw, cu, op.bottom + op.height - fw / 2], [fw, op.height, op.right + fw / 2, cv], [fw, op.height, op.right + op.width - fw / 2, cv], [3, op.height, cu, cv]]) {
            const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 6), mats.frame); b.position.set(px, py, t / 2); g.add(b);
          }
        }
        if (o.labels) {
          const codes = G.openingCodes(op.kind, w.code, n);
          const sp = textSprite(codes.name, '#fff', isDoor ? '#c2410c' : '#0284c7', 16);
          sp.position.set(cu, op.bottom + op.height + 14, -8); g.add(sp);
        }
        g.applyMatrix4(m); grp.add(g);
      }
    });
    // corner fillers / columns
    const inner = r.corners, outer = G.offsetPoly(r.corners, t);
    inner.forEach((p, i) => {
      const q = outer[i];
      const size = o.columns ? Math.max(t, o.columnSize || 30) : t;
      const cx = o.columns ? (p.x + q.x) / 2 : (p.x + q.x) / 2, cy = (p.y + q.y) / 2;
      if (!o.columns && G.cornerAngle(r.corners, i) > 180) { colIdx++; return; } // concave corner: walls already meet
      let mat = mats.wall;
      if (o.columns) { const col = o.colMode === 'distinct' ? window.Draw.COLS[colIdx % window.Draw.COLS.length] : (o.colColor || '#f59e0b'); mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 }); }
      colIdx++;
      const box = new THREE.Mesh(new THREE.BoxGeometry(size, H + (o.columns ? 1 : 0), size), mat);
      // align the column with the corner's first wall
      const w = W[i]; const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
      box.rotation.y = ang; box.position.set(cx, H / 2, -cy);
      grp.add(box);
      if (o.labels) { const sp = textSprite(r.labels[i], '#fff', '#be185d', 24); sp.position.set(cx, H + 26, -cy); grp.add(sp); }
    });
    if (o.labels && o.names !== false) {
      const c = G.centroid(r.corners); const sp = textSprite(r.name, '#0f172a', 'rgba(255,255,255,0.85)', 22); sp.position.set(c.x, 12, -c.y); grp.add(sp);
    }
  }
  return grp;
}

function frame(camera, controls, rooms, dir) {
  const b = new THREE.Box3();
  for (const r of rooms) for (const p of G.offsetPoly(r.corners, r.wallT || 15)) { b.expandByPoint(new THREE.Vector3(p.x, 0, -p.y)); b.expandByPoint(new THREE.Vector3(p.x, r.height, -p.y)); }
  if (b.isEmpty()) b.set(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(200, 300, 200));
  const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
  const d = dir || new THREE.Vector3(0.7, 1.5, 1.0).normalize();
  const fov = camera.fov * Math.PI / 180;
  const dist = (s * 0.55) / Math.tan(fov / 2) / Math.min(1, camera.aspect || 1);
  camera.position.copy(c.clone().add(d.multiplyScalar(dist)));
  camera.near = 1; camera.far = s * 20; camera.updateProjectionMatrix();
  if (controls) { controls.target.copy(c); controls.update(); } else camera.lookAt(c);
}

function lights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const d = new THREE.DirectionalLight(0xffffff, 1.4); d.position.set(500, 900, 400); scene.add(d);
}

const View3D = {
  renderer: null, scene: null, camera: null, controls: null, group: null, el: null, onPick: null, raf: 0,
  mount(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x0f172a);
    this.camera = new THREE.PerspectiveCamera(50, 1, 1, 100000);
    lights(this.scene);
    const grid = new THREE.GridHelper(5000, 50, 0x334155, 0x1e293b); grid.position.y = -0.5; this.scene.add(grid);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.495;
    // tap (not drag) on a wall → pick
    let down = null;
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; });
    dom.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || Date.now() - down.t > 500) return;
      const rc = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.group ? this.group.children : [], true).filter(h => h.object.userData.pick);
      if (hits[0] && this.onPick) this.onPick(hits[0].object.userData);
    });
    const loop = () => { this.raf = requestAnimationFrame(loop); if (el.offsetParent !== null) { this.resize(); this.controls.update(); this.renderer.render(this.scene, this.camera); } };
    loop();
  },
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    const c = this.renderer.domElement;
    if (c.width !== Math.floor(w * this.renderer.getPixelRatio()) || c.height !== Math.floor(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false); c.style.width = w + 'px'; c.style.height = h + 'px';
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
  },
  show(rooms, o, refit) {
    if (this.group) { this.scene.remove(this.group); dispose(this.group); }
    this.group = buildGroup(rooms, o); this.scene.add(this.group);
    if (refit) { this.resize(); frame(this.camera, this.controls, rooms); }
  },
  snapshotView() { return this.renderer.domElement.toDataURL('image/jpeg', 0.92); },
  // Off-screen render for the PDF report
  render(rooms, o, w, h) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(w, h, false);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf1f5f9);
    lights(scene);
    const grp = buildGroup(rooms, o); scene.add(grp);
    const cam = new THREE.PerspectiveCamera(45, w / h, 1, 100000);
    frame(cam, null, rooms);
    r.render(scene, cam);
    const url = r.domElement.toDataURL('image/jpeg', 0.9);
    dispose(grp); r.dispose(); r.forceContextLoss && r.forceContextLoss();
    return url;
  },
};
function dispose(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); }); }

window.View3D = View3D;
window.dispatchEvent(new Event('view3d-ready'));

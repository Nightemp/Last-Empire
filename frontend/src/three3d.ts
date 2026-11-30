import * as THREE from 'three';
export { THREE };

// ---------- материалы и примитивы ----------
const mats = new Map<string, THREE.MeshLambertMaterial>();
export const M = (c: number, emi = 0) => {
  const k = c + ':' + emi;
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: c, emissive: emi }); mats.set(k, m); }
  return m;
};
export const box = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, emi = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c, emi));
  m.position.set(x, y + h / 2, z);
  return m;
};
export const cyl = (rt: number, rb: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 14, emi = 0) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), M(c, emi));
  m.position.set(x, y + h / 2, z);
  return m;
};
export const cone = (r: number, h: number, c: number, x = 0, y = 0, z = 0, seg = 8, emi = 0) => {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), M(c, emi));
  m.position.set(x, y + h / 2, z);
  return m;
};
export const ball = (r: number, c: number, x = 0, y = 0, z = 0, emi = 0) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), M(c, emi));
  m.position.set(x, y, z);
  return m;
};
const rng = (a: number) => () => {
  a |= 0; a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

// ---------- сцена и камера ----------
export function createStage(canvas: HTMLCanvasElement, bg: number, fog?: [number, number]) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  if (fog) scene.fog = new THREE.Fog(bg, fog[0], fog[1]);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 400);
  scene.add(new THREE.HemisphereLight(0xdbe8ff, 0x3a4630, 1.0));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.15);
  sun.position.set(30, 50, 20);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8899cc, 0.35);
  fill.position.set(-20, 20, -30);
  scene.add(fill);
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  return { renderer, scene, camera, dispose: () => { ro.disconnect(); renderer.dispose(); renderer.forceContextLoss(); } };
}

export class Cam {
  az = Math.PI / 4;
  el = 0.9;
  d = 36;
  target = new THREE.Vector3();
  constructor(public camera: THREE.PerspectiveCamera) {}
  apply() {
    const c = Math.cos(this.el);
    this.camera.position.set(
      this.target.x + Math.sin(this.az) * c * this.d,
      this.target.y + Math.sin(this.el) * this.d,
      this.target.z + Math.cos(this.az) * c * this.d,
    );
    this.camera.lookAt(this.target);
  }
}

export function bindGestures(
  el: HTMLElement, cam: Cam,
  o: { mode: 'pan' | 'rotate'; dmin: number; dmax: number; onTap: (x: number, y: number) => void },
) {
  const ptrs = new Map<number, { x: number; y: number }>();
  let moved = 0, t0 = 0, pinch = 0;
  const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const clampD = () => { cam.d = Math.min(o.dmax, Math.max(o.dmin, cam.d)); };
  const down = (e: PointerEvent) => {
    el.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) { moved = 0; t0 = performance.now(); }
    if (ptrs.size === 2) { pinch = dist(); moved += 99; }
  };
  const move = (e: PointerEvent) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (o.mode === 'pan') {
        const s = cam.d * 0.0018;
        cam.target.x += (-Math.cos(cam.az) * dx - Math.sin(cam.az) * dy) * s;
        cam.target.z += (Math.sin(cam.az) * dx - Math.cos(cam.az) * dy) * s;
      } else cam.az -= dx * 0.008;
    } else if (ptrs.size === 2) {
      const nd = dist();
      if (pinch) { cam.d *= pinch / nd; clampD(); }
      pinch = nd;
    }
  };
  const up = (e: PointerEvent) => {
    if (ptrs.size === 1 && moved < 10 && performance.now() - t0 < 500 && e.type === 'pointerup') o.onTap(e.clientX, e.clientY);
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = 0;
  };
  const wheel = (e: WheelEvent) => { e.preventDefault(); cam.d *= e.deltaY > 0 ? 1.1 : 0.9; clampD(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
  };
}

export function label(text: string, color = '#fff', sub = '') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 80;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,.85)';
  g.font = 'bold 30px system-ui, sans-serif';
  g.fillStyle = color;
  g.strokeText(text, 128, 34); g.fillText(text, 128, 34);
  if (sub) {
    g.font = '24px system-ui, sans-serif';
    g.fillStyle = '#ffd25a';
    g.strokeText(sub, 128, 68); g.fillText(sub, 128, 68);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true, fog: false }));
  s.scale.set(7.5, 2.4, 1);
  s.renderOrder = 10;
  return s;
}

export function disposeObj(o: THREE.Object3D) {
  o.traverse((c: any) => {
    if (c.geometry) c.geometry.dispose();
    if (c.isSprite) { c.material.map?.dispose(); c.material.dispose(); }
    else if (c.userData?.ownMat && c.material) c.material.dispose();
  });
}

export function animate(root: THREE.Object3D, t: number, dt: number) {
  root.traverse((o) => {
    const s = o.userData.spin;
    if (s) (o.rotation as any)[s.axis] += s.speed * dt;
    const w = o.userData.wave;
    if (w) o.rotation.y = Math.sin(t * 3 + o.id) * w;
  });
}

// ---------- местность ----------
export function buildTerrain(size: number) {
  const g = new THREE.Group();
  const seg = 96;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const g1 = new THREE.Color(0x2f5a34), g2 = new THREE.Color(0x4f8040);
  const dirt = new THREE.Color(0x6b5a3a), sand = new THREE.Color(0x8a8a5a);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = vnoise(x * 0.12, z * 0.12) * 0.65 + vnoise(x * 0.5, z * 0.5) * 0.35;
    c.copy(g1).lerp(g2, n);
    const m = vnoise(x * 0.07 + 50, z * 0.07 + 50);
    if (m > 0.72) c.lerp(dirt, (m - 0.72) * 2.2);
    const e = Math.max(Math.abs(x), Math.abs(z)) / (size / 2);
    if (e > 0.9) c.lerp(sand, Math.min(1, (e - 0.9) * 10));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2), M(0x1d4a6b));
  water.position.y = -0.15;
  g.add(water);
  const n = 110;
  const mt = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), M(0xffffff), n);
  mt.frustumCulled = false;
  const d = new THREE.Object3D();
  const col2 = new THREE.Color();
  const r = rng(11);
  for (let i = 0; i < n; i++) {
    const side = Math.floor(r() * 4);
    const t = (r() * 2 - 1) * size * 0.62;
    const off = (size / 2) * (1.04 + r() * 0.3);
    const x = side < 2 ? t : side === 2 ? -off : off;
    const z = side === 0 ? -off : side === 1 ? off : t;
    const h = 5 + r() * 9, rad = 3 + r() * 4;
    d.position.set(x, h / 2, z);
    d.scale.set(rad, h, rad);
    d.rotation.y = r() * 3;
    d.updateMatrix();
    mt.setMatrixAt(i, d.matrix);
    col2.setHex(0x4d5462 + Math.floor(r() * 0x2a) * 0x010101);
    mt.setColorAt(i, col2);
  }
  mt.instanceColor!.needsUpdate = true;
  g.add(mt);
  return g;
}

export function makeForest(size: number, count: number) {
  const r = rng(7);
  const pts: { x: number; z: number; s: number }[] = [];
  const half = size / 2 - 2;
  while (pts.length < count) {
    const x = (r() * 2 - 1) * half, z = (r() * 2 - 1) * half;
    if (vnoise(x * 0.09 + 9, z * 0.09 + 9) > 0.5 || r() < 0.08) pts.push({ x, z, s: 0.7 + r() * 0.8 });
  }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 6), M(0x5a3d22), count);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.7, 1.7, 7), M(0x2c6b3a), count);
  trunk.frustumCulled = false;
  crown.frustumCulled = false;
  const d = new THREE.Object3D();
  const update = (blk: { x: number; z: number; r: number }[]) => {
    pts.forEach((p, i) => {
      const hide = blk.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < b.r);
      const s = hide ? 0.0001 : p.s;
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(s);
      d.position.set(p.x, 0.45 * s, p.z); d.updateMatrix(); trunk.setMatrixAt(i, d.matrix);
      d.position.set(p.x, 1.4 * s, p.z); d.updateMatrix(); crown.setMatrixAt(i, d.matrix);
    });
    trunk.instanceMatrix.needsUpdate = true;
    crown.instanceMatrix.needsUpdate = true;
  };
  const group = new THREE.Group();
  group.add(trunk, crown);
  update([]);
  return { group, update };
}

// ---------- модели зданий ----------
const flag = (x: number, y: number, z: number, accent: number) => {
  const f = new THREE.Group();
  f.position.set(x, y, z);
  f.userData.wave = 0.25;
  f.add(box(0.6, 0.35, 0.03, accent, 0.3, 0, 0));
  return f;
};

export function hqModel(level: number, accent: number) {
  const g = new THREE.Group();
  g.add(box(4.6, 0.2, 4.6, 0x3a4252));
  const tiers = Math.min(5, 1 + Math.floor(level / 6));
  let y = 0.2, w = 2.6;
  for (let i = 0; i < tiers; i++) {
    g.add(box(w, 0.95, w, i % 2 ? 0x59637a : 0x6d778c, 0, y, 0));
    g.add(box(w + 0.14, 0.1, w + 0.14, accent, 0, y + 0.95, 0));
    g.add(box(w * 0.8, 0.14, w + 0.03, 0x9fd0ff, 0, y + 0.4, 0, 0x1a2a44));
    g.add(box(w + 0.03, 0.14, w * 0.8, 0x9fd0ff, 0, y + 0.4, 0, 0x1a2a44));
    y += 1.05; w -= 0.38;
  }
  const th = 1 + Math.min(level, 20) * 0.04;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(cyl(0.24, 0.28, th, 0x4b5468, sx * 1.95, 0.2, sz * 1.95, 10));
    g.add(cone(0.34, 0.4, accent, sx * 1.95, 0.2 + th, sz * 1.95, 10));
  }
  g.add(box(4.2, 0.45, 0.14, 0x56607a, 0, 0.2, 2.2));
  g.add(box(4.2, 0.45, 0.14, 0x56607a, 0, 0.2, -2.2));
  g.add(box(0.14, 0.45, 4.2, 0x56607a, 2.2, 0.2, 0));
  g.add(box(0.14, 0.45, 4.2, 0x56607a, -2.2, 0.2, 0));
  if (level >= 8) {
    const radar = new THREE.Group();
    radar.position.set(0, y, 0);
    radar.userData.spin = { axis: 'y', speed: 1.2 };
    radar.add(cyl(0.04, 0.04, 0.5, 0xcccccc, 0, 0, 0, 6));
    const dish = cone(0.45, 0.22, 0xdddddd, 0, 0.5, 0, 16);
    dish.rotation.x = Math.PI * 0.85;
    radar.add(dish);
    g.add(radar);
  }
  g.add(cyl(0.03, 0.03, 1.0, 0xdddddd, 1.95, 0.6 + th, 1.95, 6));
  g.add(flag(1.95, 0.6 + th + 0.7, 1.95, accent));
  return g;
}

function sawmillModel(level: number, accent: number) {
  const g = new THREE.Group();
  g.add(box(4.6, 0.12, 4.4, 0x4d4a3c));
  g.add(box(2.4, 1.1, 1.8, 0x8f6d40, -0.5, 0.12, -0.5));
  const roof = cone(1.9, 0.95, 0x5a3a22, -0.5, 1.22, -0.5, 4);
  roof.rotation.y = Math.PI / 4; roof.scale.z = 0.8;
  g.add(roof);
  g.add(box(0.5, 0.7, 0.06, 0x2b1d12, -1.3, 0.12, 0.42));
  const saw = new THREE.Group();
  saw.position.set(-0.3, 0.75, 0.5);
  saw.rotation.x = Math.PI / 2;
  const blade = cyl(0.5, 0.5, 0.05, 0xd0d6df, 0, -0.025, 0, 16);
  blade.userData.spin = { axis: 'y', speed: 4 };
  saw.add(blade);
  g.add(saw);
  const logs = 4 + Math.min(level, 10);
  for (let i = 0; i < logs; i++) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.5, 8), M(i % 2 ? 0x8a5a2b : 0x9b6a35));
    l.rotation.x = Math.PI / 2;
    l.position.set(1.4 + (i % 3) * 0.36, 0.3 + Math.floor(i / 3) * 0.32, 0.2);
    g.add(l);
  }
  g.add(box(1.2, 0.1, 0.5, 0xc9a36a, 1.6, 0.12, -1.5));
  g.add(cone(0.4, 1.1, 0x2c6b3a, -1.9, 0.5, 1.6, 7));
  g.add(cyl(0.07, 0.09, 0.5, 0x5a3d22, -1.9, 0.12, 1.6, 6));
  g.add(cyl(0.03, 0.03, 1.0, 0xdddddd, 1.9, 0.12, -1.8, 6));
  g.add(flag(1.9, 1.0, -1.8, accent));
  return g;
}

function mineModel(level: number, accent: number) {
  const g = new THREE.Group();
  const r = rng(level * 5 + 2);
  g.add(box(4.6, 0.12, 4.4, 0x4a4a46));
  g.add(cone(2.1, 2.1, 0x6b6f78, 0, 0.12, -0.5, 7));
  g.add(cone(1.2, 1.4, 0x7d818a, 1.5, 0.12, -0.3, 6));
  g.add(box(0.9, 0.8, 0.12, 0x0b0b0b, 0, 0.12, 1.4));
  g.add(box(0.12, 0.95, 0.14, 0x8f6d40, -0.55, 0.12, 1.46));
  g.add(box(0.12, 0.95, 0.14, 0x8f6d40, 0.55, 0.12, 1.46));
  g.add(box(1.3, 0.12, 0.14, 0x8f6d40, 0, 1.0, 1.46));
  g.add(box(0.1, 0.04, 1.2, 0x333333, -0.25, 0.12, 2.0));
  g.add(box(0.1, 0.04, 1.2, 0x333333, 0.25, 0.12, 2.0));
  g.add(box(0.7, 0.35, 0.5, 0x777f8a, 0, 0.2, 1.9));
  g.add(box(0.14, 2.0, 0.14, 0x8f6d40, -1.9, 0.12, 0.6));
  g.add(box(0.14, 2.0, 0.14, 0x8f6d40, -1.9, 0.12, 1.4));
  g.add(box(0.14, 0.14, 0.94, 0x8f6d40, -1.9, 2.0, 1.0));
  const wheel = new THREE.Group();
  wheel.position.set(-1.9, 2.07, 1.0);
  wheel.rotation.z = Math.PI / 2;
  const wm = cyl(0.4, 0.4, 0.08, 0x444444, 0, -0.04, 0, 14);
  wm.userData.spin = { axis: 'y', speed: 2 };
  wheel.add(wm);
  g.add(wheel);
  const ore = 3 + Math.min(level, 10);
  for (let i = 0; i < ore; i++) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), M(i % 3 ? 0xa7b0bd : 0xd4a937));
    m.position.set(1.0 + r() * 1.2, 0.3, 1.2 + r() * 0.9);
    m.rotation.set(r() * 3, r() * 3, 0);
    g.add(m);
  }
  g.add(cyl(0.03, 0.03, 1.0, 0xdddddd, 1.9, 0.12, -1.8, 6));
  g.add(flag(1.9, 1.0, -1.8, accent));
  return g;
}

function powerModel(level: number, accent: number) {
  const g = new THREE.Group();
  g.add(box(4.6, 0.12, 4.4, 0x474c58));
  const towers: [number, number][] = [[-1.0, -0.7], [1.0, -0.7]];
  if (level >= 6) towers.push([0, -1.7]);
  for (const [x, z] of towers) {
    g.add(cyl(0.55, 0.85, 1.9, 0x9ea4ae, x, 0.12, z, 18));
    g.add(cyl(0.58, 0.58, 0.1, 0x4aa3ff, x, 2.0, z, 18, 0x2a6bd0));
    g.add(ball(0.35, 0xe8eef5, x, 2.5, z));
    g.add(ball(0.25, 0xe8eef5, x + 0.2, 2.9, z));
  }
  g.add(cyl(0.2, 0.26, 2.7, 0x6a6f78, 1.9, 0.12, 0.4, 10));
  g.add(cyl(0.21, 0.21, 0.25, 0xc03030, 1.9, 2.2, 0.4, 10));
  g.add(box(2.8, 0.95, 1.2, 0x59607a, -0.2, 0.12, 1.3));
  g.add(box(3.0, 0.1, 1.4, 0x3d4356, -0.2, 1.07, 1.3));
  g.add(box(2.2, 0.18, 1.22, 0xffd25a, -0.2, 0.5, 1.3, 0x7a5a10));
  g.add(box(0.12, 2.2, 0.12, 0x8d96a3, -2.0, 0.12, -1.5));
  g.add(box(1.0, 0.08, 0.08, 0x8d96a3, -2.0, 1.9, -1.5));
  g.add(box(0.7, 0.08, 0.08, 0x8d96a3, -2.0, 1.5, -1.5));
  const bat = Math.min(4, 1 + Math.floor(level / 4));
  for (let i = 0; i < bat; i++) g.add(cyl(0.22, 0.22, 0.6, 0x3a6aa0, 1.9, 0.12, 1.0 + i * 0.5, 10, 0x102040));
  g.add(cyl(0.03, 0.03, 1.0, 0xdddddd, -1.9, 0.12, 1.9, 6));
  g.add(flag(-1.9, 1.0, 1.9, accent));
  return g;
}

function warehouseModel(level: number, accent: number) {
  const g = new THREE.Group();
  g.add(box(4.6, 0.12, 4.2, 0x4a4f58));
  g.add(box(3.0, 1.3, 2.0, 0x717c8d, 0, 0.12, -0.6));
  g.add(box(3.2, 0.14, 2.2, 0x485162, 0, 1.42, -0.6));
  g.add(box(3.02, 0.1, 2.02, accent, 0, 1.0, -0.6));
  g.add(box(1.1, 0.95, 0.06, 0x2a303a, 0, 0.12, 0.42));
  if (level >= 5) {
    g.add(cyl(0.5, 0.5, 1.8, 0x8a93a2, 1.85, 0.12, -1.2, 14));
    g.add(cone(0.55, 0.3, 0x5a6372, 1.85, 1.92, -1.2, 14));
  }
  const n = 3 + Math.min(level, 10);
  for (let i = 0; i < n; i++) {
    g.add(box(0.5, 0.5, 0.5, i % 2 ? 0xa0793a : 0xb0893f, -1.8 + (i % 4) * 0.55, 0.12 + Math.floor(i / 8) * 0.5, 1.3 + Math.floor((i % 8) / 4) * 0.55));
  }
  for (let i = 0; i < 3; i++) g.add(cyl(0.18, 0.18, 0.45, 0x3a5a8a, 1.5, 0.12, 1.1 + i * 0.4, 10));
  return g;
}

function barracksModel(level: number, accent: number) {
  const g = new THREE.Group();
  g.add(box(4.8, 0.12, 4.0, 0x4a5046));
  g.add(box(3.4, 1.0, 1.5, 0x5d7552, 0, 0.12, -0.9));
  g.add(box(3.6, 0.16, 1.7, 0x3d4d38, 0, 1.12, -0.9));
  let top = 1.28;
  if (level >= 10) {
    g.add(box(2.8, 0.8, 1.3, 0x55694c, 0, 1.28, -0.9));
    g.add(box(3.0, 0.14, 1.5, 0x3d4d38, 0, 2.08, -0.9));
    top = 2.22;
  }
  g.add(box(0.7, 0.75, 0.06, 0x1d221a, 0, 0.12, -0.12));
  for (const x of [-1.2, 1.2]) g.add(box(0.5, 0.35, 0.06, 0xffd25a, x, 0.5, -0.12, 0x7a5a10));
  g.add(cyl(0.03, 0.03, 1.0, 0xdddddd, 1.5, top, -0.9, 6));
  g.add(flag(1.5, top + 0.65, -0.9, accent));
  for (let i = 0; i < 3; i++) {
    const x = -1.2 + i * 0.45;
    g.add(cyl(0.06, 0.06, 0.7, 0x8f6d40, x, 0.12, 1.1, 6));
    g.add(ball(0.1, 0xc9a36a, x, 0.9, 1.1));
  }
  const bags = 4 + Math.min(level, 10);
  for (let i = 0; i < bags; i++) g.add(box(0.32, 0.17, 0.2, 0xb59a6a, 0.3 + (i % 8) * 0.3, 0.12 + Math.floor(i / 8) * 0.17, 1.5));
  const tent = cone(0.8, 0.9, 0x6a7a55, -1.7, 0.12, 1.5, 4);
  tent.rotation.y = Math.PI / 4;
  g.add(tent);
  return g;
}

export function buildingModel(type: string, level: number, accent = 0xd4a937) {
  switch (type) {
    case 'sawmill': return sawmillModel(level, accent);
    case 'mine': return mineModel(level, accent);
    case 'powerplant': return powerModel(level, accent);
    case 'warehouse': return warehouseModel(level, accent);
    case 'barracks': return barracksModel(level, accent);
    default: return hqModel(level, accent);
  }
}

export function constructionModel() {
  const g = new THREE.Group();
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(4.4, 3.2, 4.4)),
    new THREE.LineBasicMaterial({ color: 0xffd25a }),
  );
  edges.position.y = 1.6;
  edges.userData.ownMat = true;
  g.add(edges);
  g.add(box(0.2, 3.6, 0.2, 0xe0a020, 2.3, 0, -2.3));
  const arm = new THREE.Group();
  arm.position.set(2.3, 3.6, -2.3);
  arm.userData.spin = { axis: 'y', speed: 0.7 };
  arm.add(box(3.6, 0.15, 0.15, 0xe0a020, -1.6, 0, 0));
  arm.add(cyl(0.02, 0.02, 1.2, 0x333333, -3.0, -1.2, 0, 4));
  g.add(arm);
  return g;
}

// ---------- лагерь бота ----------
export function campModel(power: number) {
  const tier = power >= 1500 ? 3 : power >= 700 ? 2 : power >= 250 ? 1 : 0;
  const g = new THREE.Group();
  const r = rng(Math.round(power));
  g.add(cyl(2.4, 2.5, 0.12, 0x3b2e22, 0, 0, 0, 24));
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (Math.abs(a - Math.PI / 2) < 0.35) continue;
    const x = Math.cos(a) * 2.1, z = Math.sin(a) * 2.1, h = 0.9 + r() * 0.3;
    g.add(cyl(0.07, 0.1, h, 0x5a3d22, x, 0.12, z, 6));
    g.add(cone(0.1, 0.22, 0x5a3d22, x, 0.12 + h, z, 6));
  }
  const tents = 2 + tier;
  for (let i = 0; i < tents; i++) {
    const a = (i / tents) * Math.PI * 2 + 0.4, rad = 0.9 + r() * 0.4;
    g.add(cone(0.55, 0.8, i % 2 ? 0x7a2e2e : 0x4a3a2a, Math.cos(a) * rad, 0.12, Math.sin(a) * rad - 0.2, 5));
  }
  g.add(cyl(0.2, 0.25, 0.1, 0x2a2a2a, 0, 0.12, 0.3));
  g.add(cone(0.15, 0.4, 0xff8a2a, 0, 0.22, 0.3, 6, 0xaa4a10));
  g.add(cyl(0.04, 0.04, 1.8, 0x333333, 0, 0.12, -1.3, 6));
  g.add(flag(0, 1.55, -1.3, 0xb02a2a));
  const tower = (x: number, z: number) => {
    for (const dx of [-0.25, 0.25]) for (const dz of [-0.25, 0.25]) g.add(box(0.08, 1.4, 0.08, 0x5a3d22, x + dx, 0.12, z + dz));
    g.add(box(0.7, 0.4, 0.7, 0x6a4a2a, x, 1.5, z));
    g.add(cone(0.55, 0.4, 0x7a1e1e, x, 1.9, z, 4));
  };
  if (tier >= 1) tower(-1.6, -1.2);
  if (tier >= 2) tower(1.6, -1.2);
  if (tier >= 3) {
    g.add(box(1.4, 1.6, 1.4, 0x3a2a2a, 0, 0.12, -0.3));
    const roof = cone(1.1, 0.8, 0x7a1e1e, 0, 1.72, -0.3, 4);
    roof.rotation.y = Math.PI / 4;
    g.add(roof);
  }
  return g;
}

// ---------- техника ----------
export function tankModel(c: number) {
  const g = new THREE.Group();
  g.add(box(0.5, 0.2, 0.85, c, 0, 0.08, 0));
  g.add(box(0.14, 0.2, 0.95, 0x222831, -0.32, 0, 0));
  g.add(box(0.14, 0.2, 0.95, 0x222831, 0.32, 0, 0));
  g.add(box(0.34, 0.14, 0.36, c, 0, 0.28, -0.05));
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 8), M(0x2a2a2a));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.35, 0.4);
  g.add(barrel);
  return g;
}

export function marchGroup(mine: boolean) {
  const c = mine ? 0xd4a937 : 0x7f9ccc;
  const g = new THREE.Group();
  const inner = new THREE.Group();
  for (const [x, z] of [[0, 0.9], [-0.6, 0], [0.6, 0]]) {
    const t = tankModel(c);
    t.position.set(x, 0, z);
    inner.add(t);
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.45 + i * 0.3;
    inner.add(cyl(0.06, 0.07, 0.28, 0x3a4a3a, x, 0, -0.9, 6));
    inner.add(ball(0.07, 0xc9a36a, x, 0.35, -0.9));
  }
  inner.scale.setScalar(1.5);
  g.add(inner);
  return g;
}
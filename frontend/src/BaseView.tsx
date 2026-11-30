import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import * as T from './three3d';

const SLOT: Record<string, [number, number]> = {
  hq: [0, 0], sawmill: [-6.5, -3.8], mine: [6.5, -3.8],
  powerplant: [6.5, 4.2], warehouse: [-6.5, 4.2], barracks: [0, 6.4],
};

export default function BaseView({ buildings, selected, onSelect }: { buildings: any[]; selected: string; onSelect: (t: string) => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const ctl = useRef<any>(null);
  const cb = useRef(onSelect);
  cb.current = onSelect;
  const [fail, setFail] = useState('');

  useEffect(() => {
    const canvas = cv.current!;
    let st: ReturnType<typeof T.createStage>;
    try { st = T.createStage(canvas, 0x16233a, [60, 130]); } catch { setFail('3D недоступно на этом устройстве'); return; }
    const { renderer, scene, camera } = st;
    const cam = new T.Cam(camera);
    cam.d = 30; cam.el = 0.85; cam.az = 0.7;
    cam.target.set(0, 0.8, 0);

    scene.add(T.buildTerrain(80));
    const forest = T.makeForest(80, 300);
    forest.update([{ x: 0, z: 0, r: 15 }]);
    scene.add(forest.group);

    const root = new THREE.Group();
    scene.add(root);
    root.add(T.box(19.5, 0.1, 18, 0x4b5160, 0, 0, 0));
    root.add(T.box(19.5, 0.02, 1.2, 0x2a2e38, 0, 0.1, 0));
    root.add(T.box(1.2, 0.02, 18, 0x2a2e38, 0, 0.1, 0));
    const wallC = 0x5a6578;
    root.add(T.box(21.5, 0.9, 0.5, wallC, 0, 0, -9.7));
    root.add(T.box(0.5, 0.9, 19.4, wallC, -10.5, 0, 0));
    root.add(T.box(0.5, 0.9, 19.4, wallC, 10.5, 0, 0));
    root.add(T.box(8.5, 0.9, 0.5, wallC, -6.25, 0, 9.7));
    root.add(T.box(8.5, 0.9, 0.5, wallC, 6.25, 0, 9.7));
    const towerAt = (x: number, z: number) => {
      root.add(T.cyl(0.9, 1.0, 2.0, 0x4b5468, x, 0, z, 12));
      root.add(T.cone(1.1, 0.7, 0xd4a937, x, 2.0, z, 12));
    };
    for (const [x, z] of [[-10.5, -9.7], [10.5, -9.7], [-10.5, 9.7], [10.5, 9.7], [-2.2, 9.7], [2.2, 9.7]]) towerAt(x, z);
    for (let i = 0; i < 3; i++) {
      const tk = T.tankModel(0x5f7a52);
      tk.position.set(-8 + i * 1.8, 0.1, -8.2);
      tk.scale.setScalar(1.8);
      root.add(tk);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.7, 3.0, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd25a, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.2;
    ring.visible = false;
    scene.add(ring);

    const holders = new Map<string, any>();
    const pickables: THREE.Object3D[] = [];

    const update = (bs: any[]) => {
      for (const b of bs) {
        const slot = SLOT[b.type];
        if (!slot) continue;
        let h = holders.get(b.type);
        if (!h) {
          const group = new THREE.Group();
          group.position.set(slot[0], 0.1, slot[1]);
          const pick = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
          pick.position.y = 2;
          pick.userData = { type: b.type, ownMat: true };
          group.add(pick);
          pickables.push(pick);
          root.add(group);
          h = { group, model: null, level: -1, construct: null };
          holders.set(b.type, h);
        }
        if (h.level !== b.level) {
          if (h.model) { h.group.remove(h.model); T.disposeObj(h.model); }
          h.model = T.buildingModel(b.type, b.level);
          h.group.add(h.model);
          h.level = b.level;
        }
        if (b.upgradeEndsAt && !h.construct) { h.construct = T.constructionModel(); h.group.add(h.construct); }
        if (!b.upgradeEndsAt && h.construct) { h.group.remove(h.construct); T.disposeObj(h.construct); h.construct = null; }
      }
    };
    const select = (type: string) => {
      const slot = SLOT[type];
      ring.visible = !!slot;
      if (slot) { ring.position.x = slot[0]; ring.position.z = slot[1]; }
    };
    ctl.current = { update, select };

    const ray = new THREE.Raycaster();
    const v2 = new THREE.Vector2();
    const unbind = T.bindGestures(canvas, cam, {
      mode: 'rotate', dmin: 16, dmax: 44,
      onTap: (cx, cy) => {
        const r = canvas.getBoundingClientRect();
        v2.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(v2, camera);
        const hit = ray.intersectObjects(pickables, false)[0];
        if (hit) cb.current(hit.object.userData.type);
      },
    });

    let raf = 0, last = performance.now();
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      cam.apply();
      ring.scale.setScalar(1 + 0.06 * Math.sin(t / 220));
      T.animate(root, t / 1000, dt);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      unbind();
      ctl.current = null;
      scene.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); });
      st.dispose();
    };
  }, []);

  useEffect(() => { ctl.current?.update(buildings); }, [buildings]);
  useEffect(() => { ctl.current?.select(selected); }, [selected]);

  if (fail) return <div className="card sub">{fail}</div>;
  return <canvas ref={cv} className="stage" />;
}
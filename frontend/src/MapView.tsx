import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { api } from './api';
import * as T from './three3d';

const CELL = 2.4, W = 40, SIZE = CELL * W, HALF = SIZE / 2;
const wx = (v: number) => (v + 0.5) * CELL - HALF;
const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function MapView({ onChange }: { onChange: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const ctl = useRef<any>(null);
  const world = useRef<any>(null);
  const offset = useRef(0);
  const lastBattle = useRef(0);
  const [sel, setSel] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [report, setReport] = useState<any>(null);
  const [fail, setFail] = useState('');
  const [, tick] = useState(0);

  useEffect(() => {
    const canvas = cv.current!;
    let st: ReturnType<typeof T.createStage>;
    try { st = T.createStage(canvas, 0x16233a, [90, 190]); } catch { setFail('3D недоступно на этом устройстве'); return; }
    const { renderer, scene, camera } = st;
    const cam = new T.Cam(camera);
    cam.d = 36; cam.el = 0.9;
    scene.add(T.buildTerrain(SIZE));
    const forest = T.makeForest(SIZE, 520);
    scene.add(forest.group);
    const root = new THREE.Group();
    scene.add(root);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.8, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.2;
    ring.visible = false;
    scene.add(ring);

    const objs = new Map<string, any>();
    const marches = new Map<number, any>();
    const pickables: THREE.Object3D[] = [];
    let selKey: string | null = null;
    let azTarget = cam.az;
    let sigAll = '';

    const removeObj = (key: string) => {
      const o = objs.get(key);
      if (!o) return;
      root.remove(o.group);
      const i = pickables.indexOf(o.pick);
      if (i >= 0) pickables.splice(i, 1);
      T.disposeObj(o.group);
      objs.delete(key);
    };

    const select = (key: string | null) => {
      selKey = key;
      const o = key ? objs.get(key) : null;
      ring.visible = !!o;
      if (o) { ring.position.x = o.x; ring.position.z = o.z; }
      setSel(o ? o.data : null);
    };

    const upsert = (
      seen: Set<string>, key: string, gx: number, gy: number, sig: string, lsig: string,
      make: () => THREE.Object3D, lab: () => THREE.Sprite, data: any, h: number,
    ) => {
      seen.add(key);
      let o = objs.get(key);
      if (o && o.sig !== sig) { removeObj(key); o = undefined; }
      if (!o) {
        const group = new THREE.Group();
        group.position.set(wx(gx), 0, wx(gy));
        group.add(make());
        const pick = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 3, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
        pick.position.y = 1.5;
        pick.userData = { key, ownMat: true };
        group.add(pick);
        pickables.push(pick);
        const label = lab();
        label.position.set(0, h, 0);
        group.add(label);
        root.add(group);
        o = { group, pick, label, sig, lsig, key, x: wx(gx), z: wx(gy) };
        objs.set(key, o);
      } else if (o.lsig !== lsig) {
        o.group.remove(o.label);
        T.disposeObj(o.label);
        o.label = lab();
        o.label.position.set(0, h, 0);
        o.group.add(o.label);
        o.lsig = lsig;
      }
      o.data = data;
    };

    const sync = (w: any) => {
      const seen = new Set<string>();
      for (const p of w.players) {
        const me = p.id === w.me.id;
        upsert(
          seen, 'p' + p.id, p.x, p.y, `${p.level}:${me}`, `${p.name}|${p.power}|${p.shield}`,
          () => { const m = T.hqModel(p.level, me ? 0xd4a937 : 0x3b82f6); m.scale.setScalar(0.42); return m; },
          () => T.label(`${p.name} · ${p.level}`, me ? '#ffd25a' : '#9ec5ff', `Сила ${p.power}${p.shield ? ' · щит' : ''}`),
          { type: 'player', ...p }, 3.4,
        );
      }
      for (const c of w.camps) {
        const tier = c.power >= 1500 ? 3 : c.power >= 700 ? 2 : c.power >= 250 ? 1 : 0;
        upsert(
          seen, 'c' + c.id, c.x, c.y, `${c.power}`, `${c.power}`,
          () => { const m = T.campModel(c.power); m.scale.setScalar(0.5 + tier * 0.08); return m; },
          () => T.label(c.name, '#ff9a9a', `Сила ${c.power}`),
          { type: 'camp', ...c }, 2.8,
        );
      }
      for (const k of [...objs.keys()]) if (!seen.has(k)) removeObj(k);
      const sg = [...seen].sort().join(',');
      if (sg !== sigAll) {
        sigAll = sg;
        forest.update([...objs.values()].map((o) => ({ x: o.x, z: o.z, r: 3 })));
      }
      if (selKey) { if (objs.has(selKey)) setSel(objs.get(selKey).data); else select(null); }

      const mseen = new Set<number>();
      for (const m of w.marches) {
        mseen.add(m.id);
        let o = marches.get(m.id);
        if (o && o.back !== m.back) { scene.remove(o.group, o.line); T.disposeObj(o.group); T.disposeObj(o.line); marches.delete(m.id); o = undefined; }
        if (!o) {
          const group = T.marchGroup(m.mine);
          scene.add(group);
          const line = new THREE.Line(
            new THREE.BufferGeometry(),
            new THREE.LineBasicMaterial({ color: m.mine ? 0xffd25a : 0x9fb2cc, transparent: true, opacity: 0.7 }),
          );
          line.userData.ownMat = true;
          scene.add(line);
          o = { group, line, back: m.back };
          marches.set(m.id, o);
        }
        o.data = m;
        o.line.geometry.setFromPoints([new THREE.Vector3(wx(m.ax), 0.15, wx(m.ay)), new THREE.Vector3(wx(m.bx), 0.15, wx(m.by))]);
      }
      for (const [id, o] of [...marches]) if (!mseen.has(id)) { scene.remove(o.group, o.line); T.disposeObj(o.group); T.disposeObj(o.line); marches.delete(id); }
    };

    ctl.current = {
      sync, select,
      center: (gx: number, gy: number) => cam.target.set(wx(gx), 0, wx(gy)),
      rotate: () => { azTarget += Math.PI / 2; },
      zoom: (f: number) => { cam.d = Math.min(80, Math.max(14, cam.d * f)); },
    };

    const ray = new THREE.Raycaster();
    const v2 = new THREE.Vector2();
    const unbind = T.bindGestures(canvas, cam, {
      mode: 'pan', dmin: 14, dmax: 80,
      onTap: (cx, cy) => {
        const r = canvas.getBoundingClientRect();
        v2.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(v2, camera);
        const hit = ray.intersectObjects(pickables, false)[0];
        select(hit ? hit.object.userData.key : null);
        setMsg('');
      },
    });

    let raf = 0, last = performance.now();
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      cam.az += (azTarget - cam.az) * Math.min(1, dt * 8);
      cam.target.x = Math.max(-HALF, Math.min(HALF, cam.target.x));
      cam.target.z = Math.max(-HALF, Math.min(HALF, cam.target.z));
      cam.apply();
      ring.scale.setScalar(1 + 0.08 * Math.sin(t / 200));
      const now = Date.now() + offset.current;
      marches.forEach((o) => {
        const m = o.data;
        if (!m) return;
        const p = Math.min(1, Math.max(0, (now - m.t0) / (m.t1 - m.t0)));
        o.group.position.set(wx(m.ax + (m.bx - m.ax) * p), 0.1 + Math.abs(Math.sin(now / 180)) * 0.03, wx(m.ay + (m.by - m.ay) * p));
        const dx = wx(m.bx) - wx(m.ax), dz = wx(m.by) - wx(m.ay);
        if (dx || dz) o.group.rotation.y = Math.atan2(dx, dz);
      });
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

  useEffect(() => {
    let alive = true;
    let prevBack: boolean | null | undefined;
    const poll = () =>
      api('/world')
        .then((w) => {
          if (!alive) return;
          offset.current = w.serverTime - Date.now();
          const first = !world.current;
          world.current = w;
          ctl.current?.sync(w);
          if (first) ctl.current?.center(w.me.x, w.me.y);
          const my = w.marches.find((m: any) => m.mine);
          const cur = my ? my.back : null;
          if (prevBack !== undefined && prevBack !== cur) {
            onChange();
            api('/battles').then((bs) => {
              if (alive && bs[0] && bs[0].id !== lastBattle.current) { lastBattle.current = bs[0].id; setReport(bs[0]); }
            }).catch(() => {});
          }
          prevBack = cur;
        })
        .catch((e) => alive && setMsg(e.message));
    api('/battles').then((bs) => { if (bs[0]) lastBattle.current = bs[0].id; }).catch(() => {});
    poll();
    const a = setInterval(poll, 2000);
    const b = setInterval(() => tick((n) => n + 1), 1000);
    return () => { alive = false; clearInterval(a); clearInterval(b); };
  }, []);

  const go = () => {
    if (!sel) return;
    setMsg('');
    api('/world/attack', 'POST', { targetType: sel.type, targetId: sel.id })
      .then((r) => { setMsg(`Армия выступила, в пути ${fmt(r.secs * 1000)}`); onChange(); })
      .catch((e) => setMsg(e.message));
  };

  if (fail) return <div className="card sub">{fail}</div>;
  const w = world.current;
  const my = w ? w.marches.find((m: any) => m.mine) : null;
  const now = Date.now() + offset.current;

  return (
    <>
      <canvas ref={cv} className="stage" />
      <div className="row" style={{ margin: '8px 0' }}>
        <button onClick={() => ctl.current?.zoom(0.8)}>+</button>
        <button onClick={() => ctl.current?.zoom(1.25)}>−</button>
        <button onClick={() => ctl.current?.rotate()}>Поворот</button>
        <button onClick={() => w && ctl.current?.center(w.me.x, w.me.y)}>Моя база</button>
      </div>
      {my && <div className="card sub gold">{my.back ? 'Армия возвращается' : 'Армия идёт в поход'}: {fmt(my.t1 - now)}</div>}
      {report && (
        <div className={'card ' + (report.win ? 'win' : 'lose')} onClick={() => setReport(null)}>
          <b>{report.win ? 'Победа в походе!' : 'Поражение в походе'}</b>
          <div className="sub">Сила {report.myPower} против {report.enemyPower}</div>
          {report.win && <div className="sub">Добыча: {report.rewardGold} золота, {report.rewardMetal} металла (приедет с армией)</div>}
        </div>
      )}
      <div className="card">
        {sel ? (
          <>
            <div className="row">
              <b>{sel.name}</b>
              <span className="lvl">{sel.type === 'camp' ? 'Лагерь бота' : `Игрок · ур. ${sel.level}`}</span>
            </div>
            <div className="sub">Сила: {sel.power}</div>
            {sel.type === 'player' && w && sel.id === w.me.id ? (
              <div className="sub">Это ваша база{sel.shield ? ' · под защитой новичка' : ''}</div>
            ) : sel.shield ? (
              <div className="sub">Игрок под защитой новичка</div>
            ) : (
              <button onClick={go}>Атаковать всей армией</button>
            )}
          </>
        ) : (
          <div className="sub">Двигайте карту пальцем, щипком меняйте масштаб. Тапните по лагерю (красный) или базе игрока (синяя), чтобы выбрать цель.</div>
        )}
        {msg && <div className="sub gold">{msg}</div>}
      </div>
    </>
  );
}
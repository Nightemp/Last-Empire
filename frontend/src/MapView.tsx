import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const T = 48;
const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const label = (g: CanvasRenderingContext2D, t: string, x: number, y: number, c: string) => {
  g.fillStyle = c;
  g.font = '12px system-ui';
  g.textAlign = 'center';
  g.fillText(t, x, y);
};

export default function MapView({ onChange }: { onChange: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const world = useRef<any>(null);
  const offset = useRef(0);
  const cam = useRef({ x: 0, y: 0, z: 0.7 });
  const centered = useRef(false);
  const selRef = useRef<any>(null);
  const prevMine = useRef(-1);
  const drag = useRef<any>(null);
  const [sel, setSel] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [, tick] = useState(0);

  const center = () => {
    const w = world.current, c = cv.current;
    if (!w || !c) return;
    const r = c.getBoundingClientRect();
    cam.current.x = (w.me.x + 0.5) * T - r.width / 2 / cam.current.z;
    cam.current.y = (w.me.y + 0.5) * T - r.height / 2 / cam.current.z;
  };

  const loadWorld = () =>
    api('/world')
      .then((w) => {
        world.current = w;
        offset.current = w.serverTime - Date.now();
        if (!centered.current) { centered.current = true; center(); }
        const mine = w.marches.filter((m: any) => m.mine).length;
        if (prevMine.current !== -1 && prevMine.current !== mine) onChange();
        prevMine.current = mine;
      })
      .catch((e) => setMsg(e.message));

  useEffect(() => {
    loadWorld();
    const a = setInterval(loadWorld, 2000);
    const b = setInterval(() => tick((n) => n + 1), 1000);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = cv.current;
      const w = world.current;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        const r = c.getBoundingClientRect();
        if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
        const g = c.getContext('2d')!;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = '#0b1220';
        g.fillRect(0, 0, r.width, r.height);
        if (w) {
          const { x, y, z } = cam.current;
          const now = Date.now() + offset.current;
          g.save();
          g.scale(z, z);
          g.translate(-x, -y);
          g.fillStyle = '#16231b';
          g.fillRect(0, 0, w.w * T, w.w * T);
          g.strokeStyle = '#1f3226';
          g.lineWidth = 1;
          for (let i = 0; i <= w.w; i++) {
            g.beginPath(); g.moveTo(i * T, 0); g.lineTo(i * T, w.w * T); g.stroke();
            g.beginPath(); g.moveTo(0, i * T); g.lineTo(w.w * T, i * T); g.stroke();
          }
          for (const m of w.marches) {
            g.strokeStyle = m.mine ? 'rgba(212,169,55,.6)' : 'rgba(150,170,200,.4)';
            g.setLineDash([6, 6]);
            g.beginPath();
            g.moveTo((m.ax + 0.5) * T, (m.ay + 0.5) * T);
            g.lineTo((m.bx + 0.5) * T, (m.by + 0.5) * T);
            g.stroke();
            g.setLineDash([]);
          }
          for (const c2 of w.camps) {
            const cx = (c2.x + 0.5) * T, cy = (c2.y + 0.5) * T;
            g.fillStyle = '#8b2e2e';
            g.beginPath(); g.moveTo(cx, cy - 18); g.lineTo(cx + 18, cy + 14); g.lineTo(cx - 18, cy + 14); g.closePath(); g.fill();
            label(g, String(c2.power), cx, cy + 30, '#e6a0a0');
          }
          for (const p of w.players) {
            const cx = (p.x + 0.5) * T, cy = (p.y + 0.5) * T;
            const mine = p.id === w.me.id;
            g.fillStyle = mine ? '#d4a937' : '#2e5f9e';
            g.fillRect(cx - 16, cy - 16, 32, 32);
            g.fillStyle = '#0a0e17';
            g.fillRect(cx - 6, cy - 6, 12, 12);
            label(g, `${p.name} · ${p.level}`, cx, cy + 30, mine ? '#d4a937' : '#9ab8e0');
          }
          for (const m of w.marches) {
            const p = Math.min(1, Math.max(0, (now - m.t0) / (m.t1 - m.t0)));
            const px = (m.ax + (m.bx - m.ax) * p + 0.5) * T;
            const py = (m.ay + (m.by - m.ay) * p + 0.5) * T;
            g.fillStyle = m.mine ? (m.back ? '#a8892e' : '#ffd25a') : '#9fb2cc';
            g.beginPath(); g.arc(px, py, 7, 0, Math.PI * 2); g.fill();
          }
          const s = selRef.current;
          if (s) {
            g.strokeStyle = '#fff';
            g.lineWidth = 2;
            g.strokeRect(s.x * T + 2, s.y * T + 2, T - 4, T - 4);
          }
          g.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const tap = (e: React.PointerEvent) => {
    const w = world.current, c = cv.current;
    if (!w || !c) return;
    const r = c.getBoundingClientRect();
    const gx = Math.floor((e.clientX - r.left) / cam.current.z / T + cam.current.x / T);
    const gy = Math.floor((e.clientY - r.top) / cam.current.z / T + cam.current.y / T);
    const camp = w.camps.find((o: any) => o.x === gx && o.y === gy);
    const pl = w.players.find((o: any) => o.x === gx && o.y === gy);
    const s = camp ? { ...camp, type: 'camp' } : pl ? { ...pl, type: 'player' } : null;
    selRef.current = s;
    setSel(s);
    setMsg('');
  };

  const zoom = (f: number) => { cam.current.z = Math.min(1.6, Math.max(0.35, cam.current.z * f)); };

  const go = () => {
    if (!sel) return;
    setMsg('');
    api('/world/attack', 'POST', { targetType: sel.type, targetId: sel.id })
      .then((r) => { setMsg(`Армия выступила, в пути ${fmt(r.secs * 1000)}`); loadWorld(); onChange(); })
      .catch((e) => setMsg(e.message));
  };

  const w = world.current;
  const my = w ? w.marches.find((m: any) => m.mine) : null;
  const now = Date.now() + offset.current;

  return (
    <>
      <canvas
        ref={cv}
        className="map"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { sx: e.clientX, sy: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
          if (Math.hypot(dx, dy) > 6) d.moved = true;
          cam.current.x = d.cx - dx / cam.current.z;
          cam.current.y = d.cy - dy / cam.current.z;
        }}
        onPointerUp={(e) => {
          if (drag.current && !drag.current.moved) tap(e);
          drag.current = null;
        }}
      />
      <div className="row" style={{ margin: '8px 0' }}>
        <button onClick={() => zoom(1.25)}>+</button>
        <button onClick={() => zoom(0.8)}>−</button>
        <button onClick={center}>Моя база</button>
      </div>
      {my && (
        <div className="card sub gold">
          {my.back ? 'Армия возвращается' : 'Армия идёт в поход'}: {fmt(my.t1 - now)}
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
              <div className="sub">Это ваша база</div>
            ) : (
              <button onClick={go}>Атаковать всей армией</button>
            )}
          </>
        ) : (
          <div className="sub">Тапните по лагерю (красный) или базе игрока (синяя), чтобы выбрать цель.</div>
        )}
        {msg && <div className="sub gold">{msg}</div>}
      </div>
    </>
  );
}
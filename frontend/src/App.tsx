import { useCallback, useEffect, useState } from 'react';
import { api, tg } from './api';
import MapView from './MapView';
import BaseView from './BaseView';

const RES: [string, string][] = [['wood', 'Дерево'], ['metal', 'Металл'], ['gold', 'Золото'], ['energy', 'Энергия'], ['crystals', 'Кристаллы']];
const LABEL: Record<string, string> = Object.fromEntries(RES);
const TABS: [string, string][] = [['base', 'База'], ['army', 'Армия'], ['map', 'Карта'], ['battle', 'Бой'], ['shop', 'Магазин'], ['profile', 'Профиль']];
const fmtCost = (c: Record<string, number>) => Object.entries(c).map(([k, v]) => `${v} ${LABEL[k]}`).join(', ');
const fmtTime = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export default function App() {
  const [s, setS] = useState<any>(null);
  const [tab, setTab] = useState('base');
  const [err, setErr] = useState('');
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [packs, setPacks] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [leaders, setLeaders] = useState<any[]>([]);
  const [battle, setBattle] = useState<any>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selB, setSelB] = useState('hq');

  const apply = (st: any) => { setS(st); setOffset(st.serverTime - Date.now()); };
  const load = useCallback(() => api('/state').then(apply).catch((e) => setErr(e.message)), []);
  const act = (fn: () => Promise<any>) => { setErr(''); fn().catch((e) => setErr(e.message)); };

  useEffect(() => { load(); const a = setInterval(load, 15000); const b = setInterval(() => setNow(Date.now()), 1000); return () => { clearInterval(a); clearInterval(b); }; }, [load]);
  useEffect(() => { if (s?.buildings.some((b: any) => b.upgradeEndsAt && b.upgradeEndsAt <= now + offset)) load(); }, [now]);
  useEffect(() => {
    if (tab === 'shop') api('/shop').then(setPacks).catch((e) => setErr(e.message));
    if (tab === 'profile') {
      api('/purchases').then(setPurchases).catch(() => {});
      api('/leaders').then(setLeaders).catch(() => {});
    }
  }, [tab]);

  if (!s) return <div className="center">{err || 'Загрузка…'}</div>;

  const sb = s.buildings.find((x: any) => x.type === selB) ?? s.buildings[0];
  const left = sb.upgradeEndsAt ? sb.upgradeEndsAt - (now + offset) : 0;

  const buy = (packId: string) => act(async () => {
    const { url } = await api('/shop/invoice', 'POST', { packId });
    if (!tg?.openInvoice) throw new Error('Оплата доступна только внутри Telegram');
    tg.openInvoice(url, (st: string) => { if (st === 'paid') setTimeout(load, 1500); });
  });

  return (
    <div className="app">
      <header>
        <div className="who"><b>{s.user.name}</b><span>Ур. {s.user.level}</span></div>
        <div className="res">
          {RES.map(([k, n]) => (<div key={k} className={'r ' + k}><i />{s.user[k]}<small>{n}</small></div>))}
        </div>
      </header>
      {err && <div className="err" onClick={() => setErr('')}>{err}</div>}
      <main>
        {tab === 'base' && (<>
          {s.dailyReady && (
            <div className="card hot">
              <b>Ежедневная награда</b>
              <div className="sub">300 дерева, 300 металла, 50 золота, 50 энергии, 5 кристаллов</div>
              <button onClick={() => act(() => api('/daily', 'POST').then(apply))}>Забрать</button>
            </div>
          )}
          <BaseView buildings={s.buildings} selected={selB} onSelect={setSelB} />
          <div className="card">
            <div className="row"><b>{sb.name}</b><span className="lvl">ур. {sb.level}</span></div>
            {sb.prod && <div className="sub">+{sb.prod.perHour}/ч · {LABEL[sb.prod.res]} (склад до {s.capacity})</div>}
            {sb.upgradeEndsAt ? <div className="sub gold">Строится… {fmtTime(left)}</div> :
              sb.level >= sb.max ? <div className="sub">{sb.type === 'hq' ? 'Максимум' : 'Нужен штаб выше'}</div> : (
                <button onClick={() => act(() => api(`/buildings/${sb.type}/upgrade`, 'POST').then(apply))}>
                  Улучшить · {fmtCost(sb.cost)} · {fmtTime(sb.secs * 1000)}
                </button>)}
            <div className="sub">Тапните по зданию на базе, чтобы выбрать его. Вращайте базу пальцем.</div>
          </div>
        </>)}

        {tab === 'army' && (<>
          <div className="card"><b>Мощь армии дома: {s.power}</b></div>
          {s.units.map((u: any) => (
            <div className="card" key={u.type}>
              <div className="row"><b>{u.name}</b><span className="lvl">× {u.count}</span></div>
              <div className="sub">Сила {u.power} · Здоровье {u.hp} · {fmtCost(u.cost)}</div>
              {u.locked ? <div className="sub">Нужны Казармы {u.req} ур.</div> : (
                <div className="row">
                  <input type="number" min={1} max={100} value={counts[u.type] ?? 1} onChange={(e) => setCounts({ ...counts, [u.type]: Number(e.target.value) })} />
                  <button onClick={() => act(() => api('/units/train', 'POST', { type: u.type, count: counts[u.type] ?? 1 }).then(apply))}>Создать</button>
                </div>)}
            </div>))}
        </>)}

        {tab === 'map' && <MapView onChange={load} />}

        {tab === 'battle' && (<>
          <div className="card">
            <b>Тренировочный бой</b>
            <div className="sub">Мощь: {s.power}. Быстрый бой с отрядом противника, результат считает сервер.</div>
            <button onClick={() => act(async () => { const r = await api('/battle', 'POST'); apply(r.state); setBattle(r.result); })}>В бой</button>
          </div>
          {battle && (
            <div className={'card ' + (battle.win ? 'win' : 'lose')}>
              <b>{battle.win ? 'Победа!' : 'Поражение'}</b>
              <div className="sub">Ваша сила {battle.myPower} против {battle.enemyPower}</div>
              {battle.win && <div className="sub">Награда: {battle.gold} золота, {battle.metal} металла</div>}
            </div>)}
        </>)}

        {tab === 'shop' && packs.map((p) => (
          <div className={'card' + (p.badge ? ' hot' : '')} key={p.id}>
            <div className="row"><b>{p.name}</b>{p.badge && <span className="badge">{p.badge}</span>}</div>
            <div className="sub">{p.crystals}{p.bonus ? ` + ${p.bonus} бонус` : ''} кристаллов</div>
            <button onClick={() => buy(p.id)}>Купить за {p.stars} Stars</button>
          </div>))}

        {tab === 'profile' && (<>
          <div className="card">
            <b>{s.user.name}</b>
            <div className="sub">Уровень {s.user.level} · Мощь армии {s.power}</div>
            <div className="sub">Сражений: {s.user.battles} · Побед: {s.user.wins}</div>
          </div>
          <div className="card"><b>Рейтинг игроков</b>
            {leaders.length === 0 && <div className="sub">Пока пусто</div>}
            {leaders.map((l, i) => (
              <div className="row sub" key={l.id}>
                <span>{i + 1}. {l.name} · ур. {l.level}</span>
                <span className="lvl">{l.score}</span>
              </div>))}
          </div>
          <div className="card"><b>История платежей</b>
            {purchases.length === 0 && <div className="sub">Пока пусто</div>}
            {purchases.map((p) => (<div className="sub" key={p.id}>{new Date(p.createdAt).toLocaleString('ru')} · +{p.crystals} 💎 · {p.stars} Stars{p.status === 'refunded' ? ' (возврат)' : ''}</div>))}
          </div>
          <div className="card sub">Альянсы и боевой пропуск — в разработке.</div>
        </>)}
      </main>
      <nav>{TABS.map(([k, n]) => (<button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>))}</nav>
    </div>
  );
}
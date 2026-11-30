import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import path from 'path';
import { prisma } from './db';
import { verifyInitData, TgUser } from './auth';
import { BUILDINGS, UNITS, PACKS, MAX_LEVEL, Cost, upgradeCost, upgradeSecs } from './config';
import { ApiError, createUser, run, pay, lvl, armyPower, toView, load } from './game';
import { handleUpdate, setupBot, tgApi } from './tg';
import { seedCamps, resolveDue, getWorld, attack, leaders } from './world';

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const SECRET = process.env.WEBHOOK_SECRET || '';
const PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.use((req, _res, next) => { console.log(req.method, req.url); next(); });

type H = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: H) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const uid = (res: Response) => res.locals.userId as number;

app.get('/health', (_req, res) => res.json({ ok: true }));

// --- Telegram webhook (ответ 500 при ошибке => Telegram повторит доставку) ---
app.post('/telegram/webhook', h(async (req, res) => {
  if (!SECRET || req.get('x-telegram-bot-api-secret-token') !== SECRET) return res.sendStatus(403);
  await handleUpdate(req.body);
  res.sendStatus(200);
}));

// --- Авторизация игрока ---
app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const a = req.get('authorization') || '';
    let t: TgUser | null = null;
    if (a.startsWith('tma ') && BOT_TOKEN) t = verifyInitData(a.slice(4), BOT_TOKEN);
    else if (!PROD && a.startsWith('dev ')) t = { id: Number(a.slice(4)) || 1, first_name: 'Dev' };
    if (!t) throw new ApiError(401, 'Не авторизован');
    const user = (await prisma.user.findUnique({ where: { telegramId: BigInt(t.id) } })) ?? (await createUser(t));
    res.locals.userId = user.id;
    next();
  } catch (e) {
    next(e);
  }
});

app.get('/api/state', h(async (_req, res) => {
  res.json(await run(uid(res), async (_tx, u) => toView(u)));
}));

app.post('/api/buildings/:type/upgrade', h(async (req, res) => {
  const type = req.params.type;
  if (!BUILDINGS[type]) throw new ApiError(404, 'Нет такого здания');
  res.json(await run(uid(res), async (tx, u) => {
    const b = u.buildings.find((x) => x.type === type);
    if (!b) throw new ApiError(404, 'Нет такого здания');
    if (b.upgradeEndsAt) throw new ApiError(400, 'Уже строится');
    const hq = lvl(u, 'hq');
    const max = type === 'hq' ? MAX_LEVEL : Math.min(MAX_LEVEL, hq);
    if (b.level >= max) throw new ApiError(400, type === 'hq' ? 'Максимальный уровень' : 'Сначала улучшите Главный штаб');
    await pay(tx, u, upgradeCost(type, b.level));
    await tx.building.update({
      where: { id: b.id },
      data: { upgradeEndsAt: new Date(Date.now() + upgradeSecs(type, b.level) * 1000) },
    });
    return toView(await load(tx, u.id));
  }));
}));

app.post('/api/units/train', h(async (req, res) => {
  const type = String(req.body?.type);
  const count = Number(req.body?.count);
  const cfg = UNITS[type];
  if (!cfg || !Number.isInteger(count) || count < 1 || count > 100) throw new ApiError(400, 'Неверные данные');
  res.json(await run(uid(res), async (tx, u) => {
    if (lvl(u, 'barracks') < cfg.req) throw new ApiError(400, `Нужны Казармы ${cfg.req} ур.`);
    const cost: Cost = {};
    for (const [k, v] of Object.entries(cfg.cost)) cost[k as keyof Cost] = (v as number) * count;
    await pay(tx, u, cost);
    await tx.unit.update({ where: { userId_type: { userId: u.id, type } }, data: { count: { increment: count } } });
    return toView(await load(tx, u.id));
  }));
}));

// --- Тренировочный бой: весь расчёт на сервере ---
const lastBattle = new Map<number, number>();
app.post('/api/battle', h(async (_req, res) => {
  const id = uid(res);
  if (Date.now() - (lastBattle.get(id) ?? 0) < 3000) throw new ApiError(429, 'Подождите пару секунд');
  lastBattle.set(id, Date.now());
  res.json(await run(id, async (tx, u) => {
    const my = armyPower(u);
    if (my <= 0) throw new ApiError(400, 'Сначала создайте войска');
    const enemy = Math.max(5, Math.round(my * (0.6 + Math.random() * 0.8)));
    const win = my * (0.85 + Math.random() * 0.3) >= enemy;
    const gold = win ? 10 + Math.round(enemy / 20) : 0;
    const metal = win ? Math.round(enemy / 5) : 0;
    const loss = win ? 0.1 : 0.3;
    for (const x of u.units) {
      const lost = Math.round(x.count * loss);
      if (lost > 0) await tx.unit.update({ where: { id: x.id }, data: { count: { decrement: lost } } });
    }
    await tx.user.update({
      where: { id: u.id },
      data: { gold: { increment: gold }, metal: { increment: metal }, battlesCount: { increment: 1 }, wins: { increment: win ? 1 : 0 } },
    });
    await tx.battle.create({ data: { userId: u.id, myPower: my, enemyPower: enemy, win, rewardGold: gold, rewardMetal: metal } });
    return { result: { win, myPower: my, enemyPower: enemy, gold, metal }, state: toView(await load(tx, u.id)) };
  }));
}));

app.get('/api/battles', h(async (_req, res) => {
  res.json(await prisma.battle.findMany({ where: { userId: uid(res) }, orderBy: { id: 'desc' }, take: 10 }));
}));

// --- Карта мира ---
app.get('/api/world', h(async (_req, res) => {
  res.json(await getWorld(uid(res)));
}));

app.post('/api/world/attack', h(async (req, res) => {
  res.json(await attack(uid(res), String(req.body?.targetType), Number(req.body?.targetId)));
}));

// --- Ежедневная награда и рейтинг ---
app.post('/api/daily', h(async (_req, res) => {
  res.json(await run(uid(res), async (tx, u) => {
    const today = new Date().toISOString().slice(0, 10);
    if (u.lastDaily && u.lastDaily.toISOString().slice(0, 10) >= today) {
      throw new ApiError(400, 'Награда уже получена сегодня');
    }
    await tx.user.update({
      where: { id: u.id },
      data: {
        lastDaily: new Date(),
        wood: { increment: 300 }, metal: { increment: 300 },
        gold: { increment: 50 }, energy: { increment: 50 }, crystals: { increment: 5 },
      },
    });
    return toView(await load(tx, u.id));
  }));
}));

app.get('/api/leaders', h(async (_req, res) => {
  res.json(await leaders());
}));

// --- Магазин ---
app.get('/api/shop', (_req, res) => res.json(PACKS));

app.post('/api/shop/invoice', h(async (req, res) => {
  const pack = PACKS.find((p) => p.id === req.body?.packId);
  if (!pack) throw new ApiError(404, 'Нет такого пакета');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: uid(res) } });
  const total = pack.crystals + pack.bonus;
  const url = await tgApi('createInvoiceLink', {
    title: `${pack.name}: ${total} кристаллов`,
    description: `Кристаллы для LAST EMPIRE (${total} шт.)`,
    payload: `${pack.id}:${user.telegramId}`,
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: pack.name, amount: pack.stars }],
  });
  res.json({ url });
}));

app.get('/api/purchases', h(async (_req, res) => {
  res.json(await prisma.purchase.findMany({ where: { userId: uid(res) }, orderBy: { id: 'desc' }, take: 20 }));
}));

// --- Фронтенд ---
const dist = path.resolve(__dirname, '../../frontend/dist');
app.use(express.static(dist));
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Ошибка сервера' });
});

app.listen(PORT, () => {
  console.log('LAST EMPIRE на порту', PORT);
  setupBot(SECRET).catch((e) => console.error('setupBot:', e.message));
  seedCamps().catch((e) => console.error('seedCamps:', e));
  setInterval(() => resolveDue().catch((e) => console.error('resolveDue:', e)), 2000);
});
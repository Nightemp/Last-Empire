import { Prisma, March, Camp } from '@prisma/client';
import { prisma } from './db';
import { UNITS } from './config';
import { ApiError, run } from './game';

export const W = 40;
const SPEED = 0.6; // клеток в секунду
export const travelSecs = (ax: number, ay: number, bx: number, by: number) =>
  Math.max(5, Math.round(Math.hypot(ax - bx, ay - by) / SPEED));

const rand = (n: number) => Math.floor(Math.random() * n);
const power = (units: Record<string, number>) =>
  Object.entries(units).reduce((s, [t, c]) => s + c * (UNITS[t]?.power ?? 0), 0);

export async function seedCamps() {
  if ((await prisma.camp.count()) > 0) return;
  const tiers = [60, 90, 140, 220, 340, 520, 800, 1200, 1800, 2800, 60, 140, 340, 800];
  const taken: [number, number][] = [];
  for (const p of tiers) {
    let x = 2, y = 2;
    for (let i = 0; i < 50; i++) {
      x = 2 + rand(W - 4);
      y = 2 + rand(W - 4);
      if (taken.every(([a, b]) => Math.hypot(a - x, b - y) >= 4)) break;
    }
    taken.push([x, y]);
    const name = p < 200 ? 'Лагерь мародёров' : p < 700 ? 'Застава' : p < 1500 ? 'Форт наёмников' : 'Цитадель';
    await prisma.camp.create({ data: { x, y, power: p, name } });
  }
}

export async function ensurePos(userId: number): Promise<{ x: number; y: number }> {
  const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { x: true, y: true } });
  if (me.x !== null && me.y !== null) return { x: me.x, y: me.y };
  const camps = await prisma.camp.findMany({ select: { x: true, y: true } });
  const users = await prisma.user.findMany({ where: { x: { not: null } }, select: { x: true, y: true } });
  const occ = [...camps, ...users] as { x: number; y: number }[];
  let x = 1 + rand(W - 2), y = 1 + rand(W - 2);
  for (let i = 0; i < 200; i++) {
    const cx = 1 + rand(W - 2), cy = 1 + rand(W - 2);
    if (occ.every((o) => Math.hypot(o.x - cx, o.y - cy) >= 3)) { x = cx; y = cy; break; }
  }
  await prisma.user.update({
    where: { id: userId },
    data: { x, y, shieldUntil: new Date(Date.now() + 60 * 60 * 1000) },
  });
  return { x, y };
}

export async function getWorld(userId: number) {
  const me = await ensurePos(userId);
  const now = new Date();
  const camps = await prisma.camp.findMany({ where: { OR: [{ respawnAt: null }, { respawnAt: { lte: now } }] } });
  const users = await prisma.user.findMany({
    where: { x: { not: null } },
    take: 300,
    include: { buildings: { where: { type: 'hq' } }, units: true },
  });
  const marches = await prisma.march.findMany({
    where: { phase: { in: ['out', 'back'] } },
    include: { user: { select: { firstName: true } } },
    take: 300,
  });
  return {
    w: W,
    serverTime: Date.now(),
    me: { id: userId, ...me },
    camps: camps.map((c) => ({ id: c.id, x: c.x, y: c.y, power: c.power, name: c.name })),
    players: users.map((u) => ({
      id: u.id, name: u.firstName, x: u.x as number, y: u.y as number,
      level: u.buildings[0]?.level ?? 1,
      power: u.units.reduce((s, x) => s + x.count * (UNITS[x.type]?.power ?? 0), 0),
      shield: !!(u.shieldUntil && u.shieldUntil > now),
    })),
    marches: marches.map((m) => {
      const back = m.phase === 'back';
      return {
        id: m.id, mine: m.userId === userId, name: m.user.firstName, back,
        ax: back ? m.toX : m.fromX, ay: back ? m.toY : m.fromY,
        bx: back ? m.fromX : m.toX, by: back ? m.fromY : m.toY,
        t0: m.startAt.getTime(), t1: m.endAt.getTime(),
      };
    }),
  };
}

export async function leaders() {
  const users = await prisma.user.findMany({
    take: 500,
    include: { units: true, buildings: { where: { type: 'hq' } } },
  });
  return users
    .map((u) => {
      const level = u.buildings[0]?.level ?? 1;
      const p = u.units.reduce((s, x) => s + x.count * (UNITS[x.type]?.power ?? 0), 0);
      return { id: u.id, name: u.firstName, level, power: p, wins: u.wins, score: p + level * 100 + u.wins * 20 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
}

export async function attack(userId: number, targetType: string, targetId: number) {
  if (targetType !== 'camp' && targetType !== 'player') throw new ApiError(400, 'Неверная цель');
  const pos = await ensurePos(userId);
  let toX: number, toY: number;
  if (targetType === 'camp') {
    const c = await prisma.camp.findUnique({ where: { id: targetId } });
    if (!c || (c.respawnAt && c.respawnAt > new Date())) throw new ApiError(404, 'Цели больше нет');
    toX = c.x; toY = c.y;
  } else {
    if (targetId === userId) throw new ApiError(400, 'Это ваша база');
    const p = await prisma.user.findUnique({ where: { id: targetId } });
    if (!p || p.x === null || p.y === null) throw new ApiError(404, 'Игрок не найден');
    if (p.shieldUntil && p.shieldUntil > new Date()) throw new ApiError(400, 'Игрок под защитой новичка');
    toX = p.x; toY = p.y;
  }
  return run(userId, async (tx, u) => {
    const active = await tx.march.count({ where: { userId, phase: { in: ['out', 'back', 'fighting', 'arriving'] } } });
    if (active > 0) throw new ApiError(400, 'Армия уже в походе');
    const units: Record<string, number> = {};
    let total = 0;
    for (const x of u.units) if (x.count > 0) { units[x.type] = x.count; total += x.count; }
    if (!total) throw new ApiError(400, 'Сначала создайте войска');
    await tx.unit.updateMany({ where: { userId }, data: { count: 0 } });
    const secs = travelSecs(pos.x, pos.y, toX, toY);
    const now = Date.now();
    await tx.march.create({
      data: {
        userId, fromX: pos.x, fromY: pos.y, toX, toY, targetType, targetId, units,
        phase: 'out', startAt: new Date(now), endAt: new Date(now + secs * 1000),
      },
    });
    if (targetType === 'player') await tx.user.update({ where: { id: userId }, data: { shieldUntil: null } });
    return { secs };
  });
}

async function lock(tx: Prisma.TransactionClient, ids: number[]) {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
  }
}

const getDef = (tx: Prisma.TransactionClient, id: number) =>
  tx.user.findUnique({ where: { id }, include: { units: true, buildings: true } });
type Def = NonNullable<Awaited<ReturnType<typeof getDef>>>;

async function fight(m: March) {
  const units = m.units as unknown as Record<string, number>;
  const A = power(units);
  await prisma.$transaction(async (tx) => {
    const secs = Math.max(5, Math.round((m.endAt.getTime() - m.startAt.getTime()) / 1000));
    const now = Date.now();
    const back = (data: object) => tx.march.update({ where: { id: m.id }, data });
    await lock(tx, m.targetType === 'player' ? [m.userId, m.targetId] : [m.userId]);

    let D = 0;
    let gone = false;
    let camp: Camp | null = null;
    let def: Def | null = null;
    if (m.targetType === 'camp') {
      camp = await tx.camp.findUnique({ where: { id: m.targetId } });
      if (!camp || (camp.respawnAt && camp.respawnAt > new Date())) gone = true;
      else D = camp.power;
    } else {
      def = await getDef(tx, m.targetId);
      if (!def) gone = true;
      else {
        D = def.units.reduce((s, x) => s + x.count * (UNITS[x.type]?.power ?? 0), 0) +
          (def.buildings.find((b) => b.type === 'hq')?.level ?? 1) * 20;
      }
    }
    if (gone || A <= 0) {
      await back({ phase: 'back', loot: {}, startAt: new Date(now), endAt: new Date(now + secs * 1000) });
      return;
    }

    const win = A * (0.85 + Math.random() * 0.3) >= D;
    const lossRate = win ? Math.min(0.45, Math.max(0.1, 0.1 + 0.3 * (D / A))) : 0.7;
    const left: Record<string, number> = {};
    let alive = 0;
    for (const [t, c] of Object.entries(units)) {
      const k = Math.floor(c * (1 - lossRate));
      left[t] = k;
      alive += k;
    }
    const loot = { wood: 0, metal: 0, gold: 0 };
    if (win) {
      if (camp) {
        loot.gold = Math.round(D / 15) + 10;
        loot.metal = Math.round(D / 4);
        loot.wood = Math.round(D / 4);
        await tx.camp.update({ where: { id: camp.id }, data: { respawnAt: new Date(now + 5 * 60 * 1000) } });
      } else if (def) {
        loot.wood = Math.floor(def.wood * 0.1);
        loot.metal = Math.floor(def.metal * 0.1);
        loot.gold = Math.floor(def.gold * 0.1);
        await tx.user.update({
          where: { id: def.id },
          data: { wood: { decrement: loot.wood }, metal: { decrement: loot.metal }, gold: { decrement: loot.gold } },
        });
        for (const u of def.units) {
          const lost = Math.floor(u.count * 0.2);
          if (lost > 0) await tx.unit.update({ where: { id: u.id }, data: { count: { decrement: lost } } });
        }
      }
    }
    await tx.battle.create({
      data: { userId: m.userId, myPower: Math.round(A), enemyPower: Math.round(D), win, rewardGold: loot.gold, rewardMetal: loot.metal },
    });
    await tx.user.update({
      where: { id: m.userId },
      data: { battlesCount: { increment: 1 }, wins: { increment: win ? 1 : 0 } },
    });
    await back(
      alive > 0
        ? { phase: 'back', units: left, loot, startAt: new Date(now), endAt: new Date(now + secs * 1000) }
        : { phase: 'done', units: left, loot },
    );
  });
}

async function arrive(m: March) {
  const units = m.units as unknown as Record<string, number>;
  const loot = (m.loot ?? {}) as unknown as { wood?: number; metal?: number; gold?: number };
  await prisma.$transaction(async (tx) => {
    await lock(tx, [m.userId]);
    for (const [t, c] of Object.entries(units)) {
      if (c > 0) await tx.unit.update({ where: { userId_type: { userId: m.userId, type: t } }, data: { count: { increment: c } } });
    }
    await tx.user.update({
      where: { id: m.userId },
      data: { wood: { increment: loot.wood ?? 0 }, metal: { increment: loot.metal ?? 0 }, gold: { increment: loot.gold ?? 0 } },
    });
    await tx.march.update({ where: { id: m.id }, data: { phase: 'done' } });
  });
}

let busy = false;
export async function resolveDue() {
  if (busy) return;
  busy = true;
  try {
    const due = await prisma.march.findMany({
      where: { phase: { in: ['out', 'back'] }, endAt: { lte: new Date() } },
      take: 20,
    });
    for (const m of due) {
      const from = m.phase;
      const claim = await prisma.march.updateMany({
        where: { id: m.id, phase: from },
        data: { phase: from === 'out' ? 'fighting' : 'arriving' },
      });
      if (claim.count !== 1) continue;
      try {
        if (from === 'out') await fight(m);
        else await arrive(m);
      } catch (e) {
        console.error('march', m.id, e);
        await prisma.march.update({ where: { id: m.id }, data: { phase: from } }).catch(() => {});
      }
    }
  } finally {
    busy = false;
  }
}
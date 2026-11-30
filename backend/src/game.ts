import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { BUILDINGS, UNITS, MAX_LEVEL, Cost, Res, capacity, upgradeCost, upgradeSecs } from './config';
import { TgUser } from './auth';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type Tx = Prisma.TransactionClient;

export async function createUser(t: TgUser) {
  try {
    return await prisma.user.create({
      data: {
        telegramId: BigInt(t.id),
        username: t.username,
        firstName: t.first_name || 'Командир',
        buildings: { create: Object.keys(BUILDINGS).map((type) => ({ type })) },
        units: { create: Object.keys(UNITS).map((type) => ({ type })) },
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(t.id) } });
    }
    throw e;
  }
}

export const load = (tx: Tx, id: number) =>
  tx.user.findUniqueOrThrow({ where: { id }, include: { buildings: true, units: true } });
export type U = Awaited<ReturnType<typeof load>>;

// Начисление ресурсов за время отсутствия + завершение строительства
export async function sync(tx: Tx, id: number): Promise<U> {
  const now = new Date();
  const u = await load(tx, id);
  const cap = capacity(u.buildings.find((b) => b.type === 'warehouse')?.level ?? 1);
  const hours = Math.max(0, (now.getTime() - u.lastCollect.getTime()) / 3.6e6);
  const add = { wood: 0, metal: 0, energy: 0 };
  for (const b of u.buildings) {
    const p = BUILDINGS[b.type]?.prod;
    if (p) add[p.res] += p.perHour * b.level * hours;
  }
  const lim = (cur: number, g: number) => Math.max(cur, Math.min(cur + g, cap));
  await tx.user.update({
    where: { id },
    data: { wood: lim(u.wood, add.wood), metal: lim(u.metal, add.metal), energy: lim(u.energy, add.energy), lastCollect: now },
  });
  for (const b of u.buildings) {
    if (b.upgradeEndsAt && b.upgradeEndsAt <= now) {
      await tx.building.update({ where: { id: b.id }, data: { level: b.level + 1, upgradeEndsAt: null } });
    }
  }
  return load(tx, id);
}

// Транзакция с блокировкой строки игрока (защита от двойной траты)
export function run<T>(userId: number, fn: (tx: Tx, u: U) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const u = await sync(tx, userId);
    return fn(tx, u);
  });
}

export async function pay(tx: Tx, u: U, cost: Cost) {
  const data: Prisma.UserUpdateInput = {};
  for (const [k, v] of Object.entries(cost)) {
    if (u[k as Res] < (v as number)) throw new ApiError(400, 'Не хватает ресурсов');
    (data as any)[k] = { decrement: v as number };
  }
  await tx.user.update({ where: { id: u.id }, data });
}

export const lvl = (u: U, type: string) => u.buildings.find((b) => b.type === type)?.level ?? 1;
export const armyPower = (u: U) => u.units.reduce((s, x) => s + x.count * (UNITS[x.type]?.power ?? 0), 0);

export function toView(u: U) {
  const hq = lvl(u, 'hq');
  const barracks = lvl(u, 'barracks');
  const order = Object.keys(BUILDINGS);
  const today = new Date().toISOString().slice(0, 10);
  return {
    serverTime: Date.now(),
    capacity: capacity(lvl(u, 'warehouse')),
    power: armyPower(u),
    dailyReady: !u.lastDaily || u.lastDaily.toISOString().slice(0, 10) < today,
    user: {
      id: u.id, name: u.firstName, level: hq, wins: u.wins, battles: u.battlesCount,
      wood: Math.floor(u.wood), metal: Math.floor(u.metal), gold: Math.floor(u.gold),
      energy: Math.floor(u.energy), crystals: u.crystals,
    },
    buildings: [...u.buildings]
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
      .map((b) => ({
        type: b.type, name: BUILDINGS[b.type].name, level: b.level,
        upgradeEndsAt: b.upgradeEndsAt ? b.upgradeEndsAt.getTime() : null,
        max: b.type === 'hq' ? MAX_LEVEL : Math.min(MAX_LEVEL, hq),
        cost: upgradeCost(b.type, b.level), secs: upgradeSecs(b.type, b.level),
        prod: BUILDINGS[b.type].prod ? { res: BUILDINGS[b.type].prod!.res, perHour: BUILDINGS[b.type].prod!.perHour * b.level } : null,
      })),
    units: Object.entries(UNITS).map(([type, c]) => ({
      type, name: c.name, cost: c.cost, power: c.power, hp: c.hp, req: c.req,
      count: u.units.find((x) => x.type === type)?.count ?? 0, locked: barracks < c.req,
    })),
  };
}
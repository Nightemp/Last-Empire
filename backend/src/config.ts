export type Res = 'wood' | 'metal' | 'gold' | 'energy' | 'crystals';
export type Cost = Partial<Record<Res, number>>;
export const MAX_LEVEL = 30;

export interface BuildingCfg {
  name: string;
  base: Cost;
  secs: number;
  prod?: { res: 'wood' | 'metal' | 'energy'; perHour: number };
}

export const BUILDINGS: Record<string, BuildingCfg> = {
  hq: { name: 'Главный штаб', base: { wood: 100, metal: 100 }, secs: 20 },
  sawmill: { name: 'Лесопилка', base: { wood: 60, metal: 30 }, secs: 10, prod: { res: 'wood', perHour: 60 } },
  mine: { name: 'Шахта', base: { wood: 70, metal: 40 }, secs: 10, prod: { res: 'metal', perHour: 40 } },
  powerplant: { name: 'Электростанция', base: { wood: 80, metal: 60 }, secs: 15, prod: { res: 'energy', perHour: 30 } },
  warehouse: { name: 'Склад', base: { wood: 90, metal: 50 }, secs: 15 },
  barracks: { name: 'Казармы', base: { wood: 120, metal: 80 }, secs: 20 },
};

export interface UnitCfg { name: string; cost: Cost; power: number; hp: number; req: number }
export const UNITS: Record<string, UnitCfg> = {
  infantry: { name: 'Пехота', cost: { wood: 20, metal: 10 }, power: 10, hp: 100, req: 1 },
  scout: { name: 'Разведка', cost: { wood: 30, metal: 30, energy: 10 }, power: 12, hp: 70, req: 1 },
  engineer: { name: 'Инженеры', cost: { wood: 40, metal: 40, energy: 10 }, power: 9, hp: 120, req: 2 },
  tank: { name: 'Танки', cost: { metal: 120, energy: 40, gold: 5 }, power: 60, hp: 500, req: 3 },
  artillery: { name: 'Артиллерия', cost: { metal: 150, energy: 60, gold: 10 }, power: 80, hp: 300, req: 5 },
};

export const capacity = (warehouseLevel: number) => 1000 + warehouseLevel * 1500;

export function upgradeCost(type: string, level: number): Cost {
  const out: Cost = {};
  for (const [k, v] of Object.entries(BUILDINGS[type].base)) out[k as Res] = Math.round((v as number) * Math.pow(1.6, level));
  return out;
}
export const upgradeSecs = (type: string, level: number) => Math.round(BUILDINGS[type].secs * Math.pow(1.45, level));

// Цены и бонусы настраиваются здесь. Stars — ориентир, проверьте актуальный курс.
export interface Pack { id: string; name: string; crystals: number; bonus: number; rub: number; stars: number; badge?: string }
export const PACKS: Pack[] = [
  { id: 'starter', name: 'Стартовый', crystals: 500, bonus: 0, rub: 149, stars: 75 },
  { id: 'small', name: 'Маленький', crystals: 1200, bonus: 0, rub: 299, stars: 150 },
  { id: 'medium', name: 'Средний', crystals: 3000, bonus: 150, rub: 599, stars: 300 },
  { id: 'large', name: 'Большой', crystals: 7000, bonus: 500, rub: 1199, stars: 600, badge: 'Выгодно' },
  { id: 'huge', name: 'Огромный', crystals: 15000, bonus: 1500, rub: 2499, stars: 1250 },
  { id: 'royal', name: 'Королевский', crystals: 35000, bonus: 5000, rub: 4999, stars: 2500, badge: 'Лучшая цена' },
];
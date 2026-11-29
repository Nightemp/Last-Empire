export const tg = (window as any).Telegram?.WebApp;
tg?.ready();
tg?.expand();
const auth = tg?.initData ? `tma ${tg.initData}` : import.meta.env.DEV ? 'dev 12345' : '';

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Ошибка сети');
  return j as T;
}
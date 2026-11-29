import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { PACKS } from './config';

const TOKEN = process.env.BOT_TOKEN || '';
export const BASE_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '';

export async function tgApi(method: string, body: object): Promise<any> {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j: any = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}

export async function setupBot(secret: string) {
  if (!TOKEN || !BASE_URL) return console.warn('BOT_TOKEN/PUBLIC_URL не заданы — бот не настроен');
  await tgApi('setWebhook', {
    url: `${BASE_URL}/telegram/webhook`, secret_token: secret,
    allowed_updates: ['message', 'pre_checkout_query'],
  });
  await tgApi('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Играть', web_app: { url: BASE_URL } } });
  console.log('Telegram webhook установлен');
}

function packFromPayload(payload: string, fromId: number) {
  const [packId, uid] = (payload || '').split(':');
  if (Number(uid) !== fromId) return null;
  return PACKS.find((p) => p.id === packId) ?? null;
}

export async function handleUpdate(up: any) {
  if (up.pre_checkout_query) {
    const q = up.pre_checkout_query;
    const pack = packFromPayload(q.invoice_payload, q.from.id);
    const ok = !!pack && q.currency === 'XTR' && q.total_amount === pack.stars;
    await tgApi('answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok, ...(ok ? {} : { error_message: 'Неверный заказ' }) });
    return;
  }
  const msg = up.message;
  if (!msg) return;

  if (msg.successful_payment) {
    const sp = msg.successful_payment;
    const pack = packFromPayload(sp.invoice_payload, msg.from.id);
    if (!pack || sp.currency !== 'XTR' || sp.total_amount !== pack.stars) {
      console.error('Некорректный платёж', sp);
      return;
    }
    const total = pack.crystals + pack.bonus;
    try {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUniqueOrThrow({ where: { telegramId: BigInt(msg.from.id) } });
        await tx.purchase.create({
          data: { userId: user.id, packId: pack.id, crystals: total, stars: pack.stars, chargeId: sp.telegram_payment_charge_id },
        });
        await tx.user.update({ where: { id: user.id }, data: { crystals: { increment: total } } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return; // повтор — уже начислено
      throw e;
    }
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: `Оплата прошла: +${total} кристаллов` });
    return;
  }

  if (msg.refunded_payment) {
    const id = msg.refunded_payment.telegram_payment_charge_id;
    await prisma.$transaction(async (tx) => {
      const p = await tx.purchase.findUnique({ where: { chargeId: id } });
      if (!p || p.status === 'refunded') return;
      const u = await tx.user.findUniqueOrThrow({ where: { id: p.userId } });
      await tx.purchase.update({ where: { id: p.id }, data: { status: 'refunded' } });
      await tx.user.update({ where: { id: u.id }, data: { crystals: Math.max(0, u.crystals - p.crystals) } });
    });
    return;
  }

  if (typeof msg.text === 'string' && msg.text.startsWith('/start') && BASE_URL) {
    await tgApi('sendMessage', {
      chat_id: msg.chat.id, text: 'LAST EMPIRE — построй последнюю империю.',
      reply_markup: { inline_keyboard: [[{ text: 'Играть', web_app: { url: BASE_URL } }]] },
    });
  }
}
import { Telegraf } from 'telegraf';
import { findOrCreateFromTelegram } from '../users/user.service.js';
import { Order } from '../orders/order.model.js';
import { Store } from '../stores/store.model.js';
import { updateSellerOrderStatus } from '../orders/order.service.js';
import { escapeHtml, formatMoney, pickLanguage, t } from './texts.js';
import { ORDER_ACTION_PATTERN, inlineKeyboard, miniAppButton, sellerOrderKeyboard } from './keyboards.js';

const HTML = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };

/** Seller-action errors that just mean "this button is stale". */
const STALE_ACTION_CODES = new Set(['ORDER_STATUS_CHANGED', 'INVALID_STATUS_TRANSITION', 'ORDER_NOT_FOUND', 'STORE_FORBIDDEN']);

/** Telegram API client options (apiRoot is configurable for tests / self-hosted Bot API). */
export function createTelegramOptions(config) {
  return { apiRoot: config.TELEGRAM_API_ROOT.replace(/\/+$/, ''), webhookReply: false };
}

/**
 * Builds the SAVDOX bot. Updates reach it only from Telegram (long polling,
 * or the webhook route which checks Telegram's secret header), so `ctx.from`
 * is trustworthy here — unlike a user id sent by a web client.
 * Every action still goes through the same services and permission checks
 * as the HTTP API.
 *
 * @param {{ config: object, logger: object }} deps
 */
export function createBot({ config, logger }) {
  const bot = new Telegraf(config.TELEGRAM_BOT_TOKEN, { telegram: createTelegramOptions(config) });
  const miniAppUrl = config.MINI_APP_URL;

  bot.catch((error, ctx) => {
    logger.error('Bot update failed', { updateId: ctx?.update?.update_id, message: error.message });
  });

  // Private chats only; resolve (or create) the SAVDOX user for the sender.
  bot.use(async (ctx, next) => {
    if (!ctx.from || ctx.from.is_bot) return undefined;
    if (ctx.chat && ctx.chat.type !== 'private') return undefined;
    const user = await findOrCreateFromTelegram(ctx.from);
    ctx.state.user = user;
    ctx.state.lang = pickLanguage(user.languageCode ?? ctx.from.language_code);
    if (user.isBlocked) {
      if (ctx.callbackQuery) return ctx.answerCbQuery(t(ctx.state.lang, 'blocked'), { show_alert: true });
      return ctx.reply(t(ctx.state.lang, 'blocked'));
    }
    return next();
  });

  const openApp = (lang, text, route) => miniAppButton(miniAppUrl, text, route);

  bot.start(async (ctx) => {
    const { lang, user } = ctx.state;
    const text = t(lang, 'start.welcome', { name: escapeHtml(user.firstName) });
    const button = openApp(lang, t(lang, 'start.openButton'), '/');
    await ctx.reply(button ? text : `${text}\n\n${t(lang, 'start.noApp')}`, { ...HTML, reply_markup: inlineKeyboard(button) });
  });

  bot.help((ctx) => ctx.reply(t(ctx.state.lang, 'help.text')));

  bot.command('orders', async (ctx) => {
    const { lang, user } = ctx.state;
    const orders = await Order.find({ customerId: user._id }).sort({ createdAt: -1 }).limit(5).lean();
    if (orders.length === 0) return ctx.reply(t(lang, 'orders.empty'), { reply_markup: inlineKeyboard(openApp(lang, t(lang, 'start.openButton'), '/')) });
    const lines = orders.map(
      (o) => `• <b>${escapeHtml(o.orderNumber)}</b> — ${escapeHtml(o.store.name)}\n   ${t(lang, `status.${o.status}`)} · ${formatMoney(o.total, lang)}`,
    );
    return ctx.reply([t(lang, 'orders.title'), ...lines].join('\n'), {
      ...HTML,
      reply_markup: inlineKeyboard(openApp(lang, t(lang, 'orders.openAll'), '/orders')),
    });
  });

  bot.command('seller', async (ctx) => {
    const { lang, user } = ctx.state;
    const stores = await Store.find({ ownerId: user._id }, { name: 1, status: 1 }).lean();
    if (stores.length === 0) return ctx.reply(t(lang, 'seller.empty'), { reply_markup: inlineKeyboard(openApp(lang, t(lang, 'seller.open'), '/seller')) });
    const pending = await Order.aggregate([
      { $match: { storeId: { $in: stores.map((s) => s._id) }, status: 'pending' } },
      { $group: { _id: '$storeId', count: { $sum: 1 } } },
    ]);
    const counts = new Map(pending.map((p) => [p._id.toString(), p.count]));
    const lines = stores.map(
      (s) =>
        `• <b>${escapeHtml(s.name)}</b> — ${t(lang, `storeStatus.${s.status}`)}, ${t(lang, 'seller.pendingCount', { count: counts.get(s._id.toString()) ?? 0 })}`,
    );
    return ctx.reply([t(lang, 'seller.title'), ...lines].join('\n'), {
      ...HTML,
      reply_markup: inlineKeyboard(openApp(lang, t(lang, 'seller.open'), '/seller')),
    });
  });

  // Seller quick actions from a notification ("o:<orderId>:<status>").
  bot.on('callback_query', async (ctx) => {
    const { lang, user } = ctx.state;
    const match = ORDER_ACTION_PATTERN.exec(ctx.callbackQuery.data ?? '');
    if (!match) return ctx.answerCbQuery(t(lang, 'cb.invalid'), { show_alert: true });
    const [, orderId, status] = match;
    if (status === 'cancelled') return ctx.answerCbQuery(t(lang, 'cb.invalid'), { show_alert: true }); // needs a reason: Mini App only

    let order;
    try {
      // Same service as PATCH /seller/orders/:id/status: ownership and transitions are enforced there.
      order = await updateSellerOrderStatus(user, orderId, { status });
    } catch (error) {
      if (error.statusCode < 500 && STALE_ACTION_CODES.has(error.code)) {
        return ctx.answerCbQuery(t(lang, 'cb.invalid'), { show_alert: true });
      }
      if (error.statusCode < 500) return ctx.answerCbQuery(t(lang, 'cb.failed', { message: error.message }), { show_alert: true });
      throw error;
    }

    await ctx.answerCbQuery(t(lang, 'cb.ok', { status: t(lang, `status.${order.status}`) }));
    // Replace the buttons with the next valid actions (or just "open").
    await ctx.editMessageReplyMarkup(sellerOrderKeyboard(lang, order, miniAppUrl) ?? { inline_keyboard: [] }).catch(() => {});
    return undefined;
  });

  bot.on('message', (ctx) => ctx.reply(t(ctx.state.lang, 'unknown')));

  return bot;
}

export const BOT_COMMANDS = {
  uz: [
    { command: 'start', description: "Do'konni ochish" },
    { command: 'orders', description: 'Buyurtmalarim' },
    { command: 'seller', description: "Do'konlarim" },
    { command: 'help', description: 'Yordam' },
  ],
  ru: [
    { command: 'start', description: 'Открыть магазин' },
    { command: 'orders', description: 'Мои заказы' },
    { command: 'seller', description: 'Мои магазины' },
    { command: 'help', description: 'Помощь' },
  ],
};

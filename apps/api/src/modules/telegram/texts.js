/**
 * Bot and notification texts (Uzbek default, Russian). Messages use Telegram
 * HTML parse mode: every user-provided value MUST go through escapeHtml().
 */

export const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

/** Telegram language_code -> our UI language. */
export const pickLanguage = (languageCode) => (String(languageCode ?? '').toLowerCase().startsWith('ru') ? 'ru' : 'uz');

export function formatMoney(amount, lang) {
  const number = String(Math.round(amount ?? 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${number} ${lang === 'ru' ? 'сум' : "so'm"}`;
}

const texts = {
  uz: {
    'start.welcome':
      "Assalomu alaykum, {name}! 👋\n\n<b>SAVDOX</b> — Telegram ichidagi do'konlar bozori. Mahsulotlarni ko'ring, buyurtma bering va holatini kuzating. To'lov — naqd, yetkazib berishni do'kon o'zi bajaradi.",
    'start.openButton': "🛍 Do'konni ochish",
    'start.noApp': "Mini App manzili hali sozlanmagan. Administratorga murojaat qiling.",
    'help.text':
      "Buyruqlar:\n/start — Mini App'ni ochish\n/orders — oxirgi buyurtmalarim\n/seller — do'konlarim va yangi buyurtmalar\n/help — yordam",
    'blocked': 'Hisobingiz bloklangan.',
    'orders.empty': "Sizda hali buyurtmalar yo'q.",
    'orders.title': '<b>Oxirgi buyurtmalaringiz:</b>',
    'orders.openAll': '📦 Barcha buyurtmalar',
    'seller.empty': "Sizda hali do'kon yo'q. Mini App'da «Profil → Sotuvchi kabineti» orqali do'kon oching.",
    'seller.title': "<b>Do'konlaringiz:</b>",
    'seller.pendingCount': 'yangi buyurtmalar: {count}',
    'seller.open': '🏪 Sotuvchi kabineti',
    'unknown': "Buyruqni tushunmadim. /help ni bosing.",

    'status.pending': 'Kutilmoqda',
    'status.confirmed': 'Tasdiqlandi',
    'status.preparing': 'Tayyorlanmoqda',
    'status.delivering': "Yo'lda",
    'status.ready_for_pickup': 'Olib ketishga tayyor',
    'status.completed': 'Yakunlandi',
    'status.cancelled': 'Bekor qilindi',
    'storeStatus.pending': 'Tekshiruvda',
    'storeStatus.active': 'Faol',
    'storeStatus.suspended': "To'xtatilgan",

    'action.confirmed': '✅ Tasdiqlash',
    'action.preparing': '👨‍🍳 Tayyorlashni boshlash',
    'action.delivering': "🚚 Yo'lga chiqdi",
    'action.ready_for_pickup': '📦 Olib ketishga tayyor',
    'action.completed': '🤝 Topshirildi',
    'action.open': "📱 Mini App'da ochish",
    'action.done': 'Holat: {status}',

    'n.newOrder': "🛒 <b>Yangi buyurtma {number}</b>\nDo'kon: {store}",
    'n.items': '{name} × {qty} — {total}',
    'n.moreItems': "…yana {count} ta mahsulot",
    'n.deliveryFee': 'Yetkazib berish: {fee}',
    'n.total': '<b>Jami: {total}</b> (naqd)',
    'n.method.seller_delivery': '🚚 Yetkazib berish',
    'n.method.pickup': "🏬 Do'kondan olib ketish",
    'n.customer': '👤 {name}, {phone}',
    'n.note': '💬 {note}',
    'n.statusChanged': '📦 Buyurtma <b>{number}</b> ({store})\nHolati: <b>{status}</b>',
    'n.statusHint.confirmed': "Do'kon buyurtmangizni qabul qildi.",
    'n.statusHint.preparing': "Do'kon buyurtmangizni tayyorlamoqda.",
    'n.statusHint.delivering': "Buyurtmangiz yo'lda. To'lovni naqd qilasiz.",
    'n.statusHint.ready_for_pickup': "Buyurtmangizni do'kondan olib ketishingiz mumkin.",
    'n.statusHint.completed': 'Xaridingiz uchun rahmat!',
    'n.statusHint.cancelled': "Buyurtma do'kon tomonidan bekor qilindi.",
    'n.reason': 'Sabab: {reason}',
    'n.cancelledByCustomer': '❌ Mijoz buyurtmani bekor qildi: <b>{number}</b>',
    'n.storeActive': "🎉 «{store}» do'koningiz tasdiqlandi va mijozlarga ko'rinmoqda.",
    'n.storeSuspended': "⛔ «{store}» do'koningiz to'xtatildi.",
    'n.storePending': "«{store}» do'koningiz qayta tekshiruvga yuborildi.",

    'cb.ok': 'Holat yangilandi: {status}',
    'cb.invalid': "Bu tugma endi amal qilmaydi.",
    'cb.failed': "Bajarib bo'lmadi: {message}",
    'cb.noUser': "Avval Mini App'ni oching.",
  },
  ru: {
    'start.welcome':
      'Здравствуйте, {name}! 👋\n\n<b>SAVDOX</b> — маркетплейс магазинов внутри Telegram. Смотрите товары, оформляйте заказы и следите за их статусом. Оплата — наличными, доставку выполняет сам магазин.',
    'start.openButton': '🛍 Открыть магазин',
    'start.noApp': 'Адрес Mini App ещё не настроен. Обратитесь к администратору.',
    'help.text':
      'Команды:\n/start — открыть Mini App\n/orders — мои последние заказы\n/seller — мои магазины и новые заказы\n/help — помощь',
    'blocked': 'Ваш аккаунт заблокирован.',
    'orders.empty': 'У вас пока нет заказов.',
    'orders.title': '<b>Ваши последние заказы:</b>',
    'orders.openAll': '📦 Все заказы',
    'seller.empty': 'У вас пока нет магазина. Откройте его в Mini App: «Профиль → Кабинет продавца».',
    'seller.title': '<b>Ваши магазины:</b>',
    'seller.pendingCount': 'новых заказов: {count}',
    'seller.open': '🏪 Кабинет продавца',
    'unknown': 'Не понял команду. Нажмите /help.',

    'status.pending': 'Ожидает',
    'status.confirmed': 'Подтверждён',
    'status.preparing': 'Собирается',
    'status.delivering': 'В пути',
    'status.ready_for_pickup': 'Готов к выдаче',
    'status.completed': 'Завершён',
    'status.cancelled': 'Отменён',
    'storeStatus.pending': 'На проверке',
    'storeStatus.active': 'Активен',
    'storeStatus.suspended': 'Приостановлен',

    'action.confirmed': '✅ Подтвердить',
    'action.preparing': '👨‍🍳 Начать сборку',
    'action.delivering': '🚚 Передан в доставку',
    'action.ready_for_pickup': '📦 Готов к выдаче',
    'action.completed': '🤝 Выдан',
    'action.open': '📱 Открыть в Mini App',
    'action.done': 'Статус: {status}',

    'n.newOrder': '🛒 <b>Новый заказ {number}</b>\nМагазин: {store}',
    'n.items': '{name} × {qty} — {total}',
    'n.moreItems': '…и ещё {count} товар(ов)',
    'n.deliveryFee': 'Доставка: {fee}',
    'n.total': '<b>Итого: {total}</b> (наличными)',
    'n.method.seller_delivery': '🚚 Доставка',
    'n.method.pickup': '🏬 Самовывоз',
    'n.customer': '👤 {name}, {phone}',
    'n.note': '💬 {note}',
    'n.statusChanged': '📦 Заказ <b>{number}</b> ({store})\nСтатус: <b>{status}</b>',
    'n.statusHint.confirmed': 'Магазин принял ваш заказ.',
    'n.statusHint.preparing': 'Магазин собирает ваш заказ.',
    'n.statusHint.delivering': 'Заказ в пути. Оплата наличными при получении.',
    'n.statusHint.ready_for_pickup': 'Заказ можно забрать в магазине.',
    'n.statusHint.completed': 'Спасибо за покупку!',
    'n.statusHint.cancelled': 'Магазин отменил заказ.',
    'n.reason': 'Причина: {reason}',
    'n.cancelledByCustomer': '❌ Покупатель отменил заказ: <b>{number}</b>',
    'n.storeActive': '🎉 Ваш магазин «{store}» одобрен и виден покупателям.',
    'n.storeSuspended': '⛔ Ваш магазин «{store}» приостановлен.',
    'n.storePending': 'Ваш магазин «{store}» отправлен на повторную проверку.',

    'cb.ok': 'Статус обновлён: {status}',
    'cb.invalid': 'Эта кнопка больше не действует.',
    'cb.failed': 'Не удалось: {message}',
    'cb.noUser': 'Сначала откройте Mini App.',
  },
};

/**
 * Translates a key. Variables are inserted as-is: escape user-provided values
 * with escapeHtml() before passing them when the result is sent as HTML.
 */
export function t(lang, key, vars = {}) {
  const template = texts[lang]?.[key] ?? texts.uz[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

export const TEXT_KEYS = { uz: Object.keys(texts.uz), ru: Object.keys(texts.ru) };

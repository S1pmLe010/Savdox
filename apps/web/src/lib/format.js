/** "250000" -> "250 000 so'm" / "250 000 сум" (amounts are integers in UZS). */
export function formatMoney(amount, lang = 'uz') {
  if (amount === null || amount === undefined) return '';
  const number = new Intl.NumberFormat('ru-RU').format(amount).replace(/[\u00a0\u202f]/g, ' ');
  return `${number} ${lang === 'ru' ? 'сум' : "so'm"}`;
}

export function formatDateTime(value, lang = 'uz') {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  const months = {
    uz: ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'],
    ru: ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
  };
  const month = (months[lang] ?? months.uz)[date.getMonth()];
  return `${date.getDate()} ${month} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function discountPercent(price, oldPrice) {
  if (!oldPrice || oldPrice <= price) return 0;
  return Math.round(((oldPrice - price) / oldPrice) * 100);
}

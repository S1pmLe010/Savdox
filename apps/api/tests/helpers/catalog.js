import { buildSignedInitData } from './init-data.js';

/** A real 1x1 PNG. */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export function telegramUser(id, firstName = `User${id}`) {
  return { id, first_name: firstName };
}

/** Authorization header value for a Telegram user. */
export function authHeader(user) {
  return `tma ${buildSignedInitData({ user })}`;
}

export function storeInput(categoryIds, overrides = {}) {
  return {
    name: 'Malika Moda',
    description: 'Ayollar kiyimlari',
    phone: '+998901234567',
    categoryIds,
    address: { city: 'Toshkent', district: 'Chilonzor', street: 'Bunyodkor 1' },
    delivery: { sellerDelivery: { enabled: true, fee: 15000, freeFrom: 300000 }, pickup: { enabled: true } },
    ...overrides,
  };
}

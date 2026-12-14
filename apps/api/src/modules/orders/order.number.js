import { randomInt } from 'node:crypto';

// No 0/O/1/I to keep numbers easy to read aloud and type.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Human-friendly order number, e.g. "SVD-261214-7KQ2MX". Uniqueness is enforced by an index. */
export function generateOrderNumber(now = new Date()) {
  const date = now.toISOString().slice(2, 10).replaceAll('-', '');
  let suffix = '';
  for (let i = 0; i < 6; i += 1) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `SVD-${date}-${suffix}`;
}

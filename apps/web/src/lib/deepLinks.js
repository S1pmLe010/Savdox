import { getWebApp } from './telegram.js';

/**
 * Telegram deep links: https://t.me/<bot>/<app>?startapp=<param>
 * Telegram passes <param> to the Mini App as initDataUnsafe.start_param
 * (A-Z a-z 0-9 _ -, max 64 chars). It only chooses which screen opens:
 * the screen still loads everything through the authenticated API.
 */
const ROUTES = [
  [/^s_([a-z0-9-]{1,62})$/, (slug) => `/stores/${slug}`],
  [/^p_([a-f0-9]{24})$/, (id) => `/products/${id}`],
  [/^o_([a-f0-9]{24})$/, (id) => `/orders/${id}`],
];

/** Maps a start_param to an app route, or null when it is missing/unknown. */
export function routeForStartParam(param) {
  if (typeof param !== 'string') return null;
  for (const [pattern, build] of ROUTES) {
    const match = pattern.exec(param);
    if (match) return build(match[1]);
  }
  return null;
}

export const getStartParam = () => getWebApp()?.initDataUnsafe?.start_param ?? null;

/** Shareable link to a store, when VITE_TELEGRAM_APP_LINK (e.g. https://t.me/savdox_bot/app) is set. */
export function storeShareLink(slug, appLink = import.meta.env.VITE_TELEGRAM_APP_LINK) {
  if (!appLink || !/^https:\/\/t\.me\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/.test(appLink)) return null;
  return `${appLink}?startapp=${encodeURIComponent(`s_${slug}`)}`;
}

/** Opens Telegram's share sheet (falls back to the clipboard outside Telegram). */
export async function shareLink(url, text) {
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const webApp = getWebApp();
  if (webApp?.openTelegramLink) {
    webApp.openTelegramLink(shareUrl);
    return 'shared';
  }
  await navigator.clipboard?.writeText(url);
  return 'copied';
}

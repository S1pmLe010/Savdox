/**
 * Thin wrapper around the official Telegram Mini App SDK (window.Telegram.WebApp).
 * Every function degrades gracefully outside Telegram (plain browser, tests).
 */

export function getWebApp() {
  return typeof window !== 'undefined' ? window.Telegram?.WebApp ?? null : null;
}

/**
 * Raw initData string sent to the API as `Authorization: tma <initData>`.
 * Outside Telegram, development builds may use VITE_DEV_INIT_DATA.
 */
export function getInitData() {
  const fromTelegram = getWebApp()?.initData;
  if (fromTelegram) return fromTelegram;
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_INIT_DATA) return import.meta.env.VITE_DEV_INIT_DATA;
  return '';
}

/** Language preference reported by Telegram (unverified; UI only). */
export function getTelegramLanguage() {
  return getWebApp()?.initDataUnsafe?.user?.language_code ?? navigator.language ?? 'uz';
}

export function initTelegram() {
  const webApp = getWebApp();
  if (!webApp) return;
  webApp.ready?.();
  webApp.expand?.();
  try {
    webApp.setHeaderColor?.('secondary_bg_color');
  } catch {
    // Older Telegram clients do not support this; safe to ignore.
  }
}

export function haptic(type = 'light') {
  const feedback = getWebApp()?.HapticFeedback;
  if (!feedback) return;
  if (type === 'success' || type === 'error' || type === 'warning') feedback.notificationOccurred?.(type);
  else feedback.impactOccurred?.(type);
}

/** Native confirm dialog inside Telegram, window.confirm elsewhere. */
export function confirmDialog(message) {
  const webApp = getWebApp();
  if (webApp?.showConfirm && webApp.isVersionAtLeast?.('6.2')) {
    return new Promise((resolve) => webApp.showConfirm(message, (ok) => resolve(Boolean(ok))));
  }
  return Promise.resolve(window.confirm(message));
}

export function getBackButton() {
  const button = getWebApp()?.BackButton;
  return button && getWebApp().isVersionAtLeast?.('6.1') ? button : null;
}

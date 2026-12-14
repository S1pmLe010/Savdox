import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { getBackButton } from '../lib/telegram.js';

const ROOT_PATHS = new Set(['/', '/search', '/cart', '/orders', '/profile']);

/** Shows Telegram's native Back button on nested screens. */
export function useTelegramBackButton() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const button = getBackButton();
    if (!button) return undefined;
    if (ROOT_PATHS.has(location.pathname)) {
      button.hide();
      return undefined;
    }
    const onClick = () => navigate(-1);
    button.onClick(onClick);
    button.show();
    return () => button.offClick(onClick);
  }, [location.pathname, navigate]);
}

import { NavLink, Outlet } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCart } from '../hooks/queries.js';
import { useTelegramBackButton } from '../hooks/useBackButton.js';

const TABS = [
  { to: '/', key: 'nav.home', icon: '🏠', end: true },
  { to: '/search', key: 'nav.search', icon: '🔍' },
  { to: '/cart', key: 'nav.cart', icon: '🛒', badge: true },
  { to: '/orders', key: 'nav.orders', icon: '📦' },
  { to: '/profile', key: 'nav.profile', icon: '👤' },
];

export function Layout() {
  const { t } = useI18n();
  const cart = useCart();
  useTelegramBackButton();
  const count = cart.data?.itemCount ?? 0;

  return (
    <div className="app">
      <Outlet />
      <nav className="tabbar" aria-label="Main">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end} className="tab">
            <span className="tab-icon" aria-hidden="true">
              {tab.icon}
              {tab.badge && count > 0 && <span className="tab-badge">{count > 99 ? '99+' : count}</span>}
            </span>
            <span className="tab-label">{t(tab.key)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

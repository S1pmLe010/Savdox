import { useEffect, useRef } from 'react';
import { HashRouter, Route, Routes, useNavigate } from 'react-router';
import { getStartParam, routeForStartParam } from './lib/deepLinks.js';
import { useI18n } from './i18n/I18nProvider.jsx';
import { useLogin, useMe } from './hooks/queries.js';
import { getInitData, initTelegram } from './lib/telegram.js';
import { Layout } from './components/Layout.jsx';
import { Button, EmptyState, Spinner } from './components/ui.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { SearchPage } from './pages/SearchPage.jsx';
import { StorePage } from './pages/StorePage.jsx';
import { ProductPage } from './pages/ProductPage.jsx';
import { CartPage } from './pages/CartPage.jsx';
import { CheckoutPage } from './pages/CheckoutPage.jsx';
import { OrdersPage } from './pages/OrdersPage.jsx';
import { OrderDetailPage } from './pages/OrderDetailPage.jsx';
import { ProfilePage } from './pages/ProfilePage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { SellerHomePage } from './pages/seller/SellerHomePage.jsx';
import { StoreFormPage } from './pages/seller/StoreFormPage.jsx';
import { SellerStorePage } from './pages/seller/SellerStorePage.jsx';
import { ProductFormPage } from './pages/seller/ProductFormPage.jsx';
import { SellerOrderPage } from './pages/seller/SellerOrderPage.jsx';
import { AdminStoresPage } from './pages/admin/AdminStoresPage.jsx';

function AdminOnly({ children }) {
  const { t } = useI18n();
  const me = useMe();
  if (me.isPending) return <Spinner />;
  // UI convenience only: the API enforces admin access on every /admin request.
  if (!me.data?.permissions?.isAdmin) return <EmptyState icon="🔒" title={t('error.FORBIDDEN')} />;
  return children;
}

/** Opens the screen requested by a t.me/<bot>/<app>?startapp=... link, once per launch. */
function StartParamRedirect() {
  const navigate = useNavigate();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const route = routeForStartParam(getStartParam());
    if (route && window.location.hash.replace(/^#/, '') in { '': 1, '/': 1 }) navigate(route);
  }, [navigate]);
  return null;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="stores/:slug" element={<StorePage />} />
        <Route path="products/:productId" element={<ProductPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="checkout" element={<CheckoutPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/:orderId" element={<OrderDetailPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="seller" element={<SellerHomePage />} />
        <Route path="seller/stores/new" element={<StoreFormPage />} />
        <Route path="seller/stores/:storeId" element={<SellerStorePage />} />
        <Route path="seller/stores/:storeId/edit" element={<StoreFormPage />} />
        <Route path="seller/stores/:storeId/products/new" element={<ProductFormPage />} />
        <Route path="seller/products/:productId" element={<ProductFormPage />} />
        <Route path="seller/orders/:orderId" element={<SellerOrderPage />} />
        <Route
          path="admin"
          element={
            <AdminOnly>
              <AdminStoresPage />
            </AdminOnly>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

/**
 * Authenticates with the backend using Telegram initData before rendering the app.
 * The server verifies the signature; the client never asserts its own identity.
 */
export function AuthGate({ children, initData = getInitData() }) {
  const { t, errorText } = useI18n();
  const login = useLogin(initData);

  if (!initData) {
    return <EmptyState icon="📱" title={t('auth.openInTelegram')} hint={t('auth.openInTelegramHint')} />;
  }
  if (login.isPending) return <Spinner />;
  if (login.isError) {
    const blocked = login.error?.code === 'USER_BLOCKED';
    return (
      <EmptyState
        icon={blocked ? '⛔' : '⚠️'}
        title={blocked ? t('auth.blocked') : t('auth.failed')}
        hint={blocked ? undefined : errorText(login.error)}
        action={!blocked && <Button onClick={() => login.refetch()}>{t('common.retry')}</Button>}
      />
    );
  }
  return children;
}

export function App() {
  useEffect(() => initTelegram(), []);
  return (
    <AuthGate>
      <HashRouter>
        <StartParamRedirect />
        <AppRoutes />
      </HashRouter>
    </AuthGate>
  );
}

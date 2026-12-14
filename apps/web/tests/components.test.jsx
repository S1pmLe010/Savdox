import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { I18nProvider } from '../src/i18n/I18nProvider.jsx';
import { ToastProvider } from '../src/components/Toast.jsx';
import { AuthGate } from '../src/App.jsx';
import { SellerOrderPage } from '../src/pages/seller/SellerOrderPage.jsx';

function wrap(ui, { lang = 'uz', route = '/' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLang={lang}>
        <ToastProvider>
          <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

const respond = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AuthGate', () => {
  it('asks to open the app in Telegram when there is no initData', () => {
    wrap(<AuthGate initData="">secret content</AuthGate>);
    expect(screen.getByText('Ilovani Telegram orqali oching')).toBeTruthy();
    expect(screen.queryByText('secret content')).toBeNull();
  });

  it('renders children after the server accepts initData', async () => {
    const fetch = vi.fn(async () => respond(200, { success: true, data: { user: { id: '1' } } }));
    vi.stubGlobal('fetch', fetch);
    wrap(<AuthGate initData="hash=abc">app content</AuthGate>);
    expect(await screen.findByText('app content')).toBeTruthy();
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toContain('/api/v1/auth/telegram');
    expect(JSON.parse(init.body)).toEqual({ initData: 'hash=abc' });
  });

  it('shows a blocked screen for USER_BLOCKED (ru)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(403, { success: false, error: { code: 'USER_BLOCKED', message: 'blocked' } })));
    wrap(<AuthGate initData="hash=abc">app content</AuthGate>, { lang: 'ru' });
    expect(await screen.findByText('Ваш аккаунт заблокирован')).toBeTruthy();
    expect(screen.queryByText('app content')).toBeNull();
  });
});

describe('SellerOrderPage', () => {
  const order = {
    id: 'o1',
    orderNumber: 'SVD-260101-ABC123',
    status: 'preparing',
    deliveryMethod: 'pickup',
    paymentMethod: 'cash',
    paymentStatus: 'unpaid',
    items: [{ productId: 'p1', name: 'Atirgul', unitPrice: 50000, quantity: 2, lineTotal: 100000, imageUrl: null }],
    subtotal: 100000,
    deliveryFee: 0,
    total: 100000,
    store: { id: 's1', name: 'Gullar', slug: 'gullar' },
    contact: { name: 'Ali', phone: '+998901234567' },
    statusHistory: [{ status: 'pending', at: '2026-01-01T10:00:00Z', by: 'customer', note: null }],
    createdAt: '2026-01-01T10:00:00Z',
  };

  it('offers only valid next actions and sends a status update', async () => {
    const fetch = vi.fn(async (url, init) =>
      init?.method === 'PATCH'
        ? respond(200, { success: true, data: { order: { ...order, status: 'ready_for_pickup' } } })
        : respond(200, { success: true, data: { order } }),
    );
    vi.stubGlobal('fetch', fetch);
    wrap(
      <Routes>
        <Route path="/seller/orders/:orderId" element={<SellerOrderPage />} />
      </Routes>,
      { route: '/seller/orders/o1' },
    );

    const ready = await screen.findByRole('button', { name: /olib ketishga tayyor/i });
    expect(screen.queryByRole('button', { name: /yo'lga chiqdi/i })).toBeNull();
    fireEvent.click(ready);
    await vi.waitFor(() => expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
    const [url, init] = fetch.mock.calls.find(([, i]) => i?.method === 'PATCH');
    expect(String(url)).toContain('/api/v1/seller/orders/o1/status');
    expect(JSON.parse(init.body)).toEqual({ status: 'ready_for_pickup' });
  });
});

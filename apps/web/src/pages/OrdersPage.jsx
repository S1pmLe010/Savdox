import { Link } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useOrders } from '../hooks/queries.js';
import { EmptyState, Page, QueryView, StatusBadge } from '../components/ui.jsx';
import { formatDateTime, formatMoney } from '../lib/format.js';

export function OrderRow({ order, to }) {
  const { t, lang } = useI18n();
  return (
    <li>
      <Link to={to} className="order-row">
        <div>
          <p className="order-row-title">{t('orders.number', { number: order.orderNumber })}</p>
          <p className="hint small">
            {order.store.name} · {formatDateTime(order.createdAt, lang)}
          </p>
        </div>
        <div className="order-row-side">
          <StatusBadge status={order.status} />
          <strong>{formatMoney(order.total, lang)}</strong>
        </div>
      </Link>
    </li>
  );
}

export function OrdersPage() {
  const { t } = useI18n();
  const orders = useOrders({ limit: 50 });
  return (
    <Page title={t('orders.title')}>
      <QueryView query={orders}>
        {(data) =>
          data.orders.length === 0 ? (
            <EmptyState icon="📦" title={t('orders.empty')} />
          ) : (
            <ul className="list">
              {data.orders.map((order) => (
                <OrderRow key={order.id} order={order} to={`/orders/${order.id}`} />
              ))}
            </ul>
          )
        }
      </QueryView>
    </Page>
  );
}

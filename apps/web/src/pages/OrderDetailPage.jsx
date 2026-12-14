import { useParams } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCancelOrder, useOrder } from '../hooks/queries.js';
import { Button, Page, QueryView, Section, StatusBadge, Thumb } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { formatDateTime, formatMoney } from '../lib/format.js';
import { customerCanCancel, orderSteps } from '../lib/orders.js';
import { confirmDialog } from '../lib/telegram.js';

export function OrderProgress({ order }) {
  const { t } = useI18n();
  if (order.status === 'cancelled') return null;
  const steps = orderSteps(order.deliveryMethod);
  const current = steps.indexOf(order.status);
  return (
    <ol className="progress" aria-label={t('orders.history')}>
      {steps.map((step, index) => (
        <li key={step} className={index <= current ? 'done' : ''} aria-current={index === current ? 'step' : undefined}>
          <span className="progress-dot" />
          <span className="progress-label">{t(`status.${step}`)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Shared order body for customer and seller views. */
export function OrderDetails({ order, showContact }) {
  const { t, lang } = useI18n();
  const a = order.deliveryAddress;
  return (
    <>
      <div className="card order-summary">
        <div className="summary-row">
          <StatusBadge status={order.status} />
          <span className="hint small">{formatDateTime(order.createdAt, lang)}</span>
        </div>
        <OrderProgress order={order} />
        {order.cancelReason && <p className="text-danger small">{order.cancelReason}</p>}
      </div>

      <Section title={t('orders.items')}>
        <ul className="cart-list">
          {order.items.map((item) => (
            <li key={item.productId} className="cart-item">
              <Thumb src={item.imageUrl} alt={item.name} size="sm" />
              <div className="cart-item-body">
                <p className="cart-item-name">{item.name}</p>
                <p className="hint small">
                  {item.quantity} × {formatMoney(item.unitPrice, lang)}
                </p>
              </div>
              <strong>{formatMoney(item.lineTotal, lang)}</strong>
            </li>
          ))}
        </ul>
        <div className="summary card">
          <div className="summary-row">
            <span>{t('cart.subtotal')}</span>
            <span>{formatMoney(order.subtotal, lang)}</span>
          </div>
          <div className="summary-row">
            <span>{t('checkout.deliveryFee')}</span>
            <span>{order.deliveryFee === 0 ? t('checkout.free') : formatMoney(order.deliveryFee, lang)}</span>
          </div>
          <div className="summary-row summary-total">
            <span>{t('checkout.total')}</span>
            <strong>{formatMoney(order.total, lang)}</strong>
          </div>
          <p className="hint small">
            💵 {t('checkout.cash')} · {order.paymentStatus === 'paid' ? t('orders.paid') : t('orders.unpaid')}
          </p>
        </div>
      </Section>

      <Section title={t(`checkout.method.${order.deliveryMethod}`)}>
        <div className="card">
          {a ? (
            <p>
              📍 {[a.city, a.district, a.street].filter(Boolean).join(', ')}
              {a.landmark && <span className="hint"> ({a.landmark})</span>}
            </p>
          ) : (
            <p>🏬 {t('orders.pickupAt', { store: order.store.name })}</p>
          )}
          {showContact ? (
            <p>
              👤 {order.contact.name} · <a href={`tel:${order.contact.phone}`}>{order.contact.phone}</a>
            </p>
          ) : (
            <p>
              🏬 {order.store.name} · <a href={`tel:${order.store.phone}`}>{order.store.phone}</a>
            </p>
          )}
          {order.customerNote && <p className="hint">💬 {order.customerNote}</p>}
        </div>
      </Section>

      <Section title={t('orders.history')}>
        <ul className="history">
          {order.statusHistory.map((event, index) => (
            <li key={index}>
              <span>{t(`status.${event.status}`)}</span>
              <span className="hint small">
                {formatDateTime(event.at, lang)} · {t(`orders.by.${event.by}`)}
                {event.note ? ` — ${event.note}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

export function OrderDetailPage() {
  const { orderId } = useParams();
  const { t, errorText } = useI18n();
  const toast = useToast();
  const order = useOrder(orderId);
  const cancel = useCancelOrder();

  return (
    <QueryView query={order}>
      {(o) => (
        <Page title={t('orders.number', { number: o.orderNumber })}>
          <OrderDetails order={o} />
          {customerCanCancel(o) && (
            <Button
              variant="danger"
              block
              busy={cancel.isPending}
              onClick={async () => {
                if (!(await confirmDialog(t('orders.cancelConfirm')))) return;
                cancel.mutate({ orderId: o.id }, { onError: (error) => toast(errorText(error), 'error') });
              }}
            >
              {t('orders.cancel')}
            </Button>
          )}
        </Page>
      )}
    </QueryView>
  );
}

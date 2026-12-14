import { useState } from 'react';
import { useParams } from 'react-router';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import { useSellerOrder, useUpdateOrderStatus } from '../../hooks/queries.js';
import { Button, Field, Page, QueryView } from '../../components/ui.jsx';
import { useToast } from '../../components/Toast.jsx';
import { OrderDetails } from '../OrderDetailPage.jsx';
import { sellerNextStatuses } from '../../lib/orders.js';
import { haptic } from '../../lib/telegram.js';

export function SellerOrderPage() {
  const { orderId } = useParams();
  const { t, errorText } = useI18n();
  const toast = useToast();
  const order = useSellerOrder(orderId);
  const updateStatus = useUpdateOrderStatus();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const change = (status, extra = {}) =>
    updateStatus.mutate(
      { orderId, status, ...extra },
      {
        onSuccess: () => {
          haptic('success');
          setCancelling(false);
        },
        onError: (error) => toast(errorText(error), 'error'),
      },
    );

  return (
    <QueryView query={order}>
      {(o) => {
        const next = sellerNextStatuses(o);
        const forward = next.filter((s) => s !== 'cancelled');
        return (
          <Page title={t('orders.number', { number: o.orderNumber })}>
            <OrderDetails order={o} showContact />
            {next.length > 0 && (
              <div className="sticky-actions sticky-actions-column">
                {forward.map((status) => (
                  <Button key={status} block busy={updateStatus.isPending} onClick={() => change(status)}>
                    {t(`seller.action.${status}`)}
                  </Button>
                ))}
                {next.includes('cancelled') &&
                  (cancelling ? (
                    <form
                      className="card"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (reason.trim()) change('cancelled', { reason: reason.trim() });
                      }}
                    >
                      <Field label={t('seller.cancelReasonPrompt')}>
                        {(id) => <input id={id} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}
                      </Field>
                      <Button type="submit" variant="danger" block disabled={!reason.trim()} busy={updateStatus.isPending}>
                        {t('seller.action.cancelled')}
                      </Button>
                    </form>
                  ) : (
                    <Button variant="ghost" block onClick={() => setCancelling(true)}>
                      {t('seller.action.cancelled')}
                    </Button>
                  ))}
              </div>
            )}
          </Page>
        );
      }}
    </QueryView>
  );
}

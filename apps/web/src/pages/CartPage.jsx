import { Link, useNavigate } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCart, useClearCart, useRemoveCartItem, useUpdateCartItem } from '../hooks/queries.js';
import { Button, EmptyState, Notice, Page, QuantityStepper, QueryView, Thumb } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { formatMoney } from '../lib/format.js';
import { confirmDialog } from '../lib/telegram.js';

export function CartPage() {
  const { t, lang, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const cart = useCart();
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  const clear = useClearCart();
  const onError = (error) => toast(errorText(error), 'error');

  return (
    <Page title={t('cart.title')}>
      <QueryView query={cart}>
        {(c) =>
          c.items.length === 0 ? (
            <EmptyState
              icon="🛒"
              title={t('cart.empty')}
              hint={t('cart.emptyHint')}
              action={
                <Button variant="secondary" onClick={() => navigate('/')}>
                  {t('nav.home')}
                </Button>
              }
            />
          ) : (
            <>
              {c.store && (
                <Link to={`/stores/${c.store.slug}`} className="cart-store">
                  🏬 <strong>{c.store.name}</strong>
                </Link>
              )}
              <ul className="cart-list">
                {c.items.map((item) => (
                  <li key={item.productId} className={`cart-item${item.available ? '' : ' cart-item-unavailable'}`}>
                    <Link to={`/products/${item.productId}`}>
                      <Thumb src={item.imageUrl} alt={item.name} size="md" />
                    </Link>
                    <div className="cart-item-body">
                      <p className="cart-item-name">{item.name ?? '—'}</p>
                      <p className="cart-item-price">{formatMoney(item.unitPrice, lang)}</p>
                      {!item.available && (
                        <p className="text-danger small">{t(`cart.unavailable.${item.unavailableReason}`, { stock: item.stock })}</p>
                      )}
                      <div className="cart-item-actions">
                        <QuantityStepper
                          value={item.quantity}
                          max={Math.max(item.stock, 1)}
                          disabled={update.isPending}
                          onChange={(quantity) => update.mutate({ productId: item.productId, quantity }, { onError })}
                        />
                        <button
                          type="button"
                          className="link-danger"
                          aria-label={t('common.delete')}
                          onClick={() => remove.mutate(item.productId, { onError })}
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {!c.isCheckoutReady && <Notice tone="warn">{t('cart.fixItems')}</Notice>}

              <div className="summary">
                <div className="summary-row">
                  <span>{t('cart.subtotal')} ({c.itemCount})</span>
                  <strong>{formatMoney(c.subtotal, lang)}</strong>
                </div>
              </div>

              <div className="sticky-actions">
                <Button block disabled={!c.isCheckoutReady} onClick={() => navigate('/checkout')}>
                  {t('cart.checkout')} · {formatMoney(c.subtotal, lang)}
                </Button>
              </div>
              <Button
                variant="ghost"
                block
                onClick={async () => {
                  if (await confirmDialog(t('cart.clearConfirm'))) clear.mutate(undefined, { onError });
                }}
              >
                {t('cart.clear')}
              </Button>
            </>
          )
        }
      </QueryView>
    </Page>
  );
}

import { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCart, useCheckout, useMe, useStore } from '../hooks/queries.js';
import { Button, Field, Notice, Page, Spinner, ErrorState } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { formatMoney } from '../lib/format.js';
import { newIdempotencyKey } from '../lib/orders.js';
import { haptic } from '../lib/telegram.js';

/** Display-only estimate; the server computes the binding total. */
export function estimateDeliveryFee(delivery, method, subtotal) {
  if (method !== 'seller_delivery') return 0;
  const seller = delivery?.sellerDelivery;
  if (!seller?.enabled) return 0;
  if (seller.freeFrom !== undefined && seller.freeFrom !== null && subtotal >= seller.freeFrom) return 0;
  return seller.fee ?? 0;
}

export function CheckoutPage() {
  const cart = useCart();
  const store = useStore(cart.data?.store?.slug);
  const me = useMe();

  if (cart.isPending || me.isPending || (cart.data?.store && store.isPending)) return <Spinner />;
  if (cart.isError) return <ErrorState error={cart.error} onRetry={() => cart.refetch()} />;
  if (store.isError) return <ErrorState error={store.error} onRetry={() => store.refetch()} />;
  if (!cart.data.items.length) return <Navigate to="/cart" replace />;
  return <CheckoutForm cart={cart.data} store={store.data} profilePhone={me.data?.user.phone ?? ''} />;
}

function CheckoutForm({ cart, store, profilePhone }) {
  const { t, lang, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const checkout = useCheckout();
  // One key per checkout attempt: a retry after a network error reuses it,
  // so the server returns the already-created order instead of a duplicate.
  const idempotencyKey = useRef(newIdempotencyKey());

  const methods = ['seller_delivery', 'pickup'].filter((m) =>
    m === 'seller_delivery' ? store.delivery.sellerDelivery?.enabled : store.delivery.pickup?.enabled,
  );
  const [method, setMethod] = useState(methods[0]);
  const [address, setAddress] = useState({ city: store.address.city ?? '', district: '', street: '', landmark: '' });
  const [phone, setPhone] = useState(profilePhone);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  const fee = estimateDeliveryFee(store.delivery, method, cart.subtotal);
  const needsAddress = method === 'seller_delivery';
  const phoneValid = /^\+?[0-9]{7,15}$/.test(phone.replace(/[\s()-]/g, ''));
  const addressValid = !needsAddress || (address.city.trim().length >= 2 && address.street.trim().length >= 2);
  const valid = phoneValid && addressValid && method;

  async function submit(event) {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    const clean = (value) => value.trim() || undefined;
    try {
      const order = await checkout.mutateAsync({
        idempotencyKey: idempotencyKey.current,
        deliveryMethod: method,
        contactPhone: phone.replace(/[\s()-]/g, ''),
        customerNote: clean(note),
        ...(needsAddress && {
          deliveryAddress: {
            city: address.city.trim(),
            street: address.street.trim(),
            district: clean(address.district),
            landmark: clean(address.landmark),
          },
        }),
      });
      haptic('success');
      toast(t('checkout.success'));
      navigate(`/orders/${order.id}`, { replace: true });
    } catch (error) {
      haptic('error');
      // Business errors mean no order was created: a new attempt needs a new key.
      if (error.status >= 400 && error.status < 500) idempotencyKey.current = newIdempotencyKey();
      toast(errorText(error), 'error');
    }
  }

  const setAddr = (key) => (event) => setAddress((a) => ({ ...a, [key]: event.target.value }));

  return (
    <Page title={t('checkout.title')}>
      <form onSubmit={submit} noValidate>
        <fieldset className="card">
          <legend>{t('checkout.deliveryMethod')}</legend>
          {methods.map((m) => (
            <label key={m} className="radio">
              <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} />
              {t(`checkout.method.${m}`)}
              {m === 'pickup' && <span className="hint"> — {store.address.city}, {store.address.street}</span>}
            </label>
          ))}
        </fieldset>

        {needsAddress && (
          <fieldset className="card">
            <legend>{t('checkout.address')}</legend>
            <Field label={t('checkout.city')} error={touched && address.city.trim().length < 2 ? t('common.required') : null}>
              {(id) => <input id={id} value={address.city} onChange={setAddr('city')} autoComplete="address-level2" />}
            </Field>
            <Field label={t('checkout.district')} optional>
              {(id) => <input id={id} value={address.district} onChange={setAddr('district')} />}
            </Field>
            <Field label={t('checkout.street')} error={touched && address.street.trim().length < 2 ? t('common.required') : null}>
              {(id) => <input id={id} value={address.street} onChange={setAddr('street')} autoComplete="street-address" />}
            </Field>
            <Field label={t('checkout.landmark')} optional>
              {(id) => <input id={id} value={address.landmark} onChange={setAddr('landmark')} />}
            </Field>
          </fieldset>
        )}

        <fieldset className="card">
          <Field label={t('checkout.phone')} error={touched && !phoneValid ? t('error.PHONE_REQUIRED') : null}>
            {(id) => (
              <input id={id} type="tel" inputMode="tel" autoComplete="tel" placeholder="+998901234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
            )}
          </Field>
          <Field label={t('checkout.note')} optional>
            {(id) => (
              <textarea id={id} rows={2} maxLength={500} placeholder={t('checkout.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
            )}
          </Field>
        </fieldset>

        <div className="summary card">
          <div className="summary-row">
            <span>{t('checkout.payment')}</span>
            <span>💵 {t('checkout.cash')}</span>
          </div>
          <div className="summary-row">
            <span>{t('cart.subtotal')}</span>
            <span>{formatMoney(cart.subtotal, lang)}</span>
          </div>
          <div className="summary-row">
            <span>{t('checkout.deliveryFee')}</span>
            <span>{fee === 0 ? t('checkout.free') : formatMoney(fee, lang)}</span>
          </div>
          <div className="summary-row summary-total">
            <span>{t('checkout.total')}</span>
            <strong>{formatMoney(cart.subtotal + fee, lang)}</strong>
          </div>
          <p className="hint small">{t('checkout.estimateHint')}</p>
        </div>

        {methods.length === 0 && <Notice tone="warn">{t('error.DELIVERY_METHOD_UNAVAILABLE')}</Notice>}

        <div className="sticky-actions">
          <Button type="submit" block busy={checkout.isPending} disabled={methods.length === 0}>
            {t('checkout.submit')}
          </Button>
        </div>
      </form>
    </Page>
  );
}

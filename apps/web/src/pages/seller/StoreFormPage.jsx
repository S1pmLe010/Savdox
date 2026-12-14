import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import { useCategories, useCreateStore, useSellerStore, useUpdateStore } from '../../hooks/queries.js';
import { Button, Field, Page, QueryView, Spinner } from '../../components/ui.jsx';
import { useToast } from '../../components/Toast.jsx';

const EMPTY = {
  name: '',
  description: '',
  phone: '',
  categoryIds: [],
  address: { city: '', district: '', street: '', landmark: '' },
  delivery: { sellerDelivery: { enabled: true, fee: '', freeFrom: '', note: '' }, pickup: { enabled: true } },
};

function fromStore(store) {
  const seller = store.delivery.sellerDelivery ?? {};
  return {
    name: store.name,
    description: store.description ?? '',
    phone: store.phone,
    categoryIds: store.categoryIds,
    address: { city: '', district: '', street: '', landmark: '', ...store.address },
    delivery: {
      sellerDelivery: { enabled: Boolean(seller.enabled), fee: seller.fee ?? '', freeFrom: seller.freeFrom ?? '', note: seller.note ?? '' },
      pickup: { enabled: Boolean(store.delivery.pickup?.enabled) },
    },
  };
}

/** Converts form state into the API payload (empty optional strings omitted). */
export function toStorePayload(form) {
  const opt = (value) => (String(value ?? '').trim() === '' ? undefined : String(value).trim());
  const num = (value) => (String(value ?? '').trim() === '' ? undefined : Number(value));
  const seller = form.delivery.sellerDelivery;
  return {
    name: form.name.trim(),
    description: opt(form.description),
    phone: form.phone.replace(/[\s()-]/g, ''),
    categoryIds: form.categoryIds,
    address: {
      city: form.address.city.trim(),
      district: opt(form.address.district),
      street: opt(form.address.street),
      landmark: opt(form.address.landmark),
    },
    delivery: {
      sellerDelivery: seller.enabled
        ? { enabled: true, fee: num(seller.fee) ?? 0, freeFrom: num(seller.freeFrom), note: opt(seller.note) }
        : { enabled: false },
      pickup: { enabled: form.delivery.pickup.enabled },
    },
  };
}

export function StoreFormPage() {
  const { storeId } = useParams();
  const store = useSellerStore(storeId);
  if (!storeId) return <StoreForm initial={EMPTY} />;
  return <QueryView query={store}>{(s) => <StoreForm initial={fromStore(s)} storeId={s.id} />}</QueryView>;
}

function StoreForm({ initial, storeId }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const categories = useCategories();
  const create = useCreateStore();
  const update = useUpdateStore();
  const [form, setForm] = useState(initial);
  const [touched, setTouched] = useState(false);

  const set = (path, value) =>
    setForm((prev) => {
      const next = structuredClone(prev);
      const keys = path.split('.');
      let target = next;
      for (const key of keys.slice(0, -1)) target = target[key];
      target[keys.at(-1)] = value;
      return next;
    });
  const bind = (path) => ({
    value: path.split('.').reduce((o, k) => o[k], form),
    onChange: (event) => set(path, event.target.type === 'checkbox' ? event.target.checked : event.target.value),
  });

  const errors = {
    name: form.name.trim().length < 2,
    phone: !/^\+?[0-9]{7,15}$/.test(form.phone.replace(/[\s()-]/g, '')),
    categoryIds: form.categoryIds.length < 1 || form.categoryIds.length > 5,
    city: form.address.city.trim().length < 2,
    delivery: !form.delivery.sellerDelivery.enabled && !form.delivery.pickup.enabled,
  };
  const valid = !Object.values(errors).some(Boolean);

  const toggleCategory = (id) =>
    set('categoryIds', form.categoryIds.includes(id) ? form.categoryIds.filter((c) => c !== id) : [...form.categoryIds, id]);

  async function submit(event) {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    try {
      const payload = toStorePayload(form);
      const saved = storeId ? await update.mutateAsync({ id: storeId, ...payload }) : await create.mutateAsync(payload);
      toast(t('common.saved'));
      navigate(`/seller/stores/${saved.id}`, { replace: true });
    } catch (error) {
      toast(errorText(error), 'error');
    }
  }

  const err = (key, message = t('common.required')) => (touched && errors[key] ? message : null);

  return (
    <Page title={t(storeId ? 'storeForm.editTitle' : 'storeForm.createTitle')}>
      <form onSubmit={submit} noValidate>
        <fieldset className="card">
          <Field label={t('storeForm.name')} error={err('name')}>
            {(id) => <input id={id} maxLength={80} {...bind('name')} />}
          </Field>
          <Field label={t('storeForm.description')} optional>
            {(id) => <textarea id={id} rows={3} maxLength={2000} {...bind('description')} />}
          </Field>
          <Field label={t('storeForm.phone')} error={err('phone', t('error.VALIDATION_ERROR'))}>
            {(id) => <input id={id} type="tel" inputMode="tel" placeholder="+998901234567" {...bind('phone')} />}
          </Field>
        </fieldset>

        <fieldset className="card">
          <legend>{t('storeForm.categories')}</legend>
          {categories.isPending ? (
            <Spinner />
          ) : (
            <div className="chips chips-wrap">
              {(categories.data ?? []).map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className={`chip${form.categoryIds.includes(category.id) ? ' chip-active' : ''}`}
                  aria-pressed={form.categoryIds.includes(category.id)}
                  onClick={() => toggleCategory(category.id)}
                >
                  {category.icon} {category.name}
                </button>
              ))}
            </div>
          )}
          {err('categoryIds') && <p className="field-message">{t('storeForm.categories')}</p>}
        </fieldset>

        <fieldset className="card">
          <legend>{t('storeForm.address')}</legend>
          <Field label={t('checkout.city')} error={err('city')}>
            {(id) => <input id={id} {...bind('address.city')} />}
          </Field>
          <Field label={t('checkout.district')} optional>
            {(id) => <input id={id} {...bind('address.district')} />}
          </Field>
          <Field label={t('checkout.street')} optional>
            {(id) => <input id={id} {...bind('address.street')} />}
          </Field>
          <Field label={t('checkout.landmark')} optional>
            {(id) => <input id={id} {...bind('address.landmark')} />}
          </Field>
        </fieldset>

        <fieldset className="card">
          <legend>{t('storeForm.delivery')}</legend>
          <label className="check">
            <input type="checkbox" checked={form.delivery.sellerDelivery.enabled} onChange={bind('delivery.sellerDelivery.enabled').onChange} />
            {t('storeForm.sellerDelivery')}
          </label>
          {form.delivery.sellerDelivery.enabled && (
            <>
              <Field label={t('storeForm.fee')}>
                {(id) => <input id={id} type="number" inputMode="numeric" min="0" step="1000" {...bind('delivery.sellerDelivery.fee')} />}
              </Field>
              <Field label={t('storeForm.freeFrom')} optional>
                {(id) => <input id={id} type="number" inputMode="numeric" min="0" step="1000" {...bind('delivery.sellerDelivery.freeFrom')} />}
              </Field>
              <Field label={t('storeForm.deliveryNote')} optional>
                {(id) => <input id={id} maxLength={300} {...bind('delivery.sellerDelivery.note')} />}
              </Field>
            </>
          )}
          <label className="check">
            <input type="checkbox" checked={form.delivery.pickup.enabled} onChange={bind('delivery.pickup.enabled').onChange} />
            {t('storeForm.pickup')}
          </label>
          {err('delivery') && <p className="field-message">{t('error.DELIVERY_METHOD_UNAVAILABLE')}</p>}
        </fieldset>

        <div className="sticky-actions">
          <Button type="submit" block busy={create.isPending || update.isPending}>
            {storeId ? t('common.save') : t('storeForm.submitCreate')}
          </Button>
        </div>
      </form>
    </Page>
  );
}

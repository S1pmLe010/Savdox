import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import {
  useAddProductImage,
  useCategories,
  useCreateProduct,
  useRemoveProductImage,
  useSellerProduct,
  useUpdateProduct,
} from '../../hooks/queries.js';
import { Button, Field, Notice, Page, QueryView } from '../../components/ui.jsx';
import { ImagePicker } from '../../components/ImagePicker.jsx';
import { useToast } from '../../components/Toast.jsx';
import { confirmDialog } from '../../lib/telegram.js';

const MAX_IMAGES = 8;

function toForm(product) {
  return {
    name: product?.name ?? '',
    description: product?.description ?? '',
    categoryId: product?.categoryId ?? '',
    price: product?.price ?? '',
    oldPrice: product?.oldPrice ?? '',
    stock: product?.stock ?? 1,
    status: product?.status ?? 'active',
    attributes: product?.attributes ?? [],
  };
}

/** Form state -> API payload. Prices/stock are integers; empty oldPrice clears it. */
export function toProductPayload(form) {
  return {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    categoryId: form.categoryId,
    price: Number(form.price),
    oldPrice: form.oldPrice === '' || form.oldPrice === null ? null : Number(form.oldPrice),
    stock: Number(form.stock),
    status: form.status,
    attributes: form.attributes.filter((a) => a.name.trim() && a.value.trim()).map((a) => ({ name: a.name.trim(), value: a.value.trim() })),
  };
}

export function ProductFormPage() {
  const { productId, storeId } = useParams();
  const product = useSellerProduct(productId);
  if (!productId) return <ProductForm storeId={storeId} />;
  return <QueryView query={product}>{(p) => <ProductForm key={p.id} product={p} storeId={p.storeId} />}</QueryView>;
}

function ProductForm({ product, storeId }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const categories = useCategories();
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const addImage = useAddProductImage();
  const removeImage = useRemoveProductImage();
  const [form, setForm] = useState(() => toForm(product));
  const [touched, setTouched] = useState(false);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const isInt = (v, min) => v !== '' && Number.isInteger(Number(v)) && Number(v) >= min;
  const errors = {
    name: form.name.trim().length < 2,
    categoryId: !form.categoryId,
    price: !isInt(form.price, form.status === 'active' ? 1 : 0),
    oldPrice: form.oldPrice !== '' && form.oldPrice !== null && (!isInt(form.oldPrice, 0) || Number(form.oldPrice) <= Number(form.price)),
    stock: !isInt(form.stock, 0),
  };
  const valid = !Object.values(errors).some(Boolean);
  const err = (key, message = t('common.required')) => (touched && errors[key] ? message : null);
  const onError = (error) => toast(errorText(error), 'error');

  async function submit(event) {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    try {
      const payload = toProductPayload(form);
      if (product) {
        await update.mutateAsync({ id: product.id, ...payload });
        toast(t('common.saved'));
      } else {
        const created = await create.mutateAsync({ storeId, ...payload });
        toast(t('common.saved'));
        navigate(`/seller/products/${created.id}`, { replace: true });
      }
    } catch (error) {
      onError(error);
    }
  }

  const setAttr = (index, key, value) =>
    setForm((f) => ({ ...f, attributes: f.attributes.map((a, i) => (i === index ? { ...a, [key]: value } : a)) }));

  return (
    <Page title={t(product ? 'productForm.editTitle' : 'productForm.createTitle')}>
      <section className="card">
        <p className="label">{t('productForm.images', { count: product?.images.length ?? 0 })}</p>
        {product ? (
          <>
            <div className="image-grid">
              {product.images.map((image) => (
                <div key={image.id} className="image-tile">
                  <img src={image.url} alt="" />
                  <button
                    type="button"
                    aria-label={t('common.delete')}
                    onClick={async () => {
                      if (await confirmDialog(`${t('common.delete')}?`)) removeImage.mutate({ id: product.id, imageId: image.id }, { onError });
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <ImagePicker
              label={t('productForm.addImage')}
              busy={addImage.isPending}
              disabled={product.images.length >= MAX_IMAGES}
              onPick={(file) => addImage.mutate({ id: product.id, file }, { onError })}
            />
          </>
        ) : (
          <Notice>{t('productForm.saveFirst')}</Notice>
        )}
      </section>

      <form onSubmit={submit} noValidate>
        <fieldset className="card">
          <Field label={t('productForm.name')} error={err('name')}>
            {(id) => <input id={id} maxLength={200} value={form.name} onChange={set('name')} />}
          </Field>
          <Field label={t('productForm.category')} error={err('categoryId')}>
            {(id) => (
              <select id={id} value={form.categoryId} onChange={set('categoryId')}>
                <option value="">{t('productForm.chooseCategory')}</option>
                {(categories.data ?? []).map((root) => (
                  <optgroup key={root.id} label={root.name}>
                    <option value={root.id}>{root.name}</option>
                    {root.children.map((child) => (
                      <option key={child.id} value={child.id}>
                        {child.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </Field>
          <div className="grid-2">
            <Field label={t('productForm.price')} error={err('price', t('error.INVALID_PRICE'))}>
              {(id) => <input id={id} type="number" inputMode="numeric" min="0" step="1000" value={form.price} onChange={set('price')} />}
            </Field>
            <Field label={t('productForm.oldPrice')} optional error={err('oldPrice', t('error.INVALID_OLD_PRICE'))}>
              {(id) => <input id={id} type="number" inputMode="numeric" min="0" step="1000" value={form.oldPrice ?? ''} onChange={set('oldPrice')} />}
            </Field>
          </div>
          <div className="grid-2">
            <Field label={t('productForm.stock')} error={err('stock')}>
              {(id) => <input id={id} type="number" inputMode="numeric" min="0" value={form.stock} onChange={set('stock')} />}
            </Field>
            <Field label={t('productForm.status')}>
              {(id) => (
                <select id={id} value={form.status} onChange={set('status')}>
                  {['active', 'draft', 'archived'].map((s) => (
                    <option key={s} value={s}>
                      {t(`productStatus.${s}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <Field label={t('productForm.description')} optional>
            {(id) => <textarea id={id} rows={4} maxLength={5000} value={form.description} onChange={set('description')} />}
          </Field>
        </fieldset>

        <fieldset className="card">
          <legend>{t('productForm.attributes')}</legend>
          {form.attributes.map((attr, index) => (
            <div key={index} className="attr-row">
              <input aria-label={t('productForm.attrName')} placeholder={t('productForm.attrName')} maxLength={50} value={attr.name} onChange={(e) => setAttr(index, 'name', e.target.value)} />
              <input aria-label={t('productForm.attrValue')} placeholder={t('productForm.attrValue')} maxLength={200} value={attr.value} onChange={(e) => setAttr(index, 'value', e.target.value)} />
              <button type="button" className="link-danger" aria-label={t('common.delete')} onClick={() => setForm((f) => ({ ...f, attributes: f.attributes.filter((_, i) => i !== index) }))}>
                ✕
              </button>
            </div>
          ))}
          {form.attributes.length < 30 && (
            <Button variant="ghost" onClick={() => setForm((f) => ({ ...f, attributes: [...f.attributes, { name: '', value: '' }] }))}>
              + {t('productForm.addAttribute')}
            </Button>
          )}
        </fieldset>

        <div className="sticky-actions">
          <Button type="submit" block busy={create.isPending || update.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Page>
  );
}

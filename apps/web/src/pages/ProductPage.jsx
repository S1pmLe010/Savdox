import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useAddToCart, useProduct } from '../hooks/queries.js';
import { Button, Page, Price, QuantityStepper, QueryView, Section, Thumb } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { confirmDialog, haptic } from '../lib/telegram.js';

function Gallery({ images, name }) {
  if (images.length === 0) return <Thumb size="hero" alt={name} />;
  return (
    <div className="gallery" aria-label={name}>
      {images.map((image) => (
        <img key={image.id} src={image.url} alt={name} loading="lazy" />
      ))}
    </div>
  );
}

export function ProductPage() {
  const { productId } = useParams();
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const product = useProduct(productId);
  const addToCart = useAddToCart();
  const [quantity, setQuantity] = useState(1);

  async function add(p) {
    try {
      await addToCart.mutateAsync({ productId: p.id, quantity });
      haptic('success');
      toast(t('product.added'));
    } catch (error) {
      if (error.code === 'CART_STORE_CONFLICT' && (await confirmDialog(t('product.replaceCartConfirm')))) {
        await addToCart.mutateAsync({ productId: p.id, quantity, replaceCart: true }).catch((e) => toast(errorText(e), 'error'));
        haptic('success');
        toast(t('product.added'));
        return;
      }
      if (error.code !== 'CART_STORE_CONFLICT') {
        haptic('error');
        toast(errorText(error), 'error');
      }
    }
  }

  return (
    <Page>
      <QueryView query={product}>
        {(p) => (
          <>
            <Gallery images={p.images} name={p.name} />
            <div className="product-head">
              <h1>{p.name}</h1>
              <Price price={p.price} oldPrice={p.oldPrice} size="lg" />
              <p className={p.inStock ? 'hint' : 'text-danger'}>
                {p.inStock ? t('product.inStock', { count: p.stock }) : t('product.outOfStock')}
              </p>
            </div>

            <Link to={`/stores/${p.store.slug}`} className="store-link card">
              <Thumb src={p.store.logoUrl} alt={p.store.name} size="sm" />
              <span>
                <span className="hint">{t('product.store')}</span>
                <br />
                <strong>{p.store.name}</strong>
              </span>
              <span aria-hidden="true">›</span>
            </Link>

            {p.attributes.length > 0 && (
              <Section title={t('product.attributes')}>
                <dl className="attributes">
                  {p.attributes.map((attr) => (
                    <div key={attr.name}>
                      <dt>{attr.name}</dt>
                      <dd>{attr.value}</dd>
                    </div>
                  ))}
                </dl>
              </Section>
            )}
            {p.description && (
              <Section title={t('product.description')}>
                <p className="description">{p.description}</p>
              </Section>
            )}

            <div className="sticky-actions">
              {p.inStock && <QuantityStepper value={quantity} max={p.stock} onChange={setQuantity} />}
              <Button block disabled={!p.inStock} busy={addToCart.isPending} onClick={() => add(p)}>
                {t('product.addToCart')}
              </Button>
              {addToCart.isSuccess && (
                <Button variant="secondary" onClick={() => navigate('/cart')}>
                  {t('product.goToCart')}
                </Button>
              )}
            </div>
          </>
        )}
      </QueryView>
    </Page>
  );
}

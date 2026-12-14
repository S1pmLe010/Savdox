import { useParams } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useProducts, useStore } from '../hooks/queries.js';
import { EmptyState, Page, QueryView, Section, Thumb } from '../components/ui.jsx';
import { ProductGrid } from '../components/cards.jsx';
import { formatMoney } from '../lib/format.js';

export function DeliveryInfo({ delivery }) {
  const { t, lang } = useI18n();
  const seller = delivery?.sellerDelivery;
  return (
    <ul className="delivery-info">
      {seller?.enabled && (
        <li>
          🚚 {t('store.deliveryFee', { fee: seller.fee ? formatMoney(seller.fee, lang) : t('checkout.free') })}
          {seller.freeFrom ? `, ${t('store.freeFrom', { amount: formatMoney(seller.freeFrom, lang) })}` : ''}
          {seller.note && <span className="hint"> — {seller.note}</span>}
        </li>
      )}
      {delivery?.pickup?.enabled && <li>🏬 {t('store.pickup')}</li>}
    </ul>
  );
}

export function StorePage() {
  const { slug } = useParams();
  const { t } = useI18n();
  const store = useStore(slug);
  const products = useProducts({ storeSlug: slug, limit: 50 });

  return (
    <Page>
      <QueryView query={store}>
        {(s) => (
          <>
            <div className="store-hero">
              <Thumb src={s.logoUrl} alt={s.name} size="lg" />
              <div>
                <h1>{s.name}</h1>
                {s.description && <p className="hint">{s.description}</p>}
              </div>
            </div>
            <div className="card">
              <p>
                📍 {[s.address.city, s.address.district, s.address.street].filter(Boolean).join(', ')}
                {s.address.landmark && <span className="hint"> ({s.address.landmark})</span>}
              </p>
              <DeliveryInfo delivery={s.delivery} />
              <a className="btn btn-secondary btn-block" href={`tel:${s.phone}`}>
                📞 {t('store.call')} {s.phone}
              </a>
            </div>
          </>
        )}
      </QueryView>
      <Section title={t('store.products')}>
        <QueryView query={products}>
          {(data) =>
            data.products.length === 0 ? <EmptyState title={t('common.empty')} /> : <ProductGrid products={data.products} />
          }
        </QueryView>
      </Section>
    </Page>
  );
}

import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import { useSellerOrders, useSellerProducts, useSellerStore, useUploadLogo } from '../../hooks/queries.js';
import { EmptyState, Notice, Page, Price, QueryView, StatusBadge, Thumb } from '../../components/ui.jsx';
import { ImagePicker } from '../../components/ImagePicker.jsx';
import { useToast } from '../../components/Toast.jsx';
import { OrderRow } from '../OrdersPage.jsx';
import { shareLink, storeShareLink } from '../../lib/deepLinks.js';

const ORDER_FILTERS = ['', 'pending', 'confirmed', 'preparing', 'delivering', 'ready_for_pickup', 'completed', 'cancelled'];

function ProductsTab({ storeId }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  const products = useSellerProducts({ storeId, status: status || undefined, limit: 50 });
  return (
    <>
      <div className="toolbar">
        <select aria-label={t('productForm.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('common.all')}</option>
          {['active', 'draft', 'archived'].map((s) => (
            <option key={s} value={s}>
              {t(`productStatus.${s}`)}
            </option>
          ))}
        </select>
        <Link className="btn btn-primary" to={`/seller/stores/${storeId}/products/new`}>
          + {t('seller.addProduct')}
        </Link>
      </div>
      <QueryView query={products}>
        {(data) =>
          data.products.length === 0 ? (
            <EmptyState icon="📦" title={t('seller.noProducts')} />
          ) : (
            <ul className="list">
              {data.products.map((product) => (
                <li key={product.id}>
                  <Link to={`/seller/products/${product.id}`} className="seller-product">
                    <Thumb src={product.images[0]?.url} alt={product.name} size="sm" />
                    <div>
                      <p className="cart-item-name">{product.name}</p>
                      <Price price={product.price} oldPrice={product.oldPrice} size="sm" />
                      <p className="hint small">
                        {t('productForm.stock')}: {product.stock}
                      </p>
                    </div>
                    <StatusBadge status={product.status} kind="productStatus" />
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  );
}

function OrdersTab({ storeId }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('pending');
  const orders = useSellerOrders({ storeId, status: status || undefined, limit: 50 });
  return (
    <>
      <div className="chips" role="tablist">
        {ORDER_FILTERS.map((s) => (
          <button key={s || 'all'} type="button" role="tab" aria-selected={status === s} className={`chip${status === s ? ' chip-active' : ''}`} onClick={() => setStatus(s)}>
            {s ? t(`status.${s}`) : t('common.all')}
          </button>
        ))}
      </div>
      <QueryView query={orders}>
        {(data) =>
          data.orders.length === 0 ? (
            <EmptyState icon="🧾" title={t('seller.noOrders')} />
          ) : (
            <ul className="list">
              {data.orders.map((order) => (
                <OrderRow key={order.id} order={order} to={`/seller/orders/${order.id}`} />
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  );
}

export function SellerStorePage() {
  const { storeId } = useParams();
  const { t, errorText } = useI18n();
  const toast = useToast();
  const store = useSellerStore(storeId);
  const uploadLogo = useUploadLogo();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'orders' ? 'orders' : 'products';

  return (
    <QueryView query={store}>
      {(s) => (
        <Page>
          <div className="store-hero">
            <Thumb src={s.logoUrl} alt={s.name} size="lg" />
            <div>
              <h1>{s.name}</h1>
              <StatusBadge status={s.status} kind="storeStatus" />
            </div>
          </div>
          {s.status === 'pending' && <Notice>{t('seller.pendingHint')}</Notice>}
          {s.status === 'suspended' && <Notice tone="danger">{t('seller.suspendedHint', { reason: s.statusReason ?? '' })}</Notice>}

          <div className="toolbar">
            <ImagePicker
              label={t('seller.uploadLogo')}
              busy={uploadLogo.isPending}
              disabled={s.status === 'suspended'}
              onPick={(file) =>
                uploadLogo.mutate({ id: s.id, file }, { onSuccess: () => toast(t('common.saved')), onError: (e) => toast(errorText(e), 'error') })
              }
            />
            <Link className="btn btn-secondary" to={`/seller/stores/${s.id}/edit`}>
              ⚙️ {t('seller.settings')}
            </Link>
            {s.status === 'active' && storeShareLink(s.slug) && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  const result = await shareLink(storeShareLink(s.slug), s.name);
                  if (result === 'copied') toast(t('seller.linkCopied'));
                }}
              >
                🔗 {t('seller.share')}
              </button>
            )}
          </div>

          <div className="segmented" role="tablist">
            {['products', 'orders'].map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? 'active' : ''} onClick={() => setParams({ tab: name }, { replace: true })}>
                {t(`seller.${name}`)}
              </button>
            ))}
          </div>
          {tab === 'products' ? <ProductsTab storeId={s.id} /> : <OrdersTab storeId={s.id} />}
        </Page>
      )}
    </QueryView>
  );
}

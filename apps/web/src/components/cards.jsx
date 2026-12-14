import { Link } from 'react-router';
import { Price, Thumb } from './ui.jsx';
import { useI18n } from '../i18n/I18nProvider.jsx';

export function ProductCard({ product }) {
  const { t } = useI18n();
  return (
    <Link to={`/products/${product.id}`} className="product-card">
      <div className="product-card-image">
        <Thumb src={product.images[0]?.url} alt={product.name} size="fill" />
        {!product.inStock && <span className="badge badge-muted product-card-flag">{t('product.outOfStock')}</span>}
      </div>
      <div className="product-card-body">
        <Price price={product.price} oldPrice={product.oldPrice} size="sm" />
        <p className="product-card-name">{product.name}</p>
      </div>
    </Link>
  );
}

export function ProductGrid({ products }) {
  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}

export function StoreCard({ store }) {
  return (
    <Link to={`/stores/${store.slug}`} className="store-card">
      <Thumb src={store.logoUrl} alt={store.name} size="sm" />
      <div>
        <p className="store-card-name">{store.name}</p>
        <p className="hint store-card-meta">{store.address?.city}</p>
      </div>
    </Link>
  );
}

import { Link } from 'react-router';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import { useSellerStores } from '../../hooks/queries.js';
import { EmptyState, Page, QueryView, StatusBadge, Thumb } from '../../components/ui.jsx';

export function SellerHomePage() {
  const { t } = useI18n();
  const stores = useSellerStores();
  const create = (
    <Link className="btn btn-primary" to="/seller/stores/new">
      + {t('seller.createStore')}
    </Link>
  );

  return (
    <Page title={t('seller.myStores')}>
      <QueryView query={stores}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState icon="🏪" title={t('seller.noStores')} hint={t('profile.sellerHint')} action={create} />
          ) : (
            <>
              <ul className="list">
                {list.map((store) => (
                  <li key={store.id}>
                    <Link to={`/seller/stores/${store.id}`} className="store-card store-card-wide">
                      <Thumb src={store.logoUrl} alt={store.name} size="sm" />
                      <div>
                        <p className="store-card-name">{store.name}</p>
                        <StatusBadge status={store.status} kind="storeStatus" />
                      </div>
                      <span aria-hidden="true">›</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {create}
            </>
          )
        }
      </QueryView>
    </Page>
  );
}

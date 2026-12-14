import { useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider.jsx';
import { useAdminStores, useSetStoreStatus } from '../../hooks/queries.js';
import { Button, EmptyState, Page, QueryView, StatusBadge, Thumb } from '../../components/ui.jsx';
import { useToast } from '../../components/Toast.jsx';

export function AdminStoresPage() {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const stores = useAdminStores({ status: status || undefined, limit: 50 });
  const setStoreStatus = useSetStoreStatus();

  const act = (storeId, next) => {
    let reason;
    if (next === 'suspended') {
      reason = window.prompt(t('admin.suspendReason'))?.trim();
      if (!reason) return;
    }
    setStoreStatus.mutate({ storeId, status: next, reason }, { onError: (error) => toast(errorText(error), 'error') });
  };

  return (
    <Page title={t('admin.title')}>
      <div className="chips" role="tablist">
        {['pending', 'active', 'suspended', ''].map((s) => (
          <button key={s || 'all'} type="button" role="tab" aria-selected={status === s} className={`chip${status === s ? ' chip-active' : ''}`} onClick={() => setStatus(s)}>
            {s ? t(`storeStatus.${s}`) : t('common.all')}
          </button>
        ))}
      </div>
      <QueryView query={stores}>
        {(data) =>
          data.stores.length === 0 ? (
            <EmptyState icon="✅" title={t('admin.noPending')} />
          ) : (
            <ul className="list">
              {data.stores.map((store) => (
                <li key={store.id} className="card admin-store">
                  <div className="admin-store-head">
                    <Thumb src={store.logoUrl} alt={store.name} size="sm" />
                    <div>
                      <p className="store-card-name">{store.name}</p>
                      <p className="hint small">
                        {store.address.city} · {store.phone}
                      </p>
                    </div>
                    <StatusBadge status={store.status} kind="storeStatus" />
                  </div>
                  {store.description && <p className="small">{store.description}</p>}
                  {store.statusReason && <p className="text-danger small">{store.statusReason}</p>}
                  <div className="toolbar">
                    {store.status !== 'active' && (
                      <Button busy={setStoreStatus.isPending} onClick={() => act(store.id, 'active')}>
                        {store.status === 'pending' ? t('admin.approve') : t('admin.activate')}
                      </Button>
                    )}
                    {store.status !== 'suspended' && (
                      <Button variant="danger" busy={setStoreStatus.isPending} onClick={() => act(store.id, 'suspended')}>
                        {t('admin.suspend')}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </Page>
  );
}

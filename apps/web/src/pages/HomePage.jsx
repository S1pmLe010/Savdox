import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCategories, useProducts, useStores } from '../hooks/queries.js';
import { EmptyState, Page, QueryView, Section } from '../components/ui.jsx';
import { ProductGrid, StoreCard } from '../components/cards.jsx';

export function SearchBox({ initial = '', onSubmit }) {
  const { t } = useI18n();
  const [value, setValue] = useState(initial);
  return (
    <form
      className="search-box"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(value.trim());
      }}
    >
      <span aria-hidden="true">🔍</span>
      <input
        type="search"
        enterKeyHint="search"
        value={value}
        placeholder={t('home.searchPlaceholder')}
        aria-label={t('home.searchPlaceholder')}
        onChange={(event) => setValue(event.target.value)}
      />
    </form>
  );
}

export function HomePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const categories = useCategories();
  const stores = useStores({ limit: 10 });
  const products = useProducts({ limit: 20, sort: 'newest' });

  return (
    <Page>
      <div className="home-hero">
        <p className="brand">SAVDOX</p>
        <SearchBox onSubmit={(q) => navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search')} />
      </div>

      <Section title={t('home.categories')}>
        <QueryView query={categories}>
          {(list) => (
            <div className="chips" role="list">
              {list.map((category) => (
                <Link key={category.id} role="listitem" className="chip" to={`/search?categoryId=${category.id}`}>
                  <span aria-hidden="true">{category.icon}</span> {category.name}
                </Link>
              ))}
            </div>
          )}
        </QueryView>
      </Section>

      <Section title={t('home.stores')}>
        <QueryView query={stores}>
          {(data) =>
            data.stores.length === 0 ? (
              <p className="hint">{t('home.noStores')}</p>
            ) : (
              <div className="store-row">
                {data.stores.map((store) => (
                  <StoreCard key={store.id} store={store} />
                ))}
              </div>
            )
          }
        </QueryView>
      </Section>

      <Section title={t('home.newProducts')}>
        <QueryView query={products}>
          {(data) =>
            data.products.length === 0 ? (
              <EmptyState title={t('common.empty')} />
            ) : (
              <ProductGrid products={data.products} />
            )
          }
        </QueryView>
      </Section>
    </Page>
  );
}

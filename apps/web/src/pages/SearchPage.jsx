import { useSearchParams } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { useCategories, useInfiniteProducts } from '../hooks/queries.js';
import { Button, EmptyState, Page, Spinner, ErrorState } from '../components/ui.jsx';
import { ProductGrid } from '../components/cards.jsx';
import { SearchBox } from './HomePage.jsx';

const SORTS = ['newest', 'price_asc', 'price_desc'];

export function SearchPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const categories = useCategories();

  const q = params.get('q') ?? '';
  const filters = {
    q: q || undefined,
    categoryId: params.get('categoryId') || undefined,
    sort: params.get('sort') || undefined,
    inStock: params.get('inStock') === 'true' ? 'true' : undefined,
    minPrice: params.get('minPrice') || undefined,
    maxPrice: params.get('maxPrice') || undefined,
  };
  const query = useInfiniteProducts(filters);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || value === '' || value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  const products = query.data?.pages.flatMap((page) => page.products) ?? [];
  const total = query.data?.pages[0]?.meta.total ?? 0;
  const flatCategories = (categories.data ?? []).flatMap((root) => [root, ...root.children]);

  return (
    <Page title={t('search.title')}>
      <SearchBox key={q} initial={q} onSubmit={(value) => update({ q: value })} />

      <div className="filters">
        <select aria-label={t('productForm.category')} value={filters.categoryId ?? ''} onChange={(e) => update({ categoryId: e.target.value })}>
          <option value="">{t('common.all')}</option>
          {flatCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.parentId ? '— ' : ''}
              {category.name}
            </option>
          ))}
        </select>
        <select aria-label={t('search.sort')} value={filters.sort ?? ''} onChange={(e) => update({ sort: e.target.value })}>
          <option value="">{q ? t('search.sort.relevance') : t('search.sort.newest')}</option>
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`search.sort.${sort}`)}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={Boolean(filters.inStock)} onChange={(e) => update({ inStock: e.target.checked ? 'true' : '' })} />
          {t('search.inStock')}
        </label>
        <div className="price-range">
          <input
            type="number"
            inputMode="numeric"
            min="0"
            placeholder={t('search.minPrice')}
            defaultValue={filters.minPrice}
            onBlur={(e) => update({ minPrice: e.target.value })}
          />
          <input
            type="number"
            inputMode="numeric"
            min="0"
            placeholder={t('search.maxPrice')}
            defaultValue={filters.maxPrice}
            onBlur={(e) => update({ maxPrice: e.target.value })}
          />
        </div>
      </div>

      {query.isPending ? (
        <Spinner />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : products.length === 0 ? (
        <EmptyState icon="🔎" title={t('search.noResults')} />
      ) : (
        <>
          <p className="hint">{t('search.results', { count: total })}</p>
          <ProductGrid products={products} />
          {query.hasNextPage && (
            <Button variant="secondary" block busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
              {t('common.more')}
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

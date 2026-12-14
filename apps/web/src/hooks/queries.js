import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiRequest } from '../lib/api.js';

/**
 * Data access hooks. Every server call of the app lives here so screens stay
 * presentational and cache keys stay consistent.
 */

export const keys = {
  me: ['me'],
  categories: ['categories'],
  stores: (params) => ['stores', params],
  store: (slug) => ['store', slug],
  products: (params) => ['products', params],
  product: (id) => ['product', id],
  cart: ['cart'],
  orders: (params) => ['orders', params],
  order: (id) => ['order', id],
  sellerStores: ['seller', 'stores'],
  sellerStore: (id) => ['seller', 'store', id],
  sellerProducts: (params) => ['seller', 'products', params],
  sellerProduct: (id) => ['seller', 'product', id],
  sellerOrders: (params) => ['seller', 'orders', params],
  sellerOrder: (id) => ['seller', 'order', id],
  adminStores: (params) => ['admin', 'stores', params],
};

const withMeta = (path, query) => apiRequest(path, { query }).then(({ data, meta }) => ({ ...data, meta }));

// ------------------------------------------------------------------ session
export function useLogin(initData) {
  return useQuery({
    queryKey: ['login', Boolean(initData)],
    queryFn: () => api('/auth/telegram', { method: 'POST', body: { initData } }),
    enabled: Boolean(initData),
    staleTime: Infinity,
    retry: (count, error) => error?.status >= 500 && count < 2,
  });
}

export function useMe(enabled = true) {
  return useQuery({ queryKey: keys.me, queryFn: () => api('/users/me'), enabled, staleTime: 60_000 });
}

export function useUpdateMe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body) => api('/users/me', { method: 'PATCH', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.me }),
  });
}

// ------------------------------------------------------------------ catalog
export function useCategories() {
  return useQuery({
    queryKey: keys.categories,
    queryFn: () => api('/categories', { query: { tree: true } }).then((d) => d.categories),
    staleTime: 10 * 60_000,
  });
}

export function useStores(params) {
  return useQuery({ queryKey: keys.stores(params), queryFn: () => withMeta('/stores', params), placeholderData: keepPreviousData });
}

export function useStore(slug) {
  return useQuery({ queryKey: keys.store(slug), queryFn: () => api(`/stores/${slug}`).then((d) => d.store), enabled: Boolean(slug) });
}

export function useProducts(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: keys.products(params),
    queryFn: () => withMeta('/products', params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Paginated product search ("load more"). */
export function useInfiniteProducts(params) {
  return useInfiniteQuery({
    queryKey: ['products', 'infinite', params],
    queryFn: ({ pageParam }) => withMeta('/products', { ...params, page: pageParam, limit: 20 }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
  });
}

export function useProduct(id) {
  return useQuery({ queryKey: keys.product(id), queryFn: () => api(`/products/${id}`).then((d) => d.product) });
}

// --------------------------------------------------------------------- cart
export function useCart(enabled = true) {
  return useQuery({ queryKey: keys.cart, queryFn: () => api('/cart').then((d) => d.cart), enabled });
}

function useCartMutation(mutationFn) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (data) => client.setQueryData(keys.cart, data.cart),
  });
}

export const useAddToCart = () =>
  useCartMutation(({ productId, quantity = 1, replaceCart = false }) =>
    api('/cart/items', { method: 'POST', body: { productId, quantity, replaceCart } }),
  );
export const useUpdateCartItem = () =>
  useCartMutation(({ productId, quantity }) => api(`/cart/items/${productId}`, { method: 'PATCH', body: { quantity } }));
export const useRemoveCartItem = () =>
  useCartMutation((productId) => api(`/cart/items/${productId}`, { method: 'DELETE' }));
export const useClearCart = () => useCartMutation(() => api('/cart', { method: 'DELETE' }));

// ------------------------------------------------------------------- orders
export function useCheckout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }) =>
      api('/orders', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }).then((d) => d.order),
    onSuccess: (order) => {
      client.setQueryData(keys.order(order.id), order);
      client.invalidateQueries({ queryKey: keys.cart });
      client.invalidateQueries({ queryKey: ['orders'] });
      client.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useOrders(params) {
  return useQuery({ queryKey: keys.orders(params), queryFn: () => withMeta('/orders', params) });
}

export function useOrder(id) {
  return useQuery({ queryKey: keys.order(id), queryFn: () => api(`/orders/${id}`).then((d) => d.order), refetchInterval: 30_000 });
}

export function useCancelOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, reason }) => api(`/orders/${orderId}/cancel`, { method: 'POST', body: reason ? { reason } : {} }).then((d) => d.order),
    onSuccess: (order) => {
      client.setQueryData(keys.order(order.id), order);
      client.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

// ------------------------------------------------------------------- seller
export function useSellerStores() {
  return useQuery({ queryKey: keys.sellerStores, queryFn: () => api('/seller/stores').then((d) => d.stores) });
}

export function useSellerStore(id) {
  return useQuery({ queryKey: keys.sellerStore(id), queryFn: () => api(`/seller/stores/${id}`).then((d) => d.store), enabled: Boolean(id) });
}

function useSellerStoreMutation(mutationFn) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (store) => {
      client.setQueryData(keys.sellerStore(store.id), store);
      client.invalidateQueries({ queryKey: keys.sellerStores });
    },
  });
}

export const useCreateStore = () => useSellerStoreMutation((body) => api('/seller/stores', { method: 'POST', body }).then((d) => d.store));
export const useUpdateStore = () =>
  useSellerStoreMutation(({ id, ...body }) => api(`/seller/stores/${id}`, { method: 'PATCH', body }).then((d) => d.store));
export const useUploadLogo = () =>
  useSellerStoreMutation(({ id, file }) => api(`/seller/stores/${id}/logo`, { method: 'PUT', raw: file }).then((d) => d.store));

export function useSellerProducts(params) {
  return useQuery({
    queryKey: keys.sellerProducts(params),
    queryFn: () => withMeta('/seller/products', params),
    enabled: Boolean(params.storeId),
  });
}

export function useSellerProduct(id) {
  return useQuery({ queryKey: keys.sellerProduct(id), queryFn: () => api(`/seller/products/${id}`).then((d) => d.product), enabled: Boolean(id) });
}

function useSellerProductMutation(mutationFn) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (product) => {
      client.setQueryData(keys.sellerProduct(product.id), product);
      client.invalidateQueries({ queryKey: ['seller', 'products'] });
      client.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export const useCreateProduct = () => useSellerProductMutation((body) => api('/seller/products', { method: 'POST', body }).then((d) => d.product));
export const useUpdateProduct = () =>
  useSellerProductMutation(({ id, ...body }) => api(`/seller/products/${id}`, { method: 'PATCH', body }).then((d) => d.product));
export const useAddProductImage = () =>
  useSellerProductMutation(({ id, file }) => api(`/seller/products/${id}/images`, { method: 'POST', raw: file }).then((d) => d.product));
export const useRemoveProductImage = () =>
  useSellerProductMutation(({ id, imageId }) => api(`/seller/products/${id}/images/${imageId}`, { method: 'DELETE' }).then((d) => d.product));

export function useSellerOrders(params) {
  return useQuery({
    queryKey: keys.sellerOrders(params),
    queryFn: () => withMeta('/seller/orders', params),
    enabled: Boolean(params.storeId),
    refetchInterval: 30_000,
  });
}

export function useSellerOrder(id) {
  return useQuery({ queryKey: keys.sellerOrder(id), queryFn: () => api(`/seller/orders/${id}`).then((d) => d.order) });
}

export function useUpdateOrderStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, status, reason }) =>
      api(`/seller/orders/${orderId}/status`, { method: 'PATCH', body: { status, ...(reason && { reason }) } }).then((d) => d.order),
    onSuccess: (order) => {
      client.setQueryData(keys.sellerOrder(order.id), order);
      client.invalidateQueries({ queryKey: ['seller', 'orders'] });
    },
  });
}

// -------------------------------------------------------------------- admin
export function useAdminStores(params) {
  return useQuery({ queryKey: keys.adminStores(params), queryFn: () => withMeta('/admin/stores', params) });
}

export function useSetStoreStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ storeId, status, reason }) =>
      api(`/admin/stores/${storeId}/status`, { method: 'PATCH', body: { status, ...(reason && { reason }) } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['admin', 'stores'] });
      client.invalidateQueries({ queryKey: ['stores'] });
      client.invalidateQueries({ queryKey: ['seller'] });
    },
  });
}

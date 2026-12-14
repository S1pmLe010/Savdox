import { getInitData } from './telegram.js';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

/** Error carrying the API's error envelope: { code, message, details }. */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Calls the SAVDOX API. Adds the Telegram auth header, serialises JSON,
 * unwraps `{ success, data, meta }` and throws ApiError on failure.
 *
 * @param {string} path  e.g. "/cart/items"
 * @param {{ method?: string, body?: unknown, query?: Record<string, unknown>,
 *           headers?: Record<string, string>, raw?: Blob | File }} [options]
 * @returns {Promise<{ data: any, meta?: any, headers: Headers, status: number }>}
 */
export async function apiRequest(path, { method = 'GET', body, query, headers = {}, raw } = {}) {
  const url = new URL(API_BASE_URL + path, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  const finalHeaders = { Accept: 'application/json', ...headers };
  const initData = getInitData();
  if (initData) finalHeaders.Authorization = `tma ${initData}`;

  let payload;
  if (raw) {
    payload = raw;
    finalHeaders['Content-Type'] = raw.type || 'application/octet-stream';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    finalHeaders['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(url, { method, headers: finalHeaders, body: payload });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Network error');
  }

  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) {
    const error = json?.error ?? {};
    throw new ApiError(response.status, error.code ?? 'HTTP_ERROR', error.message ?? response.statusText, error.details);
  }
  return { data: json.data, meta: json.meta, headers: response.headers, status: response.status };
}

/** Convenience: returns only `data`. */
export async function api(path, options) {
  return (await apiRequest(path, options)).data;
}

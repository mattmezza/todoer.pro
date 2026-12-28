import { request } from '../assets/request.js';
import { reauthenticate } from './reauthentication.svelte.js';

export async function api(path, method = 'GET', body, extraHeaders = {}, signal) {
  const url = path.startsWith('/api/') ? path : '/api/v1' + path;
  const headers = new Headers(extraHeaders);
  headers.set('Accept', 'application/json');
  // Bind offline reads to this document even when a different account has
  // signed in from another tab while the service worker was asleep.
  if (
    method === 'GET' &&
    /^\/api\/v1\/(?:session|organization\/lists\/[^/?]+|lists\/[^/?]+\/board)$/.test(url)
  ) {
    const account = document.querySelector('meta[name="account-id"]')?.content;
    if (account) headers.set('X-Todoer-Account', account);
  }
  if (method !== 'GET') {
    headers.set(
      'X-CSRF-Token',
      document.querySelector('meta[name="csrf-token"]').content,
    );
    if (body !== undefined && !(body instanceof Blob || body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }
  }
  const response = await request(
    url,
    {
      method,
      headers,
      body,
      signal,
      mode: 'same-origin',
    },
    reauthenticate,
  );
  if (response.status === 204) return;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      result?.error?.message || result?.message || `Request failed (${response.status})`,
    );
    throw Object.assign(error, {
      status: response.status,
      code: result?.error?.code,
      data: result,
    });
  }
  return result;
}

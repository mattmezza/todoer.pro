import { request } from '../assets/request.js';
import { reauthenticate } from './Reauthentication.svelte';

export async function api(path, method = 'GET', body, extraHeaders = {}, signal) {
  const url = path.startsWith('/api/') ? path : '/api/v1' + path;
  const headers = new Headers(extraHeaders);
  headers.set('Accept', 'application/json');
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

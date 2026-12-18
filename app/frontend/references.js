// Internal keys are still used by mutations. A resource address always uses
// its stable reference, even when following an older bookmark.
export function canonicalUrl(url, session) {
  if (!session) return url;
  const { lists, spaces } = session;
  const reference = (items, id) => items.find((item) => item.id === id)?.reference || id;
  const parts = url.pathname.split('/');
  const resource = parts[1];
  if (parts[2] && ['lists', 'workspaces', 'space'].includes(resource)) {
    parts[2] = reference(resource === 'lists' ? lists : spaces, parts[2]);
    if (resource === 'workspaces' && !parts[3]) parts[1] = 'space';
    url.pathname = parts.join('/');
  }
  const params = url.searchParams;
  for (const key of [
    'workspace',
    'workspace_id',
    'list',
    'list_id',
    'target_id',
    'spaces',
  ]) {
    const value = params.get(key);
    if (!value) continue;
    const isList =
      key.startsWith('list') ||
      (key === 'target_id' && params.get('target_kind') === 'list');
    const next = value
      .split(',')
      .map((id) => reference(isList ? lists : spaces, id))
      .join(',');
    if (next !== value) params.set(key, next);
  }
  return url;
}

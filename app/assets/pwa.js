export async function setupPwa(scope, { onLogout, onWaiting, signal }) {
  if (window.top !== window || !('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  let notified;
  const notify = () => {
    if (!workers.controller || notified === workers.controller) return;
    notified = workers.controller;
    notified.postMessage({ type: 'SET_SCOPE', scope });
  };
  try {
    const registration = await workers.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    if (signal.aborted) return;
    workers.addEventListener('controllerchange', notify, { signal });
    workers.addEventListener(
      'message',
      (event) => {
        if (event.data?.type === 'ACCOUNT_CLEARED' && event.data.scope === scope)
          onLogout();
      },
      { signal },
    );
    const reportUpdate = () => {
      if (
        registration.active &&
        registration.waiting &&
        registration.waiting !== registration.active
      )
        onWaiting(registration.waiting);
    };
    const watchUpdate = () =>
      registration.installing?.addEventListener('statechange', reportUpdate, { signal });
    registration.addEventListener('updatefound', watchUpdate, { signal });
    watchUpdate();
    reportUpdate();
    const { active } = await workers.ready;
    if (signal.aborted) return;
    // Navigation can start before activation and finish after clients.claim().
    // Keep account data on the normal controllerchange path in that case.
    if (workers.controller) notify();
    else active?.postMessage({ type: 'CLAIM_CLIENTS' });
  } catch {
    // The app is usable in browsers that block service workers.
  }
}

export async function clearPwa(scope) {
  if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {});
  navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_SCOPE', scope });
  // Delete directly too; a worker may be stopped or an update may be waiting.
  if ('caches' in window) {
    for (const name of await caches.keys())
      if (name.startsWith('todoer-page-')) await caches.delete(name);
    await caches.delete('todoer-offline-meta-v1');
  }
}

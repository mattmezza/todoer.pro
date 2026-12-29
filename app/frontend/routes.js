// Keep navigation synchronous. Each screen owns its resource reads and cancellation.
const routes = [
  [/^\/plan$/, () => import('./Calendar.svelte')],
  [/^\/(inbox|today|upcoming)$/, () => import('./Planning.svelte')],
  [/^\/recurring$/, () => import('./Recurring.svelte')],
  [/^\/checklists$/, () => import('./organization/Checklists.svelte')],
  [/^\/lists\/[^/]+(\/|$)/, () => import('./organization/ListPage.svelte')],
  [/^\/(spaces|workspaces|space)(\/|$)/, () => import('./organization/Spaces.svelte')],
  [/^\/review$/, () => import('./organization/Review.svelte')],
  [/^\/transfer$/, () => import('./organization/Transfer.svelte')],
  [/^\/invitations\/new$/, () => import('./organization/Invitations.svelte')],
  [/^\/(settings|admin|welcome)(\/|$)/, () => import('./settings/Settings.svelte')],
  [/^\/tasks\/[^/]+$/, () => import('./tasks/Task.svelte')],
  [/^\/capture$/, () => import('./CapturePage.svelte')],
  [/^\/search$/, () => import('./Search.svelte')],
  [/^\/trash$/, () => import('./Trash.svelte')],
  [/^\/notifications$/, () => import('./Notifications.svelte')],
];
export function route(path) {
  return routes.find(([pattern]) => pattern.test(path))?.[1];
}

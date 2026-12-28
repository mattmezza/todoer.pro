// Concurrent requests share one challenge. The original form stays mounted.
export const reauthentication = $state({ active: false });
let pending;
let finish;

export function reauthenticate() {
  return (pending ??= new Promise((resolve) => {
    finish = resolve;
    reauthentication.active = true;
  }));
}

export function resolveReauthentication(result) {
  reauthentication.active = false;
  finish?.(result);
  finish = pending = undefined;
}

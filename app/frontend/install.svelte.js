const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone;
export const appleMobile =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const install = $state({
  prompt: null,
  notice: false,
  busy: false,
  installed: Boolean(standalone()),
  failed: false,
});

export function offerInstall(event) {
  event.preventDefault();
  if (!install.installed) install.prompt = event;
}

export function installedApp() {
  install.installed = true;
  install.notice = false;
  install.prompt = null;
}

export function suggestInstall() {
  const mobile =
    navigator.userAgentData?.mobile || /Android/.test(navigator.userAgent) || appleMobile;
  if (
    location.pathname === '/welcome' ||
    !isSecureContext ||
    install.installed ||
    !mobile
  )
    return;
  try {
    const key = 'todoer-install-notice-v1';
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, 'seen');
    install.notice = true;
  } catch {
    // Avoid a recurring prompt when storage is unavailable.
  }
}

export async function promptInstall() {
  const prompt = install.prompt;
  if (!prompt || install.busy) return;
  install.busy = true;
  install.failed = false;
  try {
    await prompt.prompt();
    await prompt.userChoice;
    install.notice = false;
  } catch {
    install.failed = true;
  } finally {
    if (install.prompt === prompt) install.prompt = null;
    install.busy = false;
  }
}

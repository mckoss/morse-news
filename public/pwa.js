let registration = Promise.resolve(null);

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  registration = navigator.serviceWorker.register('/sw.js').catch((error) => {
    console.warn('Could not register service worker for offline use', error);
    return null;
  });
}

export function pageVersion() {
  return document.querySelector('meta[name="app-version"]')?.content ?? '';
}

// Checks the server for a newer release and switches to it right away.
// /api/version is never cached by the service worker, so it is always current.
export async function checkForUpdate(report) {
  if (!navigator.onLine) {
    report("You're offline. Check again when you're back online.");
    return;
  }
  report('Checking for updates...');
  const reg = await registration;
  let latest;
  try {
    await reg?.update();
    const response = await fetch('/api/version', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    latest = (await response.json()).version;
  } catch (error) {
    console.warn('Update check failed', error);
    report("Couldn't reach the server. Try again in a moment.");
    return;
  }

  const current = pageVersion();
  if (latest === current) {
    report(`You're up to date (v${current}).`);
    return;
  }
  report(`Updating to v${latest}...`);
  const incoming = reg?.installing || reg?.waiting;
  if (!incoming) {
    location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  setTimeout(() => location.reload(), 8000);
}

export function setupInstallButton({ row, button, hint }) {
  if (!row || !button || isRunningInstalled()) return;

  const showPrompt = () => {
    if (!window.__morseNewsInstallPrompt) return;
    hint.classList.add('hidden');
    row.classList.remove('hidden');
  };

  button.addEventListener('click', async () => {
    const prompt = window.__morseNewsInstallPrompt;
    if (!prompt) {
      hint.classList.toggle('hidden');
      return;
    }
    window.__morseNewsInstallPrompt = null;
    row.classList.add('hidden');
    await prompt.prompt();
  });

  window.addEventListener('morse-news-install-ready', showPrompt);
  window.addEventListener('appinstalled', () => row.classList.add('hidden'));

  if (window.__morseNewsInstallPrompt) showPrompt();
  else if (isIosBrowser()) row.classList.remove('hidden');
}

function isRunningInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function isIosBrowser() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

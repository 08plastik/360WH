import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {
  APP_VERSION_RELOAD_GUARD_KEY,
  checkRemoteAppVersion,
  clearAppCachesAndUpdateSW,
  getCurrentAppBuildVersion,
  shouldTriggerVersionReload,
} from './utils/appUpdater';
import { normalizeUnknownSubpath } from './utils/shareLink';

if (typeof window !== 'undefined') {
  let hasReloaded = false;
  let swControllerPresent = 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);
  const currentVersion = getCurrentAppBuildVersion();

  const triggerCleanReload = (cacheBust = false) => {
    if (hasReloaded) return;
    hasReloaded = true;
    if (cacheBust) {
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('_refresh', String(Date.now()));
        window.location.replace(nextUrl.toString());
        return;
      } catch {
        // Fall back to standard reload
      }
    }
    window.location.reload();
  };

  const checkForNewBuild = async () => {
    if (hasReloaded || document.visibilityState === 'hidden') return;
    const { updateAvailable, remoteVersion } = await checkRemoteAppVersion(currentVersion);
    if (!updateAvailable || !remoteVersion) return;

    let lastReloaded: string | null = null;
    try {
      lastReloaded = window.sessionStorage.getItem(APP_VERSION_RELOAD_GUARD_KEY);
    } catch {
      // Ignore storage access restrictions
    }
    if (!shouldTriggerVersionReload(currentVersion, remoteVersion, lastReloaded)) return;

    try {
      window.sessionStorage.setItem(APP_VERSION_RELOAD_GUARD_KEY, remoteVersion);
    } catch {
      // Ignore storage access restrictions
    }
    await clearAppCachesAndUpdateSW();
    triggerCleanReload(true);
  };

  // Strip temporary cache-busting query param and normalize unknown non-asset subpaths
  try {
    const bootUrl = new URL(window.location.href);
    let urlChanged = false;
    if (bootUrl.searchParams.has('_refresh')) {
      bootUrl.searchParams.delete('_refresh');
      urlChanged = true;
    }
    const normalizedPath = normalizeUnknownSubpath(bootUrl.pathname, bootUrl.search, bootUrl.hash);
    if (normalizedPath) {
      window.history.replaceState({}, '', normalizedPath);
    } else if (urlChanged) {
      window.history.replaceState({}, '', bootUrl.pathname + bootUrl.search + bootUrl.hash);
    }
  } catch {
    // Ignore URL rewrite errors
  }

  // Immediately check for a newer published build on cold start (don't wait 30s)
  void checkForNewBuild();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!swControllerPresent) {
        swControllerPresent = true;
        return;
      }
      triggerCleanReload();
    });

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkAll = () => {
          registration.update().catch(() => {});
          void checkForNewBuild();
        };
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkAll();
          }
        });
        window.addEventListener('focus', checkAll);
        window.addEventListener('online', checkAll);
        window.setInterval(checkAll, 30 * 1000);
      },
      onRegisterError(error) {
        console.warn('PWA service worker registration warning:', error);
      },
    });
  } else {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void checkForNewBuild();
      }
    });
    window.addEventListener('focus', () => void checkForNewBuild());
    window.addEventListener('online', () => void checkForNewBuild());
    window.setInterval(() => void checkForNewBuild(), 30 * 1000);
  }
}

createRoot(document.getElementById('root')!).render(<App />);

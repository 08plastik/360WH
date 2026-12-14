declare const __APP_BUILD_VERSION__: string | undefined;

export const APP_VERSION_RELOAD_GUARD_KEY = 'wh360_reloaded_for_version_v1';

export function getCurrentAppBuildVersion(): string {
  try {
    if (typeof __APP_BUILD_VERSION__ === 'string' && __APP_BUILD_VERSION__.trim().length > 0) {
      return __APP_BUILD_VERSION__.trim();
    }
  } catch {
    // Fallback when executed outside Vite (e.g. Node unit tests)
  }
  return 'dev';
}

export function isNewerAppVersion(currentVersion: string, remoteVersion?: string | null): boolean {
  const cur = (currentVersion || '').trim();
  const rem = (remoteVersion || '').trim();
  if (!cur || !rem) return false;
  return cur !== rem;
}

export function shouldTriggerVersionReload(
  currentVersion: string,
  remoteVersion: string | null | undefined,
  lastReloadedVersion: string | null | undefined
): boolean {
  if (!isNewerAppVersion(currentVersion, remoteVersion)) return false;
  return (lastReloadedVersion || '').trim() !== (remoteVersion || '').trim();
}

export interface RemoteVersionCheckResult {
  updateAvailable: boolean;
  remoteVersion: string | null;
}

export async function checkRemoteAppVersion(
  currentVersion = getCurrentAppBuildVersion(),
  fetchImpl?: typeof fetch
): Promise<RemoteVersionCheckResult> {
  const fetcher = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetcher) return { updateAvailable: false, remoteVersion: null };
  try {
    const res = await fetcher(`/app-version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return { updateAvailable: false, remoteVersion: null };
    const data = (await res.json()) as { version?: unknown };
    const remoteVersion = typeof data?.version === 'string' ? data.version.trim() : null;
    return {
      updateAvailable: isNewerAppVersion(currentVersion, remoteVersion),
      remoteVersion,
    };
  } catch {
    return { updateAvailable: false, remoteVersion: null };
  }
}

export async function clearAppCachesAndUpdateSW(unregister = true): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            if (unregister) {
              await reg.unregister();
            } else {
              await reg.update();
              if (reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              }
            }
          } catch {
            // Ignore individual SW update/unregister failure
          }
        })
      );
    }
  } catch {
    // Ignore SW errors
  }

  try {
    if ('caches' in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore Cache API errors
  }
}

export async function forceRefreshAppBuild(): Promise<void> {
  await clearAppCachesAndUpdateSW(true);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(APP_VERSION_RELOAD_GUARD_KEY);
    } catch {
      // Ignore storage access restrictions
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_refresh', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  }
}

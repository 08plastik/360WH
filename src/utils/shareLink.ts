export const DEFAULT_SHARED_APP_URL =
  'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app';

export interface ShareLinkInfo {
  shareUrl: string;
  currentOrigin: string;
  isPrivateEditorPreview: boolean;
  transformedFromDevPreview: boolean;
}

export function isPrivatePreviewHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  return (
    host.startsWith('ais-dev-') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0'
  );
}

/**
 * Resolves the public team-shareable URL for WH SPACE 360.
 * Converts private Google AI Studio editor preview URLs (`ais-dev-...`)
 * into their public Shared App URL (`ais-pre-...`), strips deep subpaths/query params
 * that could trigger static host 404s, and falls back from localhost to the published URL.
 */
export function resolveShareableAppUrl(
  currentHrefOrOrigin?: string | null,
  sharedUrlOverride?: string | null,
  defaultSharedUrl: string = DEFAULT_SHARED_APP_URL
): string {
  const overrideRaw = (sharedUrlOverride || '').trim();
  if (overrideRaw) {
    try {
      const parsedOverride = new URL(overrideRaw);
      if (parsedOverride.protocol === 'http:' || parsedOverride.protocol === 'https:') {
        return parsedOverride.origin;
      }
    } catch {
      // Ignore invalid override URL and fall back to origin derivation
    }
  }

  const raw = (currentHrefOrOrigin || '').trim();
  if (!raw) {
    return defaultSharedUrl;
  }

  try {
    const parsed = new URL(raw);
    const hostLower = parsed.hostname.toLowerCase();
    if (hostLower.startsWith('ais-dev-')) {
      const publicHost = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
      const portPart = parsed.port ? `:${parsed.port}` : '';
      return `${parsed.protocol}//${publicHost}${portPart}`;
    }
    if (hostLower === 'localhost' || hostLower === '127.0.0.1' || hostLower === '0.0.0.0') {
      return defaultSharedUrl;
    }
    return parsed.origin;
  } catch {
    return defaultSharedUrl;
  }
}

export function getShareLinkInfo(
  currentHrefOrOrigin?: string | null,
  sharedUrlOverride?: string | null,
  defaultSharedUrl: string = DEFAULT_SHARED_APP_URL
): ShareLinkInfo {
  let currentOrigin = '';
  let hostname = '';

  const raw = (currentHrefOrOrigin || '').trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      currentOrigin = parsed.origin;
      hostname = parsed.hostname;
    } catch {
      currentOrigin = '';
      hostname = '';
    }
  }

  const shareUrl = resolveShareableAppUrl(raw, sharedUrlOverride, defaultSharedUrl);
  const isPrivateEditorPreview = isPrivatePreviewHost(hostname);
  const transformedFromDevPreview = hostname.toLowerCase().startsWith('ais-dev-');

  return {
    shareUrl,
    currentOrigin,
    isPrivateEditorPreview,
    transformedFromDevPreview,
  };
}

/**
 * Returns the normalized root path (preserving search/hash) when a user lands
 * on an arbitrary non-asset SPA subpath (e.g. `/invite`, `/users`), or null if already safe.
 */
export function normalizeUnknownSubpath(
  pathname: string,
  search = '',
  hash = ''
): string | null {
  if (!pathname || pathname === '/') return null;
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/@') ||
    pathname.startsWith('/__')
  ) {
    return null;
  }
  const lastSegment = pathname.split('/').pop() || '';
  if (lastSegment.includes('.')) {
    return null;
  }
  return `/${search}${hash}`;
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

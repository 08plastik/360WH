import { DbConnectionState, WorkspaceAccessMode } from '../context/AppContext';
import { LanguageCode } from '../types/warehouse';

export type WorkspaceToastTone = 'info' | 'warning' | 'neutral';

export interface WorkspaceToastItem {
  id: 'auth' | 'demo' | 'personal_isolated';
  key: string;
  tone: WorkspaceToastTone;
  title: string;
  message: string;
  badge?: string;
  actionLabel?: string;
  autoDismissMs: number;
}

export const DEFAULT_TOAST_AUTO_DISMISS_MS = 6000;
export const TEAM_SYNC_TOAST_AUTO_DISMISS_MS = 6500;
export const DISMISSED_TOASTS_STORAGE_KEY = 'wh360_dismissed_toasts_v1';

export interface BuildWorkspaceNotificationsParams {
  language: LanguageCode;
  dbState: DbConnectionState;
  authResolved?: boolean;
  workspaceAccessMode: WorkspaceAccessMode;
  userEmail?: string | null;
  authNotice?: string | null;
  demoModeMessage: string;
  offlineModeLabel: string;
  localDemoActiveLabel: string;
}

export function buildWorkspaceNotifications(
  params: BuildWorkspaceNotificationsParams
): WorkspaceToastItem[] {
  const {
    language,
    dbState,
    authResolved = true,
    workspaceAccessMode,
    userEmail,
    authNotice,
    demoModeMessage,
    offlineModeLabel,
    localDemoActiveLabel,
  } = params;

  const items: WorkspaceToastItem[] = [];

  if (authNotice) {
    items.push({
      id: 'auth',
      key: `auth:${authNotice}`,
      tone: 'neutral',
      title: language === 'id' ? 'Informasi Login' : 'Authentication Notice',
      message: authNotice,
      autoDismissMs: DEFAULT_TOAST_AUTO_DISMISS_MS,
    });
  }

  // Never flash Demo Sandbox Mode while Firebase Auth is still restoring the persisted user session.
  if (authResolved && dbState !== 'connected_live') {
    items.push({
      id: 'demo',
      key: `demo:${dbState}`,
      tone: 'warning',
      title: language === 'id' ? 'Mode Sandbox Demo' : 'Demo Sandbox Mode',
      message: demoModeMessage,
      badge: dbState === 'offline_demo' ? offlineModeLabel : localDemoActiveLabel,
      actionLabel:
        dbState === 'auth_required_demo'
          ? language === 'id'
            ? 'Masuk dengan Google'
            : 'Sign In with Google'
          : undefined,
      autoDismissMs: DEFAULT_TOAST_AUTO_DISMISS_MS,
    });
  }

  if (authResolved && dbState === 'connected_live' && workspaceAccessMode === 'personal_isolated') {
    const emailLabel = userEmail || '';
    items.push({
      id: 'personal_isolated',
      key: `personal_isolated:${emailLabel.toLowerCase()}`,
      tone: 'info',
      title: language === 'id' ? 'Sinkronisasi Tim Utama' : 'Team Sync Info',
      message:
        language === 'id'
          ? `Email ${emailLabel} belum terdaftar di Tim Utama. Minta Admin (08plastik@gmail.com) masuk dengan akun Google Admin lalu tambahkan email Anda di menu Versi, Audit & Pengaturan → Pengguna & RBAC agar data tersinkron realtime.`
          : `Email ${emailLabel} is not yet in the shared team roster. Ask Admin (08plastik@gmail.com) to sign in with the Admin Google account and add your email under Versions, Audit & Settings → Users & RBAC for live team sync.`,
      autoDismissMs: TEAM_SYNC_TOAST_AUTO_DISMISS_MS,
    });
  }

  return items;
}

export function filterActiveWorkspaceNotifications(
  items: WorkspaceToastItem[],
  dismissedKeys: ReadonlySet<string>
): WorkspaceToastItem[] {
  return items.filter((item) => !dismissedKeys.has(item.key));
}

export function loadPersistedDismissedToastKeys(
  storage?: Pick<Storage, 'getItem'> | null
): Set<string> {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return new Set();
  try {
    const raw = store.getItem(DISMISSED_TOASTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

export function savePersistedDismissedToastKeys(
  keys: ReadonlySet<string>,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    const persistent = Array.from(keys).filter((k) => !k.startsWith('auth:')).slice(0, 30);
    store.setItem(DISMISSED_TOASTS_STORAGE_KEY, JSON.stringify(persistent));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

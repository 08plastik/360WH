import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceNotifications,
  filterActiveWorkspaceNotifications,
  loadPersistedDismissedToastKeys,
  savePersistedDismissedToastKeys,
  DEFAULT_TOAST_AUTO_DISMISS_MS,
  TEAM_SYNC_TOAST_AUTO_DISMISS_MS,
} from './workspaceNotifications';

test('suppresses Demo Sandbox and Team Sync toasts while authResolved is false', () => {
  const items = buildWorkspaceNotifications({
    language: 'id',
    authResolved: false,
    dbState: 'auth_required_demo',
    workspaceAccessMode: 'demo',
    userEmail: null,
    authNotice: null,
    demoModeMessage: 'Demo banner',
    offlineModeLabel: 'Offline',
    localDemoActiveLabel: 'Local Demo',
  });

  assert.equal(items.length, 0);
});

test('builds auto-dismissing personal_isolated notification in EN and ID when authResolved is true', () => {
  const enItems = buildWorkspaceNotifications({
    language: 'en',
    authResolved: true,
    dbState: 'connected_live',
    workspaceAccessMode: 'personal_isolated',
    userEmail: 'hi.maul89@gmail.com',
    authNotice: null,
    demoModeMessage: 'Demo banner',
    offlineModeLabel: 'Offline',
    localDemoActiveLabel: 'Local Demo',
  });

  assert.equal(enItems.length, 1);
  assert.equal(enItems[0].id, 'personal_isolated');
  assert.equal(enItems[0].tone, 'info');
  assert.equal(enItems[0].autoDismissMs, TEAM_SYNC_TOAST_AUTO_DISMISS_MS);
  assert.match(enItems[0].message, /hi\.maul89@gmail\.com/);
  assert.match(enItems[0].message, /shared team roster/);

  const idItems = buildWorkspaceNotifications({
    language: 'id',
    authResolved: true,
    dbState: 'connected_live',
    workspaceAccessMode: 'personal_isolated',
    userEmail: 'hi.maul89@gmail.com',
    authNotice: null,
    demoModeMessage: 'Demo banner',
    offlineModeLabel: 'Offline',
    localDemoActiveLabel: 'Local Demo',
  });

  assert.equal(idItems.length, 1);
  assert.match(idItems[0].message, /belum terdaftar di Tim Utama/);
});

test('produces no notices when connected_live in shared team or admin mode', () => {
  const items = buildWorkspaceNotifications({
    language: 'id',
    authResolved: true,
    dbState: 'connected_live',
    workspaceAccessMode: 'team_shared',
    userEmail: 'hi.maul89@gmail.com',
    authNotice: null,
    demoModeMessage: 'Demo banner',
    offlineModeLabel: 'Offline',
    localDemoActiveLabel: 'Local Demo',
  });

  assert.equal(items.length, 0);
});

test('builds auto-dismissing demo and auth notices with Sign-In action and filters dismissed keys', () => {
  const items = buildWorkspaceNotifications({
    language: 'en',
    authResolved: true,
    dbState: 'auth_required_demo',
    workspaceAccessMode: 'demo',
    userEmail: null,
    authNotice: 'Popup closed by user',
    demoModeMessage: 'Demo Sandbox Mode',
    offlineModeLabel: 'Offline',
    localDemoActiveLabel: 'Local Demo',
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'auth');
  assert.equal(items[0].autoDismissMs, DEFAULT_TOAST_AUTO_DISMISS_MS);
  assert.equal(items[1].id, 'demo');
  assert.equal(items[1].badge, 'Local Demo');
  assert.equal(items[1].actionLabel, 'Sign In with Google');

  const dismissed = new Set<string>([items[1].key]);
  const remaining = filterActiveWorkspaceNotifications(items, dismissed);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, 'auth');
});

test('persists and reloads manually dismissed non-auth toast keys via storage', () => {
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };

  savePersistedDismissedToastKeys(
    new Set(['demo:auth_required_demo', 'auth:transient', 'personal_isolated:hi.maul89@gmail.com']),
    mockStorage
  );

  const loaded = loadPersistedDismissedToastKeys(mockStorage);
  assert.equal(loaded.has('demo:auth_required_demo'), true);
  assert.equal(loaded.has('personal_isolated:hi.maul89@gmail.com'), true);
  assert.equal(loaded.has('auth:transient'), false);
});

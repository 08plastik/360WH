import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRemoteAppVersion,
  isNewerAppVersion,
  shouldTriggerVersionReload,
} from './appUpdater';

test('isNewerAppVersion detects version change and ignores empty or matching values', () => {
  assert.equal(isNewerAppVersion('2026-11-23T20:00:00Z', '2026-11-23T20:15:00Z'), true);
  assert.equal(isNewerAppVersion('2026-11-23T20:00:00Z', '2026-11-23T20:00:00Z'), false);
  assert.equal(isNewerAppVersion('2026-11-23T20:00:00Z', null), false);
  assert.equal(isNewerAppVersion('', '2026-11-23T20:15:00Z'), false);
});

test('shouldTriggerVersionReload guards against infinite reload loops for the same remote version', () => {
  assert.equal(
    shouldTriggerVersionReload('build-1', 'build-2', null),
    true
  );
  assert.equal(
    shouldTriggerVersionReload('build-1', 'build-2', 'build-2'),
    false
  );
  assert.equal(
    shouldTriggerVersionReload('build-2', 'build-2', 'build-1'),
    false
  );
});

test('checkRemoteAppVersion parses /app-version.json and handles failures safely', async () => {
  const mockFetchOk = (async () => ({
    ok: true,
    json: async () => ({ version: 'build-new-2026' }),
  })) as unknown as typeof fetch;

  const res = await checkRemoteAppVersion('build-old-2026', mockFetchOk);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.remoteVersion, 'build-new-2026');

  const mockFetchFail = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;

  const failRes = await checkRemoteAppVersion('build-old-2026', mockFetchFail);
  assert.equal(failRes.updateAvailable, false);
  assert.equal(failRes.remoteVersion, null);
});

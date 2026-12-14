import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SHARED_APP_URL,
  getShareLinkInfo,
  isPrivatePreviewHost,
  normalizeUnknownSubpath,
  resolveShareableAppUrl,
} from './shareLink';

test('resolveShareableAppUrl maps ais-dev editor preview origin to public ais-pre Shared App URL', () => {
  const devUrl =
    'https://ais-dev-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app/some/nested/path?tab=users';
  assert.equal(
    resolveShareableAppUrl(devUrl),
    'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app'
  );
});

test('resolveShareableAppUrl preserves ais-pre public URL cleanly without subpaths', () => {
  const preUrl =
    'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app/users';
  assert.equal(
    resolveShareableAppUrl(preUrl),
    'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app'
  );
});

test('resolveShareableAppUrl replaces localhost with published Shared App URL and respects explicit override', () => {
  assert.equal(resolveShareableAppUrl('http://localhost:3000'), DEFAULT_SHARED_APP_URL);
  assert.equal(
    resolveShareableAppUrl('http://localhost:3000', 'https://wh360.company.co.id/app'),
    'https://wh360.company.co.id'
  );
  assert.equal(resolveShareableAppUrl('https://portal.logistics.id/view'), 'https://portal.logistics.id');
});

test('getShareLinkInfo accurately flags private editor previews vs public URLs', () => {
  const devInfo = getShareLinkInfo(
    'https://ais-dev-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app'
  );
  assert.equal(devInfo.isPrivateEditorPreview, true);
  assert.equal(devInfo.transformedFromDevPreview, true);
  assert.equal(
    devInfo.shareUrl,
    'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app'
  );

  const preInfo = getShareLinkInfo(
    'https://ais-pre-omk53rusfazhvw5suatkfa-589548353802.asia-east1.run.app'
  );
  assert.equal(preInfo.isPrivateEditorPreview, false);
  assert.equal(preInfo.transformedFromDevPreview, false);
  assert.equal(isPrivatePreviewHost('127.0.0.1'), true);
  assert.equal(isPrivatePreviewHost('ais-pre-abc.asia-east1.run.app'), false);
});

test('normalizeUnknownSubpath normalizes deep SPA paths while keeping API and static asset paths intact', () => {
  assert.equal(normalizeUnknownSubpath('/'), null);
  assert.equal(normalizeUnknownSubpath('/invite', '?team=1', '#top'), '/?team=1#top');
  assert.equal(normalizeUnknownSubpath('/users/ahmad'), '/');
  assert.equal(normalizeUnknownSubpath('/app-version.json'), null);
  assert.equal(normalizeUnknownSubpath('/assets/main.js'), null);
  assert.equal(normalizeUnknownSubpath('/api/health'), null);
});

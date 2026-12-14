import test from 'node:test';
import assert from 'node:assert/strict';
import { getRolePermissions } from '../engine/rbac';
import {
  CANONICAL_SIDEBAR_GROUPS,
  filterByPortfolioSite,
  filterSidebarGroupsByRole,
  getModuleHeaderScopeMode,
  resolveCanonicalModuleKey,
} from './workspaceScope';

test('getModuleHeaderScopeMode assigns floor vs site_portfolio vs global cleanly without overlap', () => {
  assert.equal(getModuleHeaderScopeMode('layout_editor'), 'floor');
  assert.equal(getModuleHeaderScopeMode('viewer_2d'), 'floor');
  assert.equal(getModuleHeaderScopeMode('viewer_3d'), 'floor');
  assert.equal(getModuleHeaderScopeMode('storage_config'), 'floor');
  assert.equal(getModuleHeaderScopeMode('area_report'), 'floor');
  assert.equal(getModuleHeaderScopeMode('operations'), 'floor');
  assert.equal(getModuleHeaderScopeMode('governance'), 'floor');

  assert.equal(getModuleHeaderScopeMode('dashboard'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('availability'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('customers'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('billing'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('sales'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('layout_simulator'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('presentation'), 'site_portfolio');
  assert.equal(getModuleHeaderScopeMode('facilities'), 'site_portfolio');

  assert.equal(getModuleHeaderScopeMode('import_export'), 'global');
});

test('CANONICAL_SIDEBAR_GROUPS contains zero duplicate module keys and collapses redundant aliases', () => {
  const allKeys = CANONICAL_SIDEBAR_GROUPS.flatMap((g) => g.items.map((i) => i.key));
  const uniqueKeys = new Set(allKeys);
  assert.equal(allKeys.length, uniqueKeys.size, 'Sidebar must have zero duplicate keys');
  assert.equal(allKeys.length, 15, 'Streamlined sidebar should expose exactly 15 focused modules');
  assert.ok(!uniqueKeys.has('capacity_report'));
  assert.ok(!uniqueKeys.has('mezzanine'));
  assert.ok(!uniqueKeys.has('billing'));
  assert.ok(!uniqueKeys.has('users_settings'));

  assert.equal(resolveCanonicalModuleKey('capacity_report'), 'area_report');
  assert.equal(resolveCanonicalModuleKey('mezzanine'), 'storage_config');
  assert.equal(resolveCanonicalModuleKey('billing'), 'customers');
  assert.equal(resolveCanonicalModuleKey('users_settings'), 'governance');
});

test('filterSidebarGroupsByRole isolates customer_viewer strictly to presentation', () => {
  const viewerPerms = getRolePermissions('customer_viewer');
  const viewerGroups = filterSidebarGroupsByRole(viewerPerms);
  const viewerKeys = viewerGroups.flatMap((g) => g.items.map((i) => i.key));
  assert.deepEqual(viewerKeys, ['presentation']);

  const adminPerms = getRolePermissions('super_admin');
  const adminGroups = filterSidebarGroupsByRole(adminPerms);
  const adminKeys = adminGroups.flatMap((g) => g.items.map((i) => i.key));
  assert.equal(adminKeys.length, 15);
});

test('filterByPortfolioSite returns all items for ALL and filters strictly for specific siteId', () => {
  const rows = [
    { id: '1', siteId: 'site-dlc' },
    { id: '2', siteId: 'site-blc' },
    { id: '3', siteId: 'site-dlc' },
  ];
  assert.equal(filterByPortfolioSite(rows, 'ALL').length, 3);
  assert.deepEqual(
    filterByPortfolioSite(rows, 'site-dlc').map((r) => r.id),
    ['1', '3']
  );
  assert.equal(filterByPortfolioSite(rows, 'site-slc').length, 0);
});

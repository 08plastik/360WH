import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_BUILDINGS,
  INITIAL_FLOORS,
  INITIAL_LAYOUT_VERSIONS,
  INITIAL_PRESENTATIONS,
  INITIAL_SITES,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  buildLayoutObjectPayload,
  clampNumber,
  getUserSeedPrefix,
  normalizeRotationDegrees,
  sanitizeFirestoreCode,
  sanitizePlainMap,
  scopeBuildings,
  scopeFloors,
  scopeLayoutVersions,
  scopePresentations,
  scopeSeedId,
  scopeSites,
  scopeWarehouses,
  toFiniteNumber,
} from './seedScoping';
import { LayoutObject } from '../types/warehouse';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

test('getUserSeedPrefix returns null for bootstrapped admin and deterministic prefix for standard users', () => {
  assert.equal(getUserSeedPrefix('admin-uid-123', BOOTSTRAPPED_ADMIN_EMAIL), null);
  assert.equal(getUserSeedPrefix('admin-uid-123', '08PLASTIK@GMAIL.COM'), null);
  assert.equal(getUserSeedPrefix('I72kXV6LRASvMgSzX1j15271Srg2', 'hi.maul89@gmail.com'), 'u-I72kXV6LRASv');
  assert.equal(getUserSeedPrefix('', 'hi.maul89@gmail.com'), null);
});

test('scopeSites, scopeWarehouses, scopeBuildings, scopeFloors remap seed IDs while preserving .code', () => {
  const prefix = getUserSeedPrefix('I72kXV6LRASvMgSzX1j15271Srg2', 'hi.maul89@gmail.com');
  assert.ok(prefix);

  const sites = scopeSites(INITIAL_SITES, prefix);
  const dlc = sites.find((s) => s.code === 'DLC');
  assert.ok(dlc);
  assert.equal(dlc.id, 'u-I72kXV6LRASv-site-dlc');
  assert.match(dlc.id, VALID_ID_REGEX);

  const whs = scopeWarehouses(INITIAL_WAREHOUSES, prefix);
  const dlcWh = whs.find((w) => w.code === 'DLC-WH1');
  assert.ok(dlcWh);
  assert.equal(dlcWh.siteId, dlc.id);
  assert.equal(dlcWh.id, 'u-I72kXV6LRASv-wh-dlc-01');
  assert.match(dlcWh.id, VALID_ID_REGEX);

  const blds = scopeBuildings(INITIAL_BUILDINGS, prefix);
  const dlcBld = blds.find((b) => b.warehouseId === dlcWh.id);
  assert.ok(dlcBld);
  assert.equal(dlcBld.code, 'BLD-C1');

  const flrs = scopeFloors(INITIAL_FLOORS, prefix);
  const dlcFlr = flrs.find((f) => f.buildingId === dlcBld.id);
  assert.ok(dlcFlr);
  assert.equal(dlcFlr.siteId, dlc.id);
});

test('scopeSeedId and workspace scoping are idempotent and do not double-prefix custom IDs', () => {
  const prefix = 'u-I72kXV6LRASv';
  const once = scopeSites(INITIAL_SITES, prefix);
  const twice = scopeSites(once, prefix);
  assert.deepEqual(twice, once);

  assert.equal(scopeSeedId('site-custom-123', prefix), 'site-custom-123');
});

test('scopeLayoutVersions and scopePresentations update nested snapshotObjects and proposedAllocationIds', () => {
  const prefix = 'u-I72kXV6LRASv';
  const versions = scopeLayoutVersions(INITIAL_LAYOUT_VERSIONS, prefix);
  assert.equal(versions[0].id, 'u-I72kXV6LRASv-ver-blc-1');
  assert.equal(versions[0].floorId, 'u-I72kXV6LRASv-flr-blc-1a-gf');
  assert.ok(versions[0].snapshotObjects.length > 0);
  assert.equal(versions[0].snapshotObjects[0].floorId, 'u-I72kXV6LRASv-flr-blc-1a-gf');

  const presentations = scopePresentations(INITIAL_PRESENTATIONS, prefix);
  assert.equal(presentations[0].customerId, 'u-I72kXV6LRASv-cust-01');
  assert.deepEqual(presentations[0].proposedAllocationIds, [
    'u-I72kXV6LRASv-alloc-01',
    'u-I72kXV6LRASv-alloc-02',
  ]);
});

test('sanitizeFirestoreCode strips spaces and symbols to satisfy Firestore isValidId rule', () => {
  assert.equal(sanitizeFirestoreCode('DLC', 'SITE', 24), 'DLC');
  assert.equal(sanitizeFirestoreCode('  blc wh 02 / east ', 'WH', 32), 'BLC-WH-02-EAST');
  assert.equal(sanitizeFirestoreCode('   ', 'SITE', 24), 'SITE');
  assert.match(sanitizeFirestoreCode('JKT 01!', 'SITE', 24), VALID_ID_REGEX);
});

test('numeric/map helpers sanitize NaN, clamping, rotation, and undefined properties', () => {
  assert.equal(toFiniteNumber(Number.NaN, 5), 5);
  assert.equal(toFiniteNumber(Infinity, 2), 2);
  assert.equal(clampNumber(-5, 0, 2000, 1), 0);
  assert.equal(clampNumber(5000, 0, 2000, 1), 2000);
  assert.equal(normalizeRotationDegrees(450), 90);
  assert.equal(normalizeRotationDegrees(-90), -90);
  assert.deepEqual(sanitizePlainMap({ a: 1, b: undefined, nested: { x: 2, y: undefined } }), {
    a: 1,
    nested: { x: 2 },
  });
});

test('buildLayoutObjectPayload produces Firestore-valid payloads for edge-case inputs', () => {
  const dirtyObj: LayoutObject = {
    id: 'u-I72kXV6LRASv-obj-dlc-stage',
    siteId: 'u-I72kXV6LRASv-site-dlc',
    warehouseId: 'u-I72kXV6LRASv-wh-dlc-01',
    buildingId: 'u-I72kXV6LRASv-bld-dlc-c1',
    floorId: 'u-I72kXV6LRASv-flr-dlc-c1-gf',
    objectType: 'staging_area',
    name: '   ',
    x: Number.NaN,
    y: 12.5,
    z: Infinity,
    length: 9999,
    width: -4,
    height: 150,
    rotation: 450,
    geometryType: 'polygon',
    polygonPoints: Array.from({ length: 120 }, (_, i) => [i, Number.NaN] as [number, number]),
    status: 'operational',
    customerId: undefined,
    locked: false,
    visible: true,
    properties: { storageType: undefined, notes: 'Zone A' },
  };

  const payload = buildLayoutObjectPayload(dirtyObj);
  assert.equal(payload.name, 'Unnamed Object');
  assert.equal(payload.x, 0);
  assert.equal(payload.y, 12.5);
  assert.equal(payload.z, 0);
  assert.equal(payload.length, 2000);
  assert.equal(payload.width, 0);
  assert.equal(payload.height, 100);
  assert.equal(payload.rotation, 90);
  assert.equal(payload.customerId, '');
  assert.deepEqual(payload.properties, { notes: 'Zone A' });
  const pts = payload.polygonPoints as Array<{ x: number; y: number }>;
  assert.equal(pts.length, 100);
  assert.deepEqual(pts[0], { x: 0, y: 0 });
});

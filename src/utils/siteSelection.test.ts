import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileSelection,
  resolveScopedFloor,
  selectBuildingCascade,
  selectFloorCascade,
  selectSiteCascade,
  selectWarehouseCascade,
} from './siteSelection';
import { Building, Floor, Site, Warehouse } from '../types/warehouse';

const SITES: Site[] = [
  { id: 'site-blc', code: 'BLC', name: 'Bekasi', region: 'WJ', address: '-', picName: 'A', picEmail: 'a@b.c', status: 'active' },
  { id: 'site-slc', code: 'SLC', name: 'Surabaya', region: 'EJ', address: '-', picName: 'B', picEmail: 'b@b.c', status: 'active' },
  { id: 'site-empty', code: 'EMP', name: 'Empty', region: 'ID', address: '-', picName: 'C', picEmail: 'c@b.c', status: 'active' },
];

const WAREHOUSES: Warehouse[] = [
  { id: 'wh-blc-01', siteId: 'site-blc', code: 'BLC-WH1', name: 'BLC Main', picName: 'A', status: 'active' },
  { id: 'wh-blc-02', siteId: 'site-blc', code: 'BLC-WH2', name: 'BLC Cold', picName: 'B', status: 'active' },
  { id: 'wh-slc-01', siteId: 'site-slc', code: 'SLC-WH1', name: 'SLC Main', picName: 'C', status: 'active' },
];

const BUILDINGS: Building[] = [
  { id: 'bld-blc-1a', siteId: 'site-blc', warehouseId: 'wh-blc-01', code: 'B1', name: 'BLC A', roofHeight: 12, wallThickness: 0.3, status: 'active' },
  { id: 'bld-blc-1b', siteId: 'site-blc', warehouseId: 'wh-blc-01', code: 'B2', name: 'BLC A2', roofHeight: 10, wallThickness: 0.3, status: 'active' },
  { id: 'bld-slc-1a', siteId: 'site-slc', warehouseId: 'wh-slc-01', code: 'S1', name: 'SLC S1', roofHeight: 10, wallThickness: 0.25, status: 'active' },
];

const FLOORS: Floor[] = [
  {
    id: 'flr-blc-1a-gf',
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1a',
    name: 'Ground Floor (L-Shape)',
    level: 0,
    elevation: 0,
    height: 12,
    floorType: 'ground',
    boundary: [[0, 0], [70, 0], [70, 30], [0, 30]],
  },
  {
    id: 'flr-blc-1b-mz',
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1b',
    name: 'Mezzanine Level +3.2m',
    level: 1,
    elevation: 3.2,
    height: 4.5,
    floorType: 'mezzanine',
    boundary: [[0, 0], [20, 0], [20, 14], [0, 14]],
  },
  {
    id: 'flr-slc-1a-gf',
    siteId: 'site-slc',
    warehouseId: 'wh-slc-01',
    buildingId: 'bld-slc-1a',
    name: 'Ground Floor',
    level: 0,
    elevation: 0,
    height: 9.5,
    floorType: 'ground',
    boundary: [[0, 0], [48, 0], [48, 34], [0, 34]],
  },
];

test('selectSiteCascade switches atomically from BLC to SLC without keeping BLC floor', () => {
  const next = selectSiteCascade('site-slc', WAREHOUSES, BUILDINGS, FLOORS, {
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1a',
    floorId: 'flr-blc-1a-gf',
  });
  assert.deepEqual(next, {
    siteId: 'site-slc',
    warehouseId: 'wh-slc-01',
    buildingId: 'bld-slc-1a',
    floorId: 'flr-slc-1a-gf',
  });
});

test('selectSiteCascade returns empty child IDs for a site with no warehouses or floors (never BLC)', () => {
  const next = selectSiteCascade('site-empty', WAREHOUSES, BUILDINGS, FLOORS, {
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1a',
    floorId: 'flr-blc-1a-gf',
  });
  assert.deepEqual(next, {
    siteId: 'site-empty',
    warehouseId: '',
    buildingId: '',
    floorId: '',
  });
});

test('selectFloorCascade updates buildingId when switching to a floor in a sibling building of the same warehouse', () => {
  const next = selectFloorCascade('flr-blc-1b-mz', FLOORS);
  assert.deepEqual(next, {
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1b',
    floorId: 'flr-blc-1b-mz',
  });
});

test('selectWarehouseCascade and selectBuildingCascade resolve parent and child IDs cleanly', () => {
  assert.deepEqual(selectWarehouseCascade('wh-slc-01', WAREHOUSES, BUILDINGS, FLOORS, 'site-blc'), {
    siteId: 'site-slc',
    warehouseId: 'wh-slc-01',
    buildingId: 'bld-slc-1a',
    floorId: 'flr-slc-1a-gf',
  });
  assert.deepEqual(selectBuildingCascade('bld-blc-1b', BUILDINGS, FLOORS, 'site-blc', 'wh-blc-01'), {
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1b',
    floorId: 'flr-blc-1b-mz',
  });
});

test('reconcileSelection stays inside current site after deleting active floor and never leaps to another site', () => {
  // Deleting BLC mezzanine retargets cleanly to BLC ground floor
  const remainingAfterMzDelete = FLOORS.filter((f) => f.id !== 'flr-blc-1b-mz');
  const nextBlc = reconcileSelection(
    { siteId: 'site-blc', warehouseId: 'wh-blc-01', buildingId: 'bld-blc-1b', floorId: 'flr-blc-1b-mz' },
    SITES,
    WAREHOUSES,
    BUILDINGS,
    remainingAfterMzDelete
  );
  assert.equal(nextBlc.siteId, 'site-blc');
  assert.equal(nextBlc.floorId, 'flr-blc-1a-gf');

  // Empty site reconciles with empty floorId, NEVER leaking BLC
  const nextEmpty = reconcileSelection(
    { siteId: 'site-empty', warehouseId: '', buildingId: '', floorId: '' },
    SITES,
    WAREHOUSES,
    BUILDINGS,
    FLOORS
  );
  assert.deepEqual(nextEmpty, { siteId: 'site-empty', warehouseId: '', buildingId: '', floorId: '' });
});

test('resolveScopedFloor never falls back to BLC when selectedSiteId is SLC or an empty site', () => {
  const slcResolved = resolveScopedFloor(FLOORS, 'site-slc', 'wh-slc-01', 'flr-blc-1a-gf');
  assert.equal(slcResolved?.id, 'flr-slc-1a-gf');

  const emptyResolved = resolveScopedFloor(FLOORS, 'site-empty', '', 'flr-blc-1a-gf');
  assert.equal(emptyResolved, undefined);

  const mzResolved = resolveScopedFloor(FLOORS, 'site-blc', 'wh-blc-01', 'flr-blc-1b-mz');
  assert.equal(mzResolved?.id, 'flr-blc-1b-mz');
});

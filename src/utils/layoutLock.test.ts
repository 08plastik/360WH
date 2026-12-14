import test from 'node:test';
import assert from 'node:assert/strict';
import { LayoutObject } from '../types/warehouse';
import {
  areAllSelectedLocked,
  computeBulkLockUpdates,
  getFloorLockSummary,
  hasLockedInSelection,
  isStructureObjectType,
} from './layoutLock';

function makeObj(id: string, objectType: LayoutObject['objectType'], locked = false): LayoutObject {
  return {
    id,
    siteId: 'site-1',
    warehouseId: 'wh-1',
    buildingId: 'bld-1',
    floorId: 'flr-1',
    objectType,
    name: id,
    x: 10,
    y: 10,
    z: 0,
    length: 5,
    width: 2,
    height: 4,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'available',
    locked,
    properties: {},
  };
}

test('isStructureObjectType distinguishes building structure from storage and operational items', () => {
  assert.equal(isStructureObjectType('column_square'), true);
  assert.equal(isStructureObjectType('column_circle'), true);
  assert.equal(isStructureObjectType('building_wall'), true);
  assert.equal(isStructureObjectType('loading_door'), true);
  assert.equal(isStructureObjectType('void_exclusion'), true);
  assert.equal(isStructureObjectType('spr_rack'), false);
  assert.equal(isStructureObjectType('staging_area'), false);
  assert.equal(isStructureObjectType('reach_truck_aisle'), false);
});

test('getFloorLockSummary computes overall, structure, and boundary lock status accurately', () => {
  const objs = [
    makeObj('col-1', 'column_square', true),
    makeObj('wall-1', 'building_wall', false),
    makeObj('rack-1', 'spr_rack', false),
  ];

  const partial = getFloorLockSummary(objs, false);
  assert.equal(partial.totalObjects, 3);
  assert.equal(partial.lockedObjects, 1);
  assert.equal(partial.allObjectsLocked, false);
  assert.equal(partial.structureTotal, 2);
  assert.equal(partial.structureLocked, 1);
  assert.equal(partial.allStructureLocked, false);
  assert.equal(partial.boundaryLocked, false);

  const structLocked = getFloorLockSummary(
    [makeObj('col-1', 'column_square', true), makeObj('wall-1', 'building_wall', true), makeObj('rack-1', 'spr_rack', false)],
    true
  );
  assert.equal(structLocked.allStructureLocked, true);
  assert.equal(structLocked.allObjectsLocked, false);

  const allLocked = getFloorLockSummary(
    [makeObj('col-1', 'column_square', true), makeObj('rack-1', 'spr_rack', true)],
    true
  );
  assert.equal(allLocked.allObjectsLocked, true);
});

test('computeBulkLockUpdates returns only objects whose lock flag actually changes', () => {
  const objs = [
    makeObj('col-1', 'column_square', true),
    makeObj('wall-1', 'building_wall', false),
    makeObj('rack-1', 'spr_rack', false),
  ];
  const updates = computeBulkLockUpdates(objs, new Set(['col-1', 'wall-1']), true);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, 'wall-1');
  assert.equal(updates[0].locked, true);
});

test('selection lock helpers detect partial and full locks across multi-selection', () => {
  const objs = [makeObj('a', 'spr_rack', true), makeObj('b', 'spr_rack', false)];
  assert.equal(hasLockedInSelection(objs, ['a', 'b']), true);
  assert.equal(areAllSelectedLocked(objs, ['a', 'b']), false);
  assert.equal(areAllSelectedLocked(objs, ['a']), true);
  assert.equal(hasLockedInSelection(objs, ['b']), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { LayoutObject } from '../types/warehouse';
import { groupFloorObjectsByType, toggleGroupKey } from './floorObjectGroups';

function makeObj(id: string, name: string, objectType: LayoutObject['objectType']): LayoutObject {
  return {
    id,
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    name,
    objectType,
    geometryType: 'rectangle',
    x: 0,
    y: 0,
    z: 0,
    length: 1,
    width: 1,
    height: 3,
    rotation: 0,
    status: 'available',
    locked: false,
    visible: true,
    properties: {},
  };
}

test('groups identical floor object types together and sums count and area accurately', () => {
  const items = [
    { obj: makeObj('c10', 'Square Column 10', 'column_square'), area: 0.36 },
    { obj: makeObj('c2', 'Square Column 2', 'column_square'), area: 0.36 },
    { obj: makeObj('rd1', 'Rolling Door 1', 'loading_door'), area: 2.0 },
    { obj: makeObj('rd2', 'Rolling Door 2', 'loading_door'), area: 2.5 },
    { obj: makeObj('pd1', 'Personnel Door 1', 'door'), area: 1.0 },
  ];

  const labels: Record<string, string> = {
    column_square: 'Square Column',
    loading_door: 'Rolling / Dock Door',
    door: 'Personnel Door',
  };

  const groups = groupFloorObjectsByType(items, (type) => labels[type] || type);

  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups.map((g) => g.label),
    ['Personnel Door', 'Rolling / Dock Door', 'Square Column']
  );

  const squareColGroup = groups.find((g) => g.groupKey === 'column_square')!;
  assert.equal(squareColGroup.count, 2);
  assert.ok(Math.abs(squareColGroup.totalArea - 0.72) < 0.001);
  // Natural numeric sort puts Column 2 before Column 10
  assert.deepEqual(
    squareColGroup.items.map((i) => i.obj.id),
    ['c2', 'c10']
  );

  const rollingDoorGroup = groups.find((g) => g.groupKey === 'loading_door')!;
  assert.equal(rollingDoorGroup.count, 2);
  assert.equal(rollingDoorGroup.totalArea, 4.5);
});

test('toggleGroupKey expands and collapses a group key without mutating original set', () => {
  const initial = new Set<string>();
  const expanded = toggleGroupKey(initial, 'column_square');
  assert.equal(initial.has('column_square'), false);
  assert.equal(expanded.has('column_square'), true);

  const collapsed = toggleGroupKey(expanded, 'column_square');
  assert.equal(collapsed.has('column_square'), false);
});

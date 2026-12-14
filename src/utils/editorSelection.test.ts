import test from 'node:test';
import assert from 'node:assert/strict';
import { LayoutObject } from '../types/warehouse';
import {
  applyDeltaToObjects,
  computeFitViewTransform,
  getObjectsInMarquee,
  mergeSelectionIds,
  normalizeMarqueeRect,
} from './editorSelection';

const makeObj = (
  id: string,
  x: number,
  y: number,
  length = 4,
  width = 2,
  overrides: Partial<LayoutObject> = {}
): LayoutObject => ({
  id,
  siteId: 's1',
  warehouseId: 'w1',
  buildingId: 'b1',
  floorId: 'f1',
  objectType: 'spr_rack',
  name: id,
  x,
  y,
  z: 0,
  length,
  width,
  height: 6,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  properties: {},
  ...overrides,
});

test('normalizeMarqueeRect handles reversed drag directions accurately', () => {
  const rect = normalizeMarqueeRect([25, 18], [10, 6]);
  assert.equal(rect.minX, 10);
  assert.equal(rect.maxX, 25);
  assert.equal(rect.minY, 6);
  assert.equal(rect.maxY, 18);
  assert.equal(rect.width, 15);
  assert.equal(rect.height, 12);
});

test('getObjectsInMarquee selects intersecting visible objects and ignores hidden ones', () => {
  const objs = [
    makeObj('a', 5, 5, 4, 2),
    makeObj('b', 12, 8, 4, 2),
    makeObj('c', 30, 30, 4, 2),
    makeObj('hidden', 10, 6, 4, 2, { visible: false }),
    makeObj('catHidden', 11, 7, 4, 2, { objectType: 'column_square' }),
  ];

  const rect = normalizeMarqueeRect([2, 2], [15, 10]);
  const hits = getObjectsInMarquee(objs, rect, (o) => o.objectType === 'column_square');
  assert.deepEqual(hits, ['a', 'b']);
});

test('mergeSelectionIds supports replace and additive (Shift) modes without duplicates', () => {
  assert.deepEqual(mergeSelectionIds(['a', 'b'], ['b', 'c'], false), ['b', 'c']);
  assert.deepEqual(mergeSelectionIds(['a', 'b'], ['b', 'c'], true), ['a', 'b', 'c']);
});

test('applyDeltaToObjects moves only unlocked selected objects including polygon points', () => {
  const objs = [
    makeObj('unlocked', 10, 10),
    makeObj('locked', 20, 20, 4, 2, { locked: true }),
    makeObj('poly', 15, 15, 4, 4, {
      geometryType: 'polygon',
      polygonPoints: [
        [13, 13],
        [17, 13],
        [17, 17],
        [13, 17],
      ],
    }),
    makeObj('unselected', 30, 30),
  ];

  const moved = applyDeltaToObjects(objs, new Set(['unlocked', 'locked', 'poly']), 2.5, -1.5);
  assert.equal(moved[0].x, 12.5);
  assert.equal(moved[0].y, 8.5);
  // locked object remains stationary
  assert.equal(moved[1].x, 20);
  assert.equal(moved[1].y, 20);
  // polygon vertices shifted accurately
  assert.equal(moved[2].x, 17.5);
  assert.equal(moved[2].y, 13.5);
  assert.deepEqual(moved[2].polygonPoints?.[0], [15.5, 11.5]);
  // unselected stays put
  assert.equal(moved[3].x, 30);
  assert.equal(moved[3].y, 30);
});

test('computeFitViewTransform centers floor boundary inside viewport with safe zoom bounds', () => {
  const fit = computeFitViewTransform(
    [
      [0, 0],
      [60, 0],
      [60, 40],
      [0, 40],
    ],
    900,
    600,
    11,
    40
  );
  assert.ok(fit.zoom >= 0.3 && fit.zoom <= 3.0);
  assert.ok(Number.isFinite(fit.pan.x) && Number.isFinite(fit.pan.y));
  // Centered horizontally & vertically
  const renderedW = 60 * 11 * fit.zoom;
  const renderedH = 40 * 11 * fit.zoom;
  assert.ok(Math.abs(fit.pan.x - (900 - renderedW) / 2) <= 1);
  assert.ok(Math.abs(fit.pan.y - (600 - renderedH) / 2) <= 1);
});

test('computeFitViewTransform fits wide 96m warehouse inside 390px mobile viewport', () => {
  const fit = computeFitViewTransform(
    [
      [0, 0],
      [96, 0],
      [96, 48],
      [0, 48],
    ],
    390,
    540,
    14,
    40
  );
  assert.ok(fit.zoom >= 0.15 && fit.zoom <= 0.3);
  const renderedW = 96 * 14 * fit.zoom;
  assert.ok(renderedW <= 390);
});

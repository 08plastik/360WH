import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commitNumericDraft,
  diffFloorObjects,
  formatNumericDisplay,
  parseLiveNumericDraft,
  shouldAcceptSnapshotDoc,
  stepNumericValue,
} from './numericInput';
import { LayoutObject } from '../types/warehouse';

const makeObj = (id: string, x: number, y: number): LayoutObject => ({
  id,
  siteId: 'site-1',
  warehouseId: 'wh-1',
  buildingId: 'bld-1',
  floorId: 'flr-1',
  objectType: 'spr_rack',
  name: id,
  x,
  y,
  z: 0,
  length: 10,
  width: 2,
  height: 5,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  locked: false,
  properties: {},
});

test('parseLiveNumericDraft allows intermediate typing states without fighting the user', () => {
  assert.equal(parseLiveNumericDraft('', 0.1, 2000), null);
  assert.equal(parseLiveNumericDraft('-', -100, 100), null);
  assert.equal(parseLiveNumericDraft('-.', -100, 100), null);
  // Typing "0" on the way to "0.5" when min=0.1 should NOT snap to 0.1 yet
  assert.equal(parseLiveNumericDraft('0', 0.1, 2000), null);
  assert.equal(parseLiveNumericDraft('0.5', 0.1, 2000), 0.5);
  // Comma decimal separator supported
  assert.equal(parseLiveNumericDraft('12,5', 0.1, 2000), 12.5);
  assert.equal(parseLiveNumericDraft('-3.25', -50, 50), -3.25);
});

test('commitNumericDraft clamps out-of-range values and restores fallback on blank', () => {
  assert.equal(commitNumericDraft('', 10, 0.1, 2000), 10);
  assert.equal(commitNumericDraft('-', 10, 0.1, 2000), 10);
  assert.equal(commitNumericDraft('0', 10, 0.1, 2000), 0.1);
  assert.equal(commitNumericDraft('9999', 10, 0.1, 2000), 2000);
  assert.equal(commitNumericDraft('15,75', 10, 0.1, 2000), 15.75);
});

test('stepNumericValue steps smoothly without IEEE-754 floating-point drift', () => {
  assert.equal(stepNumericValue(0.1, 1, 0.2, 0.1, 100), 0.3);
  assert.equal(stepNumericValue(1.2, -1, 0.1, 0.1, 100), 1.1);
  assert.equal(stepNumericValue(0.1, -1, 0.5, 0.1, 100), 0.1);
  assert.equal(stepNumericValue(10, 1, 0.5), 10.5);
  assert.equal(formatNumericDisplay(0.1 + 0.2), '0.3');
});

test('shouldAcceptSnapshotDoc blocks stale Firestore echoes during pending writes and cooldown', () => {
  const pending = new Map<string, number>([['layoutObjects/a', 1]]);
  const recent = new Map<string, number>([['layoutObjects/b', 10000]]);

  // Pending write active -> reject snapshot echo
  assert.equal(shouldAcceptSnapshotDoc('layoutObjects/a', pending, recent, 12000, 1500), false);
  // Within cooldown window after commit -> reject stale echo
  assert.equal(shouldAcceptSnapshotDoc('layoutObjects/b', pending, recent, 11000, 1500), false);
  // Cooldown expired and no pending writes -> accept snapshot
  assert.equal(shouldAcceptSnapshotDoc('layoutObjects/b', pending, recent, 12000, 1500), true);
  // Untouched doc -> accept snapshot
  assert.equal(shouldAcceptSnapshotDoc('layoutObjects/c', pending, recent, 12000, 1500), true);
});

test('diffFloorObjects returns only modified/added objects and deleted IDs', () => {
  const a = makeObj('a', 10, 10);
  const b = makeObj('b', 20, 20);
  const c = makeObj('c', 30, 30);

  const bMoved = { ...b, x: 25 };
  const dNew = makeObj('d', 40, 40);

  const diff = diffFloorObjects([a, b, c], [a, bMoved, dNew]);
  assert.deepEqual(
    diff.upserted.map((o) => o.id),
    ['b', 'd']
  );
  assert.deepEqual(diff.deletedIds, ['c']);
});

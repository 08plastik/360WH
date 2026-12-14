import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_LAYOUT_OBJECTS } from '../data/seedData';
import {
  filterOutDeleted,
  getDeletedStorageKey,
  loadDeletedKeysFromStorage,
  makeDocKey,
  normalizeDeletedDocKeys,
  saveDeletedKeysToStorage,
  scopeDeletedDocKey,
  StorageLike,
} from './deletedSeedStore';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test('INITIAL_LAYOUT_OBJECTS no longer ships the stray Cross-Dock Staging object on DLC', () => {
  const stray = INITIAL_LAYOUT_OBJECTS.find(
    (o) => o.id === 'obj-dlc-stage' || o.name.toLowerCase() === 'cross-dock staging'
  );
  assert.equal(stray, undefined);
});

test('normalizeDeletedDocKeys deduplicates, rejects invalid keys, and enforces maxEntries', () => {
  const normalized = normalizeDeletedDocKeys(
    [
      'layoutObjects/obj-dlc-spr-1',
      'layoutObjects/obj-dlc-spr-1',
      'invalid-no-slash',
      'bad space/obj-1',
      123,
      'sites/site-dlc',
    ],
    10
  );
  assert.deepEqual(normalized, ['layoutObjects/obj-dlc-spr-1', 'sites/site-dlc']);

  const capped = normalizeDeletedDocKeys(
    ['layoutObjects/a', 'layoutObjects/b', 'layoutObjects/c'],
    2
  );
  assert.deepEqual(capped, ['layoutObjects/b', 'layoutObjects/c']);
});

test('deleted keys round-trip through storage and filterOutDeleted removes deleted seed docs permanently', () => {
  const storage = createMemoryStorage();
  const keys = new Set<string>([
    makeDocKey('layoutObjects', 'obj-dlc-spr-1'),
    makeDocKey('sites', 'site-slc'),
  ]);
  saveDeletedKeysToStorage('user-123', keys, storage);

  assert.equal(getDeletedStorageKey('user-123'), 'wh360:deletedDocs:user-123');
  const reloaded = loadDeletedKeysFromStorage('user-123', storage);
  assert.equal(reloaded.has('layoutObjects/obj-dlc-spr-1'), true);
  assert.equal(reloaded.has('sites/site-slc'), true);

  const filtered = filterOutDeleted(INITIAL_LAYOUT_OBJECTS, 'layoutObjects', reloaded);
  assert.equal(
    filtered.some((o) => o.id === 'obj-dlc-spr-1'),
    false
  );
  assert.equal(filtered.length, INITIAL_LAYOUT_OBJECTS.length - 1);
});

test('scopeDeletedDocKey remaps seed IDs to user-scoped IDs while leaving custom IDs intact', () => {
  assert.equal(
    scopeDeletedDocKey('layoutObjects/obj-dlc-spr-1', 'u-abc123'),
    'layoutObjects/u-abc123-obj-dlc-spr-1'
  );
  assert.equal(
    scopeDeletedDocKey('layoutObjects/obj-custom-999', 'u-abc123'),
    'layoutObjects/obj-custom-999'
  );
  assert.equal(
    scopeDeletedDocKey('layoutObjects/obj-dlc-spr-1', null),
    'layoutObjects/obj-dlc-spr-1'
  );
});

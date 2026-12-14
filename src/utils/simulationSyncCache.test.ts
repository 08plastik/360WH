import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MHE_PRESETS } from '../data/seedData';
import { Floor, LayoutObject } from '../types/warehouse';
import { createSimulationFromFloor } from './layoutSimulation';
import {
  formatCloudSyncError,
  loadUnsyncedSimulations,
  reconcileCloudAndUnsyncedSimulations,
  removeUnsyncedSimulation,
  saveUnsyncedSimulation,
} from './simulationSyncCache';

const SAMPLE_FLOOR: Floor = {
  id: 'flr-dlc-1',
  siteId: 'site-dlc',
  warehouseId: 'wh-dlc-01',
  buildingId: 'bld-dlc-01',
  name: 'Ground Floor',
  level: 0,
  elevation: 0,
  height: 11,
  floorType: 'ground',
  boundary: [
    [0, 0],
    [60, 0],
    [60, 40],
    [0, 40],
  ],
};

const BASE_RACK: LayoutObject = {
  id: 'obj-rack-1',
  siteId: 'site-dlc',
  warehouseId: 'wh-dlc-01',
  buildingId: 'bld-dlc-01',
  floorId: 'flr-dlc-1',
  objectType: 'spr_rack',
  name: 'Rack A',
  x: 15,
  y: 12,
  z: 0,
  length: 13.5,
  width: 1.2,
  height: 6.6,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  properties: {
    storageType: 'SPR',
    spr: {
      bays: 5,
      levels: 4,
      ppPerBayLevel: 2,
      bayWidth: 2.7,
      bayDepth: 1.2,
      beamHeight: 1.65,
      rackType: 'single',
      mheType: 'Reach Truck',
      aisleWidth: 3.5,
      occupiedPP: 10,
      reservedPP: 0,
      blockedPP: 0,
    },
  },
};

test('reconcileCloudAndUnsyncedSimulations preserves unpushed local edits over stale cloud snapshots', () => {
  const cloudSim = createSimulationFromFloor({
    id: 'sim-yupi',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'DLC Yupi',
    createdBy: 'User',
    nowIso: '2026-12-10T01:00:00.000Z',
  });

  const localEdited = {
    ...cloudSim,
    simulatedObjects: [
      ...cloudSim.simulatedObjects,
      { ...BASE_RACK, id: 'obj-rack-2', name: 'Inbound Staging Yupi', x: 30 },
    ],
    updatedAt: '2026-12-10T01:05:00.000Z',
  };

  const result = reconcileCloudAndUnsyncedSimulations([cloudSim], { [cloudSim.id]: localEdited });
  assert.equal(result.merged.length, 1);
  assert.equal(result.merged[0].simulatedObjects.length, 2);
  assert.equal(result.merged[0].simulatedObjects[1].name, 'Inbound Staging Yupi');
  assert.ok(result.stillUnsynced[cloudSim.id]);
  assert.deepEqual(result.clearedSimIds, []);
});

test('reconcileCloudAndUnsyncedSimulations clears cached entry once cloud signature matches', () => {
  const localDraft = createSimulationFromFloor({
    id: 'sim-synced',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'DLC Yupi',
    createdBy: 'User',
    nowIso: '2026-12-10T01:00:00.000Z',
  });

  // Cloud snapshot comes back with same geometry/design but different updatedAt timestamp
  const cloudMatched = {
    ...localDraft,
    updatedAt: '2026-12-10T01:02:00.000Z',
  };

  const result = reconcileCloudAndUnsyncedSimulations([cloudMatched], { [localDraft.id]: localDraft });
  assert.equal(result.merged.length, 1);
  assert.equal(Object.keys(result.stillUnsynced).length, 0);
  assert.deepEqual(result.clearedSimIds, ['sim-synced']);
});

test('reconcileCloudAndUnsyncedSimulations respects deleted tombstones', () => {
  const deletedLocal = createSimulationFromFloor({
    id: 'sim-deleted',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Deleted',
    createdBy: 'User',
  });

  const result = reconcileCloudAndUnsyncedSimulations(
    [],
    { [deletedLocal.id]: deletedLocal },
    new Set(['sim-deleted'])
  );
  assert.equal(result.merged.length, 0);
  assert.equal(Object.keys(result.stillUnsynced).length, 0);
  assert.deepEqual(result.clearedSimIds, ['sim-deleted']);
});

test('saveUnsyncedSimulation and removeUnsyncedSimulation preserve baseMap even when localStorage quota is tight', () => {
  const simA = createSimulationFromFloor({
    id: 'sim-a',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Sim A',
    createdBy: 'User',
    nowIso: '2026-12-10T01:00:00.000Z',
  });
  const simB = createSimulationFromFloor({
    id: 'sim-b',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Sim B',
    createdBy: 'User',
    nowIso: '2026-12-10T02:00:00.000Z',
  });

  const store = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (v.includes('sim-a') && v.includes('sim-b')) {
          throw new Error('QuotaExceededError');
        }
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    const map1 = saveUnsyncedSimulation('uid-1', simA, {});
    const map2 = saveUnsyncedSimulation('uid-1', simB, map1);

    // In-memory map retains both sims despite quota failure on 2 entries
    assert.ok(map2['sim-a']);
    assert.ok(map2['sim-b']);

    // Storage fallback wrote the most recent entry cleanly and round-trips through normalize
    const loaded = loadUnsyncedSimulations('uid-1');
    assert.ok(loaded['sim-b']);
    assert.equal(loaded['sim-b'].name, 'Sim B');
    assert.equal(loaded['sim-b'].simulatedObjects.length, 1);

    const map3 = removeUnsyncedSimulation('uid-1', 'sim-b', map2);
    assert.ok(map3['sim-a']);
    assert.equal(map3['sim-b'], undefined);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window: unknown }).window = origWindow;
    }
  }
});

test('formatCloudSyncError maps quota, permission, and timeout errors in EN and ID', () => {
  const quotaMsgEn = formatCloudSyncError(new Error('resource-exhausted: Quota exceeded'), 'en');
  const quotaMsgId = formatCloudSyncError(new Error('Quota exceeded'), 'id');
  assert.match(quotaMsgEn.toLowerCase(), /quota/);
  assert.match(quotaMsgId.toLowerCase(), /kuota/);

  const permMsgEn = formatCloudSyncError(new Error('Missing or insufficient permissions.'), 'en');
  const permMsgId = formatCloudSyncError(JSON.stringify({ error: 'permission denied' }), 'id');
  assert.match(permMsgEn.toLowerCase(), /permission/);
  assert.match(permMsgId.toLowerCase(), /izin/);

  const timeoutMsgEn = formatCloudSyncError(new Error('Cloud sync request timed out'), 'en');
  const timeoutMsgId = formatCloudSyncError(new Error('network unavailable'), 'id');
  assert.match(timeoutMsgEn.toLowerCase(), /timed out|interrupted/);
  assert.match(timeoutMsgId.toLowerCase(), /timeout|koneksi/);
});

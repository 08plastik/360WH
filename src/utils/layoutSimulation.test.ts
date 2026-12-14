import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MHE_PRESETS } from '../data/seedData';
import { Floor, LayoutObject } from '../types/warehouse';
import {
  MAX_SIMULATION_OBJECTS,
  assertSimulationWithinFirestoreLimits,
  buildLayoutSimulationFirestorePayload,
  buildSimulatedFloorAndObjects,
  cloneSimulationSnapshot,
  compactSimulationObjectForPayload,
  computeSimulationComparison,
  computeSimulationPayloadSignature,
  createSimulationFromFloor,
  estimateJsonPayloadBytes,
  findBaseFloorForSimulation,
  normalizeLayoutSimulationRecord,
  popSimulationRedo,
  popSimulationUndo,
  preparePromotedFloorObjects,
  pushSimulationHistory,
  sortLayoutSimulations,
} from './layoutSimulation';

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

test('createSimulationFromFloor deep-clones floor without sharing live object references', () => {
  const liveObjects: LayoutObject[] = [
    BASE_RACK,
    { ...BASE_RACK, id: 'obj-other-floor', floorId: 'flr-blc-1' },
  ];

  const sim = createSimulationFromFloor({
    id: 'sim-dlc-2027',
    floor: SAMPLE_FLOOR,
    liveObjects,
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'DLC 2027 Expansion',
    prospectName: 'PT Customer 2027',
    targetPeriod: '2027 Q1',
    createdBy: 'Sales Team',
  });

  assert.equal(sim.simulatedObjects.length, 1);
  assert.equal(sim.baselineTotalPP, 40);
  assert.equal(sim.baselineAvailablePP, 30);

  // Mutating simulation copy must never touch live object or floor boundary
  sim.simulatedObjects[0].x = 25;
  sim.simulatedBoundary[1][0] = 75;
  assert.equal(liveObjects[0].x, 15);
  assert.equal(SAMPLE_FLOOR.boundary[1][0], 60);
});

test('computeSimulationComparison reports exact PP and availability deltas after adding a rack', () => {
  const liveObjects: LayoutObject[] = [BASE_RACK];
  const sim = createSimulationFromFloor({
    id: 'sim-delta',
    floor: SAMPLE_FLOOR,
    liveObjects,
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'DLC +1 Rack',
    createdBy: 'Planner',
  });

  sim.simulatedObjects.push({
    ...JSON.parse(JSON.stringify(BASE_RACK)),
    id: 'obj-sim-new-rack',
    name: 'Proposed Rack 2027',
    x: 15,
    y: 22,
  });

  const cmp = computeSimulationComparison({
    simulation: sim,
    baseFloor: SAMPLE_FLOOR,
    liveObjects,
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
  });

  assert.equal(cmp.liveBreakdown.totalPP, 40);
  assert.equal(cmp.simBreakdown.totalPP, 80);
  assert.equal(cmp.deltaTotalPP, 40);
  assert.equal(cmp.deltaAvailablePP, 30);
  assert.equal(cmp.addedObjectCount, 1);
  assert.equal(cmp.modifiedObjectCount, 0);
  assert.equal(cmp.removedObjectCount, 0);
});

test('buildLayoutSimulationFirestorePayload strips undefined values and normalizes roundtrip', () => {
  const sim = createSimulationFromFloor({
    id: 'sim-rt',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Roundtrip Test',
    prospectName: 'PT Test',
    createdBy: 'Admin',
  });

  const payload = buildLayoutSimulationFirestorePayload(sim);
  assert.equal('linkedOpportunityId' in payload, false);
  assert.equal('appliedAt' in payload, false);
  assert.ok(Array.isArray(payload.simulatedBoundary));
  assert.ok(Array.isArray(payload.simulatedObjects));

  const restored = normalizeLayoutSimulationRecord(
    {
      id: 'sim-rt',
      ...(payload as Record<string, unknown>),
      createdAt: sim.createdAt,
      updatedAt: sim.updatedAt,
    } as Partial<typeof sim> & { id: string },
    (v) => String(v || '')
  );

  assert.deepEqual(restored.simulatedBoundary, SAMPLE_FLOOR.boundary);
  assert.equal(restored.simulatedObjects.length, 1);
  assert.equal(restored.simulatedObjects[0].id, 'obj-rack-1');
});

test('simulation undo and redo stacks remain isolated per simulation ID', () => {
  const sim = createSimulationFromFloor({
    id: 'sim-hist',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'History Test',
    createdBy: 'Admin',
  });

  const snap0 = cloneSimulationSnapshot(sim);
  let histMap = pushSimulationHistory({}, sim.id, snap0);

  const editedSim = {
    ...sim,
    simulatedObjects: [{ ...sim.simulatedObjects[0], x: 30 }],
  };

  const undoRes = popSimulationUndo(histMap, sim.id, cloneSimulationSnapshot(editedSim));
  assert.ok(undoRes.restored);
  assert.equal(undoRes.restored.objects[0].x, 15);
  histMap = undoRes.nextMap;

  const redoRes = popSimulationRedo(histMap, sim.id, undoRes.restored);
  assert.ok(redoRes.restored);
  assert.equal(redoRes.restored.objects[0].x, 30);
});

test('preparePromotedFloorObjects stamps target floor hierarchy IDs cleanly', () => {
  const sim = createSimulationFromFloor({
    id: 'sim-promote',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Promote Test',
    createdBy: 'Admin',
  });
  const { simFloor, simObjects } = buildSimulatedFloorAndObjects(sim, SAMPLE_FLOOR);
  assert.equal(simFloor.id, SAMPLE_FLOOR.id);
  const promoted = preparePromotedFloorObjects(SAMPLE_FLOOR, simObjects);
  assert.equal(promoted.length, 1);
  assert.equal(promoted[0].floorId, SAMPLE_FLOOR.id);
  assert.equal(promoted[0].siteId, SAMPLE_FLOOR.siteId);
});

test('findBaseFloorForSimulation resolves both exact and legacy user-prefixed floor IDs', () => {
  const exact = findBaseFloorForSimulation({ floorId: 'flr-dlc-1' }, [SAMPLE_FLOOR]);
  assert.equal(exact?.id, 'flr-dlc-1');

  const legacy = findBaseFloorForSimulation({ floorId: 'u-abc12345-flr-dlc-1' }, [SAMPLE_FLOOR]);
  assert.equal(legacy?.id, 'flr-dlc-1');
});

test('sortLayoutSimulations orders consistently by updatedAt descending and payload falls back to >=3 boundary vertices', () => {
  const older = createSimulationFromFloor({
    id: 'sim-older',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Older',
    createdBy: 'Admin',
    nowIso: '2026-01-01T00:00:00.000Z',
  });
  const newer = createSimulationFromFloor({
    id: 'sim-newer',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Newer',
    createdBy: 'Admin',
    nowIso: '2026-02-01T00:00:00.000Z',
  });

  const sorted = sortLayoutSimulations([older, newer]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['sim-newer', 'sim-older']
  );

  const degenerate = { ...newer, simulatedBoundary: [] };
  const payload = buildLayoutSimulationFirestorePayload(degenerate);
  assert.ok(Array.isArray(payload.simulatedBoundary) && payload.simulatedBoundary.length >= 3);
});

test('compactSimulationObjectForPayload strips redundant defaults and preserves non-default fields', () => {
  const defaultObj: LayoutObject = {
    ...BASE_RACK,
    z: 0,
    rotation: 0,
    locked: false,
    visible: true,
    customerId: '',
    properties: {},
  };

  const compactDefault = compactSimulationObjectForPayload(defaultObj, {
    siteId: SAMPLE_FLOOR.siteId,
    warehouseId: SAMPLE_FLOOR.warehouseId,
    buildingId: SAMPLE_FLOOR.buildingId,
    floorId: SAMPLE_FLOOR.id,
  });

  assert.equal('siteId' in compactDefault, false);
  assert.equal('warehouseId' in compactDefault, false);
  assert.equal('buildingId' in compactDefault, false);
  assert.equal('floorId' in compactDefault, false);
  assert.equal('z' in compactDefault, false);
  assert.equal('rotation' in compactDefault, false);
  assert.equal('locked' in compactDefault, false);
  assert.equal('visible' in compactDefault, false);
  assert.equal('customerId' in compactDefault, false);
  assert.equal('properties' in compactDefault, false);

  const nonDefaultObj: LayoutObject = {
    ...BASE_RACK,
    z: 4.5,
    rotation: 90,
    locked: true,
    visible: false,
    customerId: 'cust-yupi',
    polygonPoints: [
      [0, 0],
      [5, 0],
      [5, 5],
    ],
  };

  const compactNonDefault = compactSimulationObjectForPayload(nonDefaultObj, {
    siteId: SAMPLE_FLOOR.siteId,
    warehouseId: SAMPLE_FLOOR.warehouseId,
    buildingId: SAMPLE_FLOOR.buildingId,
    floorId: SAMPLE_FLOOR.id,
  });

  assert.equal(compactNonDefault.z, 4.5);
  assert.equal(compactNonDefault.rotation, 90);
  assert.equal(compactNonDefault.locked, true);
  assert.equal(compactNonDefault.visible, false);
  assert.equal(compactNonDefault.customerId, 'cust-yupi');
  assert.ok(compactNonDefault.properties);
  assert.ok(Array.isArray(compactNonDefault.polygonPoints) && compactNonDefault.polygonPoints.length === 3);

  const restored = normalizeLayoutSimulationRecord(
    {
      id: 'sim-compact',
      siteId: SAMPLE_FLOOR.siteId,
      warehouseId: SAMPLE_FLOOR.warehouseId,
      buildingId: SAMPLE_FLOOR.buildingId,
      floorId: SAMPLE_FLOOR.id,
      name: 'Compact Roundtrip',
      status: 'draft',
      simulatedBoundary: SAMPLE_FLOOR.boundary.map(([x, y]) => ({ x, y })) as unknown as typeof SAMPLE_FLOOR.boundary,
      simulatedObjects: [compactDefault, compactNonDefault] as unknown as LayoutObject[],
    },
    (v) => String(v || '')
  );

  assert.equal(restored.simulatedObjects[0].siteId, SAMPLE_FLOOR.siteId);
  assert.equal(restored.simulatedObjects[0].floorId, SAMPLE_FLOOR.id);
  assert.equal(restored.simulatedObjects[0].z, 0);
  assert.equal(restored.simulatedObjects[0].rotation, 0);
  assert.equal(restored.simulatedObjects[0].locked, false);
  assert.equal(restored.simulatedObjects[0].visible, true);

  assert.equal(restored.simulatedObjects[1].z, 4.5);
  assert.equal(restored.simulatedObjects[1].rotation, 90);
  assert.equal(restored.simulatedObjects[1].locked, true);
  assert.equal(restored.simulatedObjects[1].visible, false);
  assert.equal(restored.simulatedObjects[1].customerId, 'cust-yupi');
  assert.equal(restored.simulatedObjects[1].polygonPoints?.length, 3);
});

test('computeSimulationPayloadSignature and assertSimulationWithinFirestoreLimits validate payload size and counts', () => {
  const sim = createSimulationFromFloor({
    id: 'sim-sig',
    floor: SAMPLE_FLOOR,
    liveObjects: [BASE_RACK],
    allocations: [],
    mhePresets: DEFAULT_MHE_PRESETS,
    name: 'Signature Check',
    createdBy: 'User',
    nowIso: '2026-12-10T00:00:00.000Z',
  });

  const payload = buildLayoutSimulationFirestorePayload(sim);
  assert.ok(estimateJsonPayloadBytes(payload) > 0);
  assertSimulationWithinFirestoreLimits(sim, payload);

  const sameContentLater = { ...sim, updatedAt: '2026-12-10T05:00:00.000Z' };
  assert.equal(computeSimulationPayloadSignature(sim), computeSimulationPayloadSignature(sameContentLater));

  const modifiedObjects = {
    ...sim,
    simulatedObjects: [{ ...sim.simulatedObjects[0], x: 99 }],
  };
  assert.notEqual(computeSimulationPayloadSignature(sim), computeSimulationPayloadSignature(modifiedObjects));

  const tooManyObjects = {
    ...sim,
    simulatedObjects: Array.from({ length: MAX_SIMULATION_OBJECTS + 1 }, (_, idx) => ({
      ...BASE_RACK,
      id: `obj-${idx}`,
    })),
  };
  assert.throws(() => assertSimulationWithinFirestoreLimits(tooManyObjects), /exceeding the 1000-object/);

  const hugeObject = {
    ...BASE_RACK,
    id: 'obj-huge',
    polygonPoints: Array.from({ length: 100 }, (_, i) => [i, i] as [number, number]),
    properties: {
      notes: 'x'.repeat(20_000),
    } as LayoutObject['properties'],
  };
  const oversizedDoc = {
    ...sim,
    simulatedObjects: Array.from({ length: 60 }, (_, idx) => ({
      ...hugeObject,
      id: `obj-huge-${idx}`,
    })),
  };
  assert.throws(() => assertSimulationWithinFirestoreLimits(oversizedDoc), /1 MB Cloud document limit/);
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFloorSnapshotToGlobalState,
  boundariesDiffer,
  clearFloorHistory,
  cloneFloorSnapshot,
  collectBuildingCascadeDeleteIds,
  collectFloorCascadeDeleteIds,
  collectWarehouseCascadeDeleteIds,
  FloorHistoryMap,
  hasFloorRedo,
  hasFloorUndo,
  popFloorRedo,
  popFloorUndo,
  pushFloorHistory,
  upsertById,
} from './floorHistory';
import { CustomerAllocation, CustomerPresentation, Floor, LayoutObject, LayoutVersion, Point2D } from '../types/warehouse';

const BLC_BOUNDARY: Point2D[] = [[0, 0], [70, 0], [70, 46], [0, 46]];
const SLC_BOUNDARY: Point2D[] = [[0, 0], [48, 0], [48, 34], [0, 34]];
const SLC_BOUNDARY_EDITED: Point2D[] = [[0, 0], [60, 0], [60, 40], [0, 40]];

const FLOORS: Floor[] = [
  {
    id: 'flr-blc-1a-gf',
    siteId: 'site-blc',
    warehouseId: 'wh-blc-01',
    buildingId: 'bld-blc-1a',
    name: 'BLC Ground',
    level: 0,
    elevation: 0,
    height: 12,
    floorType: 'ground',
    boundary: BLC_BOUNDARY,
  },
  {
    id: 'flr-slc-1a-gf',
    siteId: 'site-slc',
    warehouseId: 'wh-slc-01',
    buildingId: 'bld-slc-1a',
    name: 'SLC Ground',
    level: 0,
    elevation: 0,
    height: 9.5,
    floorType: 'ground',
    boundary: SLC_BOUNDARY,
  },
];

const BLC_OBJ: LayoutObject = {
  id: 'obj-blc-1',
  siteId: 'site-blc',
  warehouseId: 'wh-blc-01',
  buildingId: 'bld-blc-1a',
  floorId: 'flr-blc-1a-gf',
  objectType: 'spr_rack',
  name: 'BLC Rack A',
  x: 10,
  y: 10,
  z: 0,
  length: 12,
  width: 2.4,
  height: 8,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  properties: {},
};

const SLC_OBJ: LayoutObject = {
  id: 'obj-slc-1',
  siteId: 'site-slc',
  warehouseId: 'wh-slc-01',
  buildingId: 'bld-slc-1a',
  floorId: 'flr-slc-1a-gf',
  objectType: 'spr_rack',
  name: 'SLC Rack 1',
  x: 12,
  y: 12,
  z: 0,
  length: 10,
  width: 2.4,
  height: 7,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  properties: {},
};

test('boundariesDiffer detects vertex additions, removals, and coordinate changes', () => {
  assert.equal(boundariesDiffer(SLC_BOUNDARY, [[0, 0], [48, 0], [48, 34], [0, 34]]), false);
  assert.equal(boundariesDiffer(SLC_BOUNDARY, SLC_BOUNDARY_EDITED), true);
  assert.equal(boundariesDiffer(SLC_BOUNDARY, [[0, 0], [48, 0], [48, 34]]), true);
});

test('per-floor undo and redo revert both boundary and objects on SLC without ever mutating BLC', () => {
  let history: FloorHistoryMap = {};
  let floors = FLOORS;
  let objects: LayoutObject[] = [BLC_OBJ, SLC_OBJ];

  assert.equal(hasFloorUndo(history, 'flr-slc-1a-gf'), false);
  assert.equal(hasFloorRedo(history, 'flr-slc-1a-gf'), false);

  const slcBefore = cloneFloorSnapshot('flr-slc-1a-gf', SLC_BOUNDARY, objects);
  history = pushFloorHistory(history, slcBefore);

  const slcObjMoved: LayoutObject = { ...SLC_OBJ, x: 25, name: 'SLC Rack 1 Moved' };
  floors = floors.map((f) => (f.id === 'flr-slc-1a-gf' ? { ...f, boundary: SLC_BOUNDARY_EDITED } : f));
  objects = [BLC_OBJ, slcObjMoved];

  assert.equal(hasFloorUndo(history, 'flr-blc-1a-gf'), false);
  assert.equal(hasFloorUndo(history, 'flr-slc-1a-gf'), true);

  const currentSlc = cloneFloorSnapshot('flr-slc-1a-gf', SLC_BOUNDARY_EDITED, objects);
  const undoRes = popFloorUndo(history, 'flr-slc-1a-gf', currentSlc);
  assert.ok(undoRes.restored);
  history = undoRes.nextMap;
  assert.equal(hasFloorUndo(history, 'flr-slc-1a-gf'), false);
  assert.equal(hasFloorRedo(history, 'flr-slc-1a-gf'), true);

  const afterUndo = applyFloorSnapshotToGlobalState(floors, objects, undoRes.restored);
  assert.deepEqual(
    afterUndo.nextFloors.find((f) => f.id === 'flr-slc-1a-gf')?.boundary,
    SLC_BOUNDARY
  );
  assert.equal(afterUndo.nextLayoutObjects.find((o) => o.id === 'obj-slc-1')?.x, 12);
  assert.deepEqual(
    afterUndo.nextFloors.find((f) => f.id === 'flr-blc-1a-gf')?.boundary,
    BLC_BOUNDARY
  );
  assert.equal(afterUndo.nextLayoutObjects.find((o) => o.id === 'obj-blc-1')?.name, 'BLC Rack A');

  const currentAfterUndo = cloneFloorSnapshot(
    'flr-slc-1a-gf',
    afterUndo.nextFloors.find((f) => f.id === 'flr-slc-1a-gf')!.boundary,
    afterUndo.nextLayoutObjects
  );
  const redoRes = popFloorRedo(history, 'flr-slc-1a-gf', currentAfterUndo);
  assert.ok(redoRes.restored);
  const afterRedo = applyFloorSnapshotToGlobalState(
    afterUndo.nextFloors,
    afterUndo.nextLayoutObjects,
    redoRes.restored
  );
  assert.deepEqual(
    afterRedo.nextFloors.find((f) => f.id === 'flr-slc-1a-gf')?.boundary,
    SLC_BOUNDARY_EDITED
  );
  assert.equal(afterRedo.nextLayoutObjects.find((o) => o.id === 'obj-slc-1')?.x, 25);
  assert.equal(afterRedo.nextLayoutObjects.filter((o) => o.floorId === 'flr-blc-1a-gf').length, 1);
});

test('clearFloorHistory removes only the specified floor history', () => {
  let history: FloorHistoryMap = {};
  history = pushFloorHistory(history, cloneFloorSnapshot('flr-blc-1a-gf', BLC_BOUNDARY, [BLC_OBJ]));
  history = pushFloorHistory(history, cloneFloorSnapshot('flr-slc-1a-gf', SLC_BOUNDARY, [SLC_OBJ]));
  const next = clearFloorHistory(history, 'flr-blc-1a-gf');
  assert.equal(hasFloorUndo(next, 'flr-blc-1a-gf'), false);
  assert.equal(hasFloorUndo(next, 'flr-slc-1a-gf'), true);
});

test('collectFloorCascadeDeleteIds gathers only dependents of the deleted floor', () => {
  const mzObj: LayoutObject = { ...BLC_OBJ, id: 'obj-mz-1', floorId: 'flr-blc-mz' };
  const versions: LayoutVersion[] = [
    {
      id: 'ver-gf',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      floorId: 'flr-blc-1a-gf',
      versionNumber: 1,
      label: 'v1',
      status: 'published',
      remarks: '',
      createdBy: 'admin',
      createdAt: '2026-01-01T00:00:00Z',
      snapshotBoundary: BLC_BOUNDARY,
      snapshotObjects: [],
      grossArea: 100,
      netUsableArea: 90,
    },
    {
      id: 'ver-mz',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      floorId: 'flr-blc-mz',
      versionNumber: 1,
      label: 'v1',
      status: 'draft',
      remarks: '',
      createdBy: 'admin',
      createdAt: '2026-01-01T00:00:00Z',
      snapshotBoundary: BLC_BOUNDARY,
      snapshotObjects: [],
      grossArea: 280,
      netUsableArea: 280,
    },
  ];
  const allocations: CustomerAllocation[] = [
    {
      id: 'alloc-mz',
      customerId: 'cust-01',
      projectName: 'MZ',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      buildingId: 'bld-blc-1a',
      floorId: 'flr-blc-mz',
      zoneName: 'Mezz',
      storageType: 'Mezzanine',
      handlingMethod: 'Hand Trolley',
      billingMethod: 'm2',
      billingPeriod: 'monthly',
      contractRate: 100,
      contractedCapacity: 28,
      actualCapacity: 28,
      reservedCapacity: 0,
      effectiveHeight: 3,
      polygonPoints: [],
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      picName: 'PIC',
    },
  ];
  const presentations: CustomerPresentation[] = [
    {
      id: 'pres-mz',
      title: 'P',
      customerId: 'cust-01',
      viewerEmail: 'a@b.com',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      floorId: 'flr-blc-mz',
      proposedAllocationIds: ['alloc-mz'],
      show2D: true,
      show3D: true,
      approved: false,
      createdAt: '2026-01-01T00:00:00Z',
      notes: '',
    },
  ];

  const cascade = collectFloorCascadeDeleteIds('flr-blc-mz', {
    layoutObjects: [BLC_OBJ, SLC_OBJ, mzObj],
    layoutVersions: versions,
    layoutSimulations: [
      { id: 'sim-mz', floorId: 'flr-blc-mz' },
      { id: 'sim-gf', floorId: 'flr-blc-1a-gf' },
    ],
    allocations,
    presentations,
  });

  assert.deepEqual(cascade, {
    floorId: 'flr-blc-mz',
    layoutObjectIds: ['obj-mz-1'],
    layoutVersionIds: ['ver-mz'],
    layoutSimulationIds: ['sim-mz'],
    allocationIds: ['alloc-mz'],
    presentationIds: ['pres-mz'],
  });
});

test('upsertById prevents duplicate rows when realtime onSnapshot already inserted the same ID', () => {
  const initial = [{ id: 'bld-1', name: 'BLD A' }];
  // First insert appends cleanly
  const afterSnapshot = upsertById(initial, { id: 'bld-2', name: 'BLC-HO' });
  assert.equal(afterSnapshot.length, 2);
  // Second insert with same id (local state after persistDoc) updates in place — NEVER duplicates!
  const afterLocal = upsertById(afterSnapshot, { id: 'bld-2', name: 'BLC-HO' });
  assert.equal(afterLocal.length, 2);
  assert.deepEqual(afterLocal.map((x) => x.id), ['bld-1', 'bld-2']);

  // Prepend mode also deduplicates
  const logs1 = upsertById([{ id: 'log-1', v: 1 }], { id: 'log-2', v: 2 }, true);
  assert.deepEqual(logs1.map((x) => x.id), ['log-2', 'log-1']);
  const logs2 = upsertById(logs1, { id: 'log-2', v: 2 }, true);
  assert.deepEqual(logs2.map((x) => x.id), ['log-2', 'log-1']);
});

test('collectBuildingCascadeDeleteIds and collectWarehouseCascadeDeleteIds isolate strictly to target facility', () => {
  const bldCascade = collectBuildingCascadeDeleteIds('bld-slc-1a', {
    floors: FLOORS,
    layoutObjects: [BLC_OBJ, SLC_OBJ],
    layoutVersions: [],
    allocations: [],
    presentations: [],
  });
  assert.deepEqual(bldCascade.floorIds, ['flr-slc-1a-gf']);
  assert.deepEqual(bldCascade.layoutObjectIds, ['obj-slc-1']);

  const whCascade = collectWarehouseCascadeDeleteIds('wh-slc-01', {
    buildings: [
      { id: 'bld-blc-1a', warehouseId: 'wh-blc-01' },
      { id: 'bld-slc-1a', warehouseId: 'wh-slc-01' },
    ],
    floors: FLOORS,
    layoutObjects: [BLC_OBJ, SLC_OBJ],
    layoutVersions: [],
    allocations: [],
    presentations: [],
    salesOpportunities: [{ id: 'opp-1', warehouseId: 'wh-slc-01' }],
    kaizenProjects: [{ id: 'kz-1', warehouseId: 'wh-blc-01' }],
  });
  assert.deepEqual(whCascade.buildingIds, ['bld-slc-1a']);
  assert.deepEqual(whCascade.floorIds, ['flr-slc-1a-gf']);
  assert.deepEqual(whCascade.layoutObjectIds, ['obj-slc-1']);
  assert.deepEqual(whCascade.salesOpportunityIds, ['opp-1']);
  assert.deepEqual(whCascade.kaizenProjectIds, []);
});


import {
  CustomerAllocation,
  CustomerPresentation,
  Floor,
  LayoutObject,
  LayoutSimulation,
  LayoutVersion,
  Point2D,
} from '../types/warehouse';

export interface FloorHistorySnapshot {
  floorId: string;
  boundary: Point2D[];
  objects: LayoutObject[];
}

export interface FloorHistoryStack {
  past: FloorHistorySnapshot[];
  future: FloorHistorySnapshot[];
}

export type FloorHistoryMap = Record<string, FloorHistoryStack>;

export interface FloorCascadeDeleteIds {
  floorId: string;
  layoutObjectIds: string[];
  layoutVersionIds: string[];
  layoutSimulationIds: string[];
  allocationIds: string[];
  presentationIds: string[];
}

/**
 * Checks whether two floor boundaries have meaningfully different vertices.
 */
export function boundariesDiffer(a: Point2D[], b: Point2D[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs(a[i][0] - b[i][0]) > 1e-6 || Math.abs(a[i][1] - b[i][1]) > 1e-6) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if the given floor has at least one Undo snapshot available.
 */
export function hasFloorUndo(map: FloorHistoryMap, floorId: string): boolean {
  return Boolean(floorId && map[floorId] && map[floorId].past.length > 0);
}

/**
 * Returns true if the given floor has at least one Redo snapshot available.
 */
export function hasFloorRedo(map: FloorHistoryMap, floorId: string): boolean {
  return Boolean(floorId && map[floorId] && map[floorId].future.length > 0);
}

/**
 * Deep-clones a single floor's boundary and its objects (strictly filtered to floorId).
 */
export function cloneFloorSnapshot(
  floorId: string,
  boundary: Point2D[],
  objects: LayoutObject[]
): FloorHistorySnapshot {
  const scopedObjects = objects.filter((o) => o.floorId === floorId);
  return {
    floorId,
    boundary: boundary.map(([x, y]) => [x, y] as Point2D),
    objects: JSON.parse(JSON.stringify(scopedObjects)) as LayoutObject[],
  };
}

/**
 * Pushes a snapshot onto the floor's undo stack and clears that floor's redo stack,
 * leaving all other floors' histories untouched.
 */
export function pushFloorHistory(
  map: FloorHistoryMap,
  snapshot: FloorHistorySnapshot,
  maxDepth = 30
): FloorHistoryMap {
  const prev = map[snapshot.floorId] || { past: [], future: [] };
  const nextPast = [...prev.past.slice(-(maxDepth - 1)), snapshot];
  return {
    ...map,
    [snapshot.floorId]: {
      past: nextPast,
      future: [],
    },
  };
}

/**
 * Pops the latest snapshot from the floor's undo stack and pushes the current state to redo.
 */
export function popFloorUndo(
  map: FloorHistoryMap,
  floorId: string,
  currentSnapshot: FloorHistorySnapshot,
  maxDepth = 30
): { nextMap: FloorHistoryMap; restored: FloorHistorySnapshot | null } {
  const stack = map[floorId];
  if (!stack || stack.past.length === 0) {
    return { nextMap: map, restored: null };
  }
  const restored = stack.past[stack.past.length - 1];
  const nextPast = stack.past.slice(0, -1);
  const nextFuture = [...stack.future.slice(-(maxDepth - 1)), currentSnapshot];
  return {
    nextMap: {
      ...map,
      [floorId]: {
        past: nextPast,
        future: nextFuture,
      },
    },
    restored,
  };
}

/**
 * Pops the latest snapshot from the floor's redo stack and pushes the current state to undo.
 */
export function popFloorRedo(
  map: FloorHistoryMap,
  floorId: string,
  currentSnapshot: FloorHistorySnapshot,
  maxDepth = 30
): { nextMap: FloorHistoryMap; restored: FloorHistorySnapshot | null } {
  const stack = map[floorId];
  if (!stack || stack.future.length === 0) {
    return { nextMap: map, restored: null };
  }
  const restored = stack.future[stack.future.length - 1];
  const nextFuture = stack.future.slice(0, -1);
  const nextPast = [...stack.past.slice(-(maxDepth - 1)), currentSnapshot];
  return {
    nextMap: {
      ...map,
      [floorId]: {
        past: nextPast,
        future: nextFuture,
      },
    },
    restored,
  };
}

/**
 * Removes undo/redo history for a specific floor (e.g., after deleting that floor).
 */
export function clearFloorHistory(map: FloorHistoryMap, floorId: string): FloorHistoryMap {
  if (!(floorId in map)) return map;
  const next = { ...map };
  delete next[floorId];
  return next;
}

/**
 * Applies a restored floor snapshot ONLY to the target floorId in the global arrays,
 * guaranteeing that no other floor or site (e.g. BLC when undoing SLC) is ever modified.
 */
export function applyFloorSnapshotToGlobalState(
  floors: Floor[],
  layoutObjects: LayoutObject[],
  snapshot: FloorHistorySnapshot
): { nextFloors: Floor[]; nextLayoutObjects: LayoutObject[] } {
  const clonedBoundary = snapshot.boundary.map(([x, y]) => [x, y] as Point2D);
  const clonedObjects = JSON.parse(JSON.stringify(snapshot.objects)) as LayoutObject[];

  const nextFloors = floors.map((f) =>
    f.id === snapshot.floorId ? { ...f, boundary: clonedBoundary } : f
  );
  const nextLayoutObjects = [
    ...layoutObjects.filter((o) => o.floorId !== snapshot.floorId),
    ...clonedObjects,
  ];
  return { nextFloors, nextLayoutObjects };
}

/**
 * Collects all dependent document IDs belonging strictly to a single floor
 * for safe cascade deletion in both local state and Cloud Firestore.
 */
export function collectFloorCascadeDeleteIds(
  floorId: string,
  collections: {
    layoutObjects: LayoutObject[];
    layoutVersions: LayoutVersion[];
    layoutSimulations?: Array<{ id: string; floorId: string }>;
    allocations: CustomerAllocation[];
    presentations: CustomerPresentation[];
  }
): FloorCascadeDeleteIds {
  return {
    floorId,
    layoutObjectIds: collections.layoutObjects
      .filter((o) => o.floorId === floorId)
      .map((o) => o.id),
    layoutVersionIds: collections.layoutVersions
      .filter((v) => v.floorId === floorId)
      .map((v) => v.id),
    layoutSimulationIds: (collections.layoutSimulations || [])
      .filter((s) => s.floorId === floorId)
      .map((s) => s.id),
    allocationIds: collections.allocations
      .filter((a) => a.floorId === floorId)
      .map((a) => a.id),
    presentationIds: collections.presentations
      .filter((p) => p.floorId === floorId)
      .map((p) => p.id),
  };
}

export interface BuildingCascadeDeleteIds {
  buildingId: string;
  floorIds: string[];
  layoutObjectIds: string[];
  layoutVersionIds: string[];
  layoutSimulationIds: string[];
  allocationIds: string[];
  presentationIds: string[];
}

/**
 * Collects all dependent document IDs belonging strictly to a single building
 * (its floors plus all objects/versions/allocations/presentations on those floors).
 */
export function collectBuildingCascadeDeleteIds(
  buildingId: string,
  collections: {
    floors: Floor[];
    layoutObjects: LayoutObject[];
    layoutVersions: LayoutVersion[];
    layoutSimulations?: LayoutSimulation[];
    allocations: CustomerAllocation[];
    presentations: CustomerPresentation[];
  }
): BuildingCascadeDeleteIds {
  const floorIds = collections.floors
    .filter((f) => f.buildingId === buildingId)
    .map((f) => f.id);
  const floorSet = new Set(floorIds);
  return {
    buildingId,
    floorIds,
    layoutObjectIds: collections.layoutObjects
      .filter((o) => o.buildingId === buildingId || floorSet.has(o.floorId))
      .map((o) => o.id),
    layoutVersionIds: collections.layoutVersions
      .filter((v) => floorSet.has(v.floorId))
      .map((v) => v.id),
    layoutSimulationIds: (collections.layoutSimulations || [])
      .filter((s) => s.buildingId === buildingId || floorSet.has(s.floorId))
      .map((s) => s.id),
    allocationIds: collections.allocations
      .filter((a) => a.buildingId === buildingId || floorSet.has(a.floorId))
      .map((a) => a.id),
    presentationIds: collections.presentations
      .filter((p) => floorSet.has(p.floorId))
      .map((p) => p.id),
  };
}

export interface WarehouseCascadeDeleteIds {
  warehouseId: string;
  buildingIds: string[];
  floorIds: string[];
  layoutObjectIds: string[];
  layoutVersionIds: string[];
  layoutSimulationIds: string[];
  allocationIds: string[];
  presentationIds: string[];
  salesOpportunityIds: string[];
  kaizenProjectIds: string[];
}

/**
 * Collects all dependent document IDs belonging strictly to a single warehouse.
 */
export function collectWarehouseCascadeDeleteIds(
  warehouseId: string,
  collections: {
    buildings: { id: string; warehouseId: string }[];
    floors: Floor[];
    layoutObjects: LayoutObject[];
    layoutVersions: LayoutVersion[];
    layoutSimulations?: LayoutSimulation[];
    allocations: CustomerAllocation[];
    presentations: CustomerPresentation[];
    salesOpportunities: { id: string; warehouseId: string }[];
    kaizenProjects: { id: string; warehouseId: string }[];
  }
): WarehouseCascadeDeleteIds {
  const buildingIds = collections.buildings
    .filter((b) => b.warehouseId === warehouseId)
    .map((b) => b.id);
  const bldSet = new Set(buildingIds);
  const floorIds = collections.floors
    .filter((f) => f.warehouseId === warehouseId || bldSet.has(f.buildingId))
    .map((f) => f.id);
  const floorSet = new Set(floorIds);
  return {
    warehouseId,
    buildingIds,
    floorIds,
    layoutObjectIds: collections.layoutObjects
      .filter((o) => o.warehouseId === warehouseId || bldSet.has(o.buildingId) || floorSet.has(o.floorId))
      .map((o) => o.id),
    layoutVersionIds: collections.layoutVersions
      .filter((v) => v.warehouseId === warehouseId || floorSet.has(v.floorId))
      .map((v) => v.id),
    layoutSimulationIds: (collections.layoutSimulations || [])
      .filter((s) => s.warehouseId === warehouseId || bldSet.has(s.buildingId) || floorSet.has(s.floorId))
      .map((s) => s.id),
    allocationIds: collections.allocations
      .filter((a) => a.warehouseId === warehouseId || bldSet.has(a.buildingId) || floorSet.has(a.floorId))
      .map((a) => a.id),
    presentationIds: collections.presentations
      .filter((p) => p.warehouseId === warehouseId || floorSet.has(p.floorId))
      .map((p) => p.id),
    salesOpportunityIds: collections.salesOpportunities
      .filter((o) => o.warehouseId === warehouseId)
      .map((o) => o.id),
    kaizenProjectIds: collections.kaizenProjects
      .filter((k) => k.warehouseId === warehouseId)
      .map((k) => k.id),
  };
}

/**
 * Inserts or updates an entity by `id` without ever creating duplicate rows when
 * Firestore's latency-compensated `onSnapshot` fires before the local state update runs.
 */
export function upsertById<T extends { id: string }>(
  list: T[],
  item: T,
  prepend = false
): T[] {
  const exists = list.some((entry) => entry.id === item.id);
  if (exists) {
    return list.map((entry) => (entry.id === item.id ? item : entry));
  }
  return prepend ? [item, ...list] : [...list, item];
}


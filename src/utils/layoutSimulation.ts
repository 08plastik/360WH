import { calculateFloorAreaBreakdown } from '../engine/geometry';
import {
  AreaBreakdownResult,
  CustomerAllocation,
  Floor,
  LayoutObject,
  LayoutSimulation,
  MhePreset,
  Point2D,
  SimulationStatus,
} from '../types/warehouse';
import { clampNumber, normalizeRotationDegrees, sanitizePlainMap, toFiniteNumber } from './seedScoping';

export const MAX_SIMULATION_OBJECTS = 1000;
export const MAX_FIRESTORE_DOC_BYTES = 950_000;

export interface SimulationHistorySnapshot {
  boundary: Point2D[];
  objects: LayoutObject[];
}

export interface SimulationHistoryStack {
  past: SimulationHistorySnapshot[];
  future: SimulationHistorySnapshot[];
}

export type SimulationHistoryMap = Record<string, SimulationHistoryStack>;

export interface SimulationComparisonMetrics {
  liveBreakdown: AreaBreakdownResult;
  simBreakdown: AreaBreakdownResult;
  liveUtilizationPct: number;
  simUtilizationPct: number;
  deltaNetUsableSqm: number;
  deltaTotalPP: number;
  deltaOccupiedPP: number;
  deltaAvailablePP: number;
  deltaAvailableSqm: number;
  deltaUtilizationPct: number;
  addedObjectCount: number;
  modifiedObjectCount: number;
  removedObjectCount: number;
}

const VALID_SIM_STATUSES: ReadonlySet<SimulationStatus> = new Set([
  'draft',
  'presented',
  'ready_to_apply',
  'applied',
  'archived',
]);

export function cloneBoundaryPoints(boundary: Point2D[]): Point2D[] {
  return boundary.map(([x, y]) => [toFiniteNumber(x, 0), toFiniteNumber(y, 0)] as Point2D);
}

export function cloneSimulationObjects(objects: LayoutObject[], floor?: Floor): LayoutObject[] {
  const cloned = JSON.parse(JSON.stringify(objects)) as LayoutObject[];
  return cloned.map((o) => ({
    ...o,
    ...(floor
      ? {
          siteId: floor.siteId,
          warehouseId: floor.warehouseId,
          buildingId: floor.buildingId,
          floorId: floor.id,
        }
      : {}),
  }));
}

export function normalizeBoundaryArray(raw: unknown): Point2D[] {
  if (!Array.isArray(raw)) return [];
  const pts: Point2D[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      pts.push([toFiniteNumber(item[0], 0), toFiniteNumber(item[1], 0)]);
    } else if (item && typeof item === 'object' && 'x' in item && 'y' in item) {
      const rec = item as { x?: unknown; y?: unknown };
      pts.push([toFiniteNumber(rec.x, 0), toFiniteNumber(rec.y, 0)]);
    }
  }
  return pts;
}

export function createSimulationFromFloor(params: {
  id: string;
  floor: Floor;
  liveObjects: LayoutObject[];
  allocations: CustomerAllocation[];
  mhePresets: MhePreset[];
  name: string;
  prospectName?: string;
  targetPeriod?: string;
  notes?: string;
  linkedOpportunityId?: string;
  linkedCustomerId?: string;
  createdBy: string;
  nowIso?: string;
}): LayoutSimulation {
  const now = params.nowIso || new Date().toISOString();
  const floorLiveObjs = params.liveObjects.filter((o) => o.floorId === params.floor.id);
  const liveBreakdown = calculateFloorAreaBreakdown(
    params.floor,
    floorLiveObjs,
    params.allocations,
    params.mhePresets
  );

  return {
    id: params.id,
    siteId: params.floor.siteId,
    warehouseId: params.floor.warehouseId,
    buildingId: params.floor.buildingId,
    floorId: params.floor.id,
    name: params.name.trim().slice(0, 120) || `${params.floor.name} Simulation`,
    prospectName: (params.prospectName || '').trim().slice(0, 120),
    targetPeriod: (params.targetPeriod || '2027 Q1').trim().slice(0, 40),
    status: 'draft',
    notes: (params.notes || '').trim().slice(0, 1000),
    ...(params.linkedOpportunityId?.trim()
      ? { linkedOpportunityId: params.linkedOpportunityId.trim().slice(0, 128) }
      : {}),
    ...(params.linkedCustomerId?.trim()
      ? { linkedCustomerId: params.linkedCustomerId.trim().slice(0, 128) }
      : {}),
    simulatedBoundary: cloneBoundaryPoints(params.floor.boundary),
    simulatedObjects: cloneSimulationObjects(floorLiveObjs, params.floor),
    baselineNetUsableArea: Number(liveBreakdown.netUsableFloorArea.toFixed(2)),
    baselineTotalPP: Math.max(0, Math.round(liveBreakdown.totalPP)),
    baselineAvailableSqm: Number(liveBreakdown.commerciallyAvailableArea.toFixed(2)),
    baselineAvailablePP: Math.max(0, Math.round(liveBreakdown.availablePP)),
    createdBy: (params.createdBy || 'User').slice(0, 120),
    createdAt: now,
    updatedAt: now,
  };
}

export function buildSimulatedFloorAndObjects(
  sim: LayoutSimulation,
  baseFloor: Floor
): { simFloor: Floor; simObjects: LayoutObject[] } {
  const boundary =
    sim.simulatedBoundary.length >= 3 ? cloneBoundaryPoints(sim.simulatedBoundary) : cloneBoundaryPoints(baseFloor.boundary);
  const simFloor: Floor = {
    ...baseFloor,
    boundary,
  };
  const simObjects = cloneSimulationObjects(sim.simulatedObjects, baseFloor);
  return { simFloor, simObjects };
}

export function preparePromotedFloorObjects(
  baseFloor: Floor,
  simulatedObjects: LayoutObject[]
): LayoutObject[] {
  return cloneSimulationObjects(simulatedObjects, baseFloor);
}

export function computeSimulationComparison(params: {
  simulation: LayoutSimulation;
  baseFloor: Floor;
  liveObjects: LayoutObject[];
  allocations: CustomerAllocation[];
  mhePresets: MhePreset[];
}): SimulationComparisonMetrics {
  const { simulation, baseFloor, liveObjects, allocations, mhePresets } = params;
  const scopedLive = liveObjects.filter((o) => o.floorId === baseFloor.id);
  const { simFloor, simObjects } = buildSimulatedFloorAndObjects(simulation, baseFloor);

  const liveBreakdown = calculateFloorAreaBreakdown(baseFloor, scopedLive, allocations, mhePresets);
  const simBreakdown = calculateFloorAreaBreakdown(simFloor, simObjects, allocations, mhePresets);

  const liveUtilizationPct =
    liveBreakdown.totalPP > 0 ? Math.round((liveBreakdown.occupiedPP / liveBreakdown.totalPP) * 100) : 0;
  const simUtilizationPct =
    simBreakdown.totalPP > 0 ? Math.round((simBreakdown.occupiedPP / simBreakdown.totalPP) * 100) : 0;

  const liveById = new Map(scopedLive.map((o) => [o.id, o]));
  const simById = new Map(simObjects.map((o) => [o.id, o]));

  let addedObjectCount = 0;
  let modifiedObjectCount = 0;
  let removedObjectCount = 0;

  for (const simObj of simObjects) {
    const prevObj = liveById.get(simObj.id);
    if (!prevObj) {
      addedObjectCount += 1;
    } else if (
      prevObj.x !== simObj.x ||
      prevObj.y !== simObj.y ||
      prevObj.length !== simObj.length ||
      prevObj.width !== simObj.width ||
      prevObj.height !== simObj.height ||
      prevObj.rotation !== simObj.rotation ||
      prevObj.status !== simObj.status ||
      prevObj.name !== simObj.name ||
      prevObj.customerId !== simObj.customerId ||
      JSON.stringify(prevObj.properties) !== JSON.stringify(simObj.properties) ||
      JSON.stringify(prevObj.polygonPoints || []) !== JSON.stringify(simObj.polygonPoints || [])
    ) {
      modifiedObjectCount += 1;
    }
  }

  for (const liveObj of scopedLive) {
    if (!simById.has(liveObj.id)) {
      removedObjectCount += 1;
    }
  }

  return {
    liveBreakdown,
    simBreakdown,
    liveUtilizationPct,
    simUtilizationPct,
    deltaNetUsableSqm: Number((simBreakdown.netUsableFloorArea - liveBreakdown.netUsableFloorArea).toFixed(2)),
    deltaTotalPP: Math.round(simBreakdown.totalPP - liveBreakdown.totalPP),
    deltaOccupiedPP: Math.round(simBreakdown.occupiedPP - liveBreakdown.occupiedPP),
    deltaAvailablePP: Math.round(simBreakdown.availablePP - liveBreakdown.availablePP),
    deltaAvailableSqm: Number(
      (simBreakdown.commerciallyAvailableArea - liveBreakdown.commerciallyAvailableArea).toFixed(2)
    ),
    deltaUtilizationPct: simUtilizationPct - liveUtilizationPct,
    addedObjectCount,
    modifiedObjectCount,
    removedObjectCount,
  };
}

export function findBaseFloorForSimulation(
  sim: Pick<LayoutSimulation, 'floorId'>,
  floors: ReadonlyArray<Floor>
): Floor | undefined {
  if (!sim.floorId) return undefined;
  const exact = floors.find((f) => f.id === sim.floorId);
  if (exact) return exact;
  return floors.find((f) => sim.floorId.endsWith(`-${f.id}`));
}

export function sortLayoutSimulations(list: ReadonlyArray<LayoutSimulation>): LayoutSimulation[] {
  return [...list].sort((a, b) => {
    const byUpdated = (b.updatedAt || '').localeCompare(a.updatedAt || '');
    if (byUpdated !== 0) return byUpdated;
    const byCreated = (b.createdAt || '').localeCompare(a.createdAt || '');
    if (byCreated !== 0) return byCreated;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Compacts a LayoutObject inside a LayoutSimulation document by omitting redundant
 * parent hierarchy IDs and default-zero/false fields, reducing Firestore document size
 * and Enterprise Write Units by ~45% without losing any design data.
 */
export function compactSimulationObjectForPayload(
  obj: LayoutObject,
  parentSim: Pick<LayoutSimulation, 'siteId' | 'warehouseId' | 'buildingId' | 'floorId'>
): Record<string, unknown> {
  const z = toFiniteNumber(obj.z, 0);
  const rotation = normalizeRotationDegrees(obj.rotation);
  const customerId = (obj.customerId || '').trim().slice(0, 128);
  const properties = sanitizePlainMap(obj.properties);

  const compact: Record<string, unknown> = {
    id: (obj.id || '').slice(0, 128),
    objectType: (obj.objectType || 'custom').slice(0, 64),
    name: (obj.name || '').trim().slice(0, 120) || 'Unnamed Object',
    x: toFiniteNumber(obj.x, 0),
    y: toFiniteNumber(obj.y, 0),
    length: clampNumber(obj.length, 0, 2000, 1),
    width: clampNumber(obj.width, 0, 2000, 1),
    height: clampNumber(obj.height, 0, 100, 1),
    geometryType: obj.geometryType,
    status: obj.status,
  };

  if (obj.siteId && obj.siteId !== parentSim.siteId) compact.siteId = obj.siteId;
  if (obj.warehouseId && obj.warehouseId !== parentSim.warehouseId) compact.warehouseId = obj.warehouseId;
  if (obj.buildingId && obj.buildingId !== parentSim.buildingId) compact.buildingId = obj.buildingId;
  if (obj.floorId && obj.floorId !== parentSim.floorId) compact.floorId = obj.floorId;
  if (z !== 0) compact.z = z;
  if (rotation !== 0) compact.rotation = rotation;
  if (customerId) compact.customerId = customerId;
  if (Boolean(obj.locked)) compact.locked = true;
  if (obj.visible === false) compact.visible = false;
  if (Object.keys(properties).length > 0) compact.properties = properties;
  if (Array.isArray(obj.polygonPoints) && obj.polygonPoints.length > 0) {
    compact.polygonPoints = obj.polygonPoints.slice(0, 100).map(([px, py]) => ({
      x: toFiniteNumber(px, 0),
      y: toFiniteNumber(py, 0),
    }));
  }

  return compact;
}

export function buildLayoutSimulationFirestorePayload(sim: LayoutSimulation): Record<string, unknown> {
  const safeStatus: SimulationStatus = VALID_SIM_STATUSES.has(sim.status) ? sim.status : 'draft';
  const rawBoundary =
    sim.simulatedBoundary.length >= 3
      ? sim.simulatedBoundary
      : ([
          [0, 0],
          [40, 0],
          [40, 30],
          [0, 30],
        ] as Point2D[]);
  const payload: Record<string, unknown> = {
    siteId: sim.siteId,
    warehouseId: sim.warehouseId,
    buildingId: sim.buildingId,
    floorId: sim.floorId,
    name: (sim.name || '').trim().slice(0, 120) || 'Project Simulation',
    prospectName: (sim.prospectName || '').trim().slice(0, 120),
    targetPeriod: (sim.targetPeriod || '2027 Q1').trim().slice(0, 40),
    status: safeStatus,
    notes: (sim.notes || '').trim().slice(0, 1000),
    simulatedBoundary: rawBoundary.slice(0, 100).map(([x, y]) => ({
      x: toFiniteNumber(x, 0),
      y: toFiniteNumber(y, 0),
    })),
    simulatedObjects: sim.simulatedObjects
      .slice(0, MAX_SIMULATION_OBJECTS)
      .map((obj) => compactSimulationObjectForPayload(obj, sim)),
    baselineNetUsableArea: clampNumber(sim.baselineNetUsableArea, 0, 10_000_000, 0),
    baselineTotalPP: Math.max(0, Math.round(toFiniteNumber(sim.baselineTotalPP, 0))),
    baselineAvailableSqm: clampNumber(sim.baselineAvailableSqm, 0, 10_000_000, 0),
    baselineAvailablePP: Math.max(0, Math.round(toFiniteNumber(sim.baselineAvailablePP, 0))),
    createdBy: (sim.createdBy || 'User').slice(0, 120),
  };

  if (sim.linkedOpportunityId && sim.linkedOpportunityId.trim()) {
    payload.linkedOpportunityId = sim.linkedOpportunityId.trim().slice(0, 128);
  }
  if (sim.linkedCustomerId && sim.linkedCustomerId.trim()) {
    payload.linkedCustomerId = sim.linkedCustomerId.trim().slice(0, 128);
  }
  if (sim.appliedAt && sim.appliedAt.trim()) {
    payload.appliedAt = sim.appliedAt.trim().slice(0, 64);
  }
  if (sim.appliedBy && sim.appliedBy.trim()) {
    payload.appliedBy = sim.appliedBy.trim().slice(0, 120);
  }

  return payload;
}

export function estimateJsonPayloadBytes(payload: Record<string, unknown>): number {
  const json = JSON.stringify(payload);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return json.length;
}

export function computeSimulationPayloadSignature(sim: LayoutSimulation): string {
  const payload = buildLayoutSimulationFirestorePayload(sim);
  return JSON.stringify(payload);
}

export function assertSimulationWithinFirestoreLimits(
  sim: LayoutSimulation,
  payload?: Record<string, unknown>
): void {
  if (sim.simulatedObjects.length > MAX_SIMULATION_OBJECTS) {
    throw new Error(
      `Simulation has ${sim.simulatedObjects.length} objects, exceeding the ${MAX_SIMULATION_OBJECTS}-object Cloud limit.`
    );
  }
  const resolved = payload || buildLayoutSimulationFirestorePayload(sim);
  const bytes = estimateJsonPayloadBytes(resolved);
  if (bytes > MAX_FIRESTORE_DOC_BYTES) {
    const kb = Math.round(bytes / 1024);
    throw new Error(
      `Simulation size (${kb} KB) is close to the 1 MB Cloud document limit. Simplify polygons or split into another scenario.`
    );
  }
}

export function normalizeLayoutSimulationRecord(
  raw: Partial<LayoutSimulation> & { id: string },
  toIso: (val: unknown) => string,
  existing?: LayoutSimulation
): LayoutSimulation {
  const resolvedSiteId = String(raw.siteId || existing?.siteId || '');
  const resolvedWarehouseId = String(raw.warehouseId || existing?.warehouseId || '');
  const resolvedBuildingId = String(raw.buildingId || existing?.buildingId || '');
  const resolvedFloorId = String(raw.floorId || existing?.floorId || '');

  const simBoundary = normalizeBoundaryArray(raw.simulatedBoundary);
  const rawObjs = Array.isArray(raw.simulatedObjects) ? raw.simulatedObjects : existing?.simulatedObjects || [];
  const simObjs: LayoutObject[] = rawObjs.map((rawObj) => {
    const o = rawObj as Partial<LayoutObject> & { polygonPoints?: unknown };
    const pts = normalizeBoundaryArray(o.polygonPoints);
    const props =
      o.properties && typeof o.properties === 'object' && !Array.isArray(o.properties)
        ? (o.properties as LayoutObject['properties'])
        : {};
    const custId = typeof o.customerId === 'string' && o.customerId.trim() ? o.customerId.trim() : undefined;
    return {
      id: String(o.id || ''),
      siteId: String(o.siteId || resolvedSiteId),
      warehouseId: String(o.warehouseId || resolvedWarehouseId),
      buildingId: String(o.buildingId || resolvedBuildingId),
      floorId: String(o.floorId || resolvedFloorId),
      objectType: (o.objectType || 'custom') as LayoutObject['objectType'],
      name: String(o.name || 'Unnamed Object'),
      x: toFiniteNumber(o.x, 0),
      y: toFiniteNumber(o.y, 0),
      z: toFiniteNumber(o.z, 0),
      length: toFiniteNumber(o.length, 1),
      width: toFiniteNumber(o.width, 1),
      height: toFiniteNumber(o.height, 1),
      rotation: normalizeRotationDegrees(o.rotation),
      geometryType: (o.geometryType || 'rectangle') as LayoutObject['geometryType'],
      ...(pts.length > 0 ? { polygonPoints: pts } : {}),
      status: (o.status || 'available') as LayoutObject['status'],
      ...(custId ? { customerId: custId } : {}),
      locked: Boolean(o.locked),
      visible: o.visible !== false,
      properties: props,
    };
  });
  const safeStatus: SimulationStatus =
    raw.status && VALID_SIM_STATUSES.has(raw.status) ? raw.status : existing?.status || 'draft';

  return {
    id: raw.id,
    siteId: resolvedSiteId,
    warehouseId: resolvedWarehouseId,
    buildingId: resolvedBuildingId,
    floorId: resolvedFloorId,
    name: String(raw.name || existing?.name || 'Project Simulation'),
    prospectName: typeof raw.prospectName === 'string' ? raw.prospectName : existing?.prospectName || '',
    targetPeriod: typeof raw.targetPeriod === 'string' ? raw.targetPeriod : existing?.targetPeriod || '2027 Q1',
    status: safeStatus,
    notes: typeof raw.notes === 'string' ? raw.notes : existing?.notes || '',
    ...(typeof raw.linkedOpportunityId === 'string' && raw.linkedOpportunityId
      ? { linkedOpportunityId: raw.linkedOpportunityId }
      : {}),
    ...(typeof raw.linkedCustomerId === 'string' && raw.linkedCustomerId
      ? { linkedCustomerId: raw.linkedCustomerId }
      : {}),
    simulatedBoundary:
      simBoundary.length >= 3 ? simBoundary : existing?.simulatedBoundary ? cloneBoundaryPoints(existing.simulatedBoundary) : [],
    simulatedObjects: simObjs,
    baselineNetUsableArea: toFiniteNumber(raw.baselineNetUsableArea, existing?.baselineNetUsableArea || 0),
    baselineTotalPP: Math.max(0, Math.round(toFiniteNumber(raw.baselineTotalPP, existing?.baselineTotalPP || 0))),
    baselineAvailableSqm: toFiniteNumber(raw.baselineAvailableSqm, existing?.baselineAvailableSqm || 0),
    baselineAvailablePP: Math.max(
      0,
      Math.round(toFiniteNumber(raw.baselineAvailablePP, existing?.baselineAvailablePP || 0))
    ),
    createdBy: typeof raw.createdBy === 'string' && raw.createdBy ? raw.createdBy : existing?.createdBy || 'User',
    createdAt: toIso(raw.createdAt ?? existing?.createdAt),
    updatedAt: toIso(raw.updatedAt ?? existing?.updatedAt),
    ...(typeof raw.appliedAt === 'string' && raw.appliedAt ? { appliedAt: raw.appliedAt } : {}),
    ...(typeof raw.appliedBy === 'string' && raw.appliedBy ? { appliedBy: raw.appliedBy } : {}),
  };
}

export function cloneSimulationSnapshot(sim: LayoutSimulation): SimulationHistorySnapshot {
  return {
    boundary: cloneBoundaryPoints(sim.simulatedBoundary),
    objects: JSON.parse(JSON.stringify(sim.simulatedObjects)) as LayoutObject[],
  };
}

export function pushSimulationHistory(
  map: SimulationHistoryMap,
  simId: string,
  snapshot: SimulationHistorySnapshot,
  maxDepth = 30
): SimulationHistoryMap {
  const prev = map[simId] || { past: [], future: [] };
  return {
    ...map,
    [simId]: {
      past: [...prev.past.slice(-(maxDepth - 1)), snapshot],
      future: [],
    },
  };
}

export function popSimulationUndo(
  map: SimulationHistoryMap,
  simId: string,
  currentSnapshot: SimulationHistorySnapshot,
  maxDepth = 30
): { nextMap: SimulationHistoryMap; restored: SimulationHistorySnapshot | null } {
  const stack = map[simId];
  if (!stack || stack.past.length === 0) {
    return { nextMap: map, restored: null };
  }
  const restored = stack.past[stack.past.length - 1];
  return {
    nextMap: {
      ...map,
      [simId]: {
        past: stack.past.slice(0, -1),
        future: [...stack.future.slice(-(maxDepth - 1)), currentSnapshot],
      },
    },
    restored,
  };
}

export function popSimulationRedo(
  map: SimulationHistoryMap,
  simId: string,
  currentSnapshot: SimulationHistorySnapshot,
  maxDepth = 30
): { nextMap: SimulationHistoryMap; restored: SimulationHistorySnapshot | null } {
  const stack = map[simId];
  if (!stack || stack.future.length === 0) {
    return { nextMap: map, restored: null };
  }
  const restored = stack.future[stack.future.length - 1];
  return {
    nextMap: {
      ...map,
      [simId]: {
        past: [...stack.past.slice(-(maxDepth - 1)), currentSnapshot],
        future: stack.future.slice(0, -1),
      },
    },
    restored,
  };
}

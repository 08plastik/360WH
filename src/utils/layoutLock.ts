import { LayoutObject, LayoutObjectType } from '../types/warehouse';

export const STRUCTURE_OBJECT_TYPES: ReadonlySet<LayoutObjectType> = new Set<LayoutObjectType>([
  'column_square',
  'column_rect',
  'column_circle',
  'column_polygon',
  'building_wall',
  'door',
  'loading_door',
  'void_exclusion',
]);

export function isStructureObjectType(type: LayoutObjectType): boolean {
  return STRUCTURE_OBJECT_TYPES.has(type);
}

export interface FloorLockSummary {
  totalObjects: number;
  lockedObjects: number;
  allObjectsLocked: boolean;
  structureTotal: number;
  structureLocked: number;
  allStructureLocked: boolean;
  boundaryLocked: boolean;
}

export function getFloorLockSummary(
  floorObjects: LayoutObject[],
  boundaryLocked = false
): FloorLockSummary {
  let lockedObjects = 0;
  let structureTotal = 0;
  let structureLocked = 0;

  for (const obj of floorObjects) {
    const isLocked = Boolean(obj.locked);
    if (isLocked) lockedObjects += 1;
    if (isStructureObjectType(obj.objectType)) {
      structureTotal += 1;
      if (isLocked) structureLocked += 1;
    }
  }

  return {
    totalObjects: floorObjects.length,
    lockedObjects,
    allObjectsLocked: floorObjects.length > 0 && lockedObjects === floorObjects.length,
    structureTotal,
    structureLocked,
    allStructureLocked:
      Boolean(boundaryLocked) && (structureTotal === 0 || structureLocked === structureTotal),
    boundaryLocked: Boolean(boundaryLocked),
  };
}

export function computeBulkLockUpdates(
  floorObjects: LayoutObject[],
  targetIds: ReadonlySet<string>,
  locked: boolean
): LayoutObject[] {
  const changed: LayoutObject[] = [];
  for (const obj of floorObjects) {
    if (!targetIds.has(obj.id)) continue;
    if (Boolean(obj.locked) === locked) continue;
    changed.push({ ...obj, locked });
  }
  return changed;
}

export function hasLockedInSelection(
  floorObjects: LayoutObject[],
  selectedIds: string[]
): boolean {
  if (selectedIds.length === 0) return false;
  const idSet = new Set(selectedIds);
  return floorObjects.some((o) => idSet.has(o.id) && Boolean(o.locked));
}

export function areAllSelectedLocked(
  floorObjects: LayoutObject[],
  selectedIds: string[]
): boolean {
  if (selectedIds.length === 0) return false;
  const idSet = new Set(selectedIds);
  let matched = 0;
  for (const o of floorObjects) {
    if (!idSet.has(o.id)) continue;
    matched += 1;
    if (!o.locked) return false;
  }
  return matched > 0;
}

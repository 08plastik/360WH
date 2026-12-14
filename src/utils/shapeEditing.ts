import { computeBBox, objectToPolygon } from '../engine/geometry';
import { LayoutObject, Point2D } from '../types/warehouse';
import { OBJECT_LIBRARY_BY_TYPE } from '../components/editor/editorLibrary';

export type ResizeHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface HandlePoint {
  id: ResizeHandleId;
  x: number;
  y: number;
  cursor: string;
}

export const SHAPE_EDITABLE_CATEGORIES: ReadonlySet<string> = new Set([
  'Storage',
  'Mezzanine & Rooms',
  'Aisles & MHE',
  'Operations & Zones',
]);

export function isShapeEditableObject(obj: LayoutObject | null | undefined): boolean {
  if (!obj) return false;
  const tpl = OBJECT_LIBRARY_BY_TYPE.get(obj.objectType);
  if (!tpl) return true;
  return SHAPE_EDITABLE_CATEGORIES.has(tpl.category);
}

function round2(n: number): number {
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function rotate2D(dx: number, dy: number, deg: number): [number, number] {
  if (!deg) return [dx, dy];
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [dx * c - dy * s, dx * s + dy * c];
}

function getCursorForAngle(baseDeg: number, rotationDeg: number): string {
  const norm = (((baseDeg + rotationDeg) % 180) + 180) % 180;
  if (norm < 22.5 || norm >= 157.5) return 'ew-resize';
  if (norm < 67.5) return 'nwse-resize';
  if (norm < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/**
 * Compute world-space coordinates for the 8 interactive resize handles
 * (4 corners + 4 edge midpoints) around a rectangular object, accounting for rotation.
 */
export function getRectResizeHandles(obj: LayoutObject): HandlePoint[] {
  const hl = obj.length / 2;
  const hw = obj.width / 2;
  const rot = obj.rotation || 0;

  const specs: Array<{ id: ResizeHandleId; lx: number; ly: number; baseAngle: number }> = [
    { id: 'nw', lx: -hl, ly: -hw, baseAngle: 45 },
    { id: 'n', lx: 0, ly: -hw, baseAngle: 90 },
    { id: 'ne', lx: hl, ly: -hw, baseAngle: 135 },
    { id: 'e', lx: hl, ly: 0, baseAngle: 0 },
    { id: 'se', lx: hl, ly: hw, baseAngle: 45 },
    { id: 's', lx: 0, ly: hw, baseAngle: 90 },
    { id: 'sw', lx: -hl, ly: hw, baseAngle: 135 },
    { id: 'w', lx: -hl, ly: 0, baseAngle: 0 },
  ];

  return specs.map((s) => {
    const [wx, wy] = rotate2D(s.lx, s.ly, rot);
    return {
      id: s.id,
      x: round2(obj.x + wx),
      y: round2(obj.y + wy),
      cursor: getCursorForAngle(s.baseAngle, rot),
    };
  });
}

/**
 * Determine the effective per-bay length (pitch) of an SPR rack.
 * If the rack was previously stretched/resized to a custom length (e.g., fitting between columns),
 * preserve its actual current pitch (length / bays) so changing bays from 17 -> 16 keeps every
 * upright frame aligned with sibling racks of the same pitch.
 */
export function getEffectiveSprBayWidth(obj: LayoutObject): number {
  const spr = obj.properties.spr;
  if (!spr) return 2.7;
  const declared = spr.bayWidth > 0.2 ? spr.bayWidth : 2.7;
  const bays = Math.max(1, Math.round(spr.bays || 1));
  if (obj.length > 0.2 && Math.abs(obj.length - bays * declared) > 0.08) {
    return Number((obj.length / bays).toFixed(4));
  }
  return declared;
}

/**
 * Update an SPR rack's bay count while keeping one end anchored (default 'start', i.e. left edge at 0°
 * or top edge at 90°) and preserving its exact bay pitch so upright frames 0..min(bays) remain 0.00m
 * collinear with adjacent racks. Also clamps occupiedPP <= new totalPP.
 */
export function updateSprRackBayCount(
  obj: LayoutObject,
  nextBaysRaw: number,
  anchor: 'start' | 'end' = 'start'
): LayoutObject {
  const spr = obj.properties.spr;
  if (!spr) return obj;

  const safeBays = Math.max(1, Math.min(200, Math.round(nextBaysRaw)));
  const pitch = getEffectiveSprBayWidth(obj);
  const newLength = round2(Math.min(2000, Math.max(0.5, safeBays * pitch)));
  const deltaLen = newLength - obj.length;
  const localShiftX = (anchor === 'start' ? 1 : -1) * (deltaLen / 2);
  const [worldShiftX, worldShiftY] = rotate2D(localShiftX, 0, obj.rotation || 0);

  const depthMult = spr.rackType === 'double' || spr.rackType === 'back_to_back' ? 2 : 1;
  const nextTotalPP = safeBays * Math.max(1, spr.levels) * Math.max(1, spr.ppPerBayLevel) * depthMult;

  return {
    ...obj,
    x: round2(obj.x + worldShiftX),
    y: round2(obj.y + worldShiftY),
    length: newLength,
    properties: {
      ...obj.properties,
      spr: {
        ...spr,
        bays: safeBays,
        bayWidth: pitch,
        occupiedPP: Math.min(nextTotalPP, Math.max(0, spr.occupiedPP || 0)),
      },
    },
  };
}

/**
 * Compute world-space axis-aligned bounding box half-extents for a rectangle, circle, or polygon object.
 */
export function getObjectWorldHalfExtents(obj: LayoutObject): { halfX: number; halfY: number } {
  if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
    const bb = computeBBox(obj.polygonPoints);
    return {
      halfX: (bb.maxX - bb.minX) / 2,
      halfY: (bb.maxY - bb.minY) / 2,
    };
  }
  const rad = ((obj.rotation || 0) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  return {
    halfX: (obj.length * absCos + obj.width * absSin) / 2,
    halfY: (obj.length * absSin + obj.width * absCos) / 2,
  };
}

/**
 * Compute snapped world center (x, y) while dragging an object.
 * Supports edge-to-edge (min-min, max-max, min-max, max-min) and center-to-center magnetic snapping
 * against sibling objects so racks of different bay counts (e.g. 16 vs 17 bays) snap flush at their
 * top/bottom/left/right ends without needing resize handles or grid-rounding drift.
 */
export function computeObjectSnapPosition(
  dragObj: LayoutObject,
  rawX: number,
  rawY: number,
  otherObjects: readonly LayoutObject[],
  snapToGrid: boolean,
  snapToObjects: boolean,
  threshold = 0.45
): { x: number; y: number } {
  let bestX = rawX;
  let bestY = rawY;
  let snappedX = false;
  let snappedY = false;

  if (snapToObjects && otherObjects.length > 0) {
    const dragExt = getObjectWorldHalfExtents(dragObj);
    let minDx = threshold;
    let minDy = threshold;

    for (const other of otherObjects) {
      if (other.id === dragObj.id) continue;
      const otherExt = getObjectWorldHalfExtents(other);

      // X-axis alignment candidates: center, min-min (left), max-max (right), min-max, max-min
      const xCandidates = [
        other.x,
        other.x - otherExt.halfX + dragExt.halfX,
        other.x + otherExt.halfX - dragExt.halfX,
        other.x + otherExt.halfX + dragExt.halfX,
        other.x - otherExt.halfX - dragExt.halfX,
      ];
      for (const cx of xCandidates) {
        const d = Math.abs(rawX - cx);
        if (d < minDx) {
          minDx = d;
          bestX = cx;
          snappedX = true;
        }
      }

      // Y-axis alignment candidates: center, min-min (top), max-max (bottom), min-max, max-min
      const yCandidates = [
        other.y,
        other.y - otherExt.halfY + dragExt.halfY,
        other.y + otherExt.halfY - dragExt.halfY,
        other.y + otherExt.halfY + dragExt.halfY,
        other.y - otherExt.halfY - dragExt.halfY,
      ];
      for (const cy of yCandidates) {
        const d = Math.abs(rawY - cy);
        if (d < minDy) {
          minDy = d;
          bestY = cy;
          snappedY = true;
        }
      }
    }
  }

  if (snapToGrid) {
    if (!snappedX) bestX = Math.round(bestX * 2) / 2;
    if (!snappedY) bestY = Math.round(bestY * 2) / 2;
  }

  return { x: round2(bestX), y: round2(bestY) };
}

export type AlignEdge = 'top' | 'bottom' | 'left' | 'right';

/**
 * Align all unlocked selected objects along a shared bounding-box edge (top/bottom/left/right)
 * by translating (x, y) only — never altering object length, width, or SPR bay count.
 */
export function alignObjectsByEdge(
  allObjects: readonly LayoutObject[],
  selectedIds: readonly string[],
  edge: AlignEdge
): LayoutObject[] {
  const selSet = new Set(selectedIds);
  const selected = allObjects.filter((o) => selSet.has(o.id));
  if (selected.length < 2) return [...allObjects];

  const bounds = new Map<string, { minX: number; maxX: number; minY: number; maxY: number }>();
  for (const obj of selected) {
    if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
      bounds.set(obj.id, computeBBox(obj.polygonPoints));
    } else {
      const ext = getObjectWorldHalfExtents(obj);
      bounds.set(obj.id, {
        minX: obj.x - ext.halfX,
        maxX: obj.x + ext.halfX,
        minY: obj.y - ext.halfY,
        maxY: obj.y + ext.halfY,
      });
    }
  }

  const allB = Array.from(bounds.values());
  const targetVal =
    edge === 'top'
      ? Math.min(...allB.map((b) => b.minY))
      : edge === 'bottom'
        ? Math.max(...allB.map((b) => b.maxY))
        : edge === 'left'
          ? Math.min(...allB.map((b) => b.minX))
          : Math.max(...allB.map((b) => b.maxX));

  return allObjects.map((obj) => {
    if (!selSet.has(obj.id) || obj.locked) return obj;
    const b = bounds.get(obj.id);
    if (!b) return obj;

    let dx = 0;
    let dy = 0;
    if (edge === 'top') dy = targetVal - b.minY;
    else if (edge === 'bottom') dy = targetVal - b.maxY;
    else if (edge === 'left') dx = targetVal - b.minX;
    else dx = targetVal - b.maxX;

    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return obj;

    const next: LayoutObject = {
      ...obj,
      x: round2(obj.x + dx),
      y: round2(obj.y + dy),
    };
    if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
      next.polygonPoints = obj.polygonPoints.map(
        ([px, py]) => [round2(px + dx), round2(py + dy)] as Point2D
      );
    }
    return next;
  });
}

/**
 * Compute updated rectangle position & dimensions when dragging one of the 8 resize handles.
 * Keeps the opposite edge/corner anchored, respects rotation, clamps min/max size,
 * and snaps SPR rack length to exact bay-pitch multiples when Snap is enabled so bay counts
 * never drift downward due to 0.5m grid rounding.
 */
export function computeResizedRectObject(
  origObj: LayoutObject,
  handle: ResizeHandleId,
  pointerWorld: Point2D,
  snapToGrid: boolean,
  minSize = 0.5,
  maxSize = 2000
): LayoutObject {
  const rot = origObj.rotation || 0;
  // Convert pointer delta from original center into local unrotated coordinates
  const [localPx, localPy] = rotate2D(pointerWorld[0] - origObj.x, pointerWorld[1] - origObj.y, -rot);

  let minX = -origObj.length / 2;
  let maxX = origObj.length / 2;
  let minY = -origObj.width / 2;
  let maxY = origObj.width / 2;

  const isSpr = Boolean(origObj.properties.spr);
  const sprPitch = isSpr ? getEffectiveSprBayWidth(origObj) : 0;
  const resizingLength = handle.includes('e') || handle.includes('w');

  const snapLocal = (v: number, anchor: number, stepOverride?: number): number => {
    if (!snapToGrid) return v;
    const rawSize = Math.abs(v - anchor);
    let snappedSize: number;
    if (stepOverride && stepOverride > 0.2) {
      const bayCount = Math.max(1, Math.round(rawSize / stepOverride));
      snappedSize = Math.max(minSize, bayCount * stepOverride);
    } else {
      snappedSize = Math.max(minSize, Math.round(rawSize * 2) / 2);
    }
    return v >= anchor ? anchor + snappedSize : anchor - snappedSize;
  };

  if (handle.includes('e')) {
    const candidate = snapLocal(localPx, minX, isSpr ? sprPitch : undefined);
    maxX = Math.min(minX + maxSize, Math.max(minX + minSize, candidate));
  }
  if (handle.includes('w')) {
    const candidate = snapLocal(localPx, maxX, isSpr ? sprPitch : undefined);
    minX = Math.max(maxX - maxSize, Math.min(maxX - minSize, candidate));
  }
  if (handle.includes('s')) {
    const candidate = snapLocal(localPy, minY);
    maxY = Math.min(minY + maxSize, Math.max(minY + minSize, candidate));
  }
  if (handle.includes('n')) {
    const candidate = snapLocal(localPy, maxY);
    minY = Math.max(maxY - maxSize, Math.min(maxY - minSize, candidate));
  }

  const newLength = round2(Math.min(maxSize, Math.max(minSize, maxX - minX)));
  const newWidth = round2(Math.min(maxSize, Math.max(minSize, maxY - minY)));
  const localCenterShiftX = (minX + maxX) / 2;
  const localCenterShiftY = (minY + maxY) / 2;
  const [worldShiftX, worldShiftY] = rotate2D(localCenterShiftX, localCenterShiftY, rot);

  const nextObj: LayoutObject = {
    ...origObj,
    x: round2(origObj.x + worldShiftX),
    y: round2(origObj.y + worldShiftY),
    length: newLength,
    width: newWidth,
  };

  // Only update SPR bay count when resizing along the length axis (e/w); width-only (n/s) never alters bays
  if (origObj.properties.spr && resizingLength) {
    const spr = origObj.properties.spr;
    const pitch = sprPitch > 0.2 ? sprPitch : 2.7;
    const nextBays = Math.max(1, Math.min(200, Math.round(newLength / pitch)));
    const depthMult = spr.rackType === 'double' || spr.rackType === 'back_to_back' ? 2 : 1;
    const nextTotalPP = nextBays * Math.max(1, spr.levels) * Math.max(1, spr.ppPerBayLevel) * depthMult;
    nextObj.properties = {
      ...origObj.properties,
      spr: {
        ...spr,
        bays: nextBays,
        bayWidth: pitch,
        occupiedPP: Math.min(nextTotalPP, Math.max(0, spr.occupiedPP || 0)),
      },
    };
  }

  return nextObj;
}

/**
 * Recompute bounding box center (x, y) and overall (length, width) for a polygon object
 * from its vertices so Properties, 2D/3D viewers, and geometry checks stay synchronized.
 */
export function applyPolygonPointsToObject(obj: LayoutObject, pts: Point2D[]): LayoutObject {
  const cleanPts: Point2D[] = pts.slice(0, 100).map(([px, py]) => [round2(px), round2(py)]);
  if (cleanPts.length < 3) return obj;
  const bb = computeBBox(cleanPts);
  const length = round2(Math.min(2000, Math.max(0.1, bb.maxX - bb.minX)));
  const width = round2(Math.min(2000, Math.max(0.1, bb.maxY - bb.minY)));
  const cx = round2((bb.minX + bb.maxX) / 2);
  const cy = round2((bb.minY + bb.maxY) / 2);

  return {
    ...obj,
    geometryType: 'polygon',
    polygonPoints: cleanPts,
    x: cx,
    y: cy,
    length,
    width,
    rotation: 0,
  };
}

/**
 * Convert a rectangular (or circular) object into a freely editable polygon
 * initialized from its exact current footprint corners.
 */
export function convertObjectToPolygon(obj: LayoutObject): LayoutObject {
  if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
    return obj;
  }
  const corners = objectToPolygon(obj, 0).map(([px, py]) => [round2(px), round2(py)] as Point2D);
  return applyPolygonPointsToObject(obj, corners);
}

/**
 * Convert a rectangle or polygon object into an L-shaped 6-vertex polygon
 * fitting inside its current bounding box.
 */
export function convertObjectToLShapePolygon(obj: LayoutObject): LayoutObject {
  const minX = obj.x - obj.length / 2;
  const maxX = obj.x + obj.length / 2;
  const minY = obj.y - obj.width / 2;
  const maxY = obj.y + obj.width / 2;
  const midX = minX + obj.length * 0.55;
  const midY = minY + obj.width * 0.5;

  const lPts: Point2D[] = [
    [minX, minY],
    [maxX, minY],
    [maxX, midY],
    [midX, midY],
    [midX, maxY],
    [minX, maxY],
  ];
  return applyPolygonPointsToObject(obj, lPts);
}

/**
 * Convert a polygon object back into a clean axis-aligned rectangle matching its bounding box.
 */
export function convertObjectToRectangle(obj: LayoutObject): LayoutObject {
  if (obj.geometryType === 'rectangle' && !obj.polygonPoints) return obj;
  let x = obj.x;
  let y = obj.y;
  let length = obj.length;
  let width = obj.width;

  if (obj.polygonPoints && obj.polygonPoints.length >= 3) {
    const bb = computeBBox(obj.polygonPoints);
    x = round2((bb.minX + bb.maxX) / 2);
    y = round2((bb.minY + bb.maxY) / 2);
    length = round2(Math.min(2000, Math.max(0.5, bb.maxX - bb.minX)));
    width = round2(Math.min(2000, Math.max(0.5, bb.maxY - bb.minY)));
  }

  const next: LayoutObject = {
    ...obj,
    geometryType: 'rectangle',
    x,
    y,
    length,
    width,
    rotation: 0,
  };
  delete next.polygonPoints;
  return next;
}

/**
 * Insert a new vertex at the midpoint of edge `edgeIdx -> (edgeIdx + 1) % n`.
 */
export function insertPolygonVertexAtEdge(
  pts: readonly Point2D[],
  edgeIdx: number,
  pointOverride?: Point2D
): Point2D[] {
  if (pts.length < 3 || edgeIdx < 0 || edgeIdx >= pts.length || pts.length >= 100) {
    return pts.map((p) => [...p] as Point2D);
  }
  const a = pts[edgeIdx];
  const b = pts[(edgeIdx + 1) % pts.length];
  const inserted: Point2D = pointOverride
    ? [round2(pointOverride[0]), round2(pointOverride[1])]
    : [round2((a[0] + b[0]) / 2), round2((a[1] + b[1]) / 2)];

  const next = pts.map((p) => [...p] as Point2D);
  next.splice(edgeIdx + 1, 0, inserted);
  return next;
}

/**
 * Remove vertex at `vertexIdx` if the polygon still keeps at least 3 vertices.
 */
export function removePolygonVertex(pts: readonly Point2D[], vertexIdx: number): Point2D[] {
  if (pts.length <= 3 || vertexIdx < 0 || vertexIdx >= pts.length) {
    return pts.map((p) => [...p] as Point2D);
  }
  return pts.filter((_, i) => i !== vertexIdx).map((p) => [...p] as Point2D);
}

/**
 * Compute edge midpoints for rendering clickable `+` vertex-insertion handles.
 */
export function getPolygonEdgeMidpoints(pts: readonly Point2D[]): Array<{ edgeIdx: number; x: number; y: number }> {
  if (pts.length < 3) return [];
  const mids: Array<{ edgeIdx: number; x: number; y: number }> = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    mids.push({
      edgeIdx: i,
      x: round2((a[0] + b[0]) / 2),
      y: round2((a[1] + b[1]) / 2),
    });
  }
  return mids;
}

/**
 * Generate unlocked arrayed copies of a LayoutObject using both X and Y spacing (m).
 * Shifts polygon vertices alongside center (x, y) when the source object is a polygon.
 */
export function generateArrayClones(
  sourceObj: LayoutObject,
  count: number,
  spacingX: number,
  spacingY: number,
  idPrefix = `obj-${Date.now().toString(36)}`
): LayoutObject[] {
  const safeCount = Math.min(50, Math.max(1, Math.round(count)));
  if (safeCount < 2) return [];
  if (spacingX === 0 && spacingY === 0) return [];

  const clones: LayoutObject[] = [];
  for (let i = 1; i < safeCount; i++) {
    const dx = round2(i * spacingX);
    const dy = round2(i * spacingY);
    const cloned: LayoutObject = {
      ...JSON.parse(JSON.stringify(sourceObj)),
      id: `${idPrefix}-${i}`,
      name: `${sourceObj.name}-${i + 1}`,
      x: round2(sourceObj.x + dx),
      y: round2(sourceObj.y + dy),
      locked: false,
    };
    if (cloned.polygonPoints && cloned.polygonPoints.length > 0) {
      cloned.polygonPoints = cloned.polygonPoints.map(
        ([px, py]) => [round2(px + dx), round2(py + dy)] as Point2D
      );
    }
    clones.push(cloned);
  }
  return clones;
}

/**
 * Generates arrayed copies of a LayoutObject and optionally inserts real MHE Aisle objects
 * centered in the clear gap between each adjacent pair (for rack-to-rack or block-to-block aisles).
 */
export function generateArrayWithAisles(
  sourceObj: LayoutObject,
  count: number,
  spacingX: number,
  spacingY: number,
  insertAisle: boolean,
  idPrefix = `obj-${Date.now().toString(36)}`
): { clones: LayoutObject[]; aisles: LayoutObject[] } {
  const clones = generateArrayClones(sourceObj, count, spacingX, spacingY, idPrefix);
  if (!insertAisle || clones.length === 0) {
    return { clones, aisles: [] };
  }

  const rotRad = ((sourceObj.rotation || 0) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rotRad));
  const absSin = Math.abs(Math.sin(rotRad));
  // Effective axis-aligned footprint spans along world X and world Y
  const spanX = sourceObj.length * absCos + sourceObj.width * absSin;
  const spanY = sourceObj.length * absSin + sourceObj.width * absCos;

  const absSX = Math.abs(spacingX);
  const absSY = Math.abs(spacingY);
  const alongY = absSY >= absSX;

  const clearGap = alongY ? absSY - spanY : absSX - spanX;
  if (clearGap < 0.8) {
    return { clones, aisles: [] };
  }

  const aisleWidth = round2(clearGap);
  const aisleLength = round2(Math.max(1, alongY ? spanX : spanY));
  const mheType =
    aisleWidth >= 3.7
      ? ('Forklift Counterbalance' as const)
      : aisleWidth >= 3.0
        ? ('Reach Truck' as const)
        : aisleWidth >= 1.5
          ? ('Hand Pallet' as const)
          : ('Hand Trolley' as const);
  const aisleObjType =
    mheType === 'Forklift Counterbalance'
      ? ('counterbalance_aisle' as const)
      : mheType === 'Reach Truck'
        ? ('reach_truck_aisle' as const)
        : mheType === 'Hand Pallet'
          ? ('hand_pallet_aisle' as const)
          : ('hand_trolley_aisle' as const);

  const allItems = [sourceObj, ...clones];
  const aisles: LayoutObject[] = [];
  for (let i = 0; i < allItems.length - 1; i++) {
    const a = allItems[i];
    const b = allItems[i + 1];
    const mx = round2((a.x + b.x) / 2);
    const my = round2((a.y + b.y) / 2);
    aisles.push({
      id: `${idPrefix}-aisle-${i + 1}`,
      siteId: sourceObj.siteId,
      warehouseId: sourceObj.warehouseId,
      buildingId: sourceObj.buildingId,
      floorId: sourceObj.floorId,
      objectType: aisleObjType,
      name: `${sourceObj.name} Aisle ${i + 1}`,
      x: mx,
      y: my,
      z: sourceObj.z,
      length: alongY ? aisleLength : aisleWidth,
      width: alongY ? aisleWidth : aisleLength,
      height: 0.04,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      locked: false,
      properties: {
        aisle: {
          mheType,
          direction: aisleWidth >= 3.0 ? 'two_way' : 'one_way',
          isPedestrian: false,
          isTurningArea: false,
        },
      },
    });
  }

  return { clones, aisles };
}

/**
 * Updates a Mezzanine's structural frame height (m) and keeps object `height`,
 * `mezzanine.frameHeight`, and `mezzanine.elevation` synchronized so 2D properties,
 * capacity calculations, and 3D deck height always match the exact user input (e.g. 5m, 6m+).
 */
export function updateMezzanineFrameHeight(
  obj: LayoutObject,
  nextFrameHeight: number
): LayoutObject {
  const safeHeight = round2(Math.min(30, Math.max(0.5, Number.isFinite(nextFrameHeight) ? nextFrameHeight : 3.2)));
  if (!obj.properties.mezzanine) {
    return { ...obj, height: safeHeight };
  }
  return {
    ...obj,
    height: safeHeight,
    properties: {
      ...obj.properties,
      mezzanine: {
        ...obj.properties.mezzanine,
        frameHeight: safeHeight,
        elevation: safeHeight,
      },
    },
  };
}

/**
 * Switches Mezzanine structure type (1 = Concrete/Structural, 2 = Steel Frame) while preserving
 * any custom frameHeight entered by the user (only toggling 2.4 <-> 3.2 if still at stock defaults).
 */
export function updateMezzanineType(
  obj: LayoutObject,
  nextType: 1 | 2
): LayoutObject {
  if (!obj.properties.mezzanine) return obj;
  const currentH = obj.properties.mezzanine.frameHeight || obj.height || 3.2;
  const isStockDefault = Math.abs(currentH - 2.4) < 0.01 || Math.abs(currentH - 3.2) < 0.01;
  const nextFrameH = isStockDefault ? (nextType === 2 ? 2.4 : 3.2) : round2(currentH);
  return {
    ...obj,
    objectType: nextType === 2 ? 'mezzanine_type2' : 'mezzanine_type1',
    height: nextFrameH,
    properties: {
      ...obj.properties,
      mezzanine: {
        ...obj.properties.mezzanine,
        mezzanineType: nextType,
        frameHeight: nextFrameH,
        elevation: nextFrameH,
      },
    },
  };
}




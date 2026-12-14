import polygonClipping from 'polygon-clipping';
import {
  AreaBreakdownResult,
  CustomerAllocation,
  Floor,
  GeometryWarning,
  LayoutObject,
  LayoutObjectType,
  MhePreset,
  Point2D,
} from '../types/warehouse';
import {
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateNestainerMetrics,
  calculateShelvingMetrics,
  calculateSprRackMetrics,
} from './capacity';

type Ring = [number, number][];
type MultiPolygon = [number, number][][][];

export interface BBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const EPS = 1e-4;

export function computeBBox(pts: Point2D[]): BBox2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0];
    const y = pts[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function bboxesOverlap(a: BBox2D, b: BBox2D, eps = 1e-4): boolean {
  return !(a.maxX <= b.minX + eps || b.maxX <= a.minX + eps || a.maxY <= b.minY + eps || b.maxY <= a.minY + eps);
}

function getAxisAlignedRectBounds(pts: Point2D[]): BBox2D | null {
  if (pts.length !== 4) return null;
  const bb = computeBBox(pts);
  for (let i = 0; i < 4; i++) {
    const [x, y] = pts[i];
    const onX = Math.abs(x - bb.minX) <= EPS || Math.abs(x - bb.maxX) <= EPS;
    const onY = Math.abs(y - bb.minY) <= EPS || Math.abs(y - bb.maxY) <= EPS;
    if (!onX || !onY) return null;
  }
  const rectArea = (bb.maxX - bb.minX) * (bb.maxY - bb.minY);
  if (Math.abs(polygonArea(pts) - rectArea) > 0.01) return null;
  return bb;
}

function ensureClosedRing(pts: Point2D[]): Ring {
  if (pts.length === 0) return [];
  const ring: Ring = pts.map(([x, y]) => [Number(x.toFixed(5)), Number(y.toFixed(5))]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (Math.abs(first[0] - last[0]) > EPS || Math.abs(first[1] - last[1]) > EPS) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

export function polygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function polygonPerimeter(pts: Point2D[]): number {
  if (pts.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    perim += Math.hypot(x2 - x1, y2 - y1);
  }
  return perim;
}

export function multiPolygonArea(mp: MultiPolygon): number {
  let total = 0;
  for (const poly of mp) {
    if (poly.length === 0) continue;
    // Outer ring (positive)
    total += polygonArea(poly[0] as Point2D[]);
    // Holes (negative)
    for (let h = 1; h < poly.length; h++) {
      total -= polygonArea(poly[h] as Point2D[]);
    }
  }
  return Math.max(0, total);
}

function rotatePoint(px: number, py: number, cx: number, cy: number, deg: number): Point2D {
  if (!deg) return [px, py];
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

export function objectToPolygon(obj: LayoutObject, paddingMeters = 0): Point2D[] {
  if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
    return obj.polygonPoints;
  }

  if (obj.geometryType === 'circle') {
    const r = Math.max(0.05, obj.length / 2 + paddingMeters);
    const segments = 24;
    const pts: Point2D[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      pts.push([obj.x + Math.cos(angle) * r, obj.y + Math.sin(angle) * r]);
    }
    return pts;
  }

  if ((obj.geometryType === 'path' || obj.geometryType === 'line') && obj.polygonPoints && obj.polygonPoints.length >= 2) {
    // Expand polyline centerline by obj.width into an approximate ribbon polygon segment-by-segment
    const halfW = Math.max(0.1, (obj.width || 1) / 2 + paddingMeters);
    const pts = obj.polygonPoints;
    const leftSide: Point2D[] = [];
    const rightSide: Point2D[] = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      leftSide.push([pts[i][0] + nx * halfW, pts[i][1] + ny * halfW]);
      rightSide.push([pts[i][0] - nx * halfW, pts[i][1] - ny * halfW]);
    }
    return [...leftSide, ...rightSide.reverse()];
  }

  const hl = Math.max(0.05, obj.length / 2 + paddingMeters);
  const hw = Math.max(0.05, obj.width / 2 + paddingMeters);
  const corners: Point2D[] = [
    [obj.x - hl, obj.y - hw],
    [obj.x + hl, obj.y - hw],
    [obj.x + hl, obj.y + hw],
    [obj.x - hl, obj.y + hw],
  ];
  return corners.map(([px, py]) => rotatePoint(px, py, obj.x, obj.y, obj.rotation || 0));
}

function toMultiPolygon(pts: Point2D[]): MultiPolygon {
  if (pts.length < 3) return [];
  return [[ensureClosedRing(pts)]];
}

function segmentsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

export function isSelfIntersecting(pts: Point2D[]): boolean {
  if (pts.length < 4) return false;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function safeUnion(polys: MultiPolygon[]): MultiPolygon {
  const valid = polys.filter((p) => p.length > 0);
  if (valid.length === 0) return [];
  if (valid.length === 1) return valid[0];
  try {
    return polygonClipping.union(valid[0], ...valid.slice(1)) as MultiPolygon;
  } catch {
    return valid[0];
  }
}

function safeIntersection(a: MultiPolygon, b: MultiPolygon): MultiPolygon {
  if (a.length === 0 || b.length === 0) return [];
  try {
    return polygonClipping.intersection(a, b) as MultiPolygon;
  } catch {
    return [];
  }
}

function safeDifference(a: MultiPolygon, b: MultiPolygon): MultiPolygon {
  if (a.length === 0) return [];
  if (b.length === 0) return a;
  try {
    return polygonClipping.difference(a, b) as MultiPolygon;
  } catch {
    return a;
  }
}

export function isColumnObject(type: LayoutObjectType): boolean {
  return (
    type === 'column_square' ||
    type === 'column_rect' ||
    type === 'column_circle' ||
    type === 'column_polygon'
  );
}

export function isStructuralExclusion(obj: LayoutObject): boolean {
  if (isColumnObject(obj.objectType)) return true;
  if (obj.objectType === 'building_wall' || obj.objectType === 'void_exclusion') return true;
  if (obj.objectType === 'restricted_area' && obj.properties.column?.exclusionType === 'structural') return true;
  return false;
}

export function isAisleObject(type: LayoutObjectType): boolean {
  return (
    type === 'pedestrian_path' ||
    type === 'forklift_aisle' ||
    type === 'hand_trolley_aisle' ||
    type === 'hand_pallet_aisle' ||
    type === 'reach_truck_aisle' ||
    type === 'counterbalance_aisle'
  );
}

export function isRackObject(type: LayoutObjectType): boolean {
  return type === 'spr_rack' || type === 'double_rack' || type === 'rack_array';
}

export function isStorageObject(obj: LayoutObject): boolean {
  if (isRackObject(obj.objectType)) return true;
  if (
    obj.objectType === 'steel_shelving' ||
    obj.objectType === 'nestainer' ||
    obj.objectType === 'floor_stacking'
  ) {
    return true;
  }
  if (obj.objectType === 'ac_room' && obj.properties.room?.usageFunction === 'storage') {
    return true;
  }
  return false;
}

export function isOperationalObject(obj: LayoutObject): boolean {
  const opTypes: LayoutObjectType[] = [
    'office',
    'kantin',
    'toilet',
    'maintenance',
    'inbound',
    'outbound',
    'packing_area',
    'staging_area',
    'loading_area',
    'unloading_area',
    'parking',
    'fire_equipment',
    'stairs',
    'door',
    'loading_door',
  ];
  if (opTypes.includes(obj.objectType)) return true;
  if (obj.objectType === 'ac_room' && obj.properties.room?.usageFunction !== 'storage') return true;
  return false;
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function calculateFloorAreaBreakdown(
  floor: Floor,
  floorObjects: LayoutObject[],
  floorAllocations: CustomerAllocation[],
  mhePresets: MhePreset[] = []
): AreaBreakdownResult {
  const warnings: GeometryWarning[] = [];

  // 1. Gross Floor Area (polygon boundary minus internal voids if any)
  let boundaryMP = toMultiPolygon(floor.boundary);
  if (isSelfIntersecting(floor.boundary)) {
    warnings.push({
      id: `warn-boundary-self-${floor.id}`,
      code: 'INVALID_BOUNDARY_POLYGON',
      severity: 'error',
      message: `Floor "${floor.name}" has a self-intersecting building boundary polygon.`,
      objectIds: [],
      floorId: floor.id,
    });
  }
  let voidMP: MultiPolygon = [];
  const hasVoids = Boolean(floor.voids && floor.voids.length > 0);
  if (hasVoids && floor.voids) {
    voidMP = safeUnion(floor.voids.map((v) => toMultiPolygon(v)));
    boundaryMP = safeDifference(boundaryMP, voidMP);
  }

  const fastRectBoundary = !hasVoids ? getAxisAlignedRectBounds(floor.boundary) : null;
  const grossFloorArea = multiPolygonArea(boundaryMP);
  const boundaryPerimeter = polygonPerimeter(floor.boundary);

  // Pre-index visible customer_area lease zones so visual internal objects placed inside
  // a fixed-area leased zone (e.g. 2-stack pallets, internal forklift aisle, internal staging)
  // still count their pallet capacity WITHOUT double-counting floor operational/aisle area
  // or triggering false ALLOCATION_EXCEEDS_ELIGIBLE_AREA errors.
  const activeCustomerZones = floorObjects
    .filter((o) => o.visible !== false && o.objectType === 'customer_area')
    .map((z) => {
      const poly = objectToPolygon(z, 0);
      return { id: z.id, customerId: z.customerId, z: Number(z.z) || 0, poly, bbox: computeBBox(poly) };
    });
  const activeCustomerZoneIdSet = new Set(activeCustomerZones.map((z) => z.id));

  const isInsideCustomerZone = (obj: LayoutObject): boolean => {
    if (
      obj.objectType === 'customer_area' ||
      isStructuralExclusion(obj) ||
      obj.objectType.startsWith('mezzanine') ||
      obj.objectType === 'ac_room' ||
      obj.objectType === 'restricted_area'
    ) {
      return false;
    }
    if (obj.properties.parentZoneId && activeCustomerZoneIdSet.has(obj.properties.parentZoneId)) {
      return true;
    }
    const objZ = Number(obj.z) || 0;
    for (const cz of activeCustomerZones) {
      if (Math.abs(objZ - cz.z) >= 1.0) continue;
      if (obj.customerId && cz.customerId && obj.customerId !== cz.customerId) continue;
      if (
        obj.x >= cz.bbox.minX - EPS &&
        obj.x <= cz.bbox.maxX + EPS &&
        obj.y >= cz.bbox.minY - EPS &&
        obj.y <= cz.bbox.maxY + EPS &&
        pointInPolygon([obj.x, obj.y], cz.poly)
      ) {
        return true;
      }
    }
    return false;
  };

  // Containers for exact polygon union (NO DOUBLE COUNTING)
  const structuralPolys: MultiPolygon[] = [];
  const clearancePolys: MultiPolygon[] = [];
  const permanentNonUsablePolys: MultiPolygon[] = [];
  const operationalPolys: MultiPolygon[] = [];
  const aislePolys: MultiPolygon[] = [];
  const storagePolys: MultiPolygon[] = [];
  const rackPolys: MultiPolygon[] = [];
  const shelvingPolys: MultiPolygon[] = [];
  const nestainerPolys: MultiPolygon[] = [];
  const floorStackingPolys: MultiPolygon[] = [];
  const acRoomStoragePolys: MultiPolygon[] = [];
  const occupiedPolys: MultiPolygon[] = [];
  const reservedPolys: MultiPolygon[] = [];
  const blockedPolys: MultiPolygon[] = [];
  const restrictedPolys: MultiPolygon[] = [];
  const customerZonePolys: MultiPolygon[] = [];
  const mezzUpperPolys: MultiPolygon[] = [];
  const mezzUnderPolys: MultiPolygon[] = [];

  const objectCalcs: AreaBreakdownResult['objectCalculations'] = [];

  let totalPP = 0;
  let occupiedPP = 0;
  let reservedPP = 0;
  let blockedPP = 0;
  let sprPP = 0;
  let floorStackingPP = 0;
  let nestainerPP = 0;
  let mezzaninePP = 0;
  let storageVolumeCbm = 0;
  let occupiedVolumeCbm = 0;

  // Store individual polygons + AABBs for fast pairwise conflict checks
  const objPolyMap = new Map<string, { obj: LayoutObject; mp: MultiPolygon; rawArea: number; bbox: BBox2D }>();

  for (const obj of floorObjects) {
    if (obj.visible === false) continue;

    if (obj.length <= 0 || obj.width <= 0 || obj.height < 0) {
      warnings.push({
        id: `warn-dim-${obj.id}`,
        code: 'INVALID_DIMENSION',
        severity: 'error',
        message: `Object "${obj.name}" has invalid dimensions (${obj.length}m × ${obj.width}m × ${obj.height}m).`,
        objectIds: [obj.id],
        floorId: floor.id,
      });
    }

    if (obj.height > floor.height && !obj.objectType.startsWith('mezzanine')) {
      warnings.push({
        id: `warn-height-${obj.id}`,
        code: 'INVALID_HEIGHT',
        severity: 'warning',
        message: `"${obj.name}" height (${obj.height}m) exceeds floor ceiling height (${floor.height}m).`,
        objectIds: [obj.id],
        floorId: floor.id,
      });
    }

    const pts = objectToPolygon(obj, 0);
    if (obj.geometryType === 'polygon' && isSelfIntersecting(pts)) {
      warnings.push({
        id: `warn-self-${obj.id}`,
        code: 'SELF_INTERSECTING_POLYGON',
        severity: 'error',
        message: `Polygon "${obj.name}" is self-intersecting.`,
        objectIds: [obj.id],
        floorId: floor.id,
      });
    }

    const bbox = computeBBox(pts);
    const mp = toMultiPolygon(pts);
    const rawArea = multiPolygonArea(mp);
    const strictlyInsideRect =
      fastRectBoundary !== null &&
      bbox.minX >= fastRectBoundary.minX - EPS &&
      bbox.maxX <= fastRectBoundary.maxX + EPS &&
      bbox.minY >= fastRectBoundary.minY - EPS &&
      bbox.maxY <= fastRectBoundary.maxY + EPS;
    const insideMP = strictlyInsideRect ? mp : safeIntersection(mp, boundaryMP);
    const insideArea = strictlyInsideRect ? rawArea : multiPolygonArea(insideMP);
    const outsideArea = Math.max(0, rawArea - insideArea);

    if (outsideArea > 0.15 && obj.objectType !== 'parking') {
      warnings.push({
        id: `warn-outside-${obj.id}`,
        code: 'OUTSIDE_BOUNDARY',
        severity: 'warning',
        message: `"${obj.name}" extends ${outsideArea.toFixed(2)} m² outside the floor boundary.`,
        objectIds: [obj.id],
        floorId: floor.id,
      });
    }

    objPolyMap.set(obj.id, { obj, mp: insideMP, rawArea: insideArea, bbox });

    const enclosedInCustomerLease = isInsideCustomerZone(obj);

    // Classify geometry into area buckets
    let classification = 'Custom';
    let objTotalPP = 0;
    let objAvailPP = 0;
    let objVolume = insideArea * obj.height;

    if (isStructuralExclusion(obj)) {
      classification = 'Structural Exclusion';
      structuralPolys.push(insideMP);
      if (isColumnObject(obj.objectType) && obj.properties.column?.clearance && obj.properties.column.clearance > 0) {
        const clrPts = objectToPolygon(obj, obj.properties.column.clearance);
        const clrMP = safeDifference(safeIntersection(toMultiPolygon(clrPts), boundaryMP), insideMP);
        clearancePolys.push(clrMP);
        permanentNonUsablePolys.push(clrMP);
      }
    } else if (obj.objectType === 'restricted_area') {
      classification = 'Restricted Area';
      restrictedPolys.push(insideMP);
      permanentNonUsablePolys.push(insideMP);
    } else if (obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2') {
      classification = `Mezzanine Type ${obj.objectType === 'mezzanine_type2' ? '2' : '1'}`;
      const mz = calculateMezzanineMetrics(obj, insideArea);
      mezzUpperPolys.push(insideMP);
      if (!mz.underUsableGround) {
        permanentNonUsablePolys.push(insideMP);
      } else {
        mezzUnderPolys.push(insideMP);
        if (mz.underFunction === 'office' || mz.underFunction === 'kantin' || mz.underFunction === 'operational') {
          operationalPolys.push(insideMP);
        }
      }
      objTotalPP = mz.totalPP;
      objAvailPP = mz.availablePP;
      totalPP += mz.totalPP;
      occupiedPP += mz.occupiedPP;
      mezzaninePP += mz.totalPP;
      storageVolumeCbm += mz.upperVolumeCbm + (mz.underFunction === 'storage' ? mz.underVolumeCbm : 0);
      objVolume = mz.upperVolumeCbm + mz.underVolumeCbm;
    } else if (isAisleObject(obj.objectType)) {
      classification = enclosedInCustomerLease ? 'Customer Internal Aisle' : 'Aisle / MHE Route';
      if (!enclosedInCustomerLease) {
        aislePolys.push(insideMP);
      }
      // Check MHE preset width
      if (obj.properties.aisle?.mheType && !obj.properties.aisle.isPedestrian) {
        const preset = mhePresets.find((p) => p.name === obj.properties.aisle?.mheType);
        const actualWidth = Math.min(obj.width, obj.length);
        if (preset && actualWidth < preset.defaultAisleWidth - 0.05) {
          warnings.push({
            id: `warn-aisle-${obj.id}`,
            code: 'AISLE_WIDTH_CONFLICT',
            severity: 'warning',
            message: `Aisle "${obj.name}" width (${actualWidth.toFixed(2)}m) is narrower than ${preset.name} preset (${preset.defaultAisleWidth.toFixed(2)}m).`,
            objectIds: [obj.id],
            floorId: floor.id,
          });
        }
      }
    } else if (isStorageObject(obj)) {
      classification = enclosedInCustomerLease ? 'Customer Internal Storage' : 'Storage';
      storagePolys.push(insideMP);
      if (obj.customerId && !enclosedInCustomerLease) {
        customerZonePolys.push(insideMP);
      }
      if (isRackObject(obj.objectType)) {
        rackPolys.push(insideMP);
        const spr = calculateSprRackMetrics(obj);
        objTotalPP = spr.totalPP;
        objAvailPP = spr.availablePP;
        objVolume = spr.storageVolumeCbm;
        totalPP += spr.totalPP;
        occupiedPP += spr.occupiedPP;
        reservedPP += spr.reservedPP;
        blockedPP += spr.blockedPP;
        sprPP += spr.totalPP;
        storageVolumeCbm += spr.storageVolumeCbm;
        if (spr.totalPP > 0) {
          occupiedVolumeCbm += spr.storageVolumeCbm * (spr.occupiedPP / spr.totalPP);
        }
      } else if (obj.objectType === 'steel_shelving') {
        shelvingPolys.push(insideMP);
        const sh = calculateShelvingMetrics(obj);
        objVolume = sh.storageVolumeCbm;
        storageVolumeCbm += sh.storageVolumeCbm;
        occupiedVolumeCbm += sh.storageVolumeCbm * ((sh.occupiedPct || 0) / 100);
      } else if (obj.objectType === 'nestainer') {
        nestainerPolys.push(insideMP);
        const ns = calculateNestainerMetrics(obj);
        objTotalPP = ns.totalPP;
        objAvailPP = ns.availablePP;
        objVolume = ns.storageVolumeCbm;
        totalPP += ns.totalPP;
        occupiedPP += ns.occupiedPP;
        nestainerPP += ns.totalPP;
        storageVolumeCbm += ns.storageVolumeCbm;
        if (ns.totalPP > 0) {
          occupiedVolumeCbm += ns.storageVolumeCbm * (ns.occupiedPP / ns.totalPP);
        }
      } else if (obj.objectType === 'floor_stacking') {
        floorStackingPolys.push(insideMP);
        const fs = calculateFloorStackingMetrics(obj, insideArea);
        objTotalPP = fs.totalPP;
        objAvailPP = fs.availablePP;
        objVolume = fs.storageVolumeCbm;
        totalPP += fs.totalPP;
        occupiedPP += fs.occupiedPP;
        floorStackingPP += fs.totalPP;
        storageVolumeCbm += fs.storageVolumeCbm;
        if (fs.totalPP > 0) {
          occupiedVolumeCbm += fs.storageVolumeCbm * (fs.occupiedPP / fs.totalPP);
        }
      } else if (obj.objectType === 'ac_room') {
        acRoomStoragePolys.push(insideMP);
        storageVolumeCbm += insideArea * obj.height;
        const occRatio = (obj.properties.room?.occupiedPct || 0) / 100;
        occupiedVolumeCbm += insideArea * obj.height * occRatio;
      }
    } else if (isOperationalObject(obj)) {
      classification = enclosedInCustomerLease ? 'Customer Internal Operational' : 'Operational';
      if (!enclosedInCustomerLease) {
        operationalPolys.push(insideMP);
      }
    } else if (obj.objectType === 'customer_area') {
      classification = 'Customer Zone';
      customerZonePolys.push(insideMP);
    }

    if (!enclosedInCustomerLease) {
      if (obj.status === 'occupied') occupiedPolys.push(insideMP);
      if (obj.status === 'reserved') reservedPolys.push(insideMP);
      if (obj.status === 'blocked') blockedPolys.push(insideMP);
    }

    objectCalcs.push({
      objectId: obj.id,
      name: obj.name,
      objectType: obj.objectType,
      classification,
      footprintArea: insideArea,
      volumeCbm: objVolume,
      totalPP: objTotalPP,
      availablePP: objAvailPP,
    });
  }

  // Pairwise geometric overlap & conflict checks (columns, racks, aisles, pedestrian/forklift)
  const items = Array.from(objPolyMap.values());
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.obj.objectType.startsWith('mezzanine') || b.obj.objectType.startsWith('mezzanine')) {
        // Mezzanine spans above ground objects intentionally
        continue;
      }
      const aZ = Number(a.obj.z) || 0;
      const bZ = Number(b.obj.z) || 0;
      const aTop = aZ + Math.max(0.1, Number(a.obj.height) || 0);
      const bTop = bZ + Math.max(0.1, Number(b.obj.height) || 0);
      if (aZ >= bTop - 0.05 || bZ >= aTop - 0.05) {
        // Vertically stacked objects (e.g., AC Room on Mezzanine 2 above ground-floor zone) do not collide
        continue;
      }
      if (
        (a.obj.objectType === 'customer_area' && b.obj.objectType !== 'customer_area') ||
        (b.obj.objectType === 'customer_area' && a.obj.objectType !== 'customer_area')
      ) {
        // Customer lease boundary intentionally encloses internal visual layout objects
        continue;
      }
      if (!bboxesOverlap(a.bbox, b.bbox)) continue;
      const inter = safeIntersection(a.mp, b.mp);
      const interArea = multiPolygonArea(inter);
      if (interArea <= 0.04) continue;

      // Duplicate check
      if (
        a.obj.objectType === b.obj.objectType &&
        Math.abs(a.rawArea - b.rawArea) < 0.05 &&
        Math.abs(interArea - a.rawArea) < 0.05
      ) {
        warnings.push({
          id: `warn-dup-${a.obj.id}-${b.obj.id}`,
          code: 'DUPLICATE_OBJECT',
          severity: 'warning',
          message: `"${a.obj.name}" and "${b.obj.name}" appear to be duplicate overlapping geometry (${interArea.toFixed(2)} m²).`,
          objectIds: [a.obj.id, b.obj.id],
          floorId: floor.id,
        });
      }

      // Column overlap with rack or storage
      if (
        (isColumnObject(a.obj.objectType) && isStorageObject(b.obj)) ||
        (isColumnObject(b.obj.objectType) && isStorageObject(a.obj))
      ) {
        warnings.push({
          id: `warn-col-rack-${a.obj.id}-${b.obj.id}`,
          code: 'RACK_COLUMN_OVERLAP',
          severity: 'error',
          message: `Structural column overlaps storage "${isColumnObject(a.obj.objectType) ? b.obj.name : a.obj.name}" (${interArea.toFixed(2)} m²).`,
          objectIds: [a.obj.id, b.obj.id],
          floorId: floor.id,
        });
      }

      // Rack-Rack overlap
      if (isRackObject(a.obj.objectType) && isRackObject(b.obj.objectType)) {
        warnings.push({
          id: `warn-rack-overlap-${a.obj.id}-${b.obj.id}`,
          code: 'RACK_OVERLAP',
          severity: 'error',
          message: `Rack "${a.obj.name}" overlaps "${b.obj.name}" by ${interArea.toFixed(2)} m².`,
          objectIds: [a.obj.id, b.obj.id],
          floorId: floor.id,
        });
      }

      // Rack-Aisle conflict
      if (
        (isRackObject(a.obj.objectType) && isAisleObject(b.obj.objectType)) ||
        (isRackObject(b.obj.objectType) && isAisleObject(a.obj.objectType))
      ) {
        warnings.push({
          id: `warn-rack-aisle-${a.obj.id}-${b.obj.id}`,
          code: 'RACK_AISLE_CONFLICT',
          severity: 'warning',
          message: `Rack overlaps aisle "${isAisleObject(a.obj.objectType) ? a.obj.name : b.obj.name}" (${interArea.toFixed(2)} m²).`,
          objectIds: [a.obj.id, b.obj.id],
          floorId: floor.id,
        });
      }

      // Pedestrian & Forklift route intersection
      const aPed = a.obj.objectType === 'pedestrian_path';
      const bPed = b.obj.objectType === 'pedestrian_path';
      const aFork =
        a.obj.objectType === 'forklift_aisle' ||
        a.obj.objectType === 'reach_truck_aisle' ||
        a.obj.objectType === 'counterbalance_aisle';
      const bFork =
        b.obj.objectType === 'forklift_aisle' ||
        b.obj.objectType === 'reach_truck_aisle' ||
        b.obj.objectType === 'counterbalance_aisle';
      if ((aPed && bFork) || (bPed && aFork)) {
        warnings.push({
          id: `warn-ped-fork-${a.obj.id}-${b.obj.id}`,
          code: 'PEDESTRIAN_FORKLIFT_INTERSECTION',
          severity: 'warning',
          message: `Potential pedestrian & MHE route intersection between "${a.obj.name}" and "${b.obj.name}". Review traffic controls.`,
          objectIds: [a.obj.id, b.obj.id],
          floorId: floor.id,
        });
      }
    }
  }

  // Customer Allocations polygon unions & overlap detection
  const allocMPs: Array<{ alloc: CustomerAllocation; mp: MultiPolygon; bbox: BBox2D }> = [];
  for (const alloc of floorAllocations) {
    if (alloc.status === 'completed') continue;
    if (alloc.polygonPoints && alloc.polygonPoints.length >= 3) {
      const bbox = computeBBox(alloc.polygonPoints);
      const mp = safeIntersection(toMultiPolygon(alloc.polygonPoints), boundaryMP);
      allocMPs.push({ alloc, mp, bbox });
      customerZonePolys.push(mp);
    }
  }

  for (let i = 0; i < allocMPs.length; i++) {
    for (let j = i + 1; j < allocMPs.length; j++) {
      if (allocMPs[i].alloc.customerId === allocMPs[j].alloc.customerId) continue;
      if (!bboxesOverlap(allocMPs[i].bbox, allocMPs[j].bbox)) continue;
      const overlap = multiPolygonArea(safeIntersection(allocMPs[i].mp, allocMPs[j].mp));
      if (overlap > 0.05) {
        warnings.push({
          id: `warn-cust-overlap-${allocMPs[i].alloc.id}-${allocMPs[j].alloc.id}`,
          code: 'CUSTOMER_ALLOCATION_OVERLAP',
          severity: 'error',
          message: `Customer allocation "${allocMPs[i].alloc.projectName}" overlaps "${allocMPs[j].alloc.projectName}" by ${overlap.toFixed(2)} m².`,
          objectIds: [allocMPs[i].alloc.id, allocMPs[j].alloc.id],
          floorId: floor.id,
        });
      }
    }
  }

  // Union all sets cleanly to eliminate double counting!
  const structuralUnion = safeUnion(structuralPolys);
  const clearanceUnion = safeDifference(safeUnion(clearancePolys), structuralUnion);
  const permanentNonUsableUnion = safeDifference(safeUnion(permanentNonUsablePolys), structuralUnion);

  const structuralExclusionArea = multiPolygonArea(structuralUnion);
  const columnClearanceArea = multiPolygonArea(clearanceUnion);
  const permanentNonUsableArea = multiPolygonArea(permanentNonUsableUnion);

  const allExclusionsUnion = safeUnion([structuralUnion, permanentNonUsableUnion]);
  const netUsableMP = safeDifference(boundaryMP, allExclusionsUnion);
  const netUsableFloorArea = multiPolygonArea(netUsableMP);

  const aisleUnion = safeIntersection(safeUnion(aislePolys), netUsableMP);
  const operationalUnion = safeDifference(safeIntersection(safeUnion(operationalPolys), netUsableMP), aisleUnion);
  const storageUnion = safeDifference(
    safeIntersection(safeUnion(storagePolys), netUsableMP),
    safeUnion([aisleUnion, operationalUnion])
  );

  const operationalArea = multiPolygonArea(operationalUnion);
  const aisleArea = multiPolygonArea(aisleUnion);
  const storageFootprintArea = multiPolygonArea(storageUnion);

  const occupiedUnion = safeIntersection(safeUnion(occupiedPolys), netUsableMP);
  const reservedUnion = safeDifference(safeIntersection(safeUnion(reservedPolys), netUsableMP), occupiedUnion);
  const blockedUnion = safeDifference(safeIntersection(safeUnion(blockedPolys), netUsableMP), safeUnion([occupiedUnion, reservedUnion]));
  const restrictedUnion = safeIntersection(safeUnion(restrictedPolys), boundaryMP);
  const customerAllocUnion = safeIntersection(safeUnion(customerZonePolys), netUsableMP);

  const occupiedArea = multiPolygonArea(occupiedUnion);
  const reservedArea = multiPolygonArea(reservedUnion);
  const blockedArea = multiPolygonArea(blockedUnion);
  const restrictedArea = multiPolygonArea(restrictedUnion);
  const customerAllocatedArea = multiPolygonArea(customerAllocUnion);

  // Commercially Available Area = Net Usable minus Operational, Aisles, Blocked, Reserved, Occupied, and Customer Allocated
  const unavailableForSaleUnion = safeUnion([
    operationalUnion,
    aisleUnion,
    blockedUnion,
    reservedUnion,
    occupiedUnion,
    customerAllocUnion,
  ]);
  const commerciallyAvailableMP = safeDifference(netUsableMP, unavailableForSaleUnion);
  const commerciallyAvailableArea = multiPolygonArea(commerciallyAvailableMP);

  // Check if customer allocations exceed eligible net usable minus operational & aisles
  const eligibleTotalArea = multiPolygonArea(safeDifference(netUsableMP, safeUnion([operationalUnion, aisleUnion, blockedUnion])));
  if (customerAllocatedArea > eligibleTotalArea + 0.1) {
    warnings.push({
      id: `warn-alloc-exceed-${floor.id}`,
      code: 'ALLOCATION_EXCEEDS_ELIGIBLE_AREA',
      severity: 'error',
      message: `Customer allocated area (${customerAllocatedArea.toFixed(1)} m²) exceeds eligible storage area (${eligibleTotalArea.toFixed(1)} m²).`,
      objectIds: [],
      floorId: floor.id,
    });
  }

  const rackFootprintArea = multiPolygonArea(safeIntersection(safeUnion(rackPolys), netUsableMP));
  const shelvingFootprintArea = multiPolygonArea(safeIntersection(safeUnion(shelvingPolys), netUsableMP));
  const nestainerFootprintArea = multiPolygonArea(safeIntersection(safeUnion(nestainerPolys), netUsableMP));
  const floorStackingArea = multiPolygonArea(safeIntersection(safeUnion(floorStackingPolys), netUsableMP));
  const acRoomStorageArea = multiPolygonArea(safeIntersection(safeUnion(acRoomStoragePolys), netUsableMP));
  const mezzanineUpperArea = multiPolygonArea(safeUnion(mezzUpperPolys));
  const mezzanineUnderArea = multiPolygonArea(safeUnion(mezzUnderPolys));

  const sharedArea = Math.max(0, storageFootprintArea - customerAllocatedArea);
  const availablePP = Math.max(0, totalPP - occupiedPP - reservedPP - blockedPP);
  const availableVolumeCbm = Math.max(0, storageVolumeCbm - occupiedVolumeCbm);

  return {
    floorId: floor.id,
    grossFloorArea: round2(grossFloorArea),
    boundaryPerimeter: round2(boundaryPerimeter),
    structuralExclusionArea: round2(structuralExclusionArea),
    columnClearanceArea: round2(columnClearanceArea),
    permanentNonUsableArea: round2(permanentNonUsableArea),
    netUsableFloorArea: round2(netUsableFloorArea),
    operationalArea: round2(operationalArea),
    aisleArea: round2(aisleArea),
    storageFootprintArea: round2(storageFootprintArea),
    storageUsableArea: round2(storageFootprintArea + mezzanineUpperArea),
    occupiedArea: round2(occupiedArea),
    reservedArea: round2(reservedArea),
    blockedArea: round2(blockedArea),
    restrictedArea: round2(restrictedArea),
    customerAllocatedArea: round2(customerAllocatedArea),
    commerciallyAvailableArea: round2(commerciallyAvailableArea),
    sharedArea: round2(sharedArea),
    floorStackingArea: round2(floorStackingArea),
    rackFootprintArea: round2(rackFootprintArea),
    shelvingFootprintArea: round2(shelvingFootprintArea),
    nestainerFootprintArea: round2(nestainerFootprintArea),
    acRoomStorageArea: round2(acRoomStorageArea),
    mezzanineUpperArea: round2(mezzanineUpperArea),
    mezzanineUnderArea: round2(mezzanineUnderArea),
    combinedFloorArea: round2(grossFloorArea + mezzanineUpperArea),
    storageVolumeCbm: round2(storageVolumeCbm),
    availableVolumeCbm: round2(availableVolumeCbm),
    occupiedVolumeCbm: round2(occupiedVolumeCbm),
    totalPP,
    occupiedPP,
    reservedPP,
    blockedPP,
    availablePP,
    sprPP,
    floorStackingPP,
    nestainerPP,
    mezzaninePP,
    warnings,
    objectCalculations: objectCalcs,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

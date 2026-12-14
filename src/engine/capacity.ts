import {
  BillingMethod,
  BillingPeriod,
  CustomerAllocation,
  FloorStackingConfig,
  LayoutObject,
  MezzanineConfig,
  NestainerConfig,
  Point2D,
  ShelvingConfig,
  SprRackConfig,
} from '../types/warehouse';

function pointInPolygon2DCapacity(px: number, py: number, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonAreaCapacity(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export interface SprRackMetrics {
  bays: number;
  levels: number;
  ppPerBayLevel: number;
  totalPP: number;
  occupiedPP: number;
  reservedPP: number;
  blockedPP: number;
  availablePP: number;
  footprintArea: number;
  aisleWidth: number;
  adjacentAisleAreaSqm: number;
  storageVolumeCbm: number;
}

export function calculateSprRackMetrics(obj: LayoutObject): SprRackMetrics {
  const spr: SprRackConfig = obj.properties.spr || {
    bays: Math.max(1, Math.floor(obj.length / 2.7)),
    levels: 4,
    ppPerBayLevel: 2,
    bayWidth: 2.7,
    bayDepth: obj.width || 1.1,
    beamHeight: 1.6,
    rackType: obj.objectType === 'double_rack' ? 'double' : 'single',
    mheType: 'Reach Truck',
    aisleWidth: 3.5,
    occupiedPP: 0,
    reservedPP: 0,
    blockedPP: 0,
  };

  const depthMultiplier = spr.rackType === 'double' || spr.rackType === 'back_to_back' ? 2 : 1;
  const totalPP = Math.max(0, Math.round(spr.bays * spr.levels * spr.ppPerBayLevel * depthMultiplier));
  const occupiedPP = Math.min(totalPP, Math.max(0, Math.round(spr.occupiedPP || 0)));
  const reservedPP = Math.min(totalPP - occupiedPP, Math.max(0, Math.round(spr.reservedPP || 0)));
  const blockedPP = Math.min(totalPP - occupiedPP - reservedPP, Math.max(0, Math.round(spr.blockedPP || 0)));
  const availablePP = Math.max(0, totalPP - occupiedPP - reservedPP - blockedPP);
  const footprintArea = Math.max(0, obj.length * obj.width);
  const effectiveRackHeight = Math.max(obj.height, spr.levels * spr.beamHeight);
  const storageVolumeCbm = footprintArea * effectiveRackHeight;
  const aisleWidth = Math.max(0, spr.aisleWidth ?? 3.5);
  const adjacentAisleAreaSqm = Number((Math.max(obj.length, obj.width) * aisleWidth).toFixed(2));

  return {
    bays: spr.bays,
    levels: spr.levels,
    ppPerBayLevel: spr.ppPerBayLevel,
    totalPP,
    occupiedPP,
    reservedPP,
    blockedPP,
    availablePP,
    footprintArea,
    aisleWidth,
    adjacentAisleAreaSqm,
    storageVolumeCbm,
  };
}

export function calculateShelvingMetrics(obj: LayoutObject) {
  const sh: ShelvingConfig = obj.properties.shelving || {
    shelfCount: 5,
    shelfSpacing: 0.45,
    capacityPerShelfKg: 250,
    occupiedPct: 0,
  };
  const footprintArea = Math.max(0, obj.length * obj.width);
  const storageVolumeCbm = footprintArea * sh.shelfCount * sh.shelfSpacing;
  const totalCapacityKg = sh.shelfCount * sh.capacityPerShelfKg;
  return {
    ...sh,
    footprintArea,
    storageVolumeCbm,
    totalCapacityKg,
  };
}

export function calculateNestainerMetrics(obj: LayoutObject) {
  const ns: NestainerConfig = obj.properties.nestainer || {
    unitsCount: Math.max(1, Math.floor(obj.length / 1.4) * Math.max(1, Math.floor(obj.width / 1.2))),
    stackHeight: 3,
    capacityPerFrame: 2,
    occupiedPP: 0,
  };
  const totalPP = Math.max(0, Math.round(ns.unitsCount * ns.stackHeight * ns.capacityPerFrame));
  const occupiedPP = Math.min(totalPP, Math.max(0, Math.round(ns.occupiedPP || 0)));
  const availablePP = Math.max(0, totalPP - occupiedPP);
  const footprintArea = Math.max(0, obj.length * obj.width);
  const storageVolumeCbm = footprintArea * obj.height;
  return {
    ...ns,
    totalPP,
    occupiedPP,
    availablePP,
    footprintArea,
    storageVolumeCbm,
  };
}

export interface FloorStackingAisleBand {
  /** Center position along the split axis in local object coordinates (-span/2 .. +span/2) */
  centerOffset: number;
  /** Width of the internal aisle strip in meters */
  width: number;
}

export interface FloorStackingAislePlan {
  /** Center coordinates along local X for each pallet column */
  xCenters: number[];
  /** Center coordinates along local Y/Z for each pallet row */
  yCenters: number[];
  /** Internal aisle strips running horizontally (split along Y) or vertically (split along X) */
  aisleBands: FloorStackingAisleBand[];
  aisleOrientation: 'horizontal' | 'vertical';
  palletsPerLayer: number;
  internalAisleAreaSqm: number;
  usableAreaSqm: number;
  effectiveAccessRatio: number;
}

/**
 * Pure geometric planner for pallet spacing (`palletGap`) and internal MHE aisles (`internalAisleWidth`)
 * between pallet blocks (`rowsPerBlock`) inside a single Floor Stacking area.
 * Shared across Capacity Engine, 2D CAD overlay, and 3D Instanced layout so math & visuals stay 100% synced.
 */
export function computeFloorStackingAislePlan(params: {
  length: number;
  width: number;
  palletLength: number;
  palletWidth: number;
  palletGap?: number;
  internalAisleWidth?: number;
  rowsPerBlock?: number;
  aisleOrientation?: 'horizontal' | 'vertical';
}): FloorStackingAislePlan {
  const L = Math.max(0.5, params.length);
  const W = Math.max(0.5, params.width);
  const pL = Math.max(0.4, params.palletLength || 1.2);
  const pW = Math.max(0.4, params.palletWidth || 1.0);
  const gap = Math.max(0, Math.min(2.5, params.palletGap ?? 0.1));
  const aisleW = Math.max(0, Math.min(12, params.internalAisleWidth ?? 0));
  const rowsPerBlock = Math.max(1, Math.min(20, Math.round(params.rowsPerBlock ?? 2)));
  const orientation: 'horizontal' | 'vertical' = params.aisleOrientation === 'vertical' ? 'vertical' : 'horizontal';

  const buildUniformAxis = (span: number, itemSize: number): number[] => {
    const pitch = itemSize + gap;
    const count = Math.max(0, Math.floor((span + gap + 1e-6) / pitch));
    if (count === 0) return [];
    const usedSpan = count * itemSize + (count - 1) * gap;
    const start = -usedSpan / 2 + itemSize / 2;
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(Number((start + i * pitch).toFixed(4)));
    }
    return out;
  };

  const buildBlockedAxis = (
    span: number,
    itemSize: number
  ): { centers: number[]; bands: FloorStackingAisleBand[] } => {
    if (aisleW <= 0.01) {
      return { centers: buildUniformAxis(span, itemSize), bands: [] };
    }
    const rawPositions: number[] = [];
    const rawBands: Array<{ start: number; width: number }> = [];
    let cursor = 0;
    let inBlockCount = 0;

    while (cursor + itemSize <= span + 1e-6) {
      rawPositions.push(cursor + itemSize / 2);
      cursor += itemSize;
      inBlockCount++;

      if (inBlockCount >= rowsPerBlock) {
        // Only insert an internal aisle if at least one more pallet row fits after the aisle
        if (cursor + aisleW + itemSize <= span + 1e-6) {
          rawBands.push({ start: cursor, width: aisleW });
          cursor += aisleW;
          inBlockCount = 0;
        } else {
          break;
        }
      } else {
        cursor += gap;
      }
    }

    const totalUsed = rawPositions.length > 0 ? rawPositions[rawPositions.length - 1] + itemSize / 2 : 0;
    const shift = -totalUsed / 2;
    return {
      centers: rawPositions.map((p) => Number((p + shift).toFixed(4))),
      bands: rawBands.map((b) => ({
        centerOffset: Number((b.start + b.width / 2 + shift).toFixed(4)),
        width: b.width,
      })),
    };
  };

  let xCenters: number[];
  let yCenters: number[];
  let aisleBands: FloorStackingAisleBand[];
  let internalAisleAreaSqm: number;

  if (orientation === 'vertical') {
    const xPlan = buildBlockedAxis(L, pL);
    xCenters = xPlan.centers;
    yCenters = buildUniformAxis(W, pW);
    aisleBands = xPlan.bands;
    internalAisleAreaSqm = aisleBands.length * aisleW * W;
  } else {
    const yPlan = buildBlockedAxis(W, pW);
    xCenters = buildUniformAxis(L, pL);
    yCenters = yPlan.centers;
    aisleBands = yPlan.bands;
    internalAisleAreaSqm = aisleBands.length * aisleW * L;
  }

  const grossArea = L * W;
  const clampedAisleArea = Number(Math.min(grossArea, Math.max(0, internalAisleAreaSqm)).toFixed(2));
  const palletsPerLayer = xCenters.length * yCenters.length;
  const palletNetArea = palletsPerLayer * pL * pW;
  const usableAreaSqm = Number(Math.max(0, Math.min(grossArea - clampedAisleArea, grossArea)).toFixed(2));
  const effectiveAccessRatio = grossArea > 0 ? Number(Math.min(1, Math.max(0, palletNetArea / grossArea)).toFixed(3)) : 0;

  return {
    xCenters,
    yCenters,
    aisleBands,
    aisleOrientation: orientation,
    palletsPerLayer,
    internalAisleAreaSqm: clampedAisleArea,
    usableAreaSqm,
    effectiveAccessRatio,
  };
}

export interface FloorStackFootprintSlot {
  x: number;
  y: number;
  sx: number;
  sy: number;
  col: number;
  row: number;
  seed: number;
}

export interface FloorStackFootprintPlan {
  slots: FloorStackFootprintSlot[];
  aisleBands: FloorStackingAisleBand[];
  aisleOrientation: 'horizontal' | 'vertical';
  isWorldSpace: boolean;
  centerX: number;
  centerY: number;
  spanX: number;
  spanY: number;
  palletsPerLayer: number;
  internalAisleAreaSqm: number;
  usableAreaSqm: number;
  effectiveAccessRatio: number;
}

/**
 * Picks optimal (cols, rows) grid dimensions <= (maxCols, maxRows) that accommodate
 * at least `target` slots while staying as close as possible to the zone's aspect ratio
 * and minimizing empty trailing cells.
 */
function pickBalancedGrid(
  target: number,
  maxCols: number,
  maxRows: number,
  aspectColsPerRow: number
): { cols: number; rows: number } {
  if (target <= 0) return { cols: 0, rows: 0 };
  if (target >= maxCols * maxRows) return { cols: maxCols, rows: maxRows };

  let bestCols = Math.min(maxCols, Math.max(1, Math.round(Math.sqrt(target * aspectColsPerRow))));
  let bestRows = Math.min(maxRows, Math.max(1, Math.ceil(target / bestCols)));
  let bestScore = Infinity;

  for (let c = 1; c <= maxCols; c++) {
    const r = Math.ceil(target / c);
    if (r < 1 || r > maxRows) continue;
    const waste = (c * r - target) / Math.max(1, target);
    const ratio = c / r;
    const aspectPenalty = Math.abs(Math.log((ratio + 1e-6) / (aspectColsPerRow + 1e-6)));
    const score = aspectPenalty * 1.15 + waste * 2.4;
    if (score < bestScore) {
      bestScore = score;
      bestCols = c;
      bestRows = r;
    }
  }
  return { cols: bestCols, rows: bestRows };
}

/**
 * Single Source of Truth for exact Floor Stacking footprint pallet positions & internal aisles.
 * Shared across Capacity Engine, 2D Layout Editor, 2D Warehouse Viewer, and 3D Warehouse Viewer
 * so every single pallet count, position, gap, and internal aisle matches 1:1 across all views.
 */
export function computeFloorStackFootprintPlan(params: {
  length: number;
  width: number;
  palletLength?: number;
  palletWidth?: number;
  aisleMode?: 'ratio' | 'aisle_layout';
  aisleAccessFactor?: number;
  palletGap?: number;
  internalAisleWidth?: number;
  rowsPerBlock?: number;
  aisleOrientation?: 'horizontal' | 'vertical';
  polygonPoints?: Point2D[];
  maxFootprintSlots?: number;
}): FloorStackFootprintPlan {
  const pL = Math.max(0.4, params.palletLength || 1.2);
  const pW = Math.max(0.4, params.palletWidth || 1.0);
  const maxSlots = Math.max(50, params.maxFootprintSlots ?? 4000);
  const isPoly = Boolean(params.polygonPoints && params.polygonPoints.length >= 3);
  const orientation: 'horizontal' | 'vertical' =
    params.aisleOrientation === 'vertical' ? 'vertical' : 'horizontal';

  let spanX = Math.max(0.5, params.length);
  let spanY = Math.max(0.5, params.width);
  let centerX = 0;
  let centerY = 0;
  let minX = -spanX / 2;
  let minY = -spanY / 2;
  let footprintArea = spanX * spanY;

  if (isPoly && params.polygonPoints) {
    let bx0 = Infinity;
    let bx1 = -Infinity;
    let by0 = Infinity;
    let by1 = -Infinity;
    for (const [px, py] of params.polygonPoints) {
      if (px < bx0) bx0 = px;
      if (px > bx1) bx1 = px;
      if (py < by0) by0 = py;
      if (py > by1) by1 = py;
    }
    minX = bx0;
    minY = by0;
    spanX = Math.max(0.5, bx1 - bx0);
    spanY = Math.max(0.5, by1 - by0);
    centerX = (bx0 + bx1) / 2;
    centerY = (by0 + by1) / 2;
    footprintArea = Math.max(0.01, polygonAreaCapacity(params.polygonPoints));
  }

  const slots: FloorStackFootprintSlot[] = [];

  if (params.aisleMode === 'aisle_layout') {
    const gap = Math.max(0, Math.min(2.5, params.palletGap ?? 0.1));
    const aisleW = Math.max(0, Math.min(12, params.internalAisleWidth ?? 0));
    const rowsPerBlock = Math.max(1, Math.min(20, Math.round(params.rowsPerBlock ?? 2)));

    const plan = computeFloorStackingAislePlan({
      length: spanX,
      width: spanY,
      palletLength: pL,
      palletWidth: pW,
      palletGap: gap,
      internalAisleWidth: aisleW,
      rowsPerBlock,
      aisleOrientation: orientation,
    });

    const rawTotal = plan.xCenters.length * plan.yCenters.length;
    const stride = rawTotal > maxSlots ? Math.ceil(Math.sqrt(rawTotal / maxSlots)) : 1;
    const slotSX = Math.max(0.35, stride > 1 ? pL * stride * 0.92 : pL);
    const slotSY = Math.max(0.35, stride > 1 ? pW * stride * 0.92 : pW);

    for (let c = 0; c < plan.xCenters.length; c += stride) {
      for (let r = 0; r < plan.yCenters.length; r += stride) {
        if (isPoly && params.polygonPoints) {
          const wx = centerX + plan.xCenters[c];
          const wy = centerY + plan.yCenters[r];
          if (pointInPolygon2DCapacity(wx, wy, params.polygonPoints)) {
            slots.push({
              x: Number(wx.toFixed(4)),
              y: Number(wy.toFixed(4)),
              sx: slotSX,
              sy: slotSY,
              col: c,
              row: r,
              seed: (r * 31 + c * 17) % 5,
            });
          }
        } else {
          slots.push({
            x: plan.xCenters[c],
            y: plan.yCenters[r],
            sx: slotSX,
            sy: slotSY,
            col: c,
            row: r,
            seed: (r * 31 + c * 17) % 5,
          });
        }
      }
    }

    const rectArea = Math.max(0.01, spanX * spanY);
    const polyScale = isPoly ? Math.min(1, Math.max(0, footprintArea / rectArea)) : 1;
    const aisleAreaSqm = Number((plan.internalAisleAreaSqm * polyScale).toFixed(2));
    const usableAreaSqm = Number(Math.max(0, footprintArea - aisleAreaSqm).toFixed(2));
    const palletsPerLayer = stride === 1 ? slots.length : Math.round(plan.palletsPerLayer * polyScale);
    const effectiveAccessRatio =
      footprintArea > 0 ? Number(Math.min(1, (palletsPerLayer * pL * pW) / footprintArea).toFixed(3)) : 0;

    return {
      slots,
      aisleBands: plan.aisleBands,
      aisleOrientation: orientation,
      isWorldSpace: isPoly,
      centerX,
      centerY,
      spanX,
      spanY,
      palletsPerLayer,
      internalAisleAreaSqm: aisleAreaSqm,
      usableAreaSqm,
      effectiveAccessRatio,
    };
  }

  // Ratio mode (Access Ratio)
  const accessRatio = Math.min(1, Math.max(0.1, params.aisleAccessFactor ?? 0.85));
  const palletArea = Math.max(0.16, pL * pW);
  const rawTarget = Math.max(0, Math.floor((footprintArea * accessRatio) / palletArea));

  if (isPoly && params.polygonPoints) {
    const densityScale = 1 / Math.sqrt(Math.max(0.15, accessRatio));
    let stepX = Math.max(pL + 0.04, pL * densityScale);
    let stepY = Math.max(pW + 0.04, pW * densityScale);

    const rawEst = Math.floor(spanX / stepX) * Math.floor(spanY / stepY);
    if (rawEst > maxSlots * 1.4) {
      const s = Math.sqrt(rawEst / maxSlots);
      stepX *= s;
      stepY *= s;
    }

    const cols = Math.max(1, Math.floor(spanX / stepX));
    const rows = Math.max(1, Math.floor(spanY / stepY));
    const cellX = spanX / cols;
    const cellY = spanY / rows;
    const itemSX = Math.min(pL, Math.max(0.35, cellX - Math.min(0.14, cellX * 0.08)));
    const itemSY = Math.min(pW, Math.max(0.35, cellY - Math.min(0.14, cellY * 0.08)));

    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const wx = minX + (c + 0.5) * cellX;
        const wy = minY + (r + 0.5) * cellY;
        if (pointInPolygon2DCapacity(wx, wy, params.polygonPoints)) {
          slots.push({
            x: Number(wx.toFixed(4)),
            y: Number(wy.toFixed(4)),
            sx: Number(itemSX.toFixed(4)),
            sy: Number(itemSY.toFixed(4)),
            col: c,
            row: r,
            seed: (r * 31 + c * 17) % 5,
          });
          if (rawTarget > 0 && slots.length >= Math.min(rawTarget, maxSlots)) break;
        }
      }
      if (rawTarget > 0 && slots.length >= Math.min(rawTarget, maxSlots)) break;
    }
  } else {
    const maxCols = Math.max(1, Math.floor((spanX + 1e-6) / pL));
    const maxRows = Math.max(1, Math.floor((spanY + 1e-6) / pW));
    const maxPhysical = maxCols * maxRows;
    const exactTarget = Math.min(rawTarget, maxPhysical);
    const renderTarget = Math.min(exactTarget, maxSlots);

    if (renderTarget > 0) {
      const aspect = (spanX / pL) / Math.max(0.01, spanY / pW);
      const { cols, rows } = pickBalancedGrid(renderTarget, maxCols, maxRows, aspect);
      const cellX = spanX / cols;
      const cellY = spanY / rows;
      // If renderTarget was capped below exactTarget (only >4000 slots), expand visual slot slightly
      const scaleUp = exactTarget > maxSlots ? Math.sqrt(exactTarget / maxSlots) : 1;
      const itemSX = Math.min(cellX - 0.03, Math.max(0.35, pL * scaleUp));
      const itemSY = Math.min(cellY - 0.03, Math.max(0.35, pW * scaleUp));

      let placed = 0;
      for (let c = 0; c < cols && placed < renderTarget; c++) {
        for (let r = 0; r < rows && placed < renderTarget; r++) {
          slots.push({
            x: Number((-spanX / 2 + (c + 0.5) * cellX).toFixed(4)),
            y: Number((-spanY / 2 + (r + 0.5) * cellY).toFixed(4)),
            sx: Number(itemSX.toFixed(4)),
            sy: Number(itemSY.toFixed(4)),
            col: c,
            row: r,
            seed: (r * 31 + c * 17) % 5,
          });
          placed++;
        }
      }
    }
  }

  const usableAreaSqm = Number((footprintArea * accessRatio).toFixed(2));
  const aisleAreaSqm = Number(Math.max(0, footprintArea - usableAreaSqm).toFixed(2));
  return {
    slots,
    aisleBands: [],
    aisleOrientation: orientation,
    isWorldSpace: isPoly,
    centerX,
    centerY,
    spanX,
    spanY,
    palletsPerLayer: slots.length,
    internalAisleAreaSqm: aisleAreaSqm,
    usableAreaSqm,
    effectiveAccessRatio: accessRatio,
  };
}

/**
 * Shared Nestainer cage footprint planner so 2D and 3D display identical cage grids
 * without artificial low column/row caps.
 */
export function computeNestainerFootprintPlan(params: {
  length: number;
  width: number;
  polygonPoints?: Point2D[];
  maxCells?: number;
}): {
  cells: Array<{ x: number; y: number; sx: number; sy: number; seed: number }>;
  isWorldSpace: boolean;
} {
  const isPoly = Boolean(params.polygonPoints && params.polygonPoints.length >= 3);
  const maxCells = Math.max(40, params.maxCells ?? 2000);
  const cagePitchL = 1.45;
  const cagePitchW = 1.25;
  const cells: Array<{ x: number; y: number; sx: number; sy: number; seed: number }> = [];

  if (isPoly && params.polygonPoints) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [px, py] of params.polygonPoints) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const spanX = Math.max(1.2, maxX - minX);
    const spanY = Math.max(1.2, maxY - minY);
    let cols = Math.max(1, Math.floor(spanX / cagePitchL));
    let rows = Math.max(1, Math.floor(spanY / cagePitchW));
    if (cols * rows > maxCells) {
      const s = Math.sqrt(maxCells / (cols * rows));
      cols = Math.max(1, Math.floor(cols * s));
      rows = Math.max(1, Math.floor(rows * s));
    }
    const cellL = spanX / cols;
    const cellW = spanY / rows;
    const cageL = Math.max(0.55, cellL - 0.12);
    const cageW = Math.max(0.55, cellW - 0.12);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const cx = minX + (c + 0.5) * cellL;
        const cy = minY + (r + 0.5) * cellW;
        if (pointInPolygon2DCapacity(cx, cy, params.polygonPoints)) {
          cells.push({ x: cx, y: cy, sx: cageL, sy: cageW, seed: (r + c) % 4 });
        }
      }
    }
    return { cells, isWorldSpace: true };
  }

  const safeL = Math.max(1.0, params.length);
  const safeW = Math.max(1.0, params.width);
  let cols = Math.max(1, Math.floor(safeL / cagePitchL));
  let rows = Math.max(1, Math.floor(safeW / cagePitchW));
  if (cols * rows > maxCells) {
    const s = Math.sqrt(maxCells / (cols * rows));
    cols = Math.max(1, Math.floor(cols * s));
    rows = Math.max(1, Math.floor(rows * s));
  }
  const cellL = (safeL - 0.16) / cols;
  const cellW = (safeW - 0.16) / rows;
  const cageL = Math.max(0.55, cellL - 0.1);
  const cageW = Math.max(0.55, cellW - 0.1);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      cells.push({
        x: -safeL / 2 + 0.08 + (c + 0.5) * cellL,
        y: -safeW / 2 + 0.08 + (r + 0.5) * cellW,
        sx: cageL,
        sy: cageW,
        seed: (r + c) % 4,
      });
    }
  }
  return { cells, isWorldSpace: false };
}

export function calculateFloorStackingMetrics(obj: LayoutObject, actualPolygonArea?: number) {
  const fs: FloorStackingConfig = obj.properties.floorStacking || {
    palletLength: 1.2,
    palletWidth: 1.0,
    stackLayers: 3,
    maxStackHeight: obj.height || 4.5,
    aisleAccessFactor: 0.85,
    occupiedPP: 0,
    mheType: 'Forklift Counterbalance' as FloorStackingConfig['mheType'],
  };
  const isPoly = Boolean(obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3);
  const footprintArea = actualPolygonArea ?? Math.max(0, obj.length * obj.width);
  const palletArea = Math.max(0.4, fs.palletLength * fs.palletWidth);
  const stackLayers = Math.max(1, Math.round(fs.stackLayers || 1));

  let usableArea = 0;
  let aisleAreaSqm = 0;
  let palletsPerLayer = 0;
  let effectiveAccessRatio = Math.min(1, Math.max(0.1, fs.aisleAccessFactor || 0.85));

  if (fs.aisleMode === 'aisle_layout') {
    const plan = computeFloorStackFootprintPlan({
      length: obj.length,
      width: obj.width,
      palletLength: fs.palletLength,
      palletWidth: fs.palletWidth,
      aisleMode: 'aisle_layout',
      palletGap: fs.palletGap ?? 0.1,
      internalAisleWidth: fs.internalAisleWidth ?? 0,
      rowsPerBlock: fs.rowsPerBlock ?? 2,
      aisleOrientation: fs.aisleOrientation ?? 'horizontal',
      polygonPoints: isPoly ? obj.polygonPoints : undefined,
    });
    palletsPerLayer = plan.palletsPerLayer;
    aisleAreaSqm = plan.internalAisleAreaSqm;
    usableArea = plan.usableAreaSqm;
    effectiveAccessRatio = footprintArea > 0 ? Number(Math.min(1, (palletsPerLayer * palletArea) / footprintArea).toFixed(2)) : 0;
  } else {
    usableArea = Number((footprintArea * effectiveAccessRatio).toFixed(2));
    aisleAreaSqm = Number(Math.max(0, footprintArea - usableArea).toFixed(2));
    const maxPhysicalRect = isPoly
      ? Infinity
      : Math.max(1, Math.floor((obj.length + 1e-6) / Math.max(0.4, fs.palletLength || 1.2))) *
        Math.max(1, Math.floor((obj.width + 1e-6) / Math.max(0.4, fs.palletWidth || 1.0)));
    palletsPerLayer = Math.min(maxPhysicalRect, Math.floor(usableArea / palletArea));
  }

  const totalPP = Math.max(0, palletsPerLayer * stackLayers);
  const occupiedPP = Math.min(totalPP, Math.max(0, Math.round(fs.occupiedPP || 0)));
  const availablePP = Math.max(0, totalPP - occupiedPP);
  const effectiveHeight = Math.min(obj.height || fs.maxStackHeight, fs.maxStackHeight);
  const storageVolumeCbm = usableArea * effectiveHeight;

  return {
    footprintArea,
    usableArea,
    aisleAreaSqm,
    effectiveAccessRatio,
    palletsPerLayer,
    stackLayers,
    totalPP,
    occupiedPP,
    availablePP,
    storageVolumeCbm,
  };
}

export function calculateMezzanineMetrics(obj: LayoutObject, actualPolygonArea?: number) {
  const mz: MezzanineConfig = obj.properties.mezzanine || {
    mezzanineType: obj.objectType === 'mezzanine_type2' ? 2 : 1,
    elevation: 2.5,
    frameHeight: 2.4,
    upperHeight: 2.8,
    underFunction: 'storage',
    underStorageType: 'Floor Stacking',
    upperStorageType: 'Steel Shelving',
    underUsableGround: true,
    underPP: 0,
    upperPP: 0,
    occupiedUnderPP: 0,
    occupiedUpperPP: 0,
  };
  const footprintArea = actualPolygonArea ?? Math.max(0, obj.length * obj.width);
  const upperFloorArea = footprintArea;
  const underFloorArea = mz.underUsableGround ? footprintArea : 0;
  const underCap = mz.underUsableGround && mz.underFunction === 'storage' ? Math.max(0, Math.round(mz.underPP || 0)) : 0;
  const upperCap = Math.max(0, Math.round(mz.upperPP || 0));
  const totalPP = underCap + upperCap;
  const occUnder = Math.min(underCap, Math.max(0, Math.round(mz.occupiedUnderPP || 0)));
  const occUpper = Math.min(upperCap, Math.max(0, Math.round(mz.occupiedUpperPP || 0)));
  const occupiedPP = Math.min(totalPP, occUnder + occUpper);
  const availablePP = Math.max(0, totalPP - occupiedPP);
  return {
    ...mz,
    footprintArea,
    upperFloorArea,
    underFloorArea,
    totalPP,
    occupiedPP,
    availablePP,
    upperVolumeCbm: upperFloorArea * mz.upperHeight,
    underVolumeCbm: underFloorArea * mz.frameHeight,
  };
}

export function calculateBillingAmount(params: {
  billingMethod: BillingMethod;
  billingPeriod: BillingPeriod;
  contractRate: number;
  contractedCapacity: number;
  actualCapacity?: number;
  reservedCapacity?: number;
  minimumCharge?: number;
  fixedBilling?: boolean;
}): { monthlyEquivalent: number; periodAmount: number } {
  const billableQty = params.fixedBilling
    ? params.contractedCapacity
    : Math.max(
        params.contractedCapacity,
        params.reservedCapacity || 0,
        params.actualCapacity || 0
      );

  let periodAmount = 0;
  if (params.billingMethod === 'fixed') {
    periodAmount = params.contractRate;
  } else {
    periodAmount = billableQty * params.contractRate;
  }

  if (params.minimumCharge && periodAmount < params.minimumCharge) {
    periodAmount = params.minimumCharge;
  }

  let monthlyEquivalent = periodAmount;
  if (params.billingPeriod === 'daily') monthlyEquivalent = periodAmount * 30;
  if (params.billingPeriod === 'weekly') monthlyEquivalent = periodAmount * 4.33;

  return {
    monthlyEquivalent: Math.round(monthlyEquivalent * 100) / 100,
    periodAmount: Math.round(periodAmount * 100) / 100,
  };
}

export function calculateAllocationBilling(alloc: CustomerAllocation) {
  return calculateBillingAmount({
    billingMethod: alloc.billingMethod,
    billingPeriod: alloc.billingPeriod,
    contractRate: alloc.contractRate,
    contractedCapacity: alloc.contractedCapacity,
    actualCapacity: alloc.actualCapacity,
    reservedCapacity: alloc.reservedCapacity,
    minimumCharge: alloc.minimumCharge,
    fixedBilling: alloc.fixedBilling,
  });
}

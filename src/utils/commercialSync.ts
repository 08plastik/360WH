import {
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateNestainerMetrics,
  calculateSprRackMetrics,
} from '../engine/capacity';
import {
  computeBBox,
  isAisleObject,
  isOperationalObject,
  isRackObject,
  isStorageObject,
  isStructuralExclusion,
  objectToPolygon,
  pointInPolygon,
  polygonArea,
} from '../engine/geometry';
import {
  BillingMethod,
  BillingPeriod,
  Building,
  Customer,
  CustomerAllocation,
  CustomerPresentation,
  Floor,
  KaizenProject,
  LayoutObject,
  LayoutSimulation,
  LayoutVersion,
  MheType,
  Point2D,
  SalesOpportunity,
  Site,
  StorageType,
  Warehouse,
} from '../types/warehouse';

export type LayoutZoneSyncState = 'new' | 'out_of_sync' | 'synced';

export interface LayoutZoneSyncCandidate {
  obj: LayoutObject;
  siteId: string;
  siteCode: string;
  siteName: string;
  warehouseId: string;
  warehouseCode: string;
  floorId: string;
  floorName: string;
  polygonPoints: Point2D[];
  areaSqm: number;
  totalPP: number;
  inferredStorageType: StorageType;
  customer?: Customer;
  linkedAllocation?: CustomerAllocation;
  syncState: LayoutZoneSyncState;
  visualSummary?: CustomerZoneVisualSummary;
}

export interface CustomerZoneVisualSummary {
  childObjects: LayoutObject[];
  childCount: number;
  storageSqm: number;
  aisleSqm: number;
  stagingSqm: number;
  otherSqm: number;
  totalPP: number;
  occupiedPP: number;
  availablePP: number;
  maxStackLayers: number;
}

export interface InternalZoneLayoutConfig {
  stackLayers: number;
  palletLength: number;
  palletWidth: number;
  aisleWidth: number;
  stagingDepth: number;
  occupiedPct: number;
}

export interface SiteCascadeDeleteIds {
  siteId: string;
  warehouseIds: string[];
  buildingIds: string[];
  floorIds: string[];
  layoutObjectIds: string[];
  layoutVersionIds: string[];
  layoutSimulationIds: string[];
  allocationIds: string[];
  salesOpportunityIds: string[];
  kaizenProjectIds: string[];
  presentationIds: string[];
}

export interface CustomerCascadeDeleteIds {
  customerId: string;
  allocationIds: string[];
  presentationIds: string[];
  affectedLayoutObjectIds: string[];
  affectedSalesOpportunityIds: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function inferStorageTypeFromObject(obj: LayoutObject): StorageType {
  if (isRackObject(obj.objectType)) return 'SPR';
  if (obj.objectType === 'steel_shelving') return 'Steel Shelving';
  if (obj.objectType === 'nestainer') return 'Nestainer';
  if (obj.objectType === 'ac_room') return 'AC Room';
  if (obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2') return 'Mezzanine';
  if (obj.objectType === 'floor_stacking') return 'Floor Stacking';
  return 'Floor Stacking';
}

export function getObjectCapacityPP(
  obj: LayoutObject,
  areaSqm?: number
): { totalPP: number; occupiedPP: number; availablePP: number } {
  if (isRackObject(obj.objectType)) {
    const m = calculateSprRackMetrics(obj);
    return { totalPP: m.totalPP, occupiedPP: m.occupiedPP, availablePP: m.availablePP };
  }
  if (obj.objectType === 'floor_stacking') {
    const m = calculateFloorStackingMetrics(obj, areaSqm);
    return { totalPP: m.totalPP, occupiedPP: m.occupiedPP, availablePP: m.availablePP };
  }
  if (obj.objectType === 'nestainer') {
    const m = calculateNestainerMetrics(obj);
    return { totalPP: m.totalPP, occupiedPP: m.occupiedPP, availablePP: m.availablePP };
  }
  if (obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2') {
    const m = calculateMezzanineMetrics(obj, areaSqm);
    return { totalPP: m.totalPP, occupiedPP: m.occupiedPP, availablePP: m.availablePP };
  }
  return { totalPP: 0, occupiedPP: 0, availablePP: 0 };
}

/**
 * Returns true if a 2D LayoutObject represents a commercially syncable zone
 * (a Customer Zone, Mezzanine 1/2, AC Room, customer-assigned zone/storage/room, or an
 * occupied/reserved storage/custom block drawn on the floor that is not an internal visual
 * child inside a same-elevation parent customer_area).
 */
export function isSyncableLayoutZone(obj: LayoutObject, allFloorObjects: LayoutObject[]): boolean {
  if (obj.visible === false) return false;
  if (isStructuralExclusion(obj) || isAisleObject(obj.objectType) || obj.objectType === 'restricted_area') {
    return false;
  }
  if (obj.objectType === 'customer_area') return true;

  const isStandaloneStructureOrRoom =
    obj.objectType === 'mezzanine_type1' ||
    obj.objectType === 'mezzanine_type2' ||
    obj.objectType === 'ac_room';

  if (!isStandaloneStructureOrRoom) {
    if (obj.properties.parentZoneId) {
      const parent = allFloorObjects.find(
        (p) => p.id === obj.properties.parentZoneId && p.objectType === 'customer_area'
      );
      if (parent && (!obj.customerId || obj.customerId === parent.customerId)) {
        return false;
      }
    }

    const objZ = Number(obj.z) || 0;
    const parentZones = allFloorObjects.filter(
      (p) => p.visible !== false && p.objectType === 'customer_area' && p.id !== obj.id
    );
    for (const pz of parentZones) {
      const pzZ = Number(pz.z) || 0;
      // Only suppress as an internal visual child when at the same elevation and not assigned to a different customer
      if (Math.abs(objZ - pzZ) >= 1.0) continue;
      if (obj.customerId && pz.customerId && obj.customerId !== pz.customerId) continue;
      if (obj.customerId && !pz.customerId) continue;
      const poly = objectToPolygon(pz, 0);
      if (pointInPolygon([obj.x, obj.y], poly)) {
        return false;
      }
    }
  }

  if (obj.customerId) return true;
  if (
    (isStorageObject(obj) || isStandaloneStructureOrRoom || obj.objectType === 'custom_object') &&
    (obj.status === 'occupied' || obj.status === 'reserved')
  ) {
    return true;
  }
  return false;
}

/**
 * Summarizes all visual internal sub-objects (pallets/floor stacking, racks, forklift aisles,
 * staging areas) located inside a customer_area lease boundary without altering its fixed area.
 */
export function summarizeCustomerZoneVisualLayout(
  parentZone: LayoutObject,
  floorObjects: LayoutObject[]
): CustomerZoneVisualSummary {
  const parentPoly = objectToPolygon(parentZone, 0);
  const parentBBox = computeBBox(parentPoly);
  const parentZ = Number(parentZone.z) || 0;

  const childObjects = floorObjects.filter((obj) => {
    if (obj.id === parentZone.id || obj.visible === false) return false;
    if (
      obj.objectType === 'customer_area' ||
      obj.objectType === 'mezzanine_type1' ||
      obj.objectType === 'mezzanine_type2' ||
      obj.objectType === 'ac_room' ||
      isStructuralExclusion(obj)
    ) {
      return false;
    }
    if (obj.properties.parentZoneId === parentZone.id) return true;
    const objZ = Number(obj.z) || 0;
    if (Math.abs(objZ - parentZ) >= 1.0) return false;
    if (obj.customerId && parentZone.customerId && obj.customerId !== parentZone.customerId) {
      return false;
    }
    if (
      obj.x >= parentBBox.minX - 1e-4 &&
      obj.x <= parentBBox.maxX + 1e-4 &&
      obj.y >= parentBBox.minY - 1e-4 &&
      obj.y <= parentBBox.maxY + 1e-4 &&
      pointInPolygon([obj.x, obj.y], parentPoly)
    ) {
      return true;
    }
    return false;
  });

  let storageSqm = 0;
  let aisleSqm = 0;
  let stagingSqm = 0;
  let otherSqm = 0;
  let totalPP = 0;
  let occupiedPP = 0;
  let availablePP = 0;
  let maxStackLayers = 0;

  for (const child of childObjects) {
    const area = polygonArea(objectToPolygon(child, 0));
    if (isStorageObject(child)) {
      storageSqm += area;
      const cap = getObjectCapacityPP(child, area);
      totalPP += cap.totalPP;
      occupiedPP += cap.occupiedPP;
      availablePP += cap.availablePP;
      if (child.objectType === 'floor_stacking') {
        const layers = child.properties.floorStacking?.stackLayers || 1;
        if (layers > maxStackLayers) maxStackLayers = layers;
      }
    } else if (isAisleObject(child.objectType)) {
      aisleSqm += area;
    } else if (
      child.objectType === 'staging_area' ||
      child.objectType === 'inbound' ||
      child.objectType === 'outbound' ||
      child.objectType === 'packing_area'
    ) {
      stagingSqm += area;
    } else if (isOperationalObject(child)) {
      otherSqm += area;
    } else {
      otherSqm += area;
    }
  }

  return {
    childObjects,
    childCount: childObjects.length,
    storageSqm: round2(storageSqm),
    aisleSqm: round2(aisleSqm),
    stagingSqm: round2(stagingSqm),
    otherSqm: round2(otherSqm),
    totalPP,
    occupiedPP,
    availablePP,
    maxStackLayers,
  };
}

/**
 * Finds all commercially syncable zones drawn in the 2D Layout Editor across all sites,
 * matching them against existing Customers & Allocations so users can sync them in 1 click.
 */
export function findLayoutZonesForSync(params: {
  layoutObjects: LayoutObject[];
  allocations: CustomerAllocation[];
  customers: Customer[];
  floors: Floor[];
  warehouses: Warehouse[];
  sites: Site[];
  siteFilter?: string;
}): LayoutZoneSyncCandidate[] {
  const { layoutObjects, allocations, customers, floors, warehouses, sites, siteFilter } = params;
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const whMap = new Map(warehouses.map((w) => [w.id, w]));
  const floorMap = new Map(floors.map((f) => [f.id, f]));
  const custMap = new Map(customers.map((c) => [c.id, c]));

  const objsByFloor = new Map<string, LayoutObject[]>();
  for (const o of layoutObjects) {
    let arr = objsByFloor.get(o.floorId);
    if (!arr) {
      arr = [];
      objsByFloor.set(o.floorId, arr);
    }
    arr.push(o);
  }

  const results: LayoutZoneSyncCandidate[] = [];

  for (const obj of layoutObjects) {
    const flr = floorMap.get(obj.floorId);
    if (!flr) continue;
    const effectiveSiteId = flr.siteId || obj.siteId;
    const effectiveWhId = flr.warehouseId || obj.warehouseId;
    if (siteFilter && siteFilter !== 'ALL' && effectiveSiteId !== siteFilter) continue;

    const floorObjs = objsByFloor.get(obj.floorId) || [];
    if (!isSyncableLayoutZone(obj, floorObjs)) continue;

    const wh = whMap.get(effectiveWhId) || whMap.get(obj.warehouseId);
    const site = siteMap.get(effectiveSiteId) || siteMap.get(obj.siteId);
    if (!wh || !site) continue;

    const poly = objectToPolygon(obj, 0).map(([x, y]) => [round2(x), round2(y)] as Point2D);
    const areaSqm = round2(polygonArea(poly));
    const visualSummary =
      obj.objectType === 'customer_area'
        ? summarizeCustomerZoneVisualLayout(obj, floorObjs)
        : undefined;
    const directCap = getObjectCapacityPP(obj, areaSqm);
    const totalPP = visualSummary ? visualSummary.totalPP : directCap.totalPP;

    let customer = obj.customerId ? custMap.get(obj.customerId) : undefined;
    if (!customer) {
      const lowerName = obj.name.trim().toLowerCase();
      customer = customers.find(
        (c) =>
          c.code.toLowerCase() === lowerName ||
          c.name.toLowerCase() === lowerName ||
          (lowerName.length >= 3 && c.name.toLowerCase().includes(lowerName))
      );
    }

    const linkedAllocation =
      allocations.find((a) => a.sourceObjectId === obj.id) ||
      allocations.find(
        (a) =>
          a.floorId === obj.floorId &&
          a.zoneName.trim().toLowerCase() === obj.name.trim().toLowerCase() &&
          (!customer || a.customerId === customer.id)
      );

    let syncState: LayoutZoneSyncState = 'new';
    if (linkedAllocation) {
      const allocArea = round2(polygonArea(linkedAllocation.polygonPoints || []));
      const areaDiff = Math.abs(allocArea - areaSqm);
      const customerMismatch = Boolean(obj.customerId && linkedAllocation.customerId !== obj.customerId);
      syncState = areaDiff > 0.5 || customerMismatch ? 'out_of_sync' : 'synced';
    }

    results.push({
      obj,
      siteId: site.id,
      siteCode: site.code,
      siteName: site.name,
      warehouseId: wh.id,
      warehouseCode: wh.code,
      floorId: flr.id,
      floorName: flr.name,
      polygonPoints: poly,
      areaSqm,
      totalPP,
      inferredStorageType: inferStorageTypeFromObject(obj),
      customer,
      linkedAllocation,
      syncState,
      visualSummary,
    });
  }

  return results;
}

export function buildAllocationFromLayoutObject(params: {
  obj: LayoutObject;
  floor: Floor;
  customerId: string;
  existingAllocation?: CustomerAllocation;
  billingMethod?: BillingMethod;
  billingPeriod?: BillingPeriod;
  contractRate?: number;
  contractedCapacity?: number;
  fixedBilling?: boolean;
  projectName?: string;
  status?: CustomerAllocation['status'];
  picName?: string;
  floorObjects?: LayoutObject[];
}): CustomerAllocation {
  const { obj, floor, customerId, existingAllocation, floorObjects = [] } = params;
  const poly = objectToPolygon(obj, 0).map(([x, y]) => [round2(x), round2(y)] as Point2D);
  const areaSqm = round2(polygonArea(poly));
  const visualSummary =
    obj.objectType === 'customer_area'
      ? summarizeCustomerZoneVisualLayout(obj, floorObjects)
      : undefined;
  const directCap = getObjectCapacityPP(obj, areaSqm);

  const billingMethod: BillingMethod =
    params.billingMethod || existingAllocation?.billingMethod || 'm2';
  const billingPeriod: BillingPeriod =
    params.billingPeriod || existingAllocation?.billingPeriod || 'monthly';
  const fixedBilling =
    params.fixedBilling !== undefined
      ? params.fixedBilling
      : existingAllocation?.fixedBilling !== undefined
        ? existingAllocation.fixedBilling
        : billingMethod === 'm2' || billingMethod === 'fixed';

  const defaultCapacity =
    billingMethod === 'PP'
      ? Math.max(1, visualSummary ? visualSummary.totalPP : directCap.totalPP || Math.round(areaSqm / 2))
      : billingMethod === 'm3'
        ? round2(areaSqm * Math.max(1, obj.height || floor.height))
        : billingMethod === 'fixed'
          ? 1
          : areaSqm;

  const contractedCapacity =
    params.contractedCapacity !== undefined && params.contractedCapacity > 0
      ? round2(params.contractedCapacity)
      : existingAllocation?.contractedCapacity || defaultCapacity;

  const actualCapacity =
    billingMethod === 'PP'
      ? visualSummary
        ? visualSummary.occupiedPP || visualSummary.totalPP
        : directCap.occupiedPP || directCap.totalPP
      : billingMethod === 'm3'
        ? round2(areaSqm * Math.max(1, obj.height || floor.height))
        : areaSqm;

  const contractRate =
    params.contractRate !== undefined
      ? params.contractRate
      : existingAllocation?.contractRate ?? (billingMethod === 'PP' ? 185000 : 135000);

  const derivedStatus: CustomerAllocation['status'] =
    params.status ||
    existingAllocation?.status ||
    (obj.status === 'reserved' ? 'reserved' : 'active');

  const today = new Date().toISOString().slice(0, 10);
  const nextYear = `${new Date().getFullYear() + 1}-${today.slice(5)}`;
  const handlingMethod: MheType =
    existingAllocation?.handlingMethod ||
    obj.properties.floorStacking?.mheType ||
    'Reach Truck';

  const canReuseExistingId =
    Boolean(existingAllocation?.id) && existingAllocation!.customerId === customerId;
  const inferredType = inferStorageTypeFromObject(obj);
  const resolvedHeight =
    obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2'
      ? obj.properties.mezzanine?.upperHeight || obj.height || 3.2
      : obj.height || floor.height || 6;

  return {
    id: canReuseExistingId
      ? existingAllocation!.id
      : `alloc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    customerId,
    projectName: (params.projectName || existingAllocation?.projectName || `${obj.name} Lease`).slice(0, 120),
    siteId: floor.siteId,
    warehouseId: floor.warehouseId,
    buildingId: floor.buildingId,
    floorId: floor.id,
    zoneName: (obj.name.trim() || inferredType).slice(0, 80),
    storageType:
      obj.objectType === 'mezzanine_type1' ||
      obj.objectType === 'mezzanine_type2' ||
      obj.objectType === 'ac_room'
        ? inferredType
        : existingAllocation?.storageType || inferredType,
    handlingMethod,
    billingMethod,
    contractRate: Math.max(0, Number(contractRate) || 0),
    billingPeriod,
    contractedCapacity: Math.max(0, Number(contractedCapacity) || 0),
    actualCapacity: Math.max(0, Number(actualCapacity) || 0),
    reservedCapacity: Math.max(0, Number(existingAllocation?.reservedCapacity ?? contractedCapacity) || 0),
    effectiveHeight: Math.min(60, Math.max(0.5, Number(resolvedHeight) || 6)),
    polygonPoints: poly,
    status: derivedStatus,
    startDate: existingAllocation?.startDate || today,
    endDate: existingAllocation?.endDate || nextYear,
    picName: params.picName || existingAllocation?.picName || 'Commercial PIC',
    sourceObjectId: obj.id,
    fixedBilling,
  };
}

/**
 * Generates neatly fitted, non-overlapping internal visual layout objects
 * (2-stack Floor Stacking + Forklift Aisle + Staging Area) strictly inside a parent Customer Zone
 * (e.g., Marubeni fixed 500 m² leased zone) so users can customize storage visually while
 * keeping commercial billing locked to the parent zone's fixed contracted area.
 */
export function generateCustomerZoneInternalLayout(
  parentZone: LayoutObject,
  config: InternalZoneLayoutConfig
): LayoutObject[] {
  const poly = objectToPolygon(parentZone, 0);
  const bb = computeBBox(poly);
  const margin = 0.2;
  const minX = bb.minX + margin;
  const maxX = bb.maxX - margin;
  const minY = bb.minY + margin;
  const maxY = bb.maxY - margin;
  const innerLen = Math.max(1, maxX - minX);
  const innerWid = Math.max(1, maxY - minY);

  const stackLayers = Math.max(1, Math.min(8, Math.round(config.stackLayers || 2)));
  const palletLength = Math.max(0.5, Number(config.palletLength) || 1.2);
  const palletWidth = Math.max(0.5, Number(config.palletWidth) || 1.0);
  const palletHeightPerLayer = 1.45;
  const stackHeight = round2(Math.min(parentZone.height || 8, stackLayers * palletHeightPerLayer));
  const occupiedPct = Math.max(0, Math.min(100, Number(config.occupiedPct ?? 85)));

  const stagingDepth = Math.min(
    Math.max(0, Number(config.stagingDepth) || 0),
    round2(innerWid * 0.35)
  );
  const aisleWidth = Math.min(
    Math.max(0, Number(config.aisleWidth) || 0),
    round2(innerWid * 0.35)
  );

  const created: LayoutObject[] = [];
  const stamp = Date.now().toString(36);
  const prefix = parentZone.name.slice(0, 28);

  let workMaxY = maxY;
  if (stagingDepth >= 1.0 && innerWid - stagingDepth >= 2.5) {
    const stY = round2(maxY - stagingDepth / 2);
    created.push({
      id: `obj-${stamp}-stg`,
      siteId: parentZone.siteId,
      warehouseId: parentZone.warehouseId,
      buildingId: parentZone.buildingId,
      floorId: parentZone.floorId,
      objectType: 'staging_area',
      name: `${prefix} Staging`,
      x: round2((minX + maxX) / 2),
      y: stY,
      z: parentZone.z || 0,
      length: round2(innerLen),
      width: round2(stagingDepth),
      height: 0.12,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      customerId: parentZone.customerId,
      visible: true,
      properties: {
        parentZoneId: parentZone.id,
        notes: `Internal staging inside ${parentZone.name}`,
      },
    });
    workMaxY = round2(maxY - stagingDepth - 0.1);
  }

  const remainingWid = Math.max(1, workMaxY - minY);
  const mheForAisle: MheType = aisleWidth >= 3.7 ? 'Forklift Counterbalance' : 'Reach Truck';

  const makeFloorStack = (
    idSuffix: string,
    label: string,
    cx: number,
    cy: number,
    len: number,
    wid: number
  ): LayoutObject => {
    const baseObj: LayoutObject = {
      id: `obj-${stamp}-${idSuffix}`,
      siteId: parentZone.siteId,
      warehouseId: parentZone.warehouseId,
      buildingId: parentZone.buildingId,
      floorId: parentZone.floorId,
      objectType: 'floor_stacking',
      name: label,
      x: round2(cx),
      y: round2(cy),
      z: parentZone.z || 0,
      length: round2(Math.max(0.8, len)),
      width: round2(Math.max(0.8, wid)),
      height: stackHeight,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'occupied',
      customerId: parentZone.customerId,
      visible: true,
      properties: {
        parentZoneId: parentZone.id,
        floorStacking: {
          palletLength,
          palletWidth,
          maxStackHeight: stackHeight,
          stackLayers,
          aisleAccessFactor: 0.92,
          occupiedPP: 0,
          mheType: mheForAisle,
        },
      },
    };
    const metrics = calculateFloorStackingMetrics(baseObj, baseObj.length * baseObj.width);
    baseObj.properties.floorStacking!.occupiedPP = Math.round((metrics.totalPP * occupiedPct) / 100);
    return baseObj;
  };

  if (aisleWidth >= 1.2 && remainingWid - aisleWidth >= 3.2) {
    const storageTotalWid = remainingWid - aisleWidth - 0.2;
    const topBlockWid = round2(storageTotalWid / 2);
    const botBlockWid = round2(storageTotalWid - topBlockWid);

    const topY = round2(minY + topBlockWid / 2);
    const aisleY = round2(minY + topBlockWid + 0.1 + aisleWidth / 2);
    const botY = round2(minY + topBlockWid + 0.1 + aisleWidth + 0.1 + botBlockWid / 2);

    created.push(
      makeFloorStack(
        'fs-a',
        `${prefix} Pallet ${stackLayers}L-A`,
        (minX + maxX) / 2,
        topY,
        innerLen,
        topBlockWid
      )
    );
    created.push({
      id: `obj-${stamp}-aisle`,
      siteId: parentZone.siteId,
      warehouseId: parentZone.warehouseId,
      buildingId: parentZone.buildingId,
      floorId: parentZone.floorId,
      objectType: aisleWidth >= 3.7 ? 'counterbalance_aisle' : 'reach_truck_aisle',
      name: `${prefix} Forklift Aisle`,
      x: round2((minX + maxX) / 2),
      y: aisleY,
      z: parentZone.z || 0,
      length: round2(innerLen),
      width: round2(aisleWidth),
      height: 0.05,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      customerId: parentZone.customerId,
      visible: true,
      properties: {
        parentZoneId: parentZone.id,
        aisle: {
          mheType: mheForAisle,
          direction: 'two_way',
          isPedestrian: false,
          isTurningArea: false,
        },
      },
    });
    created.push(
      makeFloorStack(
        'fs-b',
        `${prefix} Pallet ${stackLayers}L-B`,
        (minX + maxX) / 2,
        botY,
        innerLen,
        botBlockWid
      )
    );
  } else if (aisleWidth >= 1.2 && remainingWid - aisleWidth >= 1.6) {
    const blockWid = round2(remainingWid - aisleWidth - 0.1);
    created.push(
      makeFloorStack(
        'fs-a',
        `${prefix} Pallet ${stackLayers}L`,
        (minX + maxX) / 2,
        minY + blockWid / 2,
        innerLen,
        blockWid
      )
    );
    created.push({
      id: `obj-${stamp}-aisle`,
      siteId: parentZone.siteId,
      warehouseId: parentZone.warehouseId,
      buildingId: parentZone.buildingId,
      floorId: parentZone.floorId,
      objectType: aisleWidth >= 3.7 ? 'counterbalance_aisle' : 'reach_truck_aisle',
      name: `${prefix} Forklift Aisle`,
      x: round2((minX + maxX) / 2),
      y: round2(minY + blockWid + 0.1 + aisleWidth / 2),
      z: parentZone.z || 0,
      length: round2(innerLen),
      width: round2(aisleWidth),
      height: 0.05,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      customerId: parentZone.customerId,
      visible: true,
      properties: {
        parentZoneId: parentZone.id,
        aisle: {
          mheType: mheForAisle,
          direction: 'two_way',
          isPedestrian: false,
          isTurningArea: false,
        },
      },
    });
  } else {
    created.push(
      makeFloorStack(
        'fs-a',
        `${prefix} Pallet ${stackLayers}L`,
        (minX + maxX) / 2,
        (minY + workMaxY) / 2,
        innerLen,
        remainingWid
      )
    );
  }

  return created;
}

/**
 * Collects all dependent entity IDs belonging to a site for atomic cascade deletion.
 */
export function collectSiteCascadeDeleteIds(
  siteId: string,
  state: {
    warehouses: Warehouse[];
    buildings: Building[];
    floors: Floor[];
    layoutObjects: LayoutObject[];
    layoutVersions: LayoutVersion[];
    layoutSimulations?: LayoutSimulation[];
    allocations: CustomerAllocation[];
    salesOpportunities: SalesOpportunity[];
    kaizenProjects: KaizenProject[];
    presentations: CustomerPresentation[];
  }
): SiteCascadeDeleteIds {
  const warehouseIds = state.warehouses.filter((w) => w.siteId === siteId).map((w) => w.id);
  const whSet = new Set(warehouseIds);
  const buildingIds = state.buildings
    .filter((b) => b.siteId === siteId || whSet.has(b.warehouseId))
    .map((b) => b.id);
  const bldSet = new Set(buildingIds);
  const floorIds = state.floors
    .filter((f) => f.siteId === siteId || whSet.has(f.warehouseId) || bldSet.has(f.buildingId))
    .map((f) => f.id);
  const flrSet = new Set(floorIds);

  return {
    siteId,
    warehouseIds,
    buildingIds,
    floorIds,
    layoutObjectIds: state.layoutObjects
      .filter((o) => o.siteId === siteId || whSet.has(o.warehouseId) || flrSet.has(o.floorId))
      .map((o) => o.id),
    layoutVersionIds: state.layoutVersions
      .filter((v) => v.siteId === siteId || whSet.has(v.warehouseId) || flrSet.has(v.floorId))
      .map((v) => v.id),
    layoutSimulationIds: (state.layoutSimulations || [])
      .filter((s) => s.siteId === siteId || whSet.has(s.warehouseId) || flrSet.has(s.floorId))
      .map((s) => s.id),
    allocationIds: state.allocations
      .filter((a) => a.siteId === siteId || whSet.has(a.warehouseId) || flrSet.has(a.floorId))
      .map((a) => a.id),
    salesOpportunityIds: state.salesOpportunities
      .filter((o) => o.siteId === siteId || whSet.has(o.warehouseId))
      .map((o) => o.id),
    kaizenProjectIds: state.kaizenProjects
      .filter((k) => k.siteId === siteId || whSet.has(k.warehouseId))
      .map((k) => k.id),
    presentationIds: state.presentations
      .filter((p) => p.siteId === siteId || whSet.has(p.warehouseId) || flrSet.has(p.floorId))
      .map((p) => p.id),
  };
}

/**
 * Collects all dependent records referencing a customer for safe cascade deletion & unassignment.
 */
export function collectCustomerCascadeDeleteIds(
  customerId: string,
  state: {
    allocations: CustomerAllocation[];
    presentations: CustomerPresentation[];
    layoutObjects: LayoutObject[];
    salesOpportunities: SalesOpportunity[];
  }
): CustomerCascadeDeleteIds {
  return {
    customerId,
    allocationIds: state.allocations.filter((a) => a.customerId === customerId).map((a) => a.id),
    presentationIds: state.presentations.filter((p) => p.customerId === customerId).map((p) => p.id),
    affectedLayoutObjectIds: state.layoutObjects.filter((o) => o.customerId === customerId).map((o) => o.id),
    affectedSalesOpportunityIds: state.salesOpportunities
      .filter((o) => o.customerId === customerId)
      .map((o) => o.id),
  };
}

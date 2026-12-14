import {
  calculateAllocationBilling,
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateNestainerMetrics,
  calculateShelvingMetrics,
  calculateSprRackMetrics,
} from '../engine/capacity';
import {
  computeBBox,
  isRackObject,
  objectToPolygon,
  pointInPolygon,
  polygonArea,
} from '../engine/geometry';

const BOUNDARY_EPS = 1e-4;
import {
  AreaBreakdownResult,
  Building,
  CustomerAllocation,
  Floor,
  LayoutObject,
  SalesOpportunity,
  Site,
  StorageType,
  Warehouse,
} from '../types/warehouse';

export interface ExecutiveDashboardFilterInput {
  sites: Site[];
  warehouses: Warehouse[];
  buildings: Building[];
  floors: Floor[];
  objects: LayoutObject[];
  floorBreakdowns: Record<string, AreaBreakdownResult>;
  allocations: CustomerAllocation[];
  salesOpportunities: SalesOpportunity[];
  customersCountTotal: number;
  portfolioSiteFilter: string; // 'ALL' or siteId
  filterStorageType: string; // 'all' or StorageType
  filterCustomer: string; // 'all' or customerId
}

export interface SiteMetricRow {
  code: string;
  siteId: string;
  Gross_m2: number;
  NetUsable_m2: number;
  Available_m2: number;
  Footprint_m2: number;
  TotalPP: number;
  OccupiedPP: number;
  AvailablePP: number;
}

export interface ExecutiveDashboardMetrics {
  isFiltered: boolean;
  isStorageFiltered: boolean;
  isCustomerFiltered: boolean;
  totalSitesInScope: number;
  totalWarehousesInScope: number;
  matchedSitesCount: number;
  matchedWarehousesCount: number;
  buildingCount: number;
  floorCount: number;

  // Building physical scale (always anchored to floors in site scope)
  gross: number;
  netUsable: number;

  // Active metrics (unfiltered = full floorBreakdown totals; filtered = matched slice)
  operational: number;
  aisle: number;
  storage: number;
  availableArea: number;
  occupiedArea: number;
  filteredFootprintArea: number;

  totalPP: number;
  occupiedPP: number;
  reservedPP: number;
  blockedPP: number;
  availablePP: number;

  totalCbm: number;
  availCbm: number;
  occCbm: number;

  sprPP: number;
  fsPP: number;
  nestPP: number;
  mezzPP: number;

  utilizationPct: number;
  contractedMonthlyRevenue: number;
  pipelinePotential: number;
  customerCount: number;
  activeAllocationCount: number;

  siteRows: SiteMetricRow[];
}

export function inferDashboardStorageType(obj: LayoutObject): StorageType | null {
  if (isRackObject(obj.objectType)) return 'SPR';
  if (obj.objectType === 'floor_stacking') return 'Floor Stacking';
  if (obj.objectType === 'nestainer') return 'Nestainer';
  if (obj.objectType === 'steel_shelving') return 'Steel Shelving';
  if (obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2') {
    return 'Mezzanine';
  }
  if (obj.objectType === 'ac_room' && obj.properties.room?.usageFunction === 'storage') {
    return 'AC Room';
  }
  return null;
}

interface ResolvedObjectMetrics {
  storageType: StorageType;
  footprintArea: number;
  availArea: number;
  occupiedArea: number;
  totalPP: number;
  occupiedPP: number;
  reservedPP: number;
  blockedPP: number;
  availablePP: number;
  storageVolumeCbm: number;
  occupiedVolumeCbm: number;
  availableVolumeCbm: number;
}

function resolveStorageObjectMetrics(
  obj: LayoutObject,
  breakdown?: AreaBreakdownResult
): ResolvedObjectMetrics | null {
  const storageType = inferDashboardStorageType(obj);
  if (!storageType) return null;

  const calc = breakdown?.objectCalculations.find((c) => c.objectId === obj.id);
  const rawArea =
    obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3
      ? polygonArea(obj.polygonPoints)
      : Math.max(0, obj.length * obj.width);
  const footprintArea = calc ? calc.footprintArea : rawArea;

  let totalPP = 0;
  let occupiedPP = 0;
  let reservedPP = 0;
  let blockedPP = 0;
  let availablePP = 0;
  let storageVolumeCbm = 0;
  let occupiedVolumeCbm = 0;

  if (storageType === 'SPR') {
    const spr = calculateSprRackMetrics(obj);
    totalPP = spr.totalPP;
    occupiedPP = spr.occupiedPP;
    reservedPP = spr.reservedPP;
    blockedPP = spr.blockedPP;
    availablePP = spr.availablePP;
    storageVolumeCbm = spr.storageVolumeCbm;
    occupiedVolumeCbm = totalPP > 0 ? storageVolumeCbm * (occupiedPP / totalPP) : 0;
  } else if (storageType === 'Floor Stacking') {
    const fs = calculateFloorStackingMetrics(obj, footprintArea);
    totalPP = fs.totalPP;
    occupiedPP = fs.occupiedPP;
    availablePP = fs.availablePP;
    storageVolumeCbm = fs.storageVolumeCbm;
    occupiedVolumeCbm = totalPP > 0 ? storageVolumeCbm * (occupiedPP / totalPP) : 0;
  } else if (storageType === 'Nestainer') {
    const ns = calculateNestainerMetrics(obj);
    totalPP = ns.totalPP;
    occupiedPP = ns.occupiedPP;
    availablePP = ns.availablePP;
    storageVolumeCbm = ns.storageVolumeCbm;
    occupiedVolumeCbm = totalPP > 0 ? storageVolumeCbm * (occupiedPP / totalPP) : 0;
  } else if (storageType === 'Mezzanine') {
    const mz = calculateMezzanineMetrics(obj, footprintArea);
    totalPP = mz.totalPP;
    occupiedPP = mz.occupiedPP;
    availablePP = mz.availablePP;
    storageVolumeCbm =
      mz.upperVolumeCbm + (mz.underFunction === 'storage' ? mz.underVolumeCbm : 0);
    occupiedVolumeCbm = totalPP > 0 ? storageVolumeCbm * (occupiedPP / totalPP) : 0;
  } else if (storageType === 'Steel Shelving') {
    const sh = calculateShelvingMetrics(obj);
    storageVolumeCbm = sh.storageVolumeCbm;
    const occRatio = Math.min(1, Math.max(0, (sh.occupiedPct || 0) / 100));
    occupiedVolumeCbm = storageVolumeCbm * occRatio;
  } else if (storageType === 'AC Room') {
    storageVolumeCbm = footprintArea * obj.height;
    const occRatio = Math.min(1, Math.max(0, (obj.properties.room?.occupiedPct || 0) / 100));
    occupiedVolumeCbm = storageVolumeCbm * occRatio;
  }

  let availRatio = 1;
  if (obj.status === 'blocked' || obj.status === 'restricted') {
    availRatio = 0;
  } else if (totalPP > 0) {
    const hasCounterUsage = occupiedPP + reservedPP + blockedPP > 0;
    if (!hasCounterUsage && (obj.status === 'occupied' || obj.status === 'reserved')) {
      availRatio = 0;
    } else {
      availRatio = Math.max(0, Math.min(1, availablePP / totalPP));
    }
  } else if (storageVolumeCbm > 0) {
    availRatio = Math.max(0, Math.min(1, 1 - occupiedVolumeCbm / storageVolumeCbm));
  } else if (obj.status === 'occupied' || obj.status === 'reserved') {
    availRatio = 0;
  }

  const availArea = footprintArea * availRatio;
  const occupiedArea = Math.max(0, footprintArea - availArea);
  const availableVolumeCbm =
    obj.status === 'blocked' || obj.status === 'restricted'
      ? 0
      : Math.max(0, storageVolumeCbm - occupiedVolumeCbm);

  return {
    storageType,
    footprintArea,
    availArea,
    occupiedArea,
    totalPP,
    occupiedPP,
    reservedPP,
    blockedPP,
    availablePP,
    storageVolumeCbm,
    occupiedVolumeCbm,
    availableVolumeCbm,
  };
}

export function computeExecutiveDashboardMetrics(
  input: ExecutiveDashboardFilterInput
): ExecutiveDashboardMetrics {
  const {
    sites,
    warehouses,
    buildings,
    floors,
    objects,
    floorBreakdowns,
    allocations,
    salesOpportunities,
    customersCountTotal,
    portfolioSiteFilter,
    filterStorageType,
    filterCustomer,
  } = input;

  const isSingleSite = portfolioSiteFilter !== 'ALL';
  const isStorageFiltered = filterStorageType !== 'all';
  const isCustomerFiltered = filterCustomer !== 'all';
  const isFiltered = isStorageFiltered || isCustomerFiltered;

  const scopedSites = isSingleSite ? sites.filter((s) => s.id === portfolioSiteFilter) : sites;
  const scopedWarehouses = warehouses.filter(
    (w) => !isSingleSite || w.siteId === portfolioSiteFilter
  );
  const scopedBuildings = buildings.filter(
    (b) => !isSingleSite || b.siteId === portfolioSiteFilter
  );
  const scopedFloors = floors.filter(
    (f) => !isSingleSite || f.siteId === portfolioSiteFilter
  );
  const scopedFloorIdSet = new Set(scopedFloors.map((f) => f.id));

  // Index sourceObjectId -> customerId from non-completed allocations
  const sourceObjectCustomerMap = new Map<string, string>();
  for (const alloc of allocations) {
    if (alloc.status === 'completed') continue;
    if (alloc.sourceObjectId && alloc.customerId) {
      sourceObjectCustomerMap.set(alloc.sourceObjectId, alloc.customerId);
    }
  }

  // Group visible objects by floor and pre-index customer_area zones per floor
  const objectsByFloor = new Map<string, LayoutObject[]>();
  for (const obj of objects) {
    if (obj.visible === false) continue;
    if (!scopedFloorIdSet.has(obj.floorId)) continue;
    const list = objectsByFloor.get(obj.floorId);
    if (list) list.push(obj);
    else objectsByFloor.set(obj.floorId, [obj]);
  }

  // Aggregate physical floor baseline
  let gross = 0;
  let netUsable = 0;
  let baseOperational = 0;
  let baseAisle = 0;
  let baseStorage = 0;
  let baseAvailableArea = 0;
  let baseOccupiedArea = 0;
  let baseTotalPP = 0;
  let baseOccupiedPP = 0;
  let baseReservedPP = 0;
  let baseBlockedPP = 0;
  let baseAvailablePP = 0;
  let baseTotalCbm = 0;
  let baseAvailCbm = 0;
  let baseOccCbm = 0;
  let baseSprPP = 0;
  let baseFsPP = 0;
  let baseNestPP = 0;
  let baseMezzPP = 0;

  for (const f of scopedFloors) {
    const b = floorBreakdowns[f.id];
    if (!b) continue;
    gross += b.grossFloorArea;
    netUsable += b.netUsableFloorArea;
    baseOperational += b.operationalArea;
    baseAisle += b.aisleArea;
    baseStorage += b.storageFootprintArea + b.mezzanineUpperArea;
    baseAvailableArea += b.commerciallyAvailableArea;
    baseOccupiedArea += b.occupiedArea;
    baseTotalPP += b.totalPP;
    baseOccupiedPP += b.occupiedPP;
    baseReservedPP += b.reservedPP;
    baseBlockedPP += b.blockedPP;
    baseAvailablePP += b.availablePP;
    baseTotalCbm += b.storageVolumeCbm;
    baseAvailCbm += b.availableVolumeCbm;
    baseOccCbm += b.occupiedVolumeCbm;
    baseSprPP += b.sprPP;
    baseFsPP += b.floorStackingPP;
    baseNestPP += b.nestainerPP;
    baseMezzPP += b.mezzaninePP;
  }

  // Filter allocations and sales opportunities consistently by site, storage type, and customer
  const activeAllocs = allocations.filter((a) => {
    if (isSingleSite && a.siteId !== portfolioSiteFilter) return false;
    if (isCustomerFiltered && a.customerId !== filterCustomer) return false;
    if (isStorageFiltered && a.storageType !== filterStorageType) return false;
    return a.status !== 'completed';
  });

  const contractedMonthlyRevenue = activeAllocs.reduce(
    (sum, a) => sum + calculateAllocationBilling(a).monthlyEquivalent,
    0
  );

  const filteredOpps = salesOpportunities.filter((o) => {
    if (isSingleSite && o.siteId !== portfolioSiteFilter) return false;
    if (o.stage === 'lost') return false;
    if (isStorageFiltered && o.storageType !== filterStorageType) return false;
    if (isCustomerFiltered && o.customerId !== filterCustomer) return false;
    return true;
  });

  const pipelinePotential = filteredOpps.reduce(
    (sum, o) => sum + o.estimatedMonthlyRevenue,
    0
  );

  // If unfiltered, preserve exact floorBreakdowns totals & per-site matrix rows
  if (!isFiltered) {
    const siteRows: SiteMetricRow[] = scopedSites.map((site) => {
      const sFloors = scopedFloors.filter((f) => f.siteId === site.id);
      let sGross = 0;
      let sNet = 0;
      let sAvail = 0;
      let sFootprint = 0;
      let sTotalPP = 0;
      let sOccPP = 0;
      let sAvailPP = 0;
      for (const flr of sFloors) {
        const b = floorBreakdowns[flr.id];
        if (!b) continue;
        sGross += b.grossFloorArea;
        sNet += b.netUsableFloorArea;
        sAvail += b.commerciallyAvailableArea;
        sFootprint += b.storageFootprintArea + b.mezzanineUpperArea;
        sTotalPP += b.totalPP;
        sOccPP += b.occupiedPP;
        sAvailPP += b.availablePP;
      }
      return {
        code: site.code,
        siteId: site.id,
        Gross_m2: Math.round(sGross),
        NetUsable_m2: Math.round(sNet),
        Available_m2: Math.round(sAvail),
        Footprint_m2: Math.round(sFootprint),
        TotalPP: sTotalPP,
        OccupiedPP: sOccPP,
        AvailablePP: sAvailPP,
      };
    });

    const utilizationPct =
      baseTotalPP > 0
        ? (baseOccupiedPP / baseTotalPP) * 100
        : netUsable > 0
          ? (baseOccupiedArea / netUsable) * 100
          : 0;

    const scopedCustomerIds = new Set(activeAllocs.map((a) => a.customerId));

    return {
      isFiltered: false,
      isStorageFiltered: false,
      isCustomerFiltered: false,
      totalSitesInScope: !isSingleSite
        ? sites.filter((s) => s.status === 'active').length
        : 1,
      totalWarehousesInScope: scopedWarehouses.length,
      matchedSitesCount: !isSingleSite
        ? sites.filter((s) => s.status === 'active').length
        : 1,
      matchedWarehousesCount: scopedWarehouses.length,
      buildingCount: scopedBuildings.length,
      floorCount: scopedFloors.length,
      gross,
      netUsable,
      operational: baseOperational,
      aisle: baseAisle,
      storage: baseStorage,
      availableArea: baseAvailableArea,
      occupiedArea: baseOccupiedArea,
      filteredFootprintArea: baseStorage,
      totalPP: baseTotalPP,
      occupiedPP: baseOccupiedPP,
      reservedPP: baseReservedPP,
      blockedPP: baseBlockedPP,
      availablePP: baseAvailablePP,
      totalCbm: baseTotalCbm,
      availCbm: baseAvailCbm,
      occCbm: baseOccCbm,
      sprPP: baseSprPP,
      fsPP: baseFsPP,
      nestPP: baseNestPP,
      mezzPP: baseMezzPP,
      utilizationPct,
      contractedMonthlyRevenue,
      pipelinePotential,
      customerCount: isSingleSite ? scopedCustomerIds.size : customersCountTotal,
      activeAllocationCount: activeAllocs.length,
      siteRows,
    };
  }

  // Filtered mode: compute per-floor and per-site slice from matching storage objects
  let fFootprintArea = 0;
  let fAvailArea = 0;
  let fOccupiedArea = 0;
  let fTotalPP = 0;
  let fOccupiedPP = 0;
  let fReservedPP = 0;
  let fBlockedPP = 0;
  let fAvailablePP = 0;
  let fTotalCbm = 0;
  let fAvailCbm = 0;
  let fOccCbm = 0;
  let fSprPP = 0;
  let fFsPP = 0;
  let fNestPP = 0;
  let fMezzPP = 0;

  const matchedSiteIds = new Set<string>();
  const matchedWarehouseIds = new Set<string>();

  const siteAccum = new Map<
    string,
    {
      gross: number;
      net: number;
      footprint: number;
      avail: number;
      totalPP: number;
      occPP: number;
      availPP: number;
    }
  >();

  for (const s of scopedSites) {
    siteAccum.set(s.id, {
      gross: 0,
      net: 0,
      footprint: 0,
      avail: 0,
      totalPP: 0,
      occPP: 0,
      availPP: 0,
    });
  }

  for (const f of scopedFloors) {
    const b = floorBreakdowns[f.id];
    const acc = siteAccum.get(f.siteId);
    if (b && acc) {
      acc.gross += b.grossFloorArea;
      acc.net += b.netUsableFloorArea;
    }

    const floorObjs = objectsByFloor.get(f.id) || [];
    const customerZones = floorObjs
      .filter((o) => o.objectType === 'customer_area')
      .map((z) => {
        const poly = objectToPolygon(z, 0);
        return {
          obj: z,
          customerId: z.customerId || sourceObjectCustomerMap.get(z.id),
          z: Number(z.z) || 0,
          poly,
          bbox: computeBBox(poly),
          hasMatchedChildStorage: false,
        };
      });
    const zoneById = new Map(customerZones.map((z) => [z.obj.id, z]));

    const resolveEffectiveCustomerId = (
      obj: LayoutObject
    ): { customerId?: string; parentZoneId?: string } => {
      const directCustomer = obj.customerId || sourceObjectCustomerMap.get(obj.id);
      if (obj.properties.parentZoneId && zoneById.has(obj.properties.parentZoneId)) {
        const parentZone = zoneById.get(obj.properties.parentZoneId)!;
        return {
          customerId: directCustomer || parentZone.customerId,
          parentZoneId: parentZone.obj.id,
        };
      }
      if (obj.objectType !== 'customer_area') {
        const objZ = Number(obj.z) || 0;
        for (const cz of customerZones) {
          if (Math.abs(objZ - cz.z) >= 1.0) continue;
          if (directCustomer && cz.customerId && directCustomer !== cz.customerId) continue;
          if (
            obj.x >= cz.bbox.minX - BOUNDARY_EPS &&
            obj.x <= cz.bbox.maxX + BOUNDARY_EPS &&
            obj.y >= cz.bbox.minY - BOUNDARY_EPS &&
            obj.y <= cz.bbox.maxY + BOUNDARY_EPS &&
            pointInPolygon([obj.x, obj.y], cz.poly)
          ) {
            return {
              customerId: directCustomer || cz.customerId,
              parentZoneId: cz.obj.id,
            };
          }
        }
      }
      return { customerId: directCustomer };
    };

    for (const obj of floorObjs) {
      const metrics = resolveStorageObjectMetrics(obj, b);
      if (!metrics) continue;

      if (isStorageFiltered && metrics.storageType !== filterStorageType) {
        continue;
      }

      const { customerId: effectiveCustomerId, parentZoneId } = resolveEffectiveCustomerId(obj);
      if (isCustomerFiltered && effectiveCustomerId !== filterCustomer) {
        continue;
      }

      if (parentZoneId && zoneById.has(parentZoneId)) {
        zoneById.get(parentZoneId)!.hasMatchedChildStorage = true;
      }

      matchedSiteIds.add(f.siteId);
      matchedWarehouseIds.add(f.warehouseId);

      // Avoid double-counting footprint area for children inside a customer_area when customer-only filter
      // (actually if child is counted, we don't also count parent customer_area separately below)
      fFootprintArea += metrics.footprintArea;
      fAvailArea += metrics.availArea;
      fOccupiedArea += metrics.occupiedArea;
      fTotalPP += metrics.totalPP;
      fOccupiedPP += metrics.occupiedPP;
      fReservedPP += metrics.reservedPP;
      fBlockedPP += metrics.blockedPP;
      fAvailablePP += metrics.availablePP;
      fTotalCbm += metrics.storageVolumeCbm;
      fAvailCbm += metrics.availableVolumeCbm;
      fOccCbm += metrics.occupiedVolumeCbm;

      if (metrics.storageType === 'SPR') fSprPP += metrics.totalPP;
      else if (metrics.storageType === 'Floor Stacking') fFsPP += metrics.totalPP;
      else if (metrics.storageType === 'Nestainer') fNestPP += metrics.totalPP;
      else if (metrics.storageType === 'Mezzanine') fMezzPP += metrics.totalPP;

      if (acc) {
        acc.footprint += metrics.footprintArea;
        acc.avail += metrics.availArea;
        acc.totalPP += metrics.totalPP;
        acc.occPP += metrics.occupiedPP;
        acc.availPP += metrics.availablePP;
      }
    }

    // If Customer filter is active without a specific StorageType mismatch, include standalone
    // customer_area zones owned by that customer that had no matching child storage objects
    if (isCustomerFiltered) {
      for (const cz of customerZones) {
        if (cz.customerId !== filterCustomer) continue;
        if (cz.hasMatchedChildStorage) continue;
        const zoneStorageType = cz.obj.properties.storageType;
        if (isStorageFiltered && zoneStorageType !== filterStorageType) continue;

        const zoneCalc = b?.objectCalculations.find((c) => c.objectId === cz.obj.id);
        const zoneArea = zoneCalc ? zoneCalc.footprintArea : polygonArea(cz.poly);
        const zoneVol = zoneArea * (cz.obj.height || f.height);

        matchedSiteIds.add(f.siteId);
        matchedWarehouseIds.add(f.warehouseId);

        fFootprintArea += zoneArea;
        fOccupiedArea += zoneArea;
        fTotalCbm += zoneVol;
        fOccCbm += zoneVol;

        if (acc) {
          acc.footprint += zoneArea;
        }
      }
    }
  }

  // If Customer filter has active allocations on sites without matched layout objects,
  // still reflect those sites as matched for allocations visibility
  for (const a of activeAllocs) {
    matchedSiteIds.add(a.siteId);
    matchedWarehouseIds.add(a.warehouseId);
  }

  const siteRows: SiteMetricRow[] = scopedSites.map((site) => {
    const acc = siteAccum.get(site.id);
    return {
      code: site.code,
      siteId: site.id,
      Gross_m2: Math.round(acc?.gross ?? 0),
      NetUsable_m2: Math.round(acc?.net ?? 0),
      Available_m2: Math.round(acc?.avail ?? 0),
      Footprint_m2: Math.round(acc?.footprint ?? 0),
      TotalPP: acc?.totalPP ?? 0,
      OccupiedPP: acc?.occPP ?? 0,
      AvailablePP: acc?.availPP ?? 0,
    };
  });

  const utilizationPct =
    fTotalPP > 0
      ? (fOccupiedPP / fTotalPP) * 100
      : fFootprintArea > 0
        ? (fOccupiedArea / fFootprintArea) * 100
        : 0;

  return {
    isFiltered: true,
    isStorageFiltered,
    isCustomerFiltered,
    totalSitesInScope: !isSingleSite
      ? sites.filter((s) => s.status === 'active').length
      : 1,
    totalWarehousesInScope: scopedWarehouses.length,
    matchedSitesCount: matchedSiteIds.size,
    matchedWarehousesCount: matchedWarehouseIds.size,
    buildingCount: scopedBuildings.length,
    floorCount: scopedFloors.length,
    gross,
    netUsable,
    operational: baseOperational,
    aisle: baseAisle,
    storage: fFootprintArea,
    availableArea: fAvailArea,
    occupiedArea: fOccupiedArea,
    filteredFootprintArea: fFootprintArea,
    totalPP: fTotalPP,
    occupiedPP: fOccupiedPP,
    reservedPP: fReservedPP,
    blockedPP: fBlockedPP,
    availablePP: fAvailablePP,
    totalCbm: fTotalCbm,
    availCbm: fAvailCbm,
    occCbm: fOccCbm,
    sprPP: fSprPP,
    fsPP: fFsPP,
    nestPP: fNestPP,
    mezzPP: fMezzPP,
    utilizationPct,
    contractedMonthlyRevenue,
    pipelinePotential,
    customerCount: isCustomerFiltered
      ? activeAllocs.length > 0 || matchedSiteIds.size > 0
        ? 1
        : 0
      : new Set(activeAllocs.map((a) => a.customerId)).size,
    activeAllocationCount: activeAllocs.length,
    siteRows,
  };
}

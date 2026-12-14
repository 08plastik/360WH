import { Building, Floor, Site, Warehouse } from '../types/warehouse';

export interface WorkspaceSelection {
  siteId: string;
  warehouseId: string;
  buildingId: string;
  floorId: string;
}

/**
 * Atomically resolves site -> warehouse -> building -> floor without ever
 * leaking IDs across sites. If a site has no warehouse/building/floor,
 * dependent IDs are set to '' rather than falling back to another site.
 */
export function selectSiteCascade(
  siteId: string,
  warehouses: Warehouse[],
  buildings: Building[],
  floors: Floor[],
  current?: Partial<WorkspaceSelection>
): WorkspaceSelection {
  if (!siteId) {
    return { siteId: '', warehouseId: '', buildingId: '', floorId: '' };
  }
  const siteWhs = warehouses.filter((w) => w.siteId === siteId);
  const warehouse =
    (current?.warehouseId && siteWhs.find((w) => w.id === current.warehouseId)) || siteWhs[0];
  const warehouseId = warehouse?.id || '';

  const whBlds = warehouseId
    ? buildings.filter((b) => b.warehouseId === warehouseId && b.siteId === siteId)
    : [];
  const building =
    (current?.buildingId && whBlds.find((b) => b.id === current.buildingId)) || whBlds[0];
  const buildingId = building?.id || '';

  const bldFloors = buildingId
    ? floors.filter((f) => f.buildingId === buildingId && f.siteId === siteId)
    : [];
  const whFloors =
    bldFloors.length > 0
      ? bldFloors
      : warehouseId
        ? floors.filter((f) => f.warehouseId === warehouseId && f.siteId === siteId)
        : [];
  const floor =
    (current?.floorId && whFloors.find((f) => f.id === current.floorId)) || whFloors[0];

  return {
    siteId,
    warehouseId,
    buildingId: floor?.buildingId || buildingId,
    floorId: floor?.id || '',
  };
}

/**
 * Atomically resolves warehouse -> parent site + child building & floor.
 */
export function selectWarehouseCascade(
  warehouseId: string,
  warehouses: Warehouse[],
  buildings: Building[],
  floors: Floor[],
  fallbackSiteIdOrCurrent?: string | Partial<WorkspaceSelection>
): WorkspaceSelection {
  const current =
    typeof fallbackSiteIdOrCurrent === 'string'
      ? { siteId: fallbackSiteIdOrCurrent }
      : fallbackSiteIdOrCurrent;
  const wh = warehouses.find((w) => w.id === warehouseId);
  if (!wh) {
    return {
      siteId: current?.siteId || '',
      warehouseId: '',
      buildingId: '',
      floorId: '',
    };
  }
  const whBlds = buildings.filter((b) => b.warehouseId === wh.id && b.siteId === wh.siteId);
  const building =
    (current?.buildingId && whBlds.find((b) => b.id === current.buildingId)) || whBlds[0];
  const buildingId = building?.id || '';

  const bldFloors = buildingId
    ? floors.filter((f) => f.buildingId === buildingId && f.siteId === wh.siteId)
    : [];
  const whFloors =
    bldFloors.length > 0
      ? bldFloors
      : floors.filter((f) => f.warehouseId === wh.id && f.siteId === wh.siteId);
  const floor =
    (current?.floorId && whFloors.find((f) => f.id === current.floorId)) || whFloors[0];

  return {
    siteId: wh.siteId,
    warehouseId: wh.id,
    buildingId: floor?.buildingId || buildingId,
    floorId: floor?.id || '',
  };
}

/**
 * Atomically resolves building -> parent site & warehouse + child floor.
 */
export function selectBuildingCascade(
  buildingId: string,
  buildings: Building[],
  floors: Floor[],
  fallbackSiteIdOrCurrent?: string | Partial<WorkspaceSelection>,
  fallbackWarehouseId?: string
): WorkspaceSelection {
  const current =
    typeof fallbackSiteIdOrCurrent === 'string'
      ? { siteId: fallbackSiteIdOrCurrent, warehouseId: fallbackWarehouseId }
      : fallbackSiteIdOrCurrent;
  const bld = buildings.find((b) => b.id === buildingId);
  if (!bld) {
    return {
      siteId: current?.siteId || '',
      warehouseId: current?.warehouseId || '',
      buildingId: '',
      floorId: '',
    };
  }
  const bldFloors = floors.filter((f) => f.buildingId === bld.id && f.siteId === bld.siteId);
  const floor =
    (current?.floorId && bldFloors.find((f) => f.id === current.floorId)) || bldFloors[0];

  return {
    siteId: bld.siteId,
    warehouseId: bld.warehouseId,
    buildingId: bld.id,
    floorId: floor?.id || '',
  };
}

/**
 * Atomically resolves floor -> parent site, warehouse, and building so
 * selecting any floor in any building never snaps back to another building.
 */
export function selectFloorCascade(
  floorId: string,
  floors: Floor[],
  current?: Partial<WorkspaceSelection>
): WorkspaceSelection {
  const flr = floors.find((f) => f.id === floorId);
  if (!flr) {
    return {
      siteId: current?.siteId || '',
      warehouseId: current?.warehouseId || '',
      buildingId: current?.buildingId || '',
      floorId: '',
    };
  }
  return {
    siteId: flr.siteId,
    warehouseId: flr.warehouseId,
    buildingId: flr.buildingId,
    floorId: flr.id,
  };
}

/**
 * Reconciles the current selection after data mutations (Cloud sync, deleteSite, deleteFloor)
 * in a single atomic pass. Keeps valid in-site selections intact and never leaks across sites.
 */
export function reconcileSelection(
  current: WorkspaceSelection,
  sites: Site[],
  warehouses: Warehouse[],
  buildings: Building[],
  floors: Floor[]
): WorkspaceSelection {
  if (sites.length === 0) {
    return { siteId: '', warehouseId: '', buildingId: '', floorId: '' };
  }

  const resolvedSiteId = sites.some((s) => s.id === current.siteId) ? current.siteId : sites[0].id;

  // If current floor still exists and belongs to the resolved site, preserve it and align parents
  if (current.floorId) {
    const matchingFloor = floors.find((f) => f.id === current.floorId && f.siteId === resolvedSiteId);
    if (matchingFloor) {
      return {
        siteId: matchingFloor.siteId,
        warehouseId: matchingFloor.warehouseId,
        buildingId: matchingFloor.buildingId,
        floorId: matchingFloor.id,
      };
    }
  }

  return selectSiteCascade(resolvedSiteId, warehouses, buildings, floors, {
    siteId: resolvedSiteId,
    warehouseId: current.warehouseId,
    buildingId: current.buildingId,
    floorId: '',
  });
}

/**
 * Strictly resolves the active Floor within the selected Site (and Warehouse if provided).
 * NEVER falls back to `floors[0]` from another site (which previously caused editing
 * a site without a matching floor to silently display and mutate BLC).
 */
export function resolveScopedFloor(
  floors: Floor[],
  selectedSiteId: string,
  selectedWarehouseId: string,
  selectedFloorId: string
): Floor | undefined {
  const scopedBySite = selectedSiteId ? floors.filter((f) => f.siteId === selectedSiteId) : floors;
  if (scopedBySite.length === 0) return undefined;

  if (selectedFloorId) {
    const exact = scopedBySite.find((f) => f.id === selectedFloorId);
    if (exact) return exact;
  }

  if (selectedWarehouseId) {
    const byWh = scopedBySite.find((f) => f.warehouseId === selectedWarehouseId);
    if (byWh) return byWh;
  }

  return scopedBySite[0];
}

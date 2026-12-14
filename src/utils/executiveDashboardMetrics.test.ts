import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_ALLOCATIONS,
  INITIAL_BUILDINGS,
  INITIAL_CUSTOMERS,
  INITIAL_FLOORS,
  INITIAL_LAYOUT_OBJECTS,
  DEFAULT_MHE_PRESETS,
  INITIAL_SALES_OPPORTUNITIES,
  INITIAL_SITES,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import { calculateFloorAreaBreakdown } from '../engine/geometry';
import { AreaBreakdownResult, LayoutObject } from '../types/warehouse';
import { computeExecutiveDashboardMetrics } from './executiveDashboardMetrics';

function buildSeedBreakdowns(objects: LayoutObject[]): Record<string, AreaBreakdownResult> {
  const result: Record<string, AreaBreakdownResult> = {};
  for (const flr of INITIAL_FLOORS) {
    const flrObjs = objects.filter((o) => o.floorId === flr.id);
    const flrAllocs = INITIAL_ALLOCATIONS.filter((a) => a.floorId === flr.id);
    result[flr.id] = calculateFloorAreaBreakdown(flr, flrObjs, flrAllocs, DEFAULT_MHE_PRESETS);
  }
  return result;
}

test('unfiltered Executive Dashboard preserves authoritative floor breakdown totals', () => {
  const floorBreakdowns = buildSeedBreakdowns(INITIAL_LAYOUT_OBJECTS);
  const metrics = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.filter((c) => c.status === 'active').length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'all',
    filterCustomer: 'all',
  });

  const blcFloors = INITIAL_FLOORS.filter((f) => f.siteId === 'site-blc');
  const expectedTotalPP = blcFloors.reduce((s, f) => s + floorBreakdowns[f.id].totalPP, 0);
  const expectedAvailPP = blcFloors.reduce((s, f) => s + floorBreakdowns[f.id].availablePP, 0);

  assert.equal(metrics.isFiltered, false);
  assert.equal(metrics.totalPP, expectedTotalPP);
  assert.equal(metrics.availablePP, expectedAvailPP);
  assert.equal(metrics.siteRows.length, 1);
  assert.equal(metrics.siteRows[0].TotalPP, expectedTotalPP);
});

test('selecting SPR storage type dynamically updates PP, utilization, area, site rows, and pipeline', () => {
  const floorBreakdowns = buildSeedBreakdowns(INITIAL_LAYOUT_OBJECTS);
  const base = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'all',
    filterCustomer: 'all',
  });

  const spr = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'SPR',
    filterCustomer: 'all',
  });

  // Physical building gross/net baseline stays fixed
  assert.equal(spr.gross, base.gross);
  assert.equal(spr.netUsable, base.netUsable);

  // SPR metrics isolate specifically to SPR objects on BLC
  assert.equal(spr.isFiltered, true);
  assert.equal(spr.totalPP, base.sprPP);
  assert.ok(spr.totalPP < base.totalPP, 'SPR PP must be a subset of total BLC PP');
  assert.equal(spr.fsPP, 0);
  assert.equal(spr.nestPP, 0);
  assert.equal(spr.mezzPP, 0);
  assert.equal(
    Math.round(spr.utilizationPct * 10) / 10,
    Math.round((spr.occupiedPP / spr.totalPP) * 1000) / 10
  );
  assert.equal(spr.siteRows[0].TotalPP, spr.totalPP);
  assert.equal(spr.siteRows[0].AvailablePP, spr.availablePP);

  // Pipeline only includes SPR opportunities
  const expectedSprPipeline = INITIAL_SALES_OPPORTUNITIES.filter(
    (o) => o.siteId === 'site-blc' && o.stage !== 'lost' && o.storageType === 'SPR'
  ).reduce((s, o) => s + o.estimatedMonthlyRevenue, 0);
  assert.equal(spr.pipelinePotential, expectedSprPipeline);
});

test('selecting Floor Stacking isolates Floor Stacking PP and footprint distinctly from SPR', () => {
  const floorBreakdowns = buildSeedBreakdowns(INITIAL_LAYOUT_OBJECTS);
  const base = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'all',
    filterCustomer: 'all',
  });

  const fs = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'Floor Stacking',
    filterCustomer: 'all',
  });

  assert.equal(fs.totalPP, base.fsPP);
  assert.equal(fs.sprPP, 0);
  assert.ok(fs.filteredFootprintArea > 0);
  assert.ok(fs.availableArea > 0 && fs.availableArea <= fs.filteredFootprintArea);
});

test('selecting AC Room uses volume and occupiedPct cleanly when totalPP is zero', () => {
  const floorBreakdowns = buildSeedBreakdowns(INITIAL_LAYOUT_OBJECTS);
  const ac = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: INITIAL_LAYOUT_OBJECTS,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'AC Room',
    filterCustomer: 'all',
  });

  assert.equal(ac.totalPP, 0);
  assert.ok(ac.filteredFootprintArea >= 80);
  assert.ok(Math.abs(ac.utilizationPct - 80) < 0.1);
  assert.ok(ac.availCbm > 0);
});

test('filtering by Customer includes inherited customer_area children without double-counting area', () => {
  const customObjects: LayoutObject[] = [
    ...INITIAL_LAYOUT_OBJECTS,
    {
      id: 'obj-cust-zone-test',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      buildingId: 'bld-blc-1a',
      floorId: 'flr-blc-1a-gf',
      objectType: 'customer_area',
      name: 'Cust-01 Fixed Lease',
      x: 15,
      y: 25,
      z: 0,
      length: 10,
      width: 10,
      height: 5,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'occupied',
      customerId: 'cust-01',
      properties: {},
    },
    {
      id: 'obj-cust-child-fs',
      siteId: 'site-blc',
      warehouseId: 'wh-blc-01',
      buildingId: 'bld-blc-1a',
      floorId: 'flr-blc-1a-gf',
      objectType: 'floor_stacking',
      name: 'Internal Pallet Block',
      x: 15,
      y: 25,
      z: 0,
      length: 6,
      width: 6,
      height: 3.6,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'occupied',
      properties: {
        parentZoneId: 'obj-cust-zone-test',
        floorStacking: {
          palletLength: 1.2,
          palletWidth: 1.0,
          stackLayers: 2,
          maxStackHeight: 3.6,
          aisleAccessFactor: 1,
          occupiedPP: 40,
          mheType: 'Hand Pallet',
        },
      },
    },
  ];
  const floorBreakdowns = buildSeedBreakdowns(customObjects);

  const custMetrics = computeExecutiveDashboardMetrics({
    sites: INITIAL_SITES,
    warehouses: INITIAL_WAREHOUSES,
    buildings: INITIAL_BUILDINGS,
    floors: INITIAL_FLOORS,
    objects: customObjects,
    floorBreakdowns,
    allocations: INITIAL_ALLOCATIONS,
    salesOpportunities: INITIAL_SALES_OPPORTUNITIES,
    customersCountTotal: INITIAL_CUSTOMERS.length,
    portfolioSiteFilter: 'site-blc',
    filterStorageType: 'Floor Stacking',
    filterCustomer: 'cust-01',
  });

  // Child floor_stacking inherits cust-01 and contributes 36 m² without adding the 100 m² parent envelope
  assert.equal(Math.round(custMetrics.filteredFootprintArea), 36);
  assert.equal(custMetrics.occupiedPP, 40);
  assert.ok(custMetrics.totalPP >= 40);
});

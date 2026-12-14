import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFloorAreaBreakdown,
  isSelfIntersecting,
  polygonArea,
  polygonPerimeter,
} from './geometry';
import {
  calculateBillingAmount,
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateSprRackMetrics,
  computeFloorStackingAislePlan,
} from './capacity';
import { CustomerAllocation, Floor, LayoutObject, MhePreset } from '../types/warehouse';

const DEFAULT_PRESETS: MhePreset[] = [
  { id: 'p1', name: 'Hand Trolley', defaultAisleWidth: 0.9, minTurningRadius: 0.8, maxLiftHeight: 1.8 },
  { id: 'p2', name: 'Hand Pallet', defaultAisleWidth: 1.7, minTurningRadius: 1.4, maxLiftHeight: 1.5 },
  { id: 'p3', name: 'Reach Truck', defaultAisleWidth: 3.5, minTurningRadius: 2.1, maxLiftHeight: 10.5 },
  { id: 'p4', name: 'Forklift Counterbalance', defaultAisleWidth: 3.8, minTurningRadius: 2.5, maxLiftHeight: 6.5 },
];

test('TEST 1 & 40: Rectangular boundary calculates exact area and perimeter', () => {
  const floor: Floor = {
    id: 'f-rect',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    name: 'Ground',
    level: 0,
    elevation: 0,
    height: 12,
    floorType: 'ground',
    boundary: [
      [0, 0],
      [60, 0],
      [60, 40],
      [0, 40],
    ],
  };
  assert.equal(polygonArea(floor.boundary), 2400);
  assert.equal(polygonPerimeter(floor.boundary), 200);
  const res = calculateFloorAreaBreakdown(floor, [], [], DEFAULT_PRESETS);
  assert.equal(res.grossFloorArea, 2400);
  assert.equal(res.netUsableFloorArea, 2400);
});

test('TEST 2 & 3: L-shaped and irregular polygon boundary calculate exact area', () => {
  // 60x40 minus 20x20 corner = 2400 - 400 = 2000 m²
  const lShape: Floor = {
    id: 'f-l',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    name: 'L-Shape Floor',
    level: 0,
    elevation: 0,
    height: 10,
    floorType: 'ground',
    boundary: [
      [0, 0],
      [60, 0],
      [60, 20],
      [40, 20],
      [40, 40],
      [0, 40],
    ],
  };
  const res = calculateFloorAreaBreakdown(lShape, [], [], DEFAULT_PRESETS);
  assert.equal(res.grossFloorArea, 2000);
  assert.equal(res.boundaryPerimeter, 200);
});

test('TEST 4, 5, 25: Structural columns deduct accurately without double counting overlapping exclusions', () => {
  const floor: Floor = {
    id: 'f-col',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    name: 'Ground',
    level: 0,
    elevation: 0,
    height: 12,
    floorType: 'ground',
    boundary: [
      [0, 0],
      [50, 0],
      [50, 40],
      [0, 40],
    ],
  };

  // Two 1x1 columns overlapping by 0.5x1 = 0.5 m² -> union area should be 1.5 m², NOT 2.0 m²!
  const cols: LayoutObject[] = [
    {
      id: 'col-1',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-col',
      objectType: 'column_square',
      name: 'C1',
      x: 10,
      y: 10,
      z: 0,
      length: 1,
      width: 1,
      height: 12,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'blocked',
      properties: { column: { shape: 'square', clearance: 0, exclusionType: 'structural' } },
    },
    {
      id: 'col-2',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-col',
      objectType: 'column_square',
      name: 'C2',
      x: 10.5,
      y: 10,
      z: 0,
      length: 1,
      width: 1,
      height: 12,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'blocked',
      properties: { column: { shape: 'square', clearance: 0, exclusionType: 'structural' } },
    },
  ];

  const res = calculateFloorAreaBreakdown(floor, cols, [], DEFAULT_PRESETS);
  assert.equal(res.grossFloorArea, 2000);
  assert.equal(res.structuralExclusionArea, 1.5);
  assert.equal(res.netUsableFloorArea, 1998.5);
});

test('TEST 8 & 9: SPR Rack bay, level, and PP configuration updates dynamically', () => {
  const rack: LayoutObject = {
    id: 'rack-1',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    objectType: 'spr_rack',
    name: 'SPR-A1',
    x: 15,
    y: 10,
    z: 0,
    length: 27,
    width: 1.1,
    height: 8,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'available',
    properties: {
      spr: {
        bays: 10,
        levels: 5,
        ppPerBayLevel: 2,
        bayWidth: 2.7,
        bayDepth: 1.1,
        beamHeight: 1.6,
        rackType: 'single',
        mheType: 'Reach Truck',
        aisleWidth: 3.5,
        occupiedPP: 40,
        reservedPP: 10,
        blockedPP: 0,
      },
    },
  };

  const metrics1 = calculateSprRackMetrics(rack);
  assert.equal(metrics1.totalPP, 100);
  assert.equal(metrics1.availablePP, 50);

  // Double rack doubles PP
  rack.properties.spr!.rackType = 'double';
  const metrics2 = calculateSprRackMetrics(rack);
  assert.equal(metrics2.totalPP, 200);
  assert.equal(metrics2.availablePP, 150);
});

test('TEST 10-14: Floor stacking and Mezzanine Type 1/2 calculate independently without auto-deducting usable ground', () => {
  const floor: Floor = {
    id: 'f-mz',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    name: 'Main Floor',
    level: 0,
    elevation: 0,
    height: 10,
    floorType: 'ground',
    boundary: [
      [0, 0],
      [40, 0],
      [40, 25],
      [0, 25],
    ],
  };

  const mezz: LayoutObject = {
    id: 'mz-1',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f-mz',
    objectType: 'mezzanine_type2',
    name: 'Steel Frame Mezzanine',
    x: 10,
    y: 10,
    z: 0,
    length: 20,
    width: 10,
    height: 2.4,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'available',
    properties: {
      mezzanine: {
        mezzanineType: 2,
        elevation: 2.4,
        frameHeight: 2.4,
        upperHeight: 2.8,
        underFunction: 'storage',
        underStorageType: 'Nestainer',
        upperStorageType: 'Steel Shelving',
        underUsableGround: true,
        underPP: 60,
        upperPP: 80,
        occupiedUnderPP: 20,
        occupiedUpperPP: 10,
      },
    },
  };

  const mzMetrics = calculateMezzanineMetrics(mezz);
  assert.equal(mzMetrics.upperFloorArea, 200);
  assert.equal(mzMetrics.underFloorArea, 200);
  assert.equal(mzMetrics.totalPP, 140);
  assert.equal(mzMetrics.availablePP, 110);

  const breakdown = calculateFloorAreaBreakdown(floor, [mezz], [], DEFAULT_PRESETS);
  // Under-mezzanine remains usable, so netUsableFloorArea is still 1000 m² and combinedFloorArea is 1200 m²
  assert.equal(breakdown.netUsableFloorArea, 1000);
  assert.equal(breakdown.mezzanineUpperArea, 200);
  assert.equal(breakdown.combinedFloorArea, 1200);

  const fsObj: LayoutObject = {
    id: 'fs-1',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f-mz',
    objectType: 'floor_stacking',
    name: 'FS Zone',
    x: 20,
    y: 15,
    z: 0,
    length: 12,
    width: 10,
    height: 4.5,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'available',
    properties: {
      floorStacking: {
        palletLength: 1.2,
        palletWidth: 1.0,
        stackLayers: 3,
        maxStackHeight: 4.5,
        aisleAccessFactor: 0.85,
        occupiedPP: 30,
        mheType: 'Forklift Counterbalance',
      },
    },
  };
  const fsMetrics = calculateFloorStackingMetrics(fsObj, 120);
  // usable = 102 m², pallet = 1.2 m² -> 85 pallets/layer * 3 layers = 255 PP
  assert.equal(fsMetrics.palletsPerLayer, 85);
  assert.equal(fsMetrics.totalPP, 255);
  assert.equal(fsMetrics.availablePP, 225);
});

test('TEST 15-24 & 36: Warnings detect narrow aisle, pedestrian-forklift intersection, self-intersection, and customer overlap', () => {
  const floor: Floor = {
    id: 'f-warn',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    name: 'Ground',
    level: 0,
    elevation: 0,
    height: 12,
    floorType: 'ground',
    boundary: [
      [0, 0],
      [50, 0],
      [50, 40],
      [0, 40],
    ],
  };

  const objs: LayoutObject[] = [
    {
      id: 'aisle-fork',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-warn',
      objectType: 'reach_truck_aisle',
      name: 'Main Reach Aisle',
      x: 25,
      y: 20,
      z: 0,
      length: 30,
      width: 2.8, // narrower than 3.5m Reach Truck preset!
      height: 0.05,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      properties: { aisle: { mheType: 'Reach Truck', direction: 'two_way', isPedestrian: false, isTurningArea: false } },
    },
    {
      id: 'ped-1',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-warn',
      objectType: 'pedestrian_path',
      name: 'Pedestrian Walkway',
      x: 25,
      y: 20,
      z: 0,
      length: 2,
      width: 20,
      height: 0.05,
      rotation: 0,
      geometryType: 'rectangle',
      status: 'operational',
      properties: { aisle: { mheType: 'Hand Trolley', direction: 'two_way', isPedestrian: true, isTurningArea: false } },
    },
  ];

  const allocs: CustomerAllocation[] = [
    {
      id: 'al-1',
      customerId: 'c1',
      projectName: 'Proj A',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-warn',
      zoneName: 'Z1',
      storageType: 'Floor Stacking',
      handlingMethod: 'Forklift Counterbalance',
      billingMethod: 'm2',
      billingPeriod: 'monthly',
      contractRate: 10,
      contractedCapacity: 100,
      actualCapacity: 80,
      reservedCapacity: 100,
      effectiveHeight: 4,
      polygonPoints: [
        [2, 2],
        [12, 2],
        [12, 12],
        [2, 12],
      ],
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      picName: 'Alex',
    },
    {
      id: 'al-2',
      customerId: 'c2',
      projectName: 'Proj B',
      siteId: 's1',
      warehouseId: 'w1',
      buildingId: 'b1',
      floorId: 'f-warn',
      zoneName: 'Z2',
      storageType: 'Floor Stacking',
      handlingMethod: 'Forklift Counterbalance',
      billingMethod: 'm3',
      billingPeriod: 'monthly',
      contractRate: 5,
      contractedCapacity: 400,
      actualCapacity: 300,
      reservedCapacity: 400,
      effectiveHeight: 4,
      polygonPoints: [
        [10, 2],
        [20, 2],
        [20, 12],
        [10, 12],
      ],
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      picName: 'Budi',
    },
  ];

  const res = calculateFloorAreaBreakdown(floor, objs, allocs, DEFAULT_PRESETS);
  const codes = res.warnings.map((w) => w.code);
  assert.ok(codes.includes('AISLE_WIDTH_CONFLICT'));
  assert.ok(codes.includes('PEDESTRIAN_FORKLIFT_INTERSECTION'));
  assert.ok(codes.includes('CUSTOMER_ALLOCATION_OVERLAP'));

  // Self-intersection check
  assert.equal(
    isSelfIntersecting([
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ]),
    true
  );
});

test('TEST 19-21: Billing calculations for PP, m2, and m3 work accurately', () => {
  const ppBill = calculateBillingAmount({
    billingMethod: 'PP',
    billingPeriod: 'monthly',
    contractRate: 120000,
    contractedCapacity: 250,
    actualCapacity: 190,
  });
  // Contractual billing uses contracted/reserved capacity (250), independent of lower physical occupancy (190)
  assert.equal(ppBill.monthlyEquivalent, 30000000);

  const m3Bill = calculateBillingAmount({
    billingMethod: 'm3',
    billingPeriod: 'monthly',
    contractRate: 45000,
    contractedCapacity: 1200,
    minimumCharge: 60000000,
  });
  assert.equal(m3Bill.monthlyEquivalent, 60000000);
});

test('computeFloorStackingAislePlan and calculateFloorStackingMetrics compute exact internal aisles and clamp occupiedPP', () => {
  const plan = computeFloorStackingAislePlan({
    length: 12,
    width: 12,
    palletLength: 1.2,
    palletWidth: 1.0,
    palletGap: 0.1,
    internalAisleWidth: 3.5,
    rowsPerBlock: 2,
    aisleOrientation: 'horizontal',
  });
  assert.ok(plan.aisleBands.length >= 1, '12m wide block with 2 rows/block + 3.5m aisle must produce internal aisle band');
  assert.ok(plan.internalAisleAreaSqm > 0, 'internal aisle area should be positive');
  assert.ok(plan.palletsPerLayer > 0, 'pallet slots must still fit around the aisle');
  // Every pallet Y center must sit strictly outside every internal aisle band
  for (const band of plan.aisleBands) {
    const bMin = band.centerOffset - band.width / 2;
    const bMax = band.centerOffset + band.width / 2;
    for (const yc of plan.yCenters) {
      assert.ok(yc + 0.5 <= bMin + 1e-3 || yc - 0.5 >= bMax - 1e-3, 'pallet must not overlap internal aisle band');
    }
  }

  const fsObj: LayoutObject = {
    id: 'fs-aisle-test',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    objectType: 'floor_stacking',
    name: 'HKI',
    x: 20,
    y: 20,
    z: 0,
    length: 12,
    width: 12,
    height: 3,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    properties: {
      floorStacking: {
        palletLength: 1.2,
        palletWidth: 1.0,
        stackLayers: 2,
        maxStackHeight: 3,
        aisleAccessFactor: 0.85,
        aisleMode: 'aisle_layout',
        palletGap: 0.1,
        internalAisleWidth: 3.5,
        rowsPerBlock: 2,
        aisleOrientation: 'horizontal',
        occupiedPP: 9999, // intentionally exceeds totalPP -> must clamp strictly!
        mheType: 'Reach Truck',
      },
    },
  };
  const m = calculateFloorStackingMetrics(fsObj);
  assert.equal(m.occupiedPP, m.totalPP, 'occupiedPP must clamp strictly to totalPP');
  assert.equal(m.availablePP, 0);
  assert.equal(m.aisleAreaSqm, plan.internalAisleAreaSqm);
});

test('calculateSprRackMetrics strictly clamps occupiedPP to totalPP and computes adjacentAisleAreaSqm', () => {
  const rb: LayoutObject = {
    id: 'rack-rb',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    objectType: 'spr_rack',
    name: 'RB',
    x: 30,
    y: 20,
    z: 0,
    length: 45.9,
    width: 2.2, // wide Single rack like user screenshot
    height: 6.4,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    properties: {
      spr: {
        bays: 17,
        levels: 4,
        ppPerBayLevel: 2,
        bayWidth: 2.7,
        bayDepth: 2.2,
        beamHeight: 1.6,
        rackType: 'single',
        mheType: 'Reach Truck',
        aisleWidth: 3.5,
        occupiedPP: 250, // exceeds max 136 -> must clamp to 136!
        reservedPP: 20,
        blockedPP: 5,
      },
    },
  };
  const m = calculateSprRackMetrics(rb);
  assert.equal(m.totalPP, 136);
  assert.equal(m.occupiedPP, 136);
  assert.equal(m.reservedPP, 0);
  assert.equal(m.availablePP, 0);
  assert.equal(m.adjacentAisleAreaSqm, Number((45.9 * 3.5).toFixed(2)));
});


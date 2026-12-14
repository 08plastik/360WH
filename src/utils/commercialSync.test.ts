import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAllocationBilling } from '../engine/capacity';
import { calculateFloorAreaBreakdown } from '../engine/geometry';
import {
  Customer,
  CustomerAllocation,
  Floor,
  LayoutObject,
  Site,
  Warehouse,
} from '../types/warehouse';
import {
  buildAllocationFromLayoutObject,
  collectCustomerCascadeDeleteIds,
  collectSiteCascadeDeleteIds,
  findLayoutZonesForSync,
  generateCustomerZoneInternalLayout,
  isSyncableLayoutZone,
  summarizeCustomerZoneVisualLayout,
} from './commercialSync';

const TEST_SITE: Site = {
  id: 'site-dlc',
  code: 'DLC',
  name: 'Deltamas Logistics Center',
  region: 'West Java',
  address: 'Deltamas',
  picName: 'PIC',
  picEmail: 'pic@example.com',
  status: 'active',
};

const TEST_WH: Warehouse = {
  id: 'wh-dlc-1',
  siteId: 'site-dlc',
  code: 'DLC-WH1',
  name: 'DLC WH1',
  picName: 'PIC',
  status: 'active',
};

const TEST_FLOOR: Floor = {
  id: 'flr-dlc-1',
  siteId: 'site-dlc',
  warehouseId: 'wh-dlc-1',
  buildingId: 'bld-dlc-1',
  name: 'Ground Floor',
  level: 0,
  elevation: 0,
  height: 12,
  floorType: 'ground',
  boundary: [
    [0, 0],
    [100, 0],
    [100, 60],
    [0, 60],
  ],
};

const MARUBENI: Customer = {
  id: 'cust-mrb',
  code: 'MRB',
  name: 'PT Marubeni Logistics',
  businessType: 'Industrial',
  contactName: 'Tanaka',
  contactEmail: 'tanaka@marubeni.example',
  contactPhone: '+62',
  picName: 'Sales PIC',
  status: 'active',
  notes: '',
};

test('Marubeni 500 m² fixed customer zone with 2-stack pallets, forklift aisle, and staging has 0 false overlap errors and accurate PP', () => {
  const parentZone: LayoutObject = {
    id: 'obj-mrb-zone',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'customer_area',
    name: 'Marubeni 500m2',
    x: 20,
    y: 20,
    z: 0,
    length: 25,
    width: 20, // 25 * 20 = 500 m2
    height: 8,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {},
  };

  const generatedChildren = generateCustomerZoneInternalLayout(parentZone, {
    stackLayers: 2,
    palletLength: 1.2,
    palletWidth: 1.0,
    aisleWidth: 3.5,
    stagingDepth: 4.0,
    occupiedPct: 80,
  });

  // Expect 2 floor stacking blocks + 1 forklift aisle + 1 staging area
  assert.equal(generatedChildren.length, 4);
  const stackBlocks = generatedChildren.filter((o) => o.objectType === 'floor_stacking');
  const aisles = generatedChildren.filter((o) => o.objectType === 'reach_truck_aisle');
  const stagings = generatedChildren.filter((o) => o.objectType === 'staging_area');
  assert.equal(stackBlocks.length, 2);
  assert.equal(aisles.length, 1);
  assert.equal(stagings.length, 1);

  for (const child of generatedChildren) {
    assert.equal(child.properties.parentZoneId, parentZone.id);
    assert.equal(child.customerId, MARUBENI.id);
    // All generated sub-objects stay strictly inside 25x20 parent bounds ([7.5..32.5], [10..30])
    assert.ok(child.x - child.length / 2 >= 7.5, `${child.name} left inside parent`);
    assert.ok(child.x + child.length / 2 <= 32.5, `${child.name} right inside parent`);
    assert.ok(child.y - child.width / 2 >= 10, `${child.name} top inside parent`);
    assert.ok(child.y + child.width / 2 <= 30, `${child.name} bottom inside parent`);
  }

  for (const sb of stackBlocks) {
    assert.equal(sb.properties.floorStacking?.stackLayers, 2);
  }

  const allObjs = [parentZone, ...generatedChildren];
  const alloc = buildAllocationFromLayoutObject({
    obj: parentZone,
    floor: TEST_FLOOR,
    customerId: MARUBENI.id,
    billingMethod: 'm2',
    contractRate: 135000,
    contractedCapacity: 500,
    fixedBilling: true,
    floorObjects: allObjs,
  });

  // Billing must remain locked strictly to fixed 500 m² even if actualCapacity differs
  const billing = calculateAllocationBilling({ ...alloc, actualCapacity: 610 });
  assert.equal(billing.periodAmount, 500 * 135000);
  assert.equal(billing.monthlyEquivalent, 500 * 135000);

  // Geometry engine must NOT double count floor area or emit false ALLOCATION_EXCEEDS_ELIGIBLE_AREA / overlap errors
  const breakdown = calculateFloorAreaBreakdown(TEST_FLOOR, allObjs, [alloc]);
  assert.equal(breakdown.customerAllocatedArea, 500);
  assert.equal(breakdown.aisleArea, 0); // Internal aisle belongs inside the 500 m² customer lease
  assert.equal(breakdown.operationalArea, 0); // Internal staging belongs inside the 500 m² customer lease
  assert.equal(breakdown.commerciallyAvailableArea, 6000 - 500);
  assert.ok(breakdown.totalPP > 0, 'Internal 2-stack pallets still contribute to totalPP');
  assert.equal(breakdown.warnings.length, 0, `Unexpected warnings: ${JSON.stringify(breakdown.warnings)}`);

  // Visual summary accurately breaks down storage, aisle, staging, and 2-layer PP
  const summary = summarizeCustomerZoneVisualLayout(parentZone, allObjs);
  assert.equal(summary.childCount, 4);
  assert.equal(summary.maxStackLayers, 2);
  assert.ok(summary.storageSqm > 250);
  assert.ok(summary.aisleSqm > 80);
  assert.ok(summary.stagingSqm > 90);
  assert.equal(summary.totalPP, breakdown.totalPP);
});

test('findLayoutZonesForSync detects drawn DLC zones, excludes internal children, and tracks sync state', () => {
  const dntiObj: LayoutObject = {
    id: 'obj-dnti',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'floor_stacking',
    name: 'DNTI',
    x: 20,
    y: 20,
    z: 0,
    length: 30,
    width: 20,
    height: 6,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    visible: true,
    properties: {},
  };

  const mrbZone: LayoutObject = {
    id: 'obj-mrb',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'customer_area',
    name: 'Marubeni',
    x: 60,
    y: 20,
    z: 0,
    length: 25,
    width: 20,
    height: 8,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {},
  };

  const internalChild = generateCustomerZoneInternalLayout(mrbZone, {
    stackLayers: 2,
    palletLength: 1.2,
    palletWidth: 1.0,
    aisleWidth: 3.5,
    stagingDepth: 3.5,
    occupiedPct: 75,
  })[0];

  const candidatesBefore = findLayoutZonesForSync({
    layoutObjects: [dntiObj, mrbZone, internalChild],
    allocations: [],
    customers: [MARUBENI],
    floors: [TEST_FLOOR],
    warehouses: [TEST_WH],
    sites: [TEST_SITE],
  });

  // Should detect DNTI & Marubeni, and NOT list internalChild as a separate billable zone
  assert.equal(candidatesBefore.length, 2);
  const mrbCand = candidatesBefore.find((c) => c.obj.id === 'obj-mrb')!;
  assert.equal(mrbCand.syncState, 'new');
  assert.equal(mrbCand.areaSqm, 500);
  assert.equal(mrbCand.customer?.id, MARUBENI.id);

  // After syncing Marubeni, syncState becomes 'synced'
  const syncedAlloc: CustomerAllocation = buildAllocationFromLayoutObject({
    obj: mrbZone,
    floor: TEST_FLOOR,
    customerId: MARUBENI.id,
  });
  const candidatesAfter = findLayoutZonesForSync({
    layoutObjects: [dntiObj, mrbZone, internalChild],
    allocations: [syncedAlloc],
    customers: [MARUBENI],
    floors: [TEST_FLOOR],
    warehouses: [TEST_WH],
    sites: [TEST_SITE],
  });
  assert.equal(candidatesAfter.find((c) => c.obj.id === 'obj-mrb')?.syncState, 'synced');
  assert.equal(candidatesAfter.find((c) => c.obj.id === 'obj-dnti')?.syncState, 'new');
});

test('collectSiteCascadeDeleteIds gathers all dependent child IDs for a site without touching other sites', () => {
  const cascade = collectSiteCascadeDeleteIds('site-dlc', {
    warehouses: [
      TEST_WH,
      { id: 'wh-other', siteId: 'site-other', code: 'OTH', name: 'Other', picName: 'P', status: 'active' },
    ],
    buildings: [
      { id: 'bld-dlc-1', siteId: 'site-dlc', warehouseId: 'wh-dlc-1', code: 'B1', name: 'B1', roofHeight: 12, wallThickness: 0.3, status: 'active' },
      { id: 'bld-other', siteId: 'site-other', warehouseId: 'wh-other', code: 'B2', name: 'B2', roofHeight: 12, wallThickness: 0.3, status: 'active' },
    ],
    floors: [TEST_FLOOR],
    layoutObjects: [
      {
        id: 'obj-1',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        buildingId: 'bld-dlc-1',
        floorId: 'flr-dlc-1',
        objectType: 'customer_area',
        name: 'Z1',
        x: 10,
        y: 10,
        z: 0,
        length: 10,
        width: 10,
        height: 6,
        rotation: 0,
        geometryType: 'rectangle',
        status: 'occupied',
        properties: {},
      },
    ],
    layoutVersions: [],
    allocations: [],
    salesOpportunities: [],
    kaizenProjects: [],
    presentations: [],
  });

  assert.deepEqual(cascade.warehouseIds, ['wh-dlc-1']);
  assert.deepEqual(cascade.buildingIds, ['bld-dlc-1']);
  assert.deepEqual(cascade.floorIds, ['flr-dlc-1']);
  assert.deepEqual(cascade.layoutObjectIds, ['obj-1']);
});

test('Mezzanine 1, Mezzanine 2, AC Room Mezzanine 2, and Area dibawah Mezzanine all sync cleanly even when stacked/overlapping in XY', () => {
  const mezz1: LayoutObject = {
    id: 'obj-mezz-1',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'mezzanine_type1',
    name: 'Mezzanine 1',
    x: 20,
    y: 20,
    z: 0,
    length: 20,
    width: 10,
    height: 3.2,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {
      mezzanine: {
        mezzanineType: 1,
        elevation: 3.2,
        frameHeight: 3.2,
        upperHeight: 3.0,
        underUsableGround: true,
        underFunction: 'storage',
        underStorageType: 'Floor Stacking',
        upperStorageType: 'Mezzanine',
        underPP: 0,
        upperPP: 0,
        occupiedUnderPP: 0,
        occupiedUpperPP: 0,
      },
    },
  };

  const mezz2: LayoutObject = {
    id: 'obj-mezz-2',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'mezzanine_type2',
    name: 'Mezzanine 2',
    x: 50,
    y: 20,
    z: 0,
    length: 20,
    width: 10,
    height: 2.4,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {
      mezzanine: {
        mezzanineType: 2,
        elevation: 2.4,
        frameHeight: 2.4,
        upperHeight: 2.8,
        underUsableGround: true,
        underFunction: 'storage',
        underStorageType: 'Floor Stacking',
        upperStorageType: 'Mezzanine',
        underPP: 0,
        upperPP: 0,
        occupiedUnderPP: 0,
        occupiedUpperPP: 0,
      },
    },
  };

  // AC Room placed on top of Mezzanine 2 (elevated Z = 2.4) AND overlapping the ground zone below!
  const acRoomMezz2: LayoutObject = {
    id: 'obj-ac-mezz-2',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'ac_room',
    name: 'AC Room Mezzanine 2',
    x: 50,
    y: 20,
    z: 2.4,
    length: 10,
    width: 8,
    height: 2.6,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {
      room: {
        usageFunction: 'operational',
        temperatureC: 20,
      },
    },
  };

  // Area dibawah Mezzanine (at Z = 0, directly below Mezzanine 2 & AC Room Mezzanine 2)
  const underMezz: LayoutObject = {
    id: 'obj-under-mezz',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'customer_area',
    name: 'Area dibawah Mezzanine',
    x: 50,
    y: 20,
    z: 0,
    length: 20,
    width: 10,
    height: 2.3,
    rotation: 0,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    visible: true,
    properties: {},
  };

  const floorObjs = [mezz1, mezz2, acRoomMezz2, underMezz];

  // All 4 MUST be syncable despite XY overlap!
  for (const obj of floorObjs) {
    assert.equal(isSyncableLayoutZone(obj, floorObjs), true, `${obj.name} must be syncable`);
  }

  const candidates = findLayoutZonesForSync({
    layoutObjects: floorObjs,
    allocations: [],
    customers: [MARUBENI],
    floors: [TEST_FLOOR],
    warehouses: [TEST_WH],
    sites: [TEST_SITE],
  });
  assert.equal(candidates.length, 4);
  assert.equal(candidates.find((c) => c.obj.id === 'obj-ac-mezz-2')?.inferredStorageType, 'AC Room');
  assert.equal(candidates.find((c) => c.obj.id === 'obj-mezz-1')?.inferredStorageType, 'Mezzanine');
  assert.equal(candidates.find((c) => c.obj.id === 'obj-mezz-2')?.inferredStorageType, 'Mezzanine');
  assert.equal(candidates.find((c) => c.obj.id === 'obj-under-mezz')?.areaSqm, 200);

  // Building allocations for all 4 produces valid distinct records with matching storage types
  const builtAllocs = floorObjs.map((obj) =>
    buildAllocationFromLayoutObject({
      obj,
      floor: TEST_FLOOR,
      customerId: MARUBENI.id,
      floorObjects: floorObjs,
    })
  );
  assert.equal(builtAllocs.find((a) => a.sourceObjectId === 'obj-ac-mezz-2')?.storageType, 'AC Room');
  assert.equal(builtAllocs.find((a) => a.sourceObjectId === 'obj-mezz-2')?.storageType, 'Mezzanine');
  assert.equal(builtAllocs.find((a) => a.sourceObjectId === 'obj-mezz-1')?.storageType, 'Mezzanine');

  // Reassigning an allocation to a DIFFERENT customer generates a new ID (respects Firestore immutable customerId rule)
  const reassigned = buildAllocationFromLayoutObject({
    obj: acRoomMezz2,
    floor: TEST_FLOOR,
    customerId: 'cust-other',
    existingAllocation: builtAllocs[2],
    floorObjects: floorObjs,
  });
  assert.notEqual(reassigned.id, builtAllocs[2].id);
  assert.equal(reassigned.customerId, 'cust-other');

  // Elevated AC Room above Area dibawah Mezzanine should NOT trigger false overlap warnings
  const breakdown = calculateFloorAreaBreakdown(TEST_FLOOR, floorObjs, builtAllocs);
  const overlapWarnings = breakdown.warnings.filter(
    (w) => w.code === 'DUPLICATE_OBJECT' || w.code === 'RACK_OVERLAP' || w.code === 'RACK_COLUMN_OVERLAP'
  );
  assert.equal(overlapWarnings.length, 0);
});

test('collectCustomerCascadeDeleteIds gathers dependent allocations, presentations, layout objects, and opportunities only for target customer', () => {
  const cascade = collectCustomerCascadeDeleteIds(MARUBENI.id, {
    allocations: [
      {
        id: 'alloc-mrb-1',
        customerId: MARUBENI.id,
        projectName: 'MRB Mezz',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        buildingId: 'bld-dlc-1',
        floorId: 'flr-dlc-1',
        zoneName: 'Mezzanine 1',
        storageType: 'Mezzanine',
        handlingMethod: 'Reach Truck',
        billingMethod: 'm2',
        contractRate: 135000,
        billingPeriod: 'monthly',
        contractedCapacity: 200,
        actualCapacity: 200,
        reservedCapacity: 200,
        effectiveHeight: 3.2,
        polygonPoints: [[0, 0], [10, 0], [10, 20], [0, 20]],
        status: 'active',
        startDate: '2026-01-01',
        endDate: '2027-01-01',
        picName: 'PIC',
      },
      {
        id: 'alloc-other',
        customerId: 'cust-other',
        projectName: 'Other',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        buildingId: 'bld-dlc-1',
        floorId: 'flr-dlc-1',
        zoneName: 'Z2',
        storageType: 'Floor Stacking',
        handlingMethod: 'Reach Truck',
        billingMethod: 'm2',
        contractRate: 135000,
        billingPeriod: 'monthly',
        contractedCapacity: 100,
        actualCapacity: 100,
        reservedCapacity: 100,
        effectiveHeight: 6,
        polygonPoints: [[0, 0], [10, 0], [10, 10], [0, 10]],
        status: 'active',
        startDate: '2026-01-01',
        endDate: '2027-01-01',
        picName: 'PIC',
      },
    ],
    presentations: [
      {
        id: 'pres-mrb-1',
        title: 'Marubeni Pitch',
        customerId: MARUBENI.id,
        viewerEmail: 'tanaka@marubeni.example',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        floorId: 'flr-dlc-1',
        proposedAllocationIds: ['alloc-mrb-1'],
        show2D: true,
        show3D: true,
        approved: true,
        notes: '',
        createdAt: '2026-01-01',
      },
    ],
    layoutObjects: [
      {
        id: 'obj-mrb-zone',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        buildingId: 'bld-dlc-1',
        floorId: 'flr-dlc-1',
        objectType: 'ac_room',
        name: 'AC Room Mezzanine 2',
        x: 50,
        y: 20,
        z: 2.4,
        length: 10,
        width: 8,
        height: 2.6,
        rotation: 0,
        geometryType: 'rectangle',
        status: 'occupied',
        customerId: MARUBENI.id,
        properties: {},
      },
      {
        id: 'obj-other-zone',
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        buildingId: 'bld-dlc-1',
        floorId: 'flr-dlc-1',
        objectType: 'customer_area',
        name: 'Other Zone',
        x: 10,
        y: 10,
        z: 0,
        length: 10,
        width: 10,
        height: 6,
        rotation: 0,
        geometryType: 'rectangle',
        status: 'occupied',
        customerId: 'cust-other',
        properties: {},
      },
    ],
    salesOpportunities: [
      {
        id: 'opp-mrb-1',
        prospectName: 'Marubeni Expansion',
        customerId: MARUBENI.id,
        siteId: 'site-dlc',
        warehouseId: 'wh-dlc-1',
        storageType: 'Mezzanine',
        proposedCapacity: 200,
        billingMethod: 'm2',
        estimatedRate: 135000,
        estimatedMonthlyRevenue: 27000000,
        stage: 'proposal',
        salesPic: 'PIC',
        targetStart: '2026-12-31',
        notes: '',
      },
    ],
  });

  assert.deepEqual(cascade.allocationIds, ['alloc-mrb-1']);
  assert.deepEqual(cascade.presentationIds, ['pres-mrb-1']);
  assert.deepEqual(cascade.affectedLayoutObjectIds, ['obj-mrb-zone']);
  assert.deepEqual(cascade.affectedSalesOpportunityIds, ['opp-mrb-1']);
});

test('daily and weekly PP rental billing calculates periodAmount and 30-day monthlyEquivalent accurately', () => {
  const sprRack: LayoutObject = {
    id: 'obj-mlc-rk',
    siteId: 'site-dlc',
    warehouseId: 'wh-dlc-1',
    buildingId: 'bld-dlc-1',
    floorId: 'flr-dlc-1',
    objectType: 'spr_rack',
    name: 'RK',
    x: 10,
    y: 12,
    z: 0,
    length: 23,
    width: 0.9,
    height: 8.25,
    rotation: 90,
    geometryType: 'rectangle',
    status: 'occupied',
    customerId: MARUBENI.id,
    properties: {
      spr: {
        bays: 8,
        levels: 4,
        ppPerBayLevel: 2,
        bayWidth: 2.7,
        bayDepth: 0.9,
        beamHeight: 1.8,
        rackType: 'single',
        mheType: 'Reach Truck',
        aisleWidth: 3.5,
        occupiedPP: 22,
        reservedPP: 0,
        blockedPP: 0,
      },
    },
  };

  // Case 1: Fixed daily contract 16 PP × Rp 10,000/hari (stays at 16 PP even when occupiedPP is 22)
  const dailyFixedAlloc = buildAllocationFromLayoutObject({
    obj: sprRack,
    floor: TEST_FLOOR,
    customerId: MARUBENI.id,
    billingMethod: 'PP',
    billingPeriod: 'daily',
    contractedCapacity: 16,
    contractRate: 10000,
    fixedBilling: true,
    floorObjects: [sprRack],
  });
  assert.equal(dailyFixedAlloc.billingPeriod, 'daily');
  assert.equal(dailyFixedAlloc.contractedCapacity, 16);
  assert.equal(dailyFixedAlloc.contractRate, 10000);

  const dailyFixedBill = calculateAllocationBilling({ ...dailyFixedAlloc, actualCapacity: 22 });
  assert.equal(dailyFixedBill.periodAmount, 160000);
  assert.equal(dailyFixedBill.monthlyEquivalent, 4800000);

  // Case 2: Non-fixed daily contract (bills max(contracted 16, actual 22) = 22 PP × Rp 10,000/hari)
  const dailyVarAlloc = buildAllocationFromLayoutObject({
    obj: sprRack,
    floor: TEST_FLOOR,
    customerId: MARUBENI.id,
    billingMethod: 'PP',
    billingPeriod: 'daily',
    contractedCapacity: 16,
    contractRate: 10000,
    fixedBilling: false,
    floorObjects: [sprRack],
  });
  const dailyVarBill = calculateAllocationBilling({ ...dailyVarAlloc, actualCapacity: 22 });
  assert.equal(dailyVarBill.periodAmount, 220000);
  assert.equal(dailyVarBill.monthlyEquivalent, 6600000);

  // Case 3: Weekly billing period multiplies periodAmount by 4.33 for monthly equivalent
  const weeklyAlloc = buildAllocationFromLayoutObject({
    obj: sprRack,
    floor: TEST_FLOOR,
    customerId: MARUBENI.id,
    billingMethod: 'PP',
    billingPeriod: 'weekly',
    contractedCapacity: 16,
    contractRate: 70000,
    fixedBilling: true,
    floorObjects: [sprRack],
  });
  assert.equal(weeklyAlloc.billingPeriod, 'weekly');
  const weeklyBill = calculateAllocationBilling(weeklyAlloc);
  assert.equal(weeklyBill.periodAmount, 1120000);
  assert.equal(weeklyBill.monthlyEquivalent, Math.round(1120000 * 4.33 * 100) / 100);
});


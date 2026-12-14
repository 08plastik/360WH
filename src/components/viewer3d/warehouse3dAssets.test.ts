import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_3D_MULTI_FLOOR_MODE,
  buildAcRoomWallSegments,
  buildWallPanelsWithOpenings,
  computeFloorStackInstances,
  computeFloorStackLayout3D,
  computeInteriorRoofAnchor,
  computeSmallCartonSubBoxes,
  computeSprPalletBoxSize,
  computeSprRackSlotStates,
  computeWallOpeningsForSegment,
  getRoomFootprintPolygon,
  pointInPolygon2D,
  resolveDisplayed3DScope,
  resolveMezzanineDeckHeight,
} from './warehouse3dAssets';
import {
  calculateFloorStackingMetrics,
  computeFloorStackFootprintPlan,
  computeNestainerFootprintPlan,
} from '../../engine/capacity';

test('computeFloorStackInstances generates layered wood pallets and cartons', () => {
  const result = computeFloorStackInstances(6, 4, 3.2, 2, 1.2, 1.0, 1.0);
  assert.ok(result.pallets.length > 0, 'should generate pallet base instances');
  assert.equal(result.pallets.length, result.cartons.length);
  assert.equal(result.pallets.length % 2, 0);
  assert.ok(result.pallets[1].y > result.pallets[0].y);
  assert.ok(result.cartons[0].y > result.pallets[0].y);
});

test('computeFloorStackLayout3D shows ONLY green available boxes when occupiedPP is 0', () => {
  const res = computeFloorStackLayout3D({
    length: 12,
    width: 8,
    height: 3.0,
    stackLayers: 2,
    totalPP: 100,
    occupiedPP: 0,
  });
  assert.equal(res.pallets.length, 0, 'no pallets should appear when occupiedPP is 0');
  assert.equal(res.cargos.length, 0, 'no cargo should appear when occupiedPP is 0');
  assert.ok(res.availablePads.length > 0, 'available green pads should fill the empty zone');
});

test('computeFloorStackLayout3D splits occupied cargo and green available pads accurately', () => {
  const res = computeFloorStackLayout3D({
    length: 8,
    width: 6,
    height: 3.0,
    stackLayers: 2,
    totalPP: 50,
    occupiedPP: 20,
  });
  // 20 occupied PP out of 50 -> 10 full 2-layer stacks occupied, remainder green pads
  assert.ok(res.cargos.length > 0 && res.availablePads.length > 0);
  assert.equal(res.pallets.length, res.cargos.length);
});

test('computeFloorStackLayout3D supports custom L-shape polygon footprints in world space', () => {
  const lPoly: Array<[number, number]> = [
    [0, 0],
    [20, 0],
    [20, 8],
    [10, 8],
    [10, 16],
    [0, 16],
  ];
  const res = computeFloorStackLayout3D({
    length: 20,
    width: 16,
    height: 3.0,
    stackLayers: 2,
    totalPP: 160,
    occupiedPP: 80,
    polygonPoints: lPoly,
  });
  assert.equal(res.isWorldSpace, true);
  assert.ok(res.cargos.length > 0, 'polygon floor stacking must render 3D cargos');
  assert.ok(res.availablePads.length > 0, 'polygon floor stacking must render available pads');
  // Every generated item must lie strictly inside the L-polygon (none in the cutout [10..20, 8..16])
  for (const item of [...res.cargos, ...res.availablePads]) {
    assert.equal(pointInPolygon2D(item.x, item.z, lPoly), true);
    assert.equal(item.x > 10.5 && item.z > 8.5, false, 'no slot may fall in the L-cutout');
  }
});

test('computeSprRackSlotStates produces zero occupied slots when occupiedPP is 0', () => {
  const states = computeSprRackSlotStates(24, 24, 0, 0);
  assert.equal(states.filter((s) => s === 'occupied').length, 0);
  assert.equal(states.filter((s) => s === 'available').length, 24);
});

test('computeSprRackSlotStates maps exact occupied, reserved, and available counts', () => {
  const states = computeSprRackSlotStates(24, 24, 10, 4);
  assert.equal(states.filter((s) => s === 'occupied').length, 10);
  assert.equal(states.filter((s) => s === 'reserved').length, 4);
  assert.equal(states.filter((s) => s === 'available').length, 10);
});

test('computeSprPalletBoxSize fits 1 master box flush to configured pallet size and clamps within bay slot', () => {
  const standard = computeSprPalletBoxSize({
    slotWidth: 1.35,
    maxDepth: 1.15,
    levelHeight: 1.5,
    palletLength: 1.2,
    palletWidth: 1.0,
    hasWoodPallet: true,
  });
  assert.equal(standard.palletW, 1.2);
  assert.equal(standard.palletD, 1.0);
  assert.equal(standard.palletDeckH, 0.14);
  // 1 box matches pallet footprint (98.5% flush)
  assert.ok(Math.abs(standard.boxW - 1.2 * 0.985) < 0.001);
  assert.ok(Math.abs(standard.boxD - 1.0 * 0.985) < 0.001);
  assert.ok(standard.boxH >= 1.0 && standard.boxH <= 1.25);

  // Oversized pallet request clamps safely inside tight bay slot
  const clamped = computeSprPalletBoxSize({
    slotWidth: 1.0,
    maxDepth: 0.95,
    levelHeight: 1.5,
    palletLength: 1.4,
    palletWidth: 1.2,
    hasWoodPallet: false,
  });
  assert.ok(clamped.palletW <= 0.92 + 0.001);
  assert.equal(clamped.palletD, 0.95);
  assert.equal(clamped.palletDeckH, 0);
});

test('computeSmallCartonSubBoxes builds 2x2x2 small stacked cartons strictly inside pallet bounds', () => {
  const slot = { x: 2, y: 1.0, z: 3, sx: 1.18, sy: 1.0, sz: 0.98, tintVariant: 1 };
  const boxes8 = computeSmallCartonSubBoxes(slot, 8);
  assert.equal(boxes8.length, 8, 'default small carton stack produces 2x2x2 = 8 boxes');

  for (const b of boxes8) {
    assert.ok(b.x - b.sx / 2 >= slot.x - slot.sx / 2 - 1e-6);
    assert.ok(b.x + b.sx / 2 <= slot.x + slot.sx / 2 + 1e-6);
    assert.ok(b.z - b.sz / 2 >= slot.z - slot.sz / 2 - 1e-6);
    assert.ok(b.z + b.sz / 2 <= slot.z + slot.sz / 2 + 1e-6);
    assert.ok(b.y - b.sy / 2 >= slot.y - slot.sy / 2 - 1e-6);
    assert.ok(b.y + b.sy / 2 <= slot.y + slot.sy / 2 + 1e-6);
  }

  const boxes4 = computeSmallCartonSubBoxes(slot, 4);
  assert.equal(boxes4.length, 4, 'capped small carton stack produces 2x2x1 = 4 boxes');
});

test('computeWallOpeningsForSegment & buildWallPanelsWithOpenings cut clean doorway holes for rolling doors', () => {
  const doors = [
    { x: 15, y: 0.1, length: 4.0, width: 0.6, height: 4.2, rotation: 0, objectType: 'loading_door' },
    { x: 42, y: -0.1, length: 4.0, width: 0.6, height: 4.2, rotation: 0, objectType: 'loading_door' },
    { x: 25, y: 12, length: 4.0, width: 0.6, height: 4.2, rotation: 0, objectType: 'loading_door' }, // far away -> ignored
  ];
  const openings = computeWallOpeningsForSegment(0, 0, 60, 0, doors);
  assert.equal(openings.length, 2, 'only the 2 doors on the wall should create openings');
  assert.ok(openings[0].tStart < 14 && openings[0].tEnd > 16);

  const panels = buildWallPanelsWithOpenings(60, 12, openings);
  // Expect 3 full-height wall sections + 2 overhead lintel headers above the doors = 5 panels
  assert.equal(panels.length, 5);
  const headers = panels.filter((p) => p.isHeader);
  assert.equal(headers.length, 2);
  for (const h of headers) {
    assert.equal(h.yBottom, 4.2, 'header starts right above the rolling door opening');
    assert.ok(Math.abs(h.height - 7.8) < 0.01);
  }
});

test('computeSprRackSlotStates guarantees 100% full fill and proportional scaling when renderSlotCount differs from totalPP', () => {
  // User case: 136/136 occupied must fill 100% of rendered slots even if renderSlotCount is 136 or 272
  const exactFull = computeSprRackSlotStates(136, 136, 136, 0);
  assert.equal(exactFull.filter((s) => s === 'occupied').length, 136);
  assert.equal(exactFull.filter((s) => s === 'available').length, 0);

  const scaledFull = computeSprRackSlotStates(272, 136, 136, 0);
  assert.equal(scaledFull.filter((s) => s === 'occupied').length, 272);
  assert.equal(scaledFull.filter((s) => s === 'available').length, 0);

  // 50% occupied scales proportionally to 50% of rendered slots
  const half = computeSprRackSlotStates(200, 100, 50, 0);
  assert.equal(half.filter((s) => s === 'occupied').length, 100);
  assert.equal(half.filter((s) => s === 'available').length, 100);
});

test('computeFloorStackLayout3D generates internal aisle strips with zero overlapping pallets in aisle_layout mode', () => {
  const res = computeFloorStackLayout3D({
    length: 12,
    width: 12,
    height: 3.0,
    stackLayers: 2,
    palletLength: 1.2,
    palletWidth: 1.0,
    totalPP: 80,
    occupiedPP: 80,
    aisleMode: 'aisle_layout',
    palletGap: 0.15,
    internalAisleWidth: 3.5,
    rowsPerBlock: 2,
    aisleOrientation: 'horizontal',
  });
  assert.ok(res.internalAisles.length >= 1, 'should emit internal aisle strip in 3D');
  assert.ok(res.cargos.length > 0, '100% occupied should render cargos');
  assert.equal(res.availablePads.length, 0, '100% occupied should leave zero available green pads');
  // No cargo center may fall inside any internal aisle strip
  for (const aisle of res.internalAisles) {
    const zMin = aisle.z - aisle.sz / 2;
    const zMax = aisle.z + aisle.sz / 2;
    for (const c of res.cargos) {
      assert.ok(c.z <= zMin || c.z >= zMax, 'cargo must not sit inside internal aisle');
    }
  }
});

test('resolveMezzanineDeckHeight renders 5m and >5m structural mezzanines at exact input frameHeight even if legacy obj.height is 3.4m', () => {
  const legacySaved5m = {
    height: 3.4,
    z: 0,
    properties: { mezzanine: { frameHeight: 5.0 } },
  };
  assert.equal(resolveMezzanineDeckHeight(legacySaved5m, 15), 5.0);

  const tallConcrete = {
    height: 3.2,
    z: 0,
    properties: { mezzanine: { frameHeight: 6.8 } },
  };
  assert.equal(resolveMezzanineDeckHeight(tallConcrete, 15), 6.8);

  // Interactive 3D section cut slider still clips cleanly when lowered below deck
  assert.equal(resolveMezzanineDeckHeight(tallConcrete, 4.0), 4.0);
});

test('AC Room unified helpers handle Rectangle, L-Shape, and Polygon with user-placed doors & interior roof anchor', () => {
  // 1. Rectangle AC Room -> 4 perimeter edges; door placed on bottom wall creates opening only on that wall
  const rectAc = {
    x: 20,
    y: 10,
    z: 0,
    length: 10,
    width: 8,
    rotation: 0,
    geometryType: 'rectangle',
  };
  const rectPoly = getRoomFootprintPolygon(rectAc);
  assert.equal(rectPoly.length, 4);

  const doorOnBottom = {
    x: 20,
    y: 14, // bottom edge of [15..25] x [6..14]
    z: 0,
    length: 1.6,
    width: 0.4,
    height: 2.3,
    rotation: 0,
    objectType: 'door',
  };
  const elevatedDoorIgnored = {
    x: 20,
    y: 6, // top edge, but on mezzanine Z=5m -> must NOT cut ground AC room
    z: 5,
    length: 1.6,
    width: 0.4,
    height: 2.3,
    rotation: 0,
    objectType: 'door',
  };

  const rectSegsNoDoor = buildAcRoomWallSegments(rectAc, 4.0, []);
  assert.equal(rectSegsNoDoor.length, 4);
  assert.ok(rectSegsNoDoor.every((s) => s.panels.length === 1 && !s.panels[0].isHeader), 'without doors, all 4 white walls are solid');

  const rectSegsWithDoor = buildAcRoomWallSegments(rectAc, 4.0, [doorOnBottom, elevatedDoorIgnored]);
  const headerSegments = rectSegsWithDoor.filter((s) => s.panels.some((p) => p.isHeader));
  assert.equal(headerSegments.length, 1, 'only the single wall with user-placed door on same Z has a doorway cutout');

  // 2. Concave L-Shape AC Room -> 6 edges, interior roof anchor must lie strictly inside the L-Shape
  const lShapePoly: Array<[number, number]> = [
    [0, 0],
    [12, 0],
    [12, 4],
    [4, 4],
    [4, 12],
    [0, 12],
  ];
  const lAc = {
    x: 6,
    y: 6,
    z: 0,
    length: 12,
    width: 12,
    rotation: 0,
    geometryType: 'polygon',
    polygonPoints: lShapePoly,
  };
  const lSegs = buildAcRoomWallSegments(lAc, 4.0, []);
  assert.equal(lSegs.length, 6, 'L-Shape AC room produces 6 perimeter white wall segments');

  const anchor = computeInteriorRoofAnchor(lShapePoly);
  assert.equal(pointInPolygon2D(anchor.x, anchor.y, lShapePoly), true, 'roof HVAC anchor must be inside concave L-Shape');
  assert.ok(anchor.clearance >= 1.5, 'roof anchor picks the widest interior roof area');
});

test('2D/3D/Capacity 1:1 parity on large Floor Stacking zone (>500 slots) with vertical internal aisles', () => {
  const cfg = {
    length: 40,
    width: 26,
    palletLength: 1.2,
    palletWidth: 1.0,
    stackLayers: 2,
    aisleMode: 'aisle_layout' as const,
    palletGap: 0.1,
    internalAisleWidth: 3.5,
    rowsPerBlock: 9,
    aisleOrientation: 'vertical' as const,
  };

  const mockObj = {
    id: 'fs-large',
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    objectType: 'floor_stacking' as const,
    name: 'Large Floor Stack',
    x: 20,
    y: 13,
    z: 0,
    length: cfg.length,
    width: cfg.width,
    height: 5.0,
    rotation: 0,
    geometryType: 'rectangle' as const,
    status: 'available' as const,
    properties: {
      floorStacking: {
        palletLength: cfg.palletLength,
        palletWidth: cfg.palletWidth,
        stackLayers: cfg.stackLayers,
        maxStackHeight: 5.0,
        aisleAccessFactor: 0.85,
        occupiedPP: 0,
        mheType: 'Forklift Counterbalance' as const,
        aisleMode: cfg.aisleMode,
        palletGap: cfg.palletGap,
        internalAisleWidth: cfg.internalAisleWidth,
        rowsPerBlock: cfg.rowsPerBlock,
        aisleOrientation: cfg.aisleOrientation,
      },
    },
  };

  const metrics = calculateFloorStackingMetrics(mockObj);
  const plan2D = computeFloorStackFootprintPlan(cfg);

  // Verify large zone (>500 footprint slots) is NOT downsampled by the old 220-slot 3D cap
  assert.ok(plan2D.slots.length > 500, `Expected >500 footprint slots, got ${plan2D.slots.length}`);
  assert.equal(plan2D.slots.length, metrics.palletsPerLayer, '2D footprint slot count must equal capacity palletsPerLayer');
  assert.equal(plan2D.aisleBands.length, 2, '40m wide zone with 9-col blocks and 3.5m vertical aisles must have 2 vertical aisles');

  // 0% occupied -> 3D available pads must match 2D slots 1:1
  const res3DEmpty = computeFloorStackLayout3D({
    ...cfg,
    height: 3.2,
    totalPP: metrics.totalPP,
    occupiedPP: 0,
  });
  assert.equal(res3DEmpty.availablePads.length, plan2D.slots.length, '3D empty available pads must match 2D slot count 1:1');
  assert.equal(res3DEmpty.internalAisles.length, plan2D.aisleBands.length, '3D internal aisles must match 2D internal aisles 1:1');
  assert.equal(res3DEmpty.cargos.length, 0);

  // Partial occupancy -> occupied footprint stacks + available green pads === 2D slots 1:1
  const occupiedFootprints = 120;
  const res3DPartial = computeFloorStackLayout3D({
    ...cfg,
    height: 3.2,
    totalPP: metrics.totalPP,
    occupiedPP: occupiedFootprints * cfg.stackLayers,
  });
  const rendered3DOccupiedStacks = res3DPartial.cargos.length / cfg.stackLayers;
  assert.equal(rendered3DOccupiedStacks, occupiedFootprints, '3D occupied stack count must equal exact occupied footprints');
  assert.equal(
    rendered3DOccupiedStacks + res3DPartial.availablePads.length,
    plan2D.slots.length,
    '3D occupied + available footprint slots must match 2D slot count 1:1',
  );
});

test('2D/3D/Capacity 1:1 parity in ratio mode respects aisleAccessFactor accurately', () => {
  const makeRatioObj = (aisleAccessFactor: number) => ({
    id: `fs-ratio-${aisleAccessFactor}`,
    siteId: 's1',
    warehouseId: 'w1',
    buildingId: 'b1',
    floorId: 'f1',
    objectType: 'floor_stacking' as const,
    name: 'Ratio Floor Stack',
    x: 9,
    y: 7,
    z: 0,
    length: 18,
    width: 14,
    height: 4.5,
    rotation: 0,
    geometryType: 'rectangle' as const,
    status: 'available' as const,
    properties: {
      floorStacking: {
        palletLength: 1.2,
        palletWidth: 1.0,
        stackLayers: 2,
        maxStackHeight: 4.5,
        aisleAccessFactor,
        occupiedPP: 0,
        mheType: 'Forklift Counterbalance' as const,
        aisleMode: 'ratio' as const,
      },
    },
  });

  const lowAccess = calculateFloorStackingMetrics(makeRatioObj(0.5));
  const planLow = computeFloorStackFootprintPlan({
    length: 18,
    width: 14,
    palletLength: 1.2,
    palletWidth: 1.0,
    aisleMode: 'ratio',
    aisleAccessFactor: 0.5,
  });
  const res3DLow = computeFloorStackLayout3D({
    length: 18,
    width: 14,
    height: 3.2,
    stackLayers: 2,
    palletLength: 1.2,
    palletWidth: 1.0,
    totalPP: lowAccess.totalPP,
    occupiedPP: 0,
    aisleMode: 'ratio',
    aisleAccessFactor: 0.5,
  });

  assert.equal(planLow.slots.length, lowAccess.palletsPerLayer, 'ratio mode 2D slots must equal capacity palletsPerLayer');
  assert.equal(res3DLow.availablePads.length, planLow.slots.length, 'ratio mode 3D slots must equal 2D slots 1:1');

  const highAccess = calculateFloorStackingMetrics(makeRatioObj(0.85));
  const planHigh = computeFloorStackFootprintPlan({
    length: 18,
    width: 14,
    palletLength: 1.2,
    palletWidth: 1.0,
    aisleMode: 'ratio',
    aisleAccessFactor: 0.85,
  });
  assert.equal(planHigh.slots.length, highAccess.palletsPerLayer);
  assert.ok(planHigh.slots.length > planLow.slots.length, 'higher aisleAccessFactor must draw proportionally more pallet slots');
});

test('computeNestainerFootprintPlan renders full cage count on large Nestainer zones without 10x6 cap', () => {
  const plan = computeNestainerFootprintPlan({
    length: 24,
    width: 15,
  });
  assert.ok(plan.cells.length > 100, `Expected >100 Nestainer cells on 24x15m zone (old cap was 60), got ${plan.cells.length}`);
  assert.equal(plan.isWorldSpace, false);
});

test('3D Viewer defaults to active floor only so empty Ground Floor in 2D shows no ghost mezzanine objects in 3D', () => {
  assert.equal(DEFAULT_3D_MULTI_FLOOR_MODE, false);

  const floors = [
    { id: 'flr-blc-1a-gf', name: 'Ground Floor (L-Shape)' },
    { id: 'flr-blc-1a-mz', name: 'Mezzanine Level +3.2m' },
  ];
  const objects = [
    { id: 'obj-blc-mz-shelf-1', floorId: 'flr-blc-1a-mz', name: 'E-Com Shelving Bank S1' },
  ];

  // Default mode: strictly matches 2D active floor (empty ground floor -> 0 objects in 3D)
  const activeOnly = resolveDisplayed3DScope(floors, floors[0], objects, DEFAULT_3D_MULTI_FLOOR_MODE);
  assert.equal(activeOnly.displayedFloors.length, 1);
  assert.equal(activeOnly.displayedFloors[0].id, 'flr-blc-1a-gf');
  assert.equal(activeOnly.displayedObjects.length, 0);

  // Explicit multi-floor mode: shows both floors and objects
  const allFloors = resolveDisplayed3DScope(floors, floors[0], objects, true);
  assert.equal(allFloors.displayedFloors.length, 2);
  assert.equal(allFloors.displayedObjects.length, 1);
  assert.equal(allFloors.displayedObjects[0].name, 'E-Com Shelving Bank S1');
});






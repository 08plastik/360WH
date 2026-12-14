import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignObjectsByEdge,
  applyPolygonPointsToObject,
  computeObjectSnapPosition,
  computeResizedRectObject,
  convertObjectToLShapePolygon,
  convertObjectToPolygon,
  convertObjectToRectangle,
  getEffectiveSprBayWidth,
  getPolygonEdgeMidpoints,
  getRectResizeHandles,
  insertPolygonVertexAtEdge,
  isShapeEditableObject,
  removePolygonVertex,
  updateMezzanineFrameHeight,
  updateMezzanineType,
  updateSprRackBayCount,
} from './shapeEditing';
import { LayoutObject } from '../types/warehouse';

const makeObj = (overrides: Partial<LayoutObject> = {}): LayoutObject => ({
  id: 'obj-1',
  siteId: 'site-1',
  warehouseId: 'wh-1',
  buildingId: 'bld-1',
  floorId: 'flr-1',
  objectType: 'floor_stacking',
  name: 'Zone A',
  x: 20,
  y: 15,
  z: 0,
  length: 10,
  width: 6,
  height: 4,
  rotation: 0,
  geometryType: 'rectangle',
  status: 'available',
  locked: false,
  properties: {},
  ...overrides,
});

test('isShapeEditableObject allows Storage, Mezzanine & Rooms, Aisles & MHE, and Operations & Zones but excludes Structure', () => {
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'spr_rack' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'floor_stacking' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'mezzanine_type1' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'ac_room' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'reach_truck_aisle' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'inbound' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'customer_area' })), true);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'column_square' })), false);
  assert.equal(isShapeEditableObject(makeObj({ objectType: 'building_wall' })), false);
});

test('getRectResizeHandles computes 8 accurate handles for both unrotated and 90-deg rotated objects', () => {
  const obj = makeObj({ x: 20, y: 15, length: 10, width: 6, rotation: 0 });
  const handles = getRectResizeHandles(obj);
  assert.equal(handles.length, 8);
  const byId = Object.fromEntries(handles.map((h) => [h.id, h]));
  assert.deepEqual([byId.nw.x, byId.nw.y], [15, 12]);
  assert.deepEqual([byId.e.x, byId.e.y], [25, 15]);
  assert.deepEqual([byId.se.x, byId.se.y], [25, 18]);

  const rotated = makeObj({ x: 20, y: 15, length: 10, width: 6, rotation: 90 });
  const rHandles = Object.fromEntries(getRectResizeHandles(rotated).map((h) => [h.id, h]));
  // East handle (+5, 0) rotated +90 deg -> (0, +5) => (20, 20)
  assert.deepEqual([rHandles.e.x, rHandles.e.y], [20, 20]);
});

test('computeResizedRectObject anchors opposite edge, clamps minimum size, and syncs SPR bays', () => {
  const obj = makeObj({ x: 20, y: 15, length: 10, width: 6 });
  // Drag East handle from x=25 to x=29 -> West edge stays at x=15, length becomes 14, center x becomes 22
  const resizedE = computeResizedRectObject(obj, 'e', [29, 15], true);
  assert.equal(resizedE.length, 14);
  assert.equal(resizedE.width, 6);
  assert.equal(resizedE.x, 22);
  assert.equal(resizedE.y, 15);

  // Drag NW handle past SE corner -> clamps to minSize=0.5 without flipping negative
  const clamped = computeResizedRectObject(obj, 'nw', [40, 40], false, 0.5);
  assert.equal(clamped.length, 0.5);
  assert.equal(clamped.width, 0.5);

  // SPR rack resizing updates bay count automatically
  const rack = makeObj({
    objectType: 'spr_rack',
    length: 10.8,
    width: 1.2,
    properties: {
      spr: {
        bays: 4,
        levels: 4,
        ppPerBayLevel: 2,
        bayWidth: 2.7,
        bayDepth: 1.2,
        beamHeight: 1.65,
        rackType: 'single',
        mheType: 'Reach Truck',
        aisleWidth: 3.5,
        occupiedPP: 0,
        reservedPP: 0,
        blockedPP: 0,
      },
    },
  });
  const resizedRack = computeResizedRectObject(rack, 'e', [rack.x + 10.8, rack.y], false);
  assert.equal(resizedRack.properties.spr?.bays, 6);
});

test('polygon conversion, L-shape preset, vertex insert/remove, and rectangle revert keep bounds synchronized', () => {
  const rect = makeObj({ x: 20, y: 15, length: 10, width: 6 });
  const poly = convertObjectToPolygon(rect);
  assert.equal(poly.geometryType, 'polygon');
  assert.equal(poly.polygonPoints?.length, 4);

  // Insert midpoint vertex on edge 1 and verify midpoint count
  const mids = getPolygonEdgeMidpoints(poly.polygonPoints!);
  assert.equal(mids.length, 4);
  const with5 = insertPolygonVertexAtEdge(poly.polygonPoints!, 1, [27, 15]);
  assert.equal(with5.length, 5);
  const updated = applyPolygonPointsToObject(poly, with5);
  assert.equal(updated.length, 12); // maxX moved from 25 to 27 (minX=15 -> length=12)
  assert.equal(updated.x, 21);

  // Remove vertex back to 4 (and never below 3)
  const backTo4 = removePolygonVertex(with5, 2);
  assert.equal(backTo4.length, 4);
  const tri = removePolygonVertex(backTo4, 0);
  assert.equal(tri.length, 3);
  const stillTri = removePolygonVertex(tri, 0);
  assert.equal(stillTri.length, 3);

  // L-shape preset creates 6 vertices inside bounding box
  const lShape = convertObjectToLShapePolygon(rect);
  assert.equal(lShape.geometryType, 'polygon');
  assert.equal(lShape.polygonPoints?.length, 6);

  // Revert back to rectangle cleanly removes polygonPoints
  const reverted = convertObjectToRectangle(lShape);
  assert.equal(reverted.geometryType, 'rectangle');
  assert.equal(reverted.polygonPoints, undefined);
  assert.equal(reverted.length, 10);
  assert.equal(reverted.width, 6);
});

import { generateArrayClones, generateArrayWithAisles } from './shapeEditing';
import {
  OBJECT_LIBRARY_BY_TYPE,
  VISIBLE_LIBRARY_BY_CATEGORY,
  mheTypeToAisleObjectType,
} from '../components/editor/editorLibrary';
import { TRANSLATIONS } from '../i18n/translations';

test('generateArrayClones supports X spacing, Y spacing, diagonal spacing, and polygon vertices', () => {
  const rect = makeObj({ x: 10, y: 20, locked: true });
  const clonesX = generateArrayClones(rect, 3, 12.5, 0, 'arr');
  assert.equal(clonesX.length, 2);
  assert.deepEqual([clonesX[0].x, clonesX[0].y], [22.5, 20]);
  assert.deepEqual([clonesX[1].x, clonesX[1].y], [35, 20]);
  assert.equal(clonesX[0].locked, false);

  // Diagonal X + Y with polygon vertices
  const poly = convertObjectToPolygon(makeObj({ x: 10, y: 10, length: 4, width: 2 }));
  const polyClones = generateArrayClones(poly, 2, 5, -3, 'parr');
  assert.equal(polyClones.length, 1);
  assert.deepEqual([polyClones[0].x, polyClones[0].y], [15, 7]);
  assert.deepEqual(polyClones[0].polygonPoints?.[0], [13, 6]);

  // Zero spacing on both axes returns no clones
  assert.equal(generateArrayClones(rect, 3, 0, 0).length, 0);
});

test('generateArrayWithAisles inserts centered MHE aisles between arrayed racks when clear gap >= 0.8m', () => {
  const rack = makeObj({ objectType: 'spr_rack', name: 'R1', x: 20, y: 10, length: 16.2, width: 1.2 });
  // Pitch = 1.2 + 3.5 = 4.7m along Y -> 3 racks produce 2 clones + 2 Reach Truck aisles (width 3.5m)
  const resY = generateArrayWithAisles(rack, 3, 0, 4.7, true, 'ra');
  assert.equal(resY.clones.length, 2);
  assert.equal(resY.aisles.length, 2);
  assert.equal(resY.aisles[0].objectType, 'reach_truck_aisle');
  assert.equal(resY.aisles[0].length, 16.2);
  assert.equal(resY.aisles[0].width, 3.5);
  assert.equal(resY.aisles[0].y, 12.35); // midpoint between 10 and 14.7

  // Disabled insertAisle returns 0 aisles
  const resOff = generateArrayWithAisles(rack, 3, 0, 4.7, false, 'ra2');
  assert.equal(resOff.clones.length, 2);
  assert.equal(resOff.aisles.length, 0);

  // Too-narrow gap (< 0.8m) skips aisle insertion safely
  const resNarrow = generateArrayWithAisles(rack, 3, 0, 1.5, true, 'ra3');
  assert.equal(resNarrow.clones.length, 2);
  assert.equal(resNarrow.aisles.length, 0);
});

test('consolidated library removes redundant Mezzanine and MHE Aisle duplicates while keeping backward compatibility', () => {
  const mezzItems = VISIBLE_LIBRARY_BY_CATEGORY.get('Mezzanine & Rooms') || [];
  assert.equal(
    mezzItems.filter((item) => item.type.startsWith('mezzanine')).length,
    1,
    'Only one unified Mezzanine entry should appear in sidebar'
  );
  // Legacy mezzanine_type2 remains registered for saved layouts
  assert.ok(OBJECT_LIBRARY_BY_TYPE.get('mezzanine_type2'));

  const aisleItems = VISIBLE_LIBRARY_BY_CATEGORY.get('Aisles & MHE') || [];
  assert.deepEqual(
    aisleItems.map((i) => i.type),
    ['reach_truck_aisle', 'pedestrian_path', 'forklift_aisle']
  );
  // Legacy MHE aisle types remain registered for saved layouts
  assert.ok(OBJECT_LIBRARY_BY_TYPE.get('hand_trolley_aisle'));
  assert.ok(OBJECT_LIBRARY_BY_TYPE.get('hand_pallet_aisle'));
  assert.ok(OBJECT_LIBRARY_BY_TYPE.get('counterbalance_aisle'));

  assert.equal(mheTypeToAisleObjectType('Hand Trolley', 'reach_truck_aisle'), 'hand_trolley_aisle');
  assert.equal(mheTypeToAisleObjectType('Hand Pallet', 'reach_truck_aisle'), 'hand_pallet_aisle');
  assert.equal(mheTypeToAisleObjectType('Reach Truck', 'hand_trolley_aisle'), 'reach_truck_aisle');
  assert.equal(mheTypeToAisleObjectType('Forklift Counterbalance', 'reach_truck_aisle'), 'counterbalance_aisle');
  assert.equal(mheTypeToAisleObjectType('Reach Truck', 'forklift_aisle'), 'forklift_aisle');
});

test('EN and ID translation dictionaries have identical keys with non-empty values', () => {
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const idKeys = Object.keys(TRANSLATIONS.id).sort();
  assert.deepEqual(idKeys, enKeys);
  for (const k of enKeys) {
    assert.ok(TRANSLATIONS.en[k].trim().length > 0, `Empty EN key: ${k}`);
    assert.ok(TRANSLATIONS.id[k].trim().length > 0, `Empty ID key: ${k}`);
  }
});

const makeSprRack = (overrides: Partial<LayoutObject> = {}, sprOverrides = {}): LayoutObject =>
  makeObj({
    id: 'rack-ra',
    objectType: 'spr_rack',
    name: 'RA',
    x: 40,
    y: 25,
    length: 45.9,
    width: 1.2,
    height: 6.6,
    rotation: 90,
    properties: {
      spr: {
        bays: 17,
        levels: 4,
        ppPerBayLevel: 2,
        bayWidth: 2.7,
        bayDepth: 1.2,
        beamHeight: 1.65,
        rackType: 'single',
        mheType: 'Reach Truck',
        aisleWidth: 3.5,
        occupiedPP: 136,
        reservedPP: 0,
        blockedPP: 0,
        ...sprOverrides,
      },
    },
    ...overrides,
  });

test('updateSprRackBayCount anchors start edge and keeps upright frames 0..16 collinear at 0° and 90°', () => {
  // Vertical (90°) racks RA/RB (17 bays) and RC changed from 17 -> 16 bays
  const ra = makeSprRack({ id: 'ra', name: 'RA', x: 50, y: 25, rotation: 90 });
  const rc17 = makeSprRack({ id: 'rc', name: 'RC', x: 42, y: 25, rotation: 90 });
  const rc16 = updateSprRackBayCount(rc17, 16, 'start');

  assert.equal(rc16.properties.spr?.bays, 16);
  assert.equal(rc16.length, 43.2);
  // Top edge (minY = y - length/2) MUST remain 0.00m identical to RA
  const raMinY = ra.y - ra.length / 2;
  const rcMinY = rc16.y - rc16.length / 2;
  assert.ok(Math.abs(raMinY - rcMinY) < 0.001, `Expected top edges aligned: ${raMinY} vs ${rcMinY}`);
  // Every upright frame 0..16 of RC must align with RA's frames 0..16
  for (let i = 0; i <= 16; i++) {
    const raFrameY = raMinY + i * (ra.length / 17);
    const rcFrameY = rcMinY + i * (rc16.length / 16);
    assert.ok(Math.abs(raFrameY - rcFrameY) < 0.01, `Frame ${i} mismatch: ${raFrameY} vs ${rcFrameY}`);
  }
  // Occupied PP is clamped to new max (16 * 4 * 2 = 128)
  assert.equal(rc16.properties.spr?.occupiedPP, 128);

  // Horizontal (0°) rack keeps left edge (minX = x - length/2) anchored
  const hRa = makeSprRack({ id: 'hra', x: 30, y: 10, rotation: 0 });
  const hRc16 = updateSprRackBayCount(hRa, 16, 'start');
  assert.ok(Math.abs((hRa.x - hRa.length / 2) - (hRc16.x - hRc16.length / 2)) < 0.001);

  // Custom-length 17-bay rack (e.g. 38.7m -> pitch 2.2765m) preserves custom pitch when reduced to 16 bays
  const customRa = makeSprRack({ id: 'cra', x: 50, y: 20, length: 38.7, rotation: 90 });
  const pitch = getEffectiveSprBayWidth(customRa);
  assert.ok(Math.abs(pitch - 38.7 / 17) < 0.001);
  const customRc16 = updateSprRackBayCount(customRa, 16, 'start');
  assert.equal(customRc16.properties.spr?.bays, 16);
  assert.ok(Math.abs((customRa.y - customRa.length / 2) - (customRc16.y - customRc16.length / 2)) < 0.01);
  assert.ok(Math.abs(customRc16.length / 16 - customRa.length / 17) < 0.01);
});

test('computeResizedRectObject snaps SPR rack length by bay pitch (never losing a bay to 0.5m grid) and keeps bays intact on width resize', () => {
  // 16-bay vertical (90°) rack with length 43.2m (bayWidth 2.7m)
  const rc16 = makeSprRack({ id: 'rc16', x: 42, y: 23.65, length: 43.2, rotation: 90 }, { bays: 16, occupiedPP: 128 });
  // Small drag on bottom handle (+0.6m, less than half a bay) with snapToGrid=true snaps cleanly back to 16 bays (43.2m), NOT 15 or 43.5m
  const bottomY = rc16.y + rc16.length / 2;
  const nudged = computeResizedRectObject(rc16, 'e', [rc16.x, bottomY + 0.6], true);
  assert.equal(nudged.properties.spr?.bays, 16);
  assert.equal(nudged.length, 43.2);

  // Dragging bottom handle +2.6m (nearly 1 bay) snaps cleanly to 17 bays (45.9m)
  const grown = computeResizedRectObject(rc16, 'e', [rc16.x, bottomY + 2.6], true);
  assert.equal(grown.properties.spr?.bays, 17);
  assert.equal(grown.length, 45.9);

  // Dragging width handle ('n' or 's') NEVER mutates bays
  const widened = computeResizedRectObject(rc16, 's', [rc16.x - 1.2, rc16.y], true);
  assert.equal(widened.properties.spr?.bays, 16);
  assert.equal(widened.length, 43.2);
});

test('computeObjectSnapPosition snaps 16-bay vertical rack top-to-top and bottom-to-bottom against 17-bay rack', () => {
  const ra17 = makeSprRack({ id: 'ra17', x: 50, y: 25, length: 45.9, rotation: 90 }, { bays: 17 });
  const rc16 = makeSprRack({ id: 'rc16', x: 44, y: 23.65, length: 43.2, rotation: 90 }, { bays: 16 });
  // Target center Y for top-to-top flush alignment: raMinY (2.05) + rc16.halfY (21.6) = 23.65
  // Drag slightly off (23.82 -> within 0.45m threshold) with snapToGrid=true: must snap to 23.65 (NOT 24.0 grid!)
  const snapTop = computeObjectSnapPosition(rc16, 44.0, 23.82, [ra17], true, true);
  assert.equal(snapTop.y, 23.65);
  assert.ok(Math.abs((snapTop.y - rc16.length / 2) - (ra17.y - ra17.length / 2)) < 0.001);

  // Target center Y for bottom-to-bottom flush alignment: raMaxY (47.95) - 21.6 = 26.35
  const snapBottom = computeObjectSnapPosition(rc16, 44.0, 26.2, [ra17], true, true);
  assert.equal(snapBottom.y, 26.35);
  assert.ok(Math.abs((snapBottom.y + rc16.length / 2) - (ra17.y + ra17.length / 2)) < 0.001);
});

test('alignObjectsByEdge aligns RA (17b), RB (17b), and shifted RC (16b) cleanly without changing bays or locked items', () => {
  const ra = makeSprRack({ id: 'ra', x: 50, y: 25, length: 45.9, rotation: 90 }, { bays: 17 });
  const rb = makeSprRack({ id: 'rb', x: 46, y: 25, length: 45.9, rotation: 90 }, { bays: 17 });
  const rcShifted = makeSprRack({ id: 'rc', x: 42, y: 28, length: 43.2, rotation: 90 }, { bays: 16 });
  const lockedObj = makeSprRack({ id: 'rl', x: 38, y: 30, length: 43.2, rotation: 90, locked: true }, { bays: 16 });

  const alignedTop = alignObjectsByEdge([ra, rb, rcShifted, lockedObj], ['ra', 'rb', 'rc', 'rl'], 'top');
  const nextRa = alignedTop.find((o) => o.id === 'ra')!;
  const nextRc = alignedTop.find((o) => o.id === 'rc')!;
  const nextLocked = alignedTop.find((o) => o.id === 'rl')!;

  assert.equal(nextRc.properties.spr?.bays, 16);
  assert.equal(nextRc.length, 43.2);
  assert.ok(Math.abs((nextRa.y - nextRa.length / 2) - (nextRc.y - nextRc.length / 2)) < 0.001);
  // Locked object does not move
  assert.equal(nextLocked.y, 30);
});

test('updateMezzanineFrameHeight syncs height, frameHeight, and elevation for 5m+ concrete mezzanines without clamping at 3.4m', () => {
  const mz = makeObj({
    id: 'mz-1',
    objectType: 'mezzanine_type1',
    name: 'Mezzanine 1',
    length: 20,
    width: 12,
    height: 3.2,
    properties: {
      storageType: 'Mezzanine',
      mezzanine: {
        mezzanineType: 1,
        elevation: 3.2,
        frameHeight: 3.2,
        upperHeight: 3.0,
        underFunction: 'storage',
        underStorageType: 'Floor Stacking',
        upperStorageType: 'Floor Stacking',
        underUsableGround: true,
        underPP: 60,
        upperPP: 80,
        occupiedUnderPP: 0,
        occupiedUpperPP: 0,
      },
    },
  });

  const at5 = updateMezzanineFrameHeight(mz, 5);
  assert.equal(at5.height, 5);
  assert.equal(at5.properties.mezzanine?.frameHeight, 5);
  assert.equal(at5.properties.mezzanine?.elevation, 5);

  const at65 = updateMezzanineFrameHeight(at5, 6.5);
  assert.equal(at65.height, 6.5);
  assert.equal(at65.properties.mezzanine?.frameHeight, 6.5);
  assert.equal(at65.properties.mezzanine?.elevation, 6.5);

  // Switching structure type preserves custom 6.5m height instead of resetting to 2.4m/3.2m
  const switched = updateMezzanineType(at65, 2);
  assert.equal(switched.objectType, 'mezzanine_type2');
  assert.equal(switched.height, 6.5);
  assert.equal(switched.properties.mezzanine?.frameHeight, 6.5);
});




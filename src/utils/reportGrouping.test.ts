import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ObjectCalculationRow,
  computeTraceabilityTotals,
  filterObjectCalculations,
  groupObjectCalculations,
} from './reportGrouping';

const SAMPLE_ROWS: ObjectCalculationRow[] = [
  {
    objectId: 'col-12',
    name: 'Square Column 3-12',
    objectType: 'column_square',
    classification: 'Structural Exclusion',
    footprintArea: 0.13,
    volumeCbm: 1.5,
    totalPP: 0,
    availablePP: 0,
  },
  {
    objectId: 'col-3',
    name: 'Square Column 3-3',
    objectType: 'column_square',
    classification: 'Structural Exclusion',
    footprintArea: 0.13,
    volumeCbm: 1.5,
    totalPP: 0,
    availablePP: 0,
  },
  {
    objectId: 'door-1',
    name: 'Pintu Mezzanine',
    objectType: 'door',
    classification: 'Operational',
    footprintArea: 0.1,
    volumeCbm: 0.2,
    totalPP: 0,
    availablePP: 0,
  },
  {
    objectId: 'spr-a',
    name: 'RA',
    objectType: 'spr_rack',
    classification: 'Storage',
    footprintArea: 38.7,
    volumeCbm: 240.0,
    totalPP: 136,
    availablePP: 20,
  },
  {
    objectId: 'spr-b',
    name: 'RB',
    objectType: 'spr_rack',
    classification: 'Storage',
    footprintArea: 38.7,
    volumeCbm: 240.0,
    totalPP: 136,
    availablePP: 0,
  },
  {
    objectId: 'fs-1',
    name: 'Floor Stack West',
    objectType: 'floor_stacking',
    classification: 'Storage',
    footprintArea: 120.0,
    volumeCbm: 480.0,
    totalPP: 80,
    availablePP: 30,
  },
];

test('groupObjectCalculations by classification prioritizes Storage before Structural Exclusion and aggregates totals', () => {
  const groups = groupObjectCalculations(SAMPLE_ROWS, 'classification', 'id');

  assert.equal(groups.length, 3);
  assert.equal(groups[0].key, 'Storage');
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].footprintArea, 197.4);
  assert.equal(groups[0].volumeCbm, 960);
  assert.equal(groups[0].totalPP, 352);
  assert.equal(groups[0].availablePP, 50);

  assert.equal(groups[1].key, 'Operational');
  assert.equal(groups[1].count, 1);

  assert.equal(groups[2].key, 'Structural Exclusion');
  assert.equal(groups[2].count, 2);
  assert.equal(groups[2].footprintArea, 0.26);
  // Natural numeric sort puts 3-3 before 3-12
  assert.deepEqual(
    groups[2].items.map((i) => i.name),
    ['Square Column 3-3', 'Square Column 3-12']
  );

  // Sum of group totals matches grand totals
  const totals = computeTraceabilityTotals(SAMPLE_ROWS);
  assert.equal(
    Math.round(groups.reduce((s, g) => s + g.footprintArea, 0) * 100) / 100,
    totals.footprintArea
  );
  assert.equal(
    groups.reduce((s, g) => s + g.totalPP, 0),
    totals.totalPP
  );
  assert.equal(
    groups.reduce((s, g) => s + g.availablePP, 0),
    totals.availablePP
  );
});

test('groupObjectCalculations by type groups columns together and sorts PP-bearing storage types first', () => {
  const groups = groupObjectCalculations(SAMPLE_ROWS, 'type', 'en');

  assert.equal(groups.length, 4);
  // Floor Stacking (120m², 80 PP) and SPR Single Rack (77.4m², 272 PP) come before non-PP types
  assert.ok(['floor_stacking', 'spr_rack'].includes(groups[0].key));
  assert.ok(['floor_stacking', 'spr_rack'].includes(groups[1].key));

  const colGroup = groups.find((g) => g.key === 'column_square');
  assert.ok(colGroup);
  assert.equal(colGroup.count, 2);
  assert.equal(colGroup.footprintArea, 0.26);
  assert.equal(colGroup.volumeCbm, 3);
});

test('filterObjectCalculations matches by object name, type label, and classification label', () => {
  assert.equal(filterObjectCalculations(SAMPLE_ROWS, '', 'id').length, 6);
  assert.equal(filterObjectCalculations(SAMPLE_ROWS, 'column', 'en').length, 2);
  assert.equal(filterObjectCalculations(SAMPLE_ROWS, 'kolom persegi', 'id').length, 2);
  assert.equal(filterObjectCalculations(SAMPLE_ROWS, 'mezzanine', 'id').length, 1);
  assert.equal(filterObjectCalculations(SAMPLE_ROWS, 'nonexistent-xyz', 'id').length, 0);
});

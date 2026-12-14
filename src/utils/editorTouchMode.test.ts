import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCanvasTouchAction,
  shouldCommitTouchTransitionToPan,
  shouldIgnoreSyntheticMouseAfterTouch,
} from './editorTouchMode';

test('Pan tool allows 1-finger canvas pan and 2-finger pinch zoom', () => {
  assert.equal(resolveCanvasTouchAction('pan', 1), 'pan_canvas');
  assert.equal(resolveCanvasTouchAction('pan', 2), 'pinch_zoom');
  assert.equal(resolveCanvasTouchAction('pan', 3), 'pinch_zoom');
  assert.equal(resolveCanvasTouchAction('pan', 0), 'ignore');
});

test('Select and all drawing/edit tools use 1-finger edit_pointer and NEVER pan or pinch-zoom canvas', () => {
  const editTools = ['select', 'move', 'draw_rect', 'draw_polygon', 'draw_boundary', 'draw_aisle', 'measure'] as const;
  for (const tool of editTools) {
    assert.equal(resolveCanvasTouchAction(tool, 1), 'edit_pointer', `${tool} 1-finger should edit`);
    assert.equal(resolveCanvasTouchAction(tool, 2), 'ignore', `${tool} 2-finger must NOT pinch-zoom`);
    assert.equal(resolveCanvasTouchAction(tool, 0), 'ignore');
  }
});

test('shouldIgnoreSyntheticMouseAfterTouch suppresses delayed mobile mouse events within threshold', () => {
  assert.equal(shouldIgnoreSyntheticMouseAfterTouch(1200, 0), false);
  assert.equal(shouldIgnoreSyntheticMouseAfterTouch(1200, 1000, 500), true);
  assert.equal(shouldIgnoreSyntheticMouseAfterTouch(1600, 1000, 500), false);
});

test('shouldCommitTouchTransitionToPan only transitions after pinch when Pan tool is active', () => {
  assert.equal(shouldCommitTouchTransitionToPan('pan', 1, true), true);
  assert.equal(shouldCommitTouchTransitionToPan('pan', 1, false), false);
  assert.equal(shouldCommitTouchTransitionToPan('select', 1, true), false);
  assert.equal(shouldCommitTouchTransitionToPan('pan', 0, true), false);
});

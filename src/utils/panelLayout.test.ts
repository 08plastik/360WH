import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultEditorSidePanels,
  getDefaultViewerSummaryPanelOpen,
  isCompactWorkspaceViewport,
  toggleEditorSidePanel,
} from './panelLayout';

test('defaults collapse side panels on mobile/tablet (< 1024px) and expand on desktop', () => {
  assert.equal(isCompactWorkspaceViewport(390), true);
  assert.equal(isCompactWorkspaceViewport(768), true);
  assert.equal(isCompactWorkspaceViewport(1024), false);

  assert.deepEqual(getDefaultEditorSidePanels(390), { leftOpen: false, rightOpen: false });
  assert.deepEqual(getDefaultEditorSidePanels(1440), { leftOpen: true, rightOpen: true });

  assert.equal(getDefaultViewerSummaryPanelOpen(390), false);
  assert.equal(getDefaultViewerSummaryPanelOpen(1440), true);
});

test('on compact mobile viewports opening one editor panel closes the opposite panel', () => {
  let state = getDefaultEditorSidePanels(390);
  state = toggleEditorSidePanel(state, 'left', 390);
  assert.deepEqual(state, { leftOpen: true, rightOpen: false });

  state = toggleEditorSidePanel(state, 'right', 390);
  assert.deepEqual(state, { leftOpen: false, rightOpen: true });

  state = toggleEditorSidePanel(state, 'right', 390);
  assert.deepEqual(state, { leftOpen: false, rightOpen: false });
});

test('on desktop viewports left and right editor panels toggle independently', () => {
  let state = getDefaultEditorSidePanels(1440);
  state = toggleEditorSidePanel(state, 'left', 1440);
  assert.deepEqual(state, { leftOpen: false, rightOpen: true });

  state = toggleEditorSidePanel(state, 'right', 1440);
  assert.deepEqual(state, { leftOpen: false, rightOpen: false });

  state = toggleEditorSidePanel(state, 'left', 1440);
  assert.deepEqual(state, { leftOpen: true, rightOpen: false });
});

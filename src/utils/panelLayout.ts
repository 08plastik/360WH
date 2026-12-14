export const COMPACT_WORKSPACE_BREAKPOINT = 1024;

export interface EditorSidePanelsState {
  leftOpen: boolean;
  rightOpen: boolean;
}

export function isCompactWorkspaceViewport(viewportWidth: number): boolean {
  return viewportWidth < COMPACT_WORKSPACE_BREAKPOINT;
}

export function getDefaultEditorSidePanels(viewportWidth: number): EditorSidePanelsState {
  const expanded = !isCompactWorkspaceViewport(viewportWidth);
  return {
    leftOpen: expanded,
    rightOpen: expanded,
  };
}

export function getDefaultViewerSummaryPanelOpen(viewportWidth: number): boolean {
  return !isCompactWorkspaceViewport(viewportWidth);
}

/**
 * Toggles the left (Boundary & Objects) or right (Properties / Area / Warnings) panel.
 * On compact viewports (< 1024px), opening one slide-over drawer closes the opposite drawer
 * so the two panels never overlap each other on narrow phone/tablet screens.
 */
export function toggleEditorSidePanel(
  current: EditorSidePanelsState,
  side: 'left' | 'right',
  viewportWidth: number
): EditorSidePanelsState {
  const compact = isCompactWorkspaceViewport(viewportWidth);
  if (side === 'left') {
    const nextLeft = !current.leftOpen;
    return {
      leftOpen: nextLeft,
      rightOpen: compact && nextLeft ? false : current.rightOpen,
    };
  }
  const nextRight = !current.rightOpen;
  return {
    leftOpen: compact && nextRight ? false : current.leftOpen,
    rightOpen: nextRight,
  };
}

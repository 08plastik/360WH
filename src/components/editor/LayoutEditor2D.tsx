import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  Check,
  Copy,
  Download,
  Eye,
  FlipHorizontal,
  Grid3X3,
  Hand,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  MousePointer,
  Move,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pentagon,
  Plus,
  Receipt,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Scissors,
  Shield,
  Square,
  Trash2,
  Undo2,
  Unlock,
  UploadCloud,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  calculateAllocationBilling,
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateSprRackMetrics,
} from '../../engine/capacity';
import { objectToPolygon, polygonArea, polygonPerimeter } from '../../engine/geometry';
import { getStatusLabel, t } from '../../i18n/translations';
import {
  AreaBreakdownResult,
  BillingMethod,
  BillingPeriod,
  CargoVisualType,
  Floor,
  LayoutObject,
  LayoutObjectType,
  MheType,
  ObjectStatus,
  Point2D,
} from '../../types/warehouse';
import {
  buildAllocationFromLayoutObject,
  generateCustomerZoneInternalLayout,
  isSyncableLayoutZone,
  summarizeCustomerZoneVisualLayout,
} from '../../utils/commercialSync';
import { resolveScopedFloor } from '../../utils/siteSelection';
import {
  resolveCanvasTouchAction,
  shouldCommitTouchTransitionToPan,
  shouldIgnoreSyntheticMouseAfterTouch,
} from '../../utils/editorTouchMode';
import {
  computePinchTransform,
  createPinchGestureState,
  PinchGestureState,
} from '../../utils/pinchZoom';
import {
  applyDeltaToObjects,
  computeFitViewTransform,
  getObjectsInMarquee,
  mergeSelectionIds,
  normalizeMarqueeRect,
} from '../../utils/editorSelection';
import { exportSvgAsPng, exportSvgElement } from '../../utils/exports';
import {
  areAllSelectedLocked,
  getFloorLockSummary,
  hasLockedInSelection,
  isStructureObjectType,
} from '../../utils/layoutLock';
import {
  EditorSidePanelsState,
  getDefaultEditorSidePanels,
  isCompactWorkspaceViewport,
  toggleEditorSidePanel,
} from '../../utils/panelLayout';
import {
  AlignEdge,
  SHAPE_EDITABLE_CATEGORIES,
  ResizeHandleId,
  alignObjectsByEdge,
  applyPolygonPointsToObject,
  computeObjectSnapPosition,
  computeResizedRectObject,
  convertObjectToLShapePolygon,
  convertObjectToPolygon,
  convertObjectToRectangle,
  generateArrayClones,
  generateArrayWithAisles,
  getPolygonEdgeMidpoints,
  getRectResizeHandles,
  insertPolygonVertexAtEdge,
  isShapeEditableObject,
  removePolygonVertex,
  updateMezzanineFrameHeight,
  updateMezzanineType,
  updateSprRackBayCount,
} from '../../utils/shapeEditing';
import {
  LibraryTemplate,
  OBJECT_CATEGORIES,
  OBJECT_LIBRARY_BY_TYPE,
  PX_PER_METER,
  VISIBLE_LIBRARY_BY_CATEGORY,
  getCategoryLabel,
  getTemplateLabel,
  mheTypeToAisleObjectType,
} from './editorLibrary';
import { LayoutObjectSvgItem } from './LayoutObjectSvgItem';
import { NumericInput } from './NumericInput';
import { CategoryLockStat, ObjectLibrarySidebar } from './ObjectLibrarySidebar';
import { WarehouseSvgPatterns } from './svgVisuals2D';

type EditorTool =
  | 'select'
  | 'pan'
  | 'move'
  | 'draw_rect'
  | 'draw_polygon'
  | 'draw_boundary'
  | 'draw_aisle'
  | 'measure';

interface DraggingObjState {
  id: string;
  dragIds: string[];
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  currentX: number;
  currentY: number;
  hasMoved: boolean;
}

interface MarqueeState {
  start: Point2D;
  current: Point2D;
  additive: boolean;
}

interface PanningState {
  startX: number;
  startY: number;
  origPanX: number;
  origPanY: number;
}

interface ResizingObjState {
  origObj: LayoutObject;
  handle: ResizeHandleId;
  previewObj: LayoutObject;
  hasChanged: boolean;
}

interface DraggingPolyVertexState {
  origObj: LayoutObject;
  vertexIdx: number;
  points: Point2D[];
  previewObj: LayoutObject;
  hasChanged: boolean;
}

export interface LayoutEditorSimulationOverride {
  floor: Floor;
  objects: LayoutObject[];
  breakdown: AreaBreakdownResult;
  bannerLabel: string;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  embedded?: boolean;
  onUndo: () => Promise<void> | void;
  onRedo: () => Promise<void> | void;
  onUpsertObject: (obj: LayoutObject, recordUndo?: boolean) => Promise<void>;
  onDeleteObject: (id: string) => Promise<void>;
  onBatchReplaceObjects: (floorId: string, objects: LayoutObject[], actionLabel?: string) => Promise<void>;
  onBatchSetObjectsLocked: (floorId: string, objectIds: string[], locked: boolean, actionLabel?: string) => Promise<void>;
  onUpdateBoundary: (floorId: string, boundary: Point2D[], label?: string) => Promise<void>;
  onSetBoundaryLocked: (floorId: string, locked: boolean) => Promise<void>;
  onOpen2DView: () => void;
  onOpen3DView: () => void;
}

export const LayoutEditor2D: React.FC<{
  readOnly?: boolean;
  simulationOverride?: LayoutEditorSimulationOverride;
}> = ({ readOnly = false, simulationOverride }) => {
  const {
    language,
    sites,
    floors,
    selectedSiteId,
    selectedWarehouseId,
    selectedFloorId,
    layoutObjects,
    floorBreakdowns,
    customers,
    allocations,
    mhePresets,
    permissions,
    addCustomer,
    upsertAllocation,
    deleteAllocation,
    upsertLayoutObject: ctxUpsertLayoutObject,
    batchReplaceFloorObjects: ctxBatchReplaceFloorObjects,
    batchSetObjectsLocked: ctxBatchSetObjectsLocked,
    setFloorBoundaryLocked: ctxSetFloorBoundaryLocked,
    deleteLayoutObject: ctxDeleteLayoutObject,
    updateFloorBoundary: ctxUpdateFloorBoundary,
    initializeDefaultFloorForSite,
    saveLayoutVersion,
    canUndo: ctxCanUndo,
    canRedo: ctxCanRedo,
    undoLayout: ctxUndoLayout,
    redoLayout: ctxRedoLayout,
    setPortfolioSiteFilter,
    setActiveModule,
    dbState,
  } = useApp();

  const isSimulationMode = Boolean(simulationOverride);
  const canEdit = simulationOverride
    ? !readOnly && simulationOverride.canEdit
    : !readOnly && permissions.canEditLayout;
  const canUndo = simulationOverride ? simulationOverride.canUndo : ctxCanUndo;
  const canRedo = simulationOverride ? simulationOverride.canRedo : ctxCanRedo;
  const undoLayout = simulationOverride ? simulationOverride.onUndo : ctxUndoLayout;
  const redoLayout = simulationOverride ? simulationOverride.onRedo : ctxRedoLayout;
  const upsertLayoutObject = simulationOverride ? simulationOverride.onUpsertObject : ctxUpsertLayoutObject;
  const batchReplaceFloorObjects = simulationOverride
    ? simulationOverride.onBatchReplaceObjects
    : ctxBatchReplaceFloorObjects;
  const batchSetObjectsLocked = simulationOverride
    ? simulationOverride.onBatchSetObjectsLocked
    : ctxBatchSetObjectsLocked;
  const setFloorBoundaryLocked = simulationOverride
    ? simulationOverride.onSetBoundaryLocked
    : ctxSetFloorBoundaryLocked;
  const deleteLayoutObject = simulationOverride ? simulationOverride.onDeleteObject : ctxDeleteLayoutObject;
  const updateFloorBoundary = simulationOverride ? simulationOverride.onUpdateBoundary : ctxUpdateFloorBoundary;

  const floor = useMemo(
    () => simulationOverride?.floor ?? resolveScopedFloor(floors, selectedSiteId, selectedWarehouseId, selectedFloorId),
    [simulationOverride?.floor, floors, selectedSiteId, selectedWarehouseId, selectedFloorId]
  );
  const floorObjects = useMemo(
    () => simulationOverride?.objects ?? layoutObjects.filter((o) => o.floorId === floor?.id),
    [simulationOverride?.objects, layoutObjects, floor?.id]
  );
  const breakdown = simulationOverride
    ? simulationOverride.breakdown
    : floor
      ? floorBreakdowns[floor.id]
      : undefined;
  const isBoundaryLocked = Boolean(floor?.boundaryLocked);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const cursorReadoutRef = useRef<HTMLSpanElement | null>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rightTab, setRightTab] = useState<'props' | 'area' | 'warnings'>('props');
  const [sidePanels, setSidePanels] = useState<EditorSidePanelsState>(() =>
    typeof window !== 'undefined'
      ? getDefaultEditorSidePanels(window.innerWidth)
      : { leftOpen: true, rightOpen: true }
  );
  const lastCompactRef = useRef<boolean>(
    typeof window !== 'undefined' ? isCompactWorkspaceViewport(window.innerWidth) : false
  );
  const touchPanRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);
  const touchPinchRef = useRef<PinchGestureState | null>(null);
  const lastTouchTimestampRef = useRef<number>(0);
  const [initializingFloor, setInitializingFloor] = useState(false);
  const [zoom, setZoom] = useState<number>(0.72);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 28, y: 36 });
  const [showGrid, setShowGrid] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [snapToObjects] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [hiddenCategories, setHiddenCategories] = useState<Record<string, boolean>>({});
  const [pendingTemplate, setPendingTemplate] = useState<LibraryTemplate | null>(null);

  // Drawing / Measuring interactive states
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [rectStart, setRectStart] = useState<Point2D | null>(null);
  const [rectCurrent, setRectCurrent] = useState<Point2D | null>(null);
  const [measurePts, setMeasurePts] = useState<Point2D[]>([]);
  const [draggingObj, setDraggingObj] = useState<DraggingObjState | null>(null);
  const [resizingObj, setResizingObj] = useState<ResizingObjState | null>(null);
  const [draggingPolyVertex, setDraggingPolyVertex] = useState<DraggingPolyVertexState | null>(null);
  const [draggingBoundaryVertex, setDraggingBoundaryVertex] = useState<number | null>(null);
  const [draggingBoundaryPts, setDraggingBoundaryPts] = useState<Point2D[] | null>(null);
  const [panning, setPanning] = useState<PanningState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [spacePanning, setSpacePanning] = useState(false);

  // Version save modal
  const [publishDialog, setPublishDialog] = useState<'draft' | 'published' | null>(null);
  const [versionLabel, setVersionLabel] = useState('');
  const [versionRemarks, setVersionRemarks] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);
  const [versionError, setVersionError] = useState<string | null>(null);

  // Array / Status / Name Draft
  const [arrayCount, setArrayCount] = useState(3);
  const [arraySpacingX, setArraySpacingX] = useState(0);
  const [arraySpacingY, setArraySpacingY] = useState(4.7);
  const [arrayInsertAisle, setArrayInsertAisle] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  // Quick Add Customer Modal (inside 2D Editor)
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [qcCode, setQcCode] = useState('');
  const [qcName, setQcName] = useState('');
  const [qcBiz, setQcBiz] = useState('Logistics / Distribution');
  const [qcSaving, setQcSaving] = useState(false);
  const [qcError, setQcError] = useState<string | null>(null);

  // Commercial Lease Sync & Internal Visual Sub-Layout Builder states
  const [leaseBillingMethod, setLeaseBillingMethod] = useState<BillingMethod>('m2');
  const [leaseBillingPeriod, setLeaseBillingPeriod] = useState<BillingPeriod>('monthly');
  const [leaseContractedQty, setLeaseContractedQty] = useState<number>(500);
  const [leaseRate, setLeaseRate] = useState<number>(135000);
  const [leaseFixedBilling, setLeaseFixedBilling] = useState<boolean>(true);
  const [leaseSyncing, setLeaseSyncing] = useState<boolean>(false);

  const [subStackLayers, setSubStackLayers] = useState<number>(2);
  const [subAisleWidth, setSubAisleWidth] = useState<number>(3.5);
  const [subStagingDepth, setSubStagingDepth] = useState<number>(4.0);
  const [subOccupiedPct, setSubOccupiedPct] = useState<number>(80);

  // Refs for rAF-coalesced pointer tracking & stable callbacks
  const rafIdRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const toolRef = useRef<EditorTool>(tool);
  const canEditRef = useRef<boolean>(canEdit);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const snapToGridRef = useRef(snapToGrid);
  const snapToObjectsRef = useRef(snapToObjects);
  const floorObjectsRef = useRef(floorObjects);
  const floorBoundaryRef = useRef<Point2D[]>(floor?.boundary || []);
  const selectedIdsRef = useRef<string[]>(selectedIds);
  const hiddenCategoriesRef = useRef<Record<string, boolean>>(hiddenCategories);
  const panningRef = useRef<PanningState | null>(panning);
  const marqueeRef = useRef<MarqueeState | null>(marquee);
  const spacePanningRef = useRef<boolean>(spacePanning);
  const rectStartRef = useRef<Point2D | null>(rectStart);
  const rectCurrentRef = useRef<Point2D | null>(rectCurrent);
  const draggingObjRef = useRef<DraggingObjState | null>(draggingObj);
  const resizingObjRef = useRef<ResizingObjState | null>(resizingObj);
  const draggingPolyVertexRef = useRef<DraggingPolyVertexState | null>(draggingPolyVertex);
  const draggingBoundaryVertexRef = useRef<number | null>(draggingBoundaryVertex);
  const draggingBoundaryPtsRef = useRef<Point2D[] | null>(draggingBoundaryPts);

  toolRef.current = tool;
  canEditRef.current = canEdit;
  panRef.current = pan;
  zoomRef.current = zoom;
  snapToGridRef.current = snapToGrid;
  snapToObjectsRef.current = snapToObjects;
  floorObjectsRef.current = floorObjects;
  floorBoundaryRef.current = floor?.boundary || [];
  selectedIdsRef.current = selectedIds;
  hiddenCategoriesRef.current = hiddenCategories;
  panningRef.current = panning;
  marqueeRef.current = marquee;
  spacePanningRef.current = spacePanning;
  rectStartRef.current = rectStart;
  rectCurrentRef.current = rectCurrent;
  draggingObjRef.current = draggingObj;
  resizingObjRef.current = resizingObj;
  draggingPolyVertexRef.current = draggingPolyVertex;
  draggingBoundaryVertexRef.current = draggingBoundaryVertex;
  draggingBoundaryPtsRef.current = draggingBoundaryPts;

  const isPanMode = tool === 'pan' || spacePanning;

  const handleUndo = useCallback(async () => {
    if (!canEdit || !canUndo) return;
    try {
      await undoLayout();
      setNameDraft(null);
      setStatusMessage(language === 'id' ? 'Perubahan terakhir dibatalkan (Undo).' : 'Undid last layout change.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Undo failed.';
      setStatusMessage(`Undo failed: ${msg}`);
    }
  }, [canEdit, canUndo, undoLayout, language]);

  const handleRedo = useCallback(async () => {
    if (!canEdit || !canRedo) return;
    try {
      await redoLayout();
      setNameDraft(null);
      setStatusMessage(language === 'id' ? 'Perubahan dikembalikan (Redo).' : 'Redid layout change.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Redo failed.';
      setStatusMessage(`Redo failed: ${msg}`);
    }
  }, [canEdit, canRedo, redoLayout, language]);

  const handleUndoRef = useRef(handleUndo);
  const handleRedoRef = useRef(handleRedo);
  handleUndoRef.current = handleUndo;
  handleRedoRef.current = handleRedo;

  // Spacebar temporary pan mode + Ctrl/Cmd+Z Undo & Ctrl+Y / Cmd+Shift+Z Redo (ignores text inputs)
  useEffect(() => {
    const isInputFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !isInputFocused()) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          void handleUndoRef.current();
          return;
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          void handleRedoRef.current();
          return;
        }
      }
      if (e.code === 'Space' && !e.repeat && !isInputFocused()) {
        e.preventDefault();
        spacePanningRef.current = true;
        setSpacePanning(true);
      } else if (e.key === 'Escape') {
        setDraftPoints([]);
        setMeasurePts([]);
        marqueeRef.current = null;
        setMarquee(null);
        resizingObjRef.current = null;
        setResizingObj(null);
        draggingPolyVertexRef.current = null;
        setDraggingPolyVertex(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePanningRef.current = false;
        setSpacePanning(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Cancel any pending rAF on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // Auto-exit draw_boundary tool if boundary becomes locked
  useEffect(() => {
    if (isBoundaryLocked && tool === 'draw_boundary') {
      setDraftPoints([]);
      setTool('select');
    }
  }, [isBoundaryLocked, tool]);

  // Non-passive wheel & multi-touch pinch zoom listeners so mobile/tablet browsers never hijack pinch gestures
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => Math.min(3.5, Math.max(0.15, Number((z + delta).toFixed(2)))));
    };
    const preventNativePinch = (e: TouchEvent) => {
      if (e.touches.length >= 2 || touchPinchRef.current !== null) {
        e.preventDefault();
      }
    };
    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    svg.addEventListener('touchstart', preventNativePinch, { passive: false });
    svg.addEventListener('touchmove', preventNativePinch, { passive: false });
    svg.addEventListener('gesturestart', preventSafariGesture, { passive: false } as AddEventListenerOptions);
    svg.addEventListener('gesturechange', preventSafariGesture, { passive: false } as AddEventListenerOptions);
    return () => {
      svg.removeEventListener('wheel', handleWheel);
      svg.removeEventListener('touchstart', preventNativePinch);
      svg.removeEventListener('touchmove', preventNativePinch);
      svg.removeEventListener('gesturestart', preventSafariGesture);
      svg.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, [floor?.id]);

  const floorForFitRef = useRef(floor);
  floorForFitRef.current = floor;

  const fitFloorToViewport = useCallback(() => {
    const activeFloor = floorForFitRef.current;
    if (!activeFloor) return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 40 || rect.height < 40) return;
    const fit = computeFitViewTransform(
      activeFloor.boundary,
      rect.width,
      rect.height,
      PX_PER_METER,
      36
    );
    setZoom(fit.zoom);
    setPan(fit.pan);
  }, []);

  const toggleLeftPanel = useCallback(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    setSidePanels((prev) => toggleEditorSidePanel(prev, 'left', vw));
  }, []);

  const toggleRightPanel = useCallback(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    setSidePanels((prev) => toggleEditorSidePanel(prev, 'right', vw));
  }, []);

  const closeLeftPanel = useCallback(() => {
    setSidePanels((prev) => (prev.leftOpen ? { ...prev, leftOpen: false } : prev));
  }, []);

  const closeRightPanel = useCallback(() => {
    setSidePanels((prev) => (prev.rightOpen ? { ...prev, rightOpen: false } : prev));
  }, []);

  // Auto-collapse/expand side panels when crossing mobile <-> desktop breakpoint
  useEffect(() => {
    const onResize = () => {
      const compact = isCompactWorkspaceViewport(window.innerWidth);
      if (compact !== lastCompactRef.current) {
        lastCompactRef.current = compact;
        setSidePanels(getDefaultEditorSidePanels(window.innerWidth));
      }
      requestAnimationFrame(() => fitFloorToViewport());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitFloorToViewport]);

  // Clear selection and auto-fit when switching floors
  useEffect(() => {
    setSelectedIds([]);
    setNameDraft(null);
    setDraftPoints([]);
    setMeasurePts([]);
    const id = requestAnimationFrame(() => fitFloorToViewport());
    return () => cancelAnimationFrame(id);
  }, [floor?.id, fitFloorToViewport]);

  // Re-fit canvas cleanly when desktop docked panels open/close
  useEffect(() => {
    if (typeof window !== 'undefined' && !isCompactWorkspaceViewport(window.innerWidth)) {
      const id = requestAnimationFrame(() => fitFloorToViewport());
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [sidePanels.leftOpen, sidePanels.rightOpen, fitFloorToViewport]);

  const activeBoundary = draggingBoundaryPts || floor?.boundary || [];
  const floorPerimeter = useMemo(
    () => (floor ? polygonPerimeter(floor.boundary) : 0),
    [floor]
  );

  const displayFloorObjects = useMemo(() => {
    let list = floorObjects;
    if (resizingObj) {
      list = floorObjects.map((o) => (o.id === resizingObj.previewObj.id ? resizingObj.previewObj : o));
    } else if (draggingPolyVertex) {
      list = floorObjects.map((o) =>
        o.id === draggingPolyVertex.previewObj.id ? draggingPolyVertex.previewObj : o
      );
    } else if (draggingObj) {
      const dx = draggingObj.currentX - draggingObj.origX;
      const dy = draggingObj.currentY - draggingObj.origY;
      if (dx !== 0 || dy !== 0) {
        list = applyDeltaToObjects(floorObjects, new Set(draggingObj.dragIds), dx, dy);
      }
    }
    // Always paint customer_area underneath internal pallets/aisles/staging so inner layouts stay clickable & visible
    return [...list].sort((a, b) => {
      const az = a.objectType === 'customer_area' ? 0 : 1;
      const bz = b.objectType === 'customer_area' ? 0 : 1;
      return az - bz;
    });
  }, [floorObjects, draggingObj, resizingObj, draggingPolyVertex]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedObjects = useMemo(
    () => displayFloorObjects.filter((o) => selectedIdSet.has(o.id)),
    [displayFloorObjects, selectedIdSet]
  );

  const selectedObj = useMemo(
    () =>
      displayFloorObjects.find((o) => o.id === selectedIds[0]) ||
      floorObjects.find((o) => o.id === selectedIds[0]) ||
      null,
    [displayFloorObjects, floorObjects, selectedIds]
  );

  const selectedLinkedAllocation = useMemo(() => {
    if (!selectedObj) return undefined;
    return (
      allocations.find((a) => a.sourceObjectId === selectedObj.id) ||
      allocations.find(
        (a) =>
          a.floorId === selectedObj.floorId &&
          a.zoneName.trim().toLowerCase() === selectedObj.name.trim().toLowerCase() &&
          (!selectedObj.customerId || a.customerId === selectedObj.customerId)
      )
    );
  }, [selectedObj, allocations]);

  const selectedZoneVisualSummary = useMemo(() => {
    if (!selectedObj || selectedObj.objectType !== 'customer_area') return null;
    return summarizeCustomerZoneVisualLayout(selectedObj, floorObjects);
  }, [selectedObj, floorObjects]);

  const selectedObjAreaSqm = useMemo(() => {
    if (!selectedObj) return 0;
    return Number(polygonArea(objectToPolygon(selectedObj, 0)).toFixed(2));
  }, [selectedObj]);

  // Keep Commercial Lease sync controls synchronized when switching selected object or linked allocation
  useEffect(() => {
    if (!selectedObj) return;
    if (selectedLinkedAllocation) {
      setLeaseBillingMethod(selectedLinkedAllocation.billingMethod);
      setLeaseBillingPeriod(selectedLinkedAllocation.billingPeriod || 'monthly');
      setLeaseContractedQty(selectedLinkedAllocation.contractedCapacity);
      setLeaseRate(selectedLinkedAllocation.contractRate);
      setLeaseFixedBilling(selectedLinkedAllocation.fixedBilling ?? selectedLinkedAllocation.billingMethod === 'm2');
    } else {
      const defaultMethod: BillingMethod =
        selectedObj.objectType === 'spr_rack' ||
        selectedObj.objectType === 'double_rack' ||
        selectedObj.objectType === 'rack_array'
          ? 'PP'
          : 'm2';
      setLeaseBillingMethod(defaultMethod);
      setLeaseBillingPeriod('monthly');
      setLeaseContractedQty(
        defaultMethod === 'PP'
          ? Math.max(1, calculateSprRackMetrics(selectedObj).totalPP || Math.round(selectedObjAreaSqm / 2))
          : Math.max(1, Math.round(selectedObjAreaSqm))
      );
      setLeaseRate(defaultMethod === 'PP' ? 185000 : 135000);
      setLeaseFixedBilling(defaultMethod === 'm2');
    }
  }, [selectedObj?.id, selectedLinkedAllocation?.id, selectedLinkedAllocation?.billingPeriod]);

  // Auto-update unsynced m2 Contracted Qty as user resizes the zone on canvas or in properties
  useEffect(() => {
    if (!selectedObj || selectedLinkedAllocation || leaseBillingMethod !== 'm2') return;
    if (selectedObjAreaSqm > 0) {
      setLeaseContractedQty(Math.round(selectedObjAreaSqm * 100) / 100);
    }
  }, [selectedObj?.id, selectedLinkedAllocation?.id, leaseBillingMethod, selectedObjAreaSqm]);

  const selectedObjLocked = Boolean(selectedObj?.locked);
  const canEditSelected = canEdit && !selectedObjLocked;

  const lockSummary = useMemo(
    () => getFloorLockSummary(floorObjects, isBoundaryLocked),
    [floorObjects, isBoundaryLocked]
  );

  const selectedHasLocked = useMemo(
    () => hasLockedInSelection(floorObjects, selectedIds),
    [floorObjects, selectedIds]
  );

  const allSelectedLocked = useMemo(
    () => areAllSelectedLocked(floorObjects, selectedIds),
    [floorObjects, selectedIds]
  );

  const allFloorLocked =
    floorObjects.length > 0
      ? lockSummary.allObjectsLocked && isBoundaryLocked
      : isBoundaryLocked;

  const categoryLockStats = useMemo<Record<string, CategoryLockStat>>(() => {
    const stats: Record<string, CategoryLockStat> = {};
    for (const cat of OBJECT_CATEGORIES) {
      stats[cat] = { total: 0, locked: 0, allLocked: false };
    }
    for (const obj of floorObjects) {
      const cat = OBJECT_LIBRARY_BY_TYPE.get(obj.objectType)?.category || 'Operations & Zones';
      if (!stats[cat]) stats[cat] = { total: 0, locked: 0, allLocked: false };
      stats[cat].total += 1;
      if (obj.locked) stats[cat].locked += 1;
    }
    for (const cat of Object.keys(stats)) {
      stats[cat].allLocked = stats[cat].total > 0 && stats[cat].locked === stats[cat].total;
    }
    return stats;
  }, [floorObjects]);

  const warningObjectIds = useMemo(() => {
    const set = new Set<string>();
    breakdown?.warnings.forEach((w) => w.objectIds.forEach((id) => set.add(id)));
    return set;
  }, [breakdown]);

  const boundaryPointsStr = useMemo(
    () => activeBoundary.map(([x, y]) => `${x},${y}`).join(' '),
    [activeBoundary]
  );

  const boundaryLabelAnchor = useMemo(() => {
    if (activeBoundary.length === 0) return { x: 2, y: 2 };
    let minX = Infinity;
    let minY = Infinity;
    for (const [bx, by] of activeBoundary) {
      if (bx < minX) minX = bx;
      if (by < minY) minY = by;
    }
    return { x: minX + 0.4, y: minY - 1.5 };
  }, [activeBoundary]);

  const clientToRawMeters = useCallback((clientX: number, clientY: number): Point2D => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const curPan = panRef.current;
    const curZoom = zoomRef.current;
    const mx = (clientX - rect.left - curPan.x) / (PX_PER_METER * curZoom);
    const my = (clientY - rect.top - curPan.y) / (PX_PER_METER * curZoom);
    return [Number(mx.toFixed(2)), Number(my.toFixed(2))];
  }, []);

  const clientToMeters = useCallback((clientX: number, clientY: number): Point2D => {
    const [sx, sy] = clientToRawMeters(clientX, clientY);
    let mx = sx;
    let my = sy;
    if (snapToGridRef.current) {
      mx = Math.round(mx * 2) / 2;
      my = Math.round(my * 2) / 2;
    }
    const curDrag = draggingObjRef.current;
    if (snapToObjectsRef.current && curDrag) {
      const dragIdSet = new Set(curDrag.dragIds);
      for (const other of floorObjectsRef.current) {
        if (dragIdSet.has(other.id)) continue;
        if (Math.abs(mx - other.x) < 0.35) mx = other.x;
        if (Math.abs(my - other.y) < 0.35) my = other.y;
      }
    }
    return [Number(mx.toFixed(2)), Number(my.toFixed(2))];
  }, [clientToRawMeters]);

  const startObjectPointer = useCallback(
    (clientX: number, clientY: number, shiftKey: boolean, obj: LayoutObject) => {
      // Blur any focused property input so its current draft commits cleanly before switching/dragging
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        active.blur();
      }

      if (shiftKey) {
        setSelectedIds((prev) =>
          prev.includes(obj.id) ? prev.filter((i) => i !== obj.id) : [...prev, obj.id]
        );
        setNameDraft(null);
        return;
      }

      const currentSel = selectedIdsRef.current;
      const keepGroupSelection = currentSel.length > 1 && currentSel.includes(obj.id);
      const nextDragIds = keepGroupSelection ? currentSel : [obj.id];

      if (!keepGroupSelection) {
        setSelectedIds([obj.id]);
      }
      setNameDraft(null);

      if (
        canEditRef.current &&
        (toolRef.current === 'select' || toolRef.current === 'move') &&
        !obj.locked
      ) {
        const nextDrag: DraggingObjState = {
          id: obj.id,
          dragIds: nextDragIds,
          startClientX: clientX,
          startClientY: clientY,
          origX: obj.x,
          origY: obj.y,
          currentX: obj.x,
          currentY: obj.y,
          hasMoved: false,
        };
        draggingObjRef.current = nextDrag;
        setDraggingObj(nextDrag);
      }
    },
    []
  );

  const handleObjectMouseDown = useCallback(
    (e: React.MouseEvent<SVGGElement>, obj: LayoutObject) => {
      if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) {
        return;
      }
      // Allow canvas panning, drawing (polygon/rect/aisle/boundary), and measuring even on top of existing objects
      if (toolRef.current !== 'select' && toolRef.current !== 'move') {
        return;
      }
      if (spacePanningRef.current || e.button === 1 || e.altKey) {
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      startObjectPointer(e.clientX, e.clientY, e.shiftKey, obj);
    },
    [startObjectPointer]
  );

  const handleObjectTouchStart = useCallback(
    (e: React.TouchEvent<SVGGElement>, obj: LayoutObject) => {
      lastTouchTimestampRef.current = Date.now();
      const action = resolveCanvasTouchAction(toolRef.current, e.touches.length);
      if (action !== 'edit_pointer') {
        // In Pan mode let the touch bubble to SVG pan/pinch handlers; with 2+ fingers in edit mode ignore zoom/pan
        if (toolRef.current !== 'pan') {
          e.stopPropagation();
        }
        return;
      }
      if (toolRef.current !== 'select' && toolRef.current !== 'move') {
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      touchPanRef.current = null;
      touchPinchRef.current = null;
      e.stopPropagation();
      startObjectPointer(touch.clientX, touch.clientY, false, obj);
    },
    [startObjectPointer]
  );

  const safeUpsert = useCallback(
    (obj: LayoutObject, recordUndo = true) => {
      void upsertLayoutObject(obj, recordUndo).catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to save layout object changes.';
        setStatusMessage(`Save failed: ${msg}`);
      });
    },
    [upsertLayoutObject]
  );

  /**
   * Always apply property edits against the latest object in floorObjectsRef so rapid
   * typing, arrow-key stepping, or mouse-wheel scrolling never merges stale closure values.
   */
  const patchSelectedObj = useCallback(
    (updater: (latest: LayoutObject) => LayoutObject, recordUndo = false) => {
      const targetId = selectedIdsRef.current[0];
      if (!targetId) return;
      const latest = floorObjectsRef.current.find((o) => o.id === targetId);
      if (!latest || latest.locked || !canEditRef.current) return;
      const nextObj = updater(latest);
      safeUpsert(nextObj, recordUndo);
    },
    [safeUpsert]
  );

  const patchSelectedPosition = useCallback(
    (axis: 'x' | 'y', nextCoord: number) => {
      patchSelectedObj((latest) => {
        const dx = axis === 'x' ? nextCoord - latest.x : 0;
        const dy = axis === 'y' ? nextCoord - latest.y : 0;
        const movedPts =
          latest.polygonPoints && latest.polygonPoints.length > 0
            ? latest.polygonPoints.map(
                ([px, py]) => [Number((px + dx).toFixed(3)), Number((py + dy).toFixed(3))] as Point2D
              )
            : latest.polygonPoints;
        return {
          ...latest,
          [axis]: nextCoord,
          ...(movedPts ? { polygonPoints: movedPts } : {}),
        };
      }, false);
    },
    [patchSelectedObj]
  );

  const safeBoundaryUpdate = useCallback(
    (pts: Point2D[], label?: string) => {
      if (!floor || floor.boundaryLocked) {
        setStatusMessage('Building boundary is locked. Unlock boundary to edit.');
        return;
      }
      void updateFloorBoundary(floor.id, pts, label).catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to update floor boundary.';
        setStatusMessage(`Boundary update failed: ${msg}`);
      });
    },
    [floor, updateFloorBoundary]
  );

  const createObjectFromTemplate = useCallback(
    (
      tpl: LibraryTemplate,
      cx: number,
      cy: number,
      overrideLen?: number,
      overrideWid?: number
    ): LayoutObject => {
      const id = `obj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const len = overrideLen ?? tpl.length;
      const wid = overrideWid ?? tpl.width;
      const base: LayoutObject = {
        id,
        siteId: floor?.siteId || '',
        warehouseId: floor?.warehouseId || '',
        buildingId: floor?.buildingId || '',
        floorId: floor?.id || '',
        objectType: tpl.type,
        name: `${getTemplateLabel(tpl, language)} ${floorObjectsRef.current.length + 1}`,
        x: Number(cx.toFixed(2)),
        y: Number(cy.toFixed(2)),
        z: floor?.elevation ?? 0,
        length: Number(len.toFixed(2)),
        width: Number(wid.toFixed(2)),
        height: tpl.height,
        rotation: 0,
        geometryType: tpl.geometryType || 'rectangle',
        status: tpl.status,
        locked: false,
        properties: {},
      };

      if (tpl.type === 'spr_rack' || tpl.type === 'double_rack' || tpl.type === 'rack_array') {
        base.properties.storageType = 'SPR';
        base.properties.spr = {
          bays: Math.max(1, Math.round(len / 2.7)),
          levels: 4,
          ppPerBayLevel: 2,
          bayWidth: 2.7,
          bayDepth: tpl.type === 'double_rack' ? 1.2 : wid,
          beamHeight: 1.65,
          rackType: tpl.type === 'double_rack' ? 'double' : 'single',
          mheType: 'Reach Truck',
          aisleWidth: 3.5,
          occupiedPP: 0,
          reservedPP: 0,
          blockedPP: 0,
        };
      } else if (tpl.type === 'steel_shelving') {
        base.properties.storageType = 'Steel Shelving';
        base.properties.shelving = {
          shelfCount: 5,
          shelfSpacing: 0.45,
          capacityPerShelfKg: 250,
          occupiedPct: 0,
        };
      } else if (tpl.type === 'nestainer') {
        base.properties.storageType = 'Nestainer';
        base.properties.nestainer = { unitsCount: 24, stackHeight: 3, capacityPerFrame: 2, occupiedPP: 0 };
      } else if (tpl.type === 'floor_stacking') {
        base.properties.storageType = 'Floor Stacking';
        base.properties.floorStacking = {
          palletLength: 1.2,
          palletWidth: 1.0,
          stackLayers: 3,
          maxStackHeight: 4.5,
          aisleAccessFactor: 0.85,
          occupiedPP: 0,
          mheType: 'Forklift Counterbalance',
        };
      } else if (tpl.type === 'mezzanine_type1' || tpl.type === 'mezzanine_type2') {
        const initFrameH = tpl.height || (tpl.type === 'mezzanine_type2' ? 2.4 : 3.2);
        base.properties.storageType = 'Mezzanine';
        base.properties.mezzanine = {
          mezzanineType: tpl.type === 'mezzanine_type2' ? 2 : 1,
          elevation: initFrameH,
          frameHeight: initFrameH,
          upperHeight: 2.8,
          underFunction: 'storage',
          underStorageType: 'Floor Stacking',
          upperStorageType: 'Steel Shelving',
          underUsableGround: true,
          underPP: 60,
          upperPP: 80,
          occupiedUnderPP: 0,
          occupiedUpperPP: 0,
        };
      } else if (tpl.type.startsWith('column_')) {
        base.properties.column = {
          shape: tpl.type === 'column_circle' ? 'circle' : tpl.type === 'column_rect' ? 'rectangle' : 'square',
          clearance: 0.25,
          exclusionType: 'structural',
        };
      } else if (tpl.type === 'ac_room') {
        base.properties.storageType = 'AC Room';
        base.properties.room = { usageFunction: 'storage', temperatureC: 18, storageType: 'AC Room', occupiedPct: 0 };
      } else if (tpl.type.includes('aisle') || tpl.type === 'pedestrian_path') {
        const mhe: MheType =
          tpl.type === 'hand_trolley_aisle'
            ? 'Hand Trolley'
            : tpl.type === 'hand_pallet_aisle'
              ? 'Hand Pallet'
              : tpl.type === 'reach_truck_aisle'
                ? 'Reach Truck'
                : 'Forklift Counterbalance';
        base.properties.aisle = {
          mheType: mhe,
          direction: 'two_way',
          isPedestrian: tpl.type === 'pedestrian_path',
          isTurningArea: tpl.type === 'forklift_aisle',
        };
      }
      return base;
    },
    [floor, language]
  );

  const handlePlaceFromLibrary = useCallback(
    async (tpl: LibraryTemplate) => {
      if (!canEdit || !floor) return;
      setPendingTemplate(tpl);
      const xs = floor.boundary.map((p) => p[0]);
      const ys = floor.boundary.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const obj = createObjectFromTemplate(tpl, cx, cy);
      try {
        await upsertLayoutObject(obj, true);
        setSelectedIds([obj.id]);
        setNameDraft(null);
        setRightTab('props');
        setStatusMessage(`Placed ${obj.name} at (${obj.x}m, ${obj.y}m)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to place object.';
        setStatusMessage(`Place failed: ${msg}`);
      }
    },
    [canEdit, floor, createObjectFromTemplate, upsertLayoutObject]
  );

  const applyBoundaryPreset = useCallback(
    async (preset: 'rect' | 'l_shape' | 'u_shape') => {
      if (!canEdit || !floor) return;
      if (floor.boundaryLocked) {
        setStatusMessage('Building boundary is locked. Unlock boundary first.');
        return;
      }
      const presets: Record<string, Point2D[]> = {
        rect: [
          [0, 0],
          [60, 0],
          [60, 40],
          [0, 40],
        ],
        l_shape: [
          [0, 0],
          [70, 0],
          [70, 30],
          [48, 30],
          [48, 46],
          [0, 46],
        ],
        u_shape: [
          [0, 0],
          [70, 0],
          [70, 44],
          [48, 44],
          [48, 18],
          [22, 18],
          [22, 44],
          [0, 44],
        ],
      };
      try {
        await updateFloorBoundary(floor.id, presets[preset], `Applied ${preset} building boundary`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to apply boundary preset.';
        setStatusMessage(`Preset failed: ${msg}`);
      }
    },
    [canEdit, floor, updateFloorBoundary]
  );

  const handleToggleBoundaryLock = useCallback(async () => {
    if (!canEdit || !floor) return;
    const nextLocked = !Boolean(floor.boundaryLocked);
    try {
      await setFloorBoundaryLocked(floor.id, nextLocked);
      setStatusMessage(
        nextLocked
          ? 'Building boundary locked (vertices & presets protected).'
          : 'Building boundary unlocked.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update boundary lock.';
      setStatusMessage(`Lock failed: ${msg}`);
    }
  }, [canEdit, floor, setFloorBoundaryLocked]);

  const handleToggleSelectedLock = useCallback(async () => {
    if (!canEdit || !floor || selectedIds.length === 0) return;
    const targetLocked = !allSelectedLocked;
    try {
      await batchSetObjectsLocked(
        floor.id,
        selectedIds,
        targetLocked,
        targetLocked ? 'Locked selected layout objects' : 'Unlocked selected layout objects'
      );
      setStatusMessage(
        targetLocked
          ? `Locked ${selectedIds.length} selected object${selectedIds.length > 1 ? 's' : ''}.`
          : `Unlocked ${selectedIds.length} selected object${selectedIds.length > 1 ? 's' : ''}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to toggle lock.';
      setStatusMessage(`Lock failed: ${msg}`);
    }
  }, [canEdit, floor, selectedIds, allSelectedLocked, batchSetObjectsLocked]);

  const handleToggleStructureLock = useCallback(async () => {
    if (!canEdit || !floor) return;
    const targetLocked = !lockSummary.allStructureLocked;
    const structureIds = floorObjectsRef.current
      .filter((o) => isStructureObjectType(o.objectType))
      .map((o) => o.id);
    try {
      await setFloorBoundaryLocked(floor.id, targetLocked);
      if (structureIds.length > 0) {
        await batchSetObjectsLocked(
          floor.id,
          structureIds,
          targetLocked,
          targetLocked ? 'Locked building structure & boundary' : 'Unlocked building structure & boundary'
        );
      }
      setStatusMessage(
        targetLocked
          ? `Structure & boundary locked (${structureIds.length} structural objects + boundary).`
          : `Structure & boundary unlocked (${structureIds.length} structural objects + boundary).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to toggle structure lock.';
      setStatusMessage(`Structure lock failed: ${msg}`);
    }
  }, [canEdit, floor, lockSummary.allStructureLocked, setFloorBoundaryLocked, batchSetObjectsLocked]);

  const handleToggleAllLock = useCallback(async () => {
    if (!canEdit || !floor) return;
    const targetLocked = !allFloorLocked;
    const allIds = floorObjectsRef.current.map((o) => o.id);
    try {
      await setFloorBoundaryLocked(floor.id, targetLocked);
      if (allIds.length > 0) {
        await batchSetObjectsLocked(
          floor.id,
          allIds,
          targetLocked,
          targetLocked ? 'Locked entire floor layout' : 'Unlocked entire floor layout'
        );
      }
      setStatusMessage(
        targetLocked
          ? `Entire floor layout locked (${allIds.length} objects + boundary).`
          : `Entire floor layout unlocked (${allIds.length} objects + boundary).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to toggle lock all.';
      setStatusMessage(`Lock all failed: ${msg}`);
    }
  }, [canEdit, floor, allFloorLocked, setFloorBoundaryLocked, batchSetObjectsLocked]);

  const handleToggleCategoryVisibility = useCallback((cat: string) => {
    setHiddenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }, []);

  const handleToggleCategoryLock = useCallback(
    async (cat: string) => {
      if (!canEdit || !floor) return;
      const catObjs = floorObjectsRef.current.filter(
        (o) => (OBJECT_LIBRARY_BY_TYPE.get(o.objectType)?.category || 'Operations & Zones') === cat
      );
      if (catObjs.length === 0) return;
      const allLocked = catObjs.every((o) => Boolean(o.locked));
      const targetLocked = !allLocked;
      try {
        await batchSetObjectsLocked(
          floor.id,
          catObjs.map((o) => o.id),
          targetLocked,
          `${targetLocked ? 'Locked' : 'Unlocked'} ${cat} category`
        );
        setStatusMessage(
          `${targetLocked ? 'Locked' : 'Unlocked'} ${catObjs.length} ${cat} object${catObjs.length > 1 ? 's' : ''}.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to update ${cat} lock.`;
        setStatusMessage(`Category lock failed: ${msg}`);
      }
    },
    [canEdit, floor, batchSetObjectsLocked]
  );

  // NOTE: Do NOT early-return before all React hooks (latestMoveHandlerRef, latestUpHandlerRef, window listener useEffect).
  // The empty-floor guard is rendered cleanly right after all hooks.

  const hasActivePointerGesture = Boolean(
    panning ||
      marquee ||
      rectStart ||
      draggingBoundaryVertex !== null ||
      draggingObj ||
      resizingObj ||
      draggingPolyVertex
  );

  const processPointerMove = () => {
    rafIdRef.current = null;
    const pointer = pendingPointerRef.current;
    if (!pointer) return;

    const curPanning = panningRef.current;
    if (curPanning) {
      const nextX = curPanning.origPanX + (pointer.clientX - curPanning.startX);
      const nextY = curPanning.origPanY + (pointer.clientY - curPanning.startY);
      setPan((prev) => (prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }));
      return;
    }

    const curMarquee = marqueeRef.current;
    if (curMarquee) {
      const rawPt = clientToRawMeters(pointer.clientX, pointer.clientY);
      if (curMarquee.current[0] !== rawPt[0] || curMarquee.current[1] !== rawPt[1]) {
        const updated: MarqueeState = { ...curMarquee, current: rawPt };
        marqueeRef.current = updated;
        setMarquee(updated);
      }
      return;
    }

    const curResize = resizingObjRef.current;
    if (curResize && canEditRef.current) {
      const rawPt = clientToRawMeters(pointer.clientX, pointer.clientY);
      const nextPreview = computeResizedRectObject(
        curResize.origObj,
        curResize.handle,
        rawPt,
        snapToGridRef.current
      );
      if (
        nextPreview.x !== curResize.previewObj.x ||
        nextPreview.y !== curResize.previewObj.y ||
        nextPreview.length !== curResize.previewObj.length ||
        nextPreview.width !== curResize.previewObj.width
      ) {
        const updated: ResizingObjState = {
          ...curResize,
          previewObj: nextPreview,
          hasChanged: true,
        };
        resizingObjRef.current = updated;
        setResizingObj(updated);
      }
      return;
    }

    const pt = clientToMeters(pointer.clientX, pointer.clientY);

    const curPolyDrag = draggingPolyVertexRef.current;
    if (curPolyDrag && canEditRef.current) {
      const curPt = curPolyDrag.points[curPolyDrag.vertexIdx];
      if (!curPt || curPt[0] !== pt[0] || curPt[1] !== pt[1]) {
        const nextPts = curPolyDrag.points.map((v, idx) => (idx === curPolyDrag.vertexIdx ? pt : v));
        const nextPreview = applyPolygonPointsToObject(curPolyDrag.origObj, nextPts);
        const updated: DraggingPolyVertexState = {
          ...curPolyDrag,
          points: nextPts,
          previewObj: nextPreview,
          hasChanged: true,
        };
        draggingPolyVertexRef.current = updated;
        setDraggingPolyVertex(updated);
      }
      return;
    }

    if (rectStartRef.current) {
      const curRect = rectCurrentRef.current;
      if (!curRect || curRect[0] !== pt[0] || curRect[1] !== pt[1]) {
        rectCurrentRef.current = pt;
        setRectCurrent(pt);
      }
      return;
    }

    const bVertex = draggingBoundaryVertexRef.current;
    if (bVertex !== null && canEditRef.current && floor && !floor.boundaryLocked) {
      const base = draggingBoundaryPtsRef.current || floorBoundaryRef.current;
      const cur = base[bVertex];
      if (!cur || cur[0] !== pt[0] || cur[1] !== pt[1]) {
        const next = base.map((v, idx) => (idx === bVertex ? pt : v));
        draggingBoundaryPtsRef.current = next;
        setDraggingBoundaryPts(next);
      }
      return;
    }

    const curDrag = draggingObjRef.current;
    if (curDrag && canEditRef.current) {
      const pixelDist = Math.hypot(
        pointer.clientX - curDrag.startClientX,
        pointer.clientY - curDrag.startClientY
      );
      // 4px deadzone prevents accidental micro-snaps when simply clicking an object to select it
      if (!curDrag.hasMoved && pixelDist < 4) {
        return;
      }

      const dx = (pointer.clientX - curDrag.startClientX) / (PX_PER_METER * zoomRef.current);
      const dy = (pointer.clientY - curDrag.startClientY) / (PX_PER_METER * zoomRef.current);
      const rawX = curDrag.origX + dx;
      const rawY = curDrag.origY + dy;
      const dragIdSet = new Set(curDrag.dragIds);
      const dragTargetObj = floorObjectsRef.current.find((o) => o.id === curDrag.id);
      let nextX = Number(rawX.toFixed(2));
      let nextY = Number(rawY.toFixed(2));
      if (dragTargetObj) {
        const otherObjects = floorObjectsRef.current.filter((o) => !dragIdSet.has(o.id));
        const snapped = computeObjectSnapPosition(
          dragTargetObj,
          rawX,
          rawY,
          otherObjects,
          snapToGridRef.current,
          snapToObjectsRef.current
        );
        nextX = snapped.x;
        nextY = snapped.y;
      } else if (snapToGridRef.current) {
        nextX = Number((Math.round(rawX * 2) / 2).toFixed(2));
        nextY = Number((Math.round(rawY * 2) / 2).toFixed(2));
      }
      if (curDrag.currentX !== nextX || curDrag.currentY !== nextY || !curDrag.hasMoved) {
        const updated: DraggingObjState = {
          ...curDrag,
          currentX: nextX,
          currentY: nextY,
          hasMoved: true,
        };
        draggingObjRef.current = updated;
        setDraggingObj(updated);
      }
    }
  };

  const startCanvasBackgroundPointer = (
    clientX: number,
    clientY: number,
    shiftKey: boolean,
    forcePan: boolean
  ) => {
    if (forcePan || tool === 'pan' || spacePanningRef.current) {
      const nextPan = { startX: clientX, startY: clientY, origPanX: panRef.current.x, origPanY: panRef.current.y };
      panningRef.current = nextPan;
      setPanning(nextPan);
      return;
    }

    const pt = clientToMeters(clientX, clientY);

    if (tool === 'measure') {
      setMeasurePts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
      return;
    }

    // Marquee drag-box selection in Select mode (works on empty space & floor interior)
    if (tool === 'select') {
      const rawPt = clientToRawMeters(clientX, clientY);
      const nextMarquee: MarqueeState = {
        start: rawPt,
        current: rawPt,
        additive: shiftKey,
      };
      marqueeRef.current = nextMarquee;
      setMarquee(nextMarquee);
      return;
    }

    if (!canEdit) {
      setSelectedIds([]);
      setNameDraft(null);
      return;
    }

    if (tool === 'draw_rect' || tool === 'draw_aisle') {
      rectStartRef.current = pt;
      rectCurrentRef.current = pt;
      setRectStart(pt);
      setRectCurrent(pt);
      return;
    }

    if (tool === 'draw_polygon' || (tool === 'draw_boundary' && !isBoundaryLocked)) {
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) {
      return;
    }
    startCanvasBackgroundPointer(e.clientX, e.clientY, e.shiftKey, e.button === 1 || e.altKey);
  };

  const handlePointerMoveCoords = (clientX: number, clientY: number) => {
    // Update XY readout directly via DOM ref — zero React re-renders on hover!
    if (cursorReadoutRef.current) {
      const pt = clientToMeters(clientX, clientY);
      cursorReadoutRef.current.textContent = `XY: ${pt[0].toFixed(2)} m, ${pt[1].toFixed(2)} m`;
    }

    // Only schedule a React frame update if an interactive drag/pan/marquee/draw/resize is active
    if (
      !panningRef.current &&
      !marqueeRef.current &&
      !rectStartRef.current &&
      draggingBoundaryVertexRef.current === null &&
      !draggingObjRef.current &&
      !resizingObjRef.current &&
      !draggingPolyVertexRef.current
    ) {
      return;
    }

    pendingPointerRef.current = { clientX, clientY };
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(processPointerMove);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    handlePointerMoveCoords(e.clientX, e.clientY);
  };

  const handleCanvasMouseUp = async (upCoords?: { clientX: number; clientY: number }) => {
    if (
      !panningRef.current &&
      !marqueeRef.current &&
      !rectStartRef.current &&
      draggingBoundaryVertexRef.current === null &&
      !draggingObjRef.current &&
      !resizingObjRef.current &&
      !draggingPolyVertexRef.current
    ) {
      return;
    }
    if (upCoords) {
      pendingPointerRef.current = { clientX: upCoords.clientX, clientY: upCoords.clientY };
    }
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    // Synchronously flush final pointer coordinates into refs BEFORE reading pending drag/resize state
    if (
      pendingPointerRef.current &&
      (panningRef.current ||
        marqueeRef.current ||
        rectStartRef.current ||
        draggingBoundaryVertexRef.current !== null ||
        draggingObjRef.current ||
        resizingObjRef.current ||
        draggingPolyVertexRef.current)
    ) {
      processPointerMove();
    }
    pendingPointerRef.current = null;

    const pendingMarquee = marqueeRef.current;
    const pendingDrag = draggingObjRef.current;
    const pendingResize = resizingObjRef.current;
    const pendingPolyDrag = draggingPolyVertexRef.current;
    const pendingBoundary = draggingBoundaryPtsRef.current;
    const pendingRectStart = rectStartRef.current;
    const pendingRectCurrent = rectCurrentRef.current;
    const latestFloorObjects = floorObjectsRef.current;

    panningRef.current = null;
    marqueeRef.current = null;
    draggingObjRef.current = null;
    resizingObjRef.current = null;
    draggingPolyVertexRef.current = null;
    draggingBoundaryVertexRef.current = null;
    draggingBoundaryPtsRef.current = null;
    rectStartRef.current = null;
    rectCurrentRef.current = null;

    setPanning(null);
    setMarquee(null);
    setDraggingBoundaryVertex(null);
    setDraggingBoundaryPts(null);
    setRectStart(null);
    setRectCurrent(null);

    if (pendingResize) {
      setResizingObj(null);
      if (pendingResize.hasChanged && canEdit && !pendingResize.origObj.locked) {
        try {
          await upsertLayoutObject(pendingResize.previewObj, true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to save resized object.';
          setStatusMessage(`Resize failed: ${msg}`);
        }
      }
    }

    if (pendingPolyDrag) {
      setDraggingPolyVertex(null);
      if (pendingPolyDrag.hasChanged && canEdit && !pendingPolyDrag.origObj.locked) {
        try {
          await upsertLayoutObject(pendingPolyDrag.previewObj, true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to save polygon shape.';
          setStatusMessage(`Polygon update failed: ${msg}`);
        }
      }
    }

    if (pendingMarquee) {
      const rect = normalizeMarqueeRect(pendingMarquee.start, pendingMarquee.current);
      if (rect.width < 0.25 && rect.height < 0.25) {
        if (!pendingMarquee.additive) {
          setSelectedIds([]);
          setNameDraft(null);
        }
      } else {
        const hitIds = getObjectsInMarquee(latestFloorObjects, rect, (obj) => {
          const tpl = OBJECT_LIBRARY_BY_TYPE.get(obj.objectType);
          return Boolean(tpl && hiddenCategoriesRef.current[tpl.category]);
        });
        setSelectedIds((prev) => mergeSelectionIds(prev, hitIds, pendingMarquee.additive));
        setNameDraft(null);
      }
    }

    if (pendingBoundary && floor && canEdit && !isBoundaryLocked) {
      try {
        await updateFloorBoundary(floor.id, pendingBoundary, 'Dragged boundary vertex');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update floor boundary.';
        setStatusMessage(`Boundary update failed: ${msg}`);
      }
    }

    if (
      pendingDrag &&
      pendingDrag.hasMoved &&
      canEdit &&
      (pendingDrag.currentX !== pendingDrag.origX || pendingDrag.currentY !== pendingDrag.origY)
    ) {
      const dx = pendingDrag.currentX - pendingDrag.origX;
      const dy = pendingDrag.currentY - pendingDrag.origY;
      if (pendingDrag.dragIds.length > 1) {
        const dragSet = new Set(pendingDrag.dragIds);
        const movableCount = latestFloorObjects.filter((o) => dragSet.has(o.id) && !o.locked).length;
        if (movableCount > 0 && floor) {
          const nextFloorObjects = applyDeltaToObjects(latestFloorObjects, dragSet, dx, dy);
          setDraggingObj(null);
          try {
            await batchReplaceFloorObjects(
              floor.id,
              nextFloorObjects,
              `Moved ${movableCount} selected objects`
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to move selected objects.';
            setStatusMessage(`Move failed: ${msg}`);
          }
        } else {
          setDraggingObj(null);
        }
      } else {
        const target = latestFloorObjects.find((o) => o.id === pendingDrag.id);
        setDraggingObj(null);
        if (target && !target.locked) {
          const movedPts =
            target.polygonPoints && target.polygonPoints.length > 0
              ? target.polygonPoints.map(
                  ([px, py]) => [Number((px + dx).toFixed(2)), Number((py + dy).toFixed(2))] as Point2D
                )
              : target.polygonPoints;
          try {
            await upsertLayoutObject(
              {
                ...target,
                x: pendingDrag.currentX,
                y: pendingDrag.currentY,
                ...(movedPts ? { polygonPoints: movedPts } : {}),
              },
              true
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to save moved object position.';
            setStatusMessage(`Move failed: ${msg}`);
          }
        }
      }
    } else {
      setDraggingObj(null);
    }

    if (pendingRectStart && pendingRectCurrent && canEdit) {
      setTool('select');
      const x1 = Math.min(pendingRectStart[0], pendingRectCurrent[0]);
      const y1 = Math.min(pendingRectStart[1], pendingRectCurrent[1]);
      const len = Math.abs(pendingRectCurrent[0] - pendingRectStart[0]);
      const wid = Math.abs(pendingRectCurrent[1] - pendingRectStart[1]);
      if (len >= 0.5 && wid >= 0.5) {
        const tpl =
          pendingTemplate ||
          OBJECT_LIBRARY_BY_TYPE.get(tool === 'draw_aisle' ? 'reach_truck_aisle' : 'floor_stacking')!;
        const obj = createObjectFromTemplate(tpl, x1 + len / 2, y1 + wid / 2, len, wid);
        try {
          await upsertLayoutObject(obj, true);
          setSelectedIds([obj.id]);
          setNameDraft(null);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to create drawn object.';
          setStatusMessage(`Draw failed: ${msg}`);
        }
      }
    }
  };

  // Attach window-level mouse & touch listeners while an interactive canvas gesture is active
  // so fast drags or releasing outside the SVG on PC, tablet, or phone never drop or snap back.
  const latestMoveHandlerRef = useRef(handlePointerMoveCoords);
  const latestUpHandlerRef = useRef(handleCanvasMouseUp);
  latestMoveHandlerRef.current = handlePointerMoveCoords;
  latestUpHandlerRef.current = handleCanvasMouseUp;

  useEffect(() => {
    if (!hasActivePointerGesture) return;
    const onWindowMove = (e: MouseEvent) => {
      latestMoveHandlerRef.current(e.clientX, e.clientY);
    };
    const onWindowUp = (e: MouseEvent) => {
      void latestUpHandlerRef.current({ clientX: e.clientX, clientY: e.clientY });
    };
    const onWindowTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (e.cancelable) e.preventDefault();
      latestMoveHandlerRef.current(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onWindowTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      const changed = e.changedTouches[0];
      void latestUpHandlerRef.current(
        changed ? { clientX: changed.clientX, clientY: changed.clientY } : undefined
      );
    };
    window.addEventListener('mousemove', onWindowMove);
    window.addEventListener('mouseup', onWindowUp);
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('touchend', onWindowTouchEnd);
    window.addEventListener('touchcancel', onWindowTouchEnd);
    return () => {
      window.removeEventListener('mousemove', onWindowMove);
      window.removeEventListener('mouseup', onWindowUp);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', onWindowTouchEnd);
      window.removeEventListener('touchcancel', onWindowTouchEnd);
    };
  }, [hasActivePointerGesture]);

  const finishPolygonDraft = async () => {
    if (draftPoints.length < 3 || !canEdit || !floor) {
      setDraftPoints([]);
      return;
    }
    try {
      if (tool === 'draw_boundary') {
        if (isBoundaryLocked) {
          setStatusMessage('Building boundary is locked. Unlock boundary first.');
          return;
        }
        await updateFloorBoundary(floor.id, draftPoints, 'Drew custom polygon building boundary');
        setStatusMessage(`Updated floor boundary (${draftPoints.length} vertices)`);
      } else {
        const tpl =
          pendingTemplate && SHAPE_EDITABLE_CATEGORIES.has(pendingTemplate.category)
            ? pendingTemplate
            : OBJECT_LIBRARY_BY_TYPE.get('floor_stacking')!;
        const baseObj = createObjectFromTemplate(tpl, 0, 0, tpl.length, tpl.width);
        const polyObj = applyPolygonPointsToObject(baseObj, draftPoints);
        await upsertLayoutObject(polyObj, true);
        setSelectedIds([polyObj.id]);
        setNameDraft(null);
        setRightTab('props');
        setStatusMessage(`Created custom ${tpl.label} polygon (${draftPoints.length} vertices)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save polygon draft.';
      setStatusMessage(`Polygon save failed: ${msg}`);
    } finally {
      setDraftPoints([]);
      setTool('select');
    }
  };

  const handleDuplicateSelected = async () => {
    if (!selectedObj || !canEdit) return;
    const copy: LayoutObject = {
      ...JSON.parse(JSON.stringify(selectedObj)),
      id: `obj-${Date.now().toString(36)}`,
      name: `${selectedObj.name} Copy`,
      x: Number((selectedObj.x + 2).toFixed(2)),
      y: Number((selectedObj.y + 2).toFixed(2)),
      locked: false,
    };
    try {
      await upsertLayoutObject(copy, true);
      setSelectedIds([copy.id]);
      setNameDraft(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to duplicate object.';
      setStatusMessage(`Duplicate failed: ${msg}`);
    }
  };

  const handleArraySelected = async () => {
    if (!selectedObj || !canEdit || !floor || arrayCount < 2) return;
    if (arraySpacingX === 0 && arraySpacingY === 0) {
      setStatusMessage(t(language, 'arrayZeroHint'));
      return;
    }
    const { clones, aisles } = generateArrayWithAisles(
      selectedObj,
      arrayCount,
      arraySpacingX,
      arraySpacingY,
      arrayInsertAisle
    );
    if (clones.length === 0) return;
    try {
      await batchReplaceFloorObjects(
        floor.id,
        [...floorObjects, ...clones, ...aisles],
        `Created ${arrayCount}x array of ${selectedObj.name} (dX:${arraySpacingX}m, dY:${arraySpacingY}m${aisles.length > 0 ? `, +${aisles.length} aisles` : ''})`
      );
      setStatusMessage(
        language === 'id'
          ? `Berhasil membuat ${clones.length} salinan array${aisles.length > 0 ? ` + ${aisles.length} lorong MHE` : ''} (ΔX: ${arraySpacingX}m, ΔY: ${arraySpacingY}m).`
          : `Created ${clones.length} arrayed copies${aisles.length > 0 ? ` + ${aisles.length} MHE aisles` : ''} (ΔX: ${arraySpacingX}m, ΔY: ${arraySpacingY}m).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create array.';
      setStatusMessage(`Array failed: ${msg}`);
    }
  };

  const handleAlignSelected = async (edge: AlignEdge) => {
    if (!canEdit || !floor || selectedIds.length < 2) return;
    const nextObjects = alignObjectsByEdge(floorObjects, selectedIds, edge);
    try {
      await batchReplaceFloorObjects(
        floor.id,
        nextObjects,
        `Aligned ${selectedIds.length} objects to ${edge} edge`
      );
      const labelKey =
        edge === 'top'
          ? 'alignTop'
          : edge === 'bottom'
            ? 'alignBottom'
            : edge === 'left'
              ? 'alignLeft'
              : 'alignRight';
      setStatusMessage(
        language === 'id'
          ? `${selectedIds.length} objek disejajarkan (${t(language, labelKey)}) tanpa mengubah ukuran/bay.`
          : `Aligned ${selectedIds.length} objects (${t(language, labelKey)}) without changing dimensions or bays.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to align objects.';
      setStatusMessage(`Align failed: ${msg}`);
    }
  };

  const handleMirrorSelected = async () => {
    if (!selectedObj || !canEdit || !floor) return;
    if (selectedObj.locked) {
      setStatusMessage('Object is locked. Unlock before mirroring.');
      return;
    }
    const xs = floor.boundary.map((p) => p[0]);
    const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const mirroredX = Number((2 * centerX - selectedObj.x).toFixed(2));
    try {
      await upsertLayoutObject({ ...selectedObj, x: mirroredX, rotation: -selectedObj.rotation }, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to mirror object.';
      setStatusMessage(`Mirror failed: ${msg}`);
    }
  };

  const handleSplitSelected = async () => {
    if (!selectedObj || !canEdit || !floor || selectedObj.geometryType !== 'rectangle' || selectedObj.length < 2) return;
    if (selectedObj.locked) {
      setStatusMessage('Object is locked. Unlock before splitting.');
      return;
    }
    const halfLen = Number((selectedObj.length / 2).toFixed(2));
    const left: LayoutObject = {
      ...selectedObj,
      length: halfLen,
      x: Number((selectedObj.x - halfLen / 2).toFixed(2)),
      name: `${selectedObj.name} (A)`,
    };
    const right: LayoutObject = {
      ...JSON.parse(JSON.stringify(selectedObj)),
      id: `obj-${Date.now().toString(36)}-split`,
      length: halfLen,
      x: Number((selectedObj.x + halfLen / 2).toFixed(2)),
      name: `${selectedObj.name} (B)`,
    };
    try {
      await batchReplaceFloorObjects(
        floor.id,
        [...floorObjects.filter((o) => o.id !== selectedObj.id), left, right],
        `Split ${selectedObj.name}`
      );
      setSelectedIds([left.id, right.id]);
      setNameDraft(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to split object.';
      setStatusMessage(`Split failed: ${msg}`);
    }
  };

  const handleMergeSelected = async () => {
    if (selectedIds.length < 2 || !canEdit || !floor) return;
    if (selectedHasLocked) {
      setStatusMessage('One or more selected objects are locked. Unlock before merging.');
      return;
    }
    const targets = floorObjects.filter((o) => selectedIds.includes(o.id));
    if (targets.length < 2) return;
    const minX = Math.min(...targets.map((o) => o.x - o.length / 2));
    const maxX = Math.max(...targets.map((o) => o.x + o.length / 2));
    const minY = Math.min(...targets.map((o) => o.y - o.width / 2));
    const maxY = Math.max(...targets.map((o) => o.y + o.width / 2));
    const merged: LayoutObject = {
      ...targets[0],
      name: `${targets[0].name} (Merged)`,
      x: Number(((minX + maxX) / 2).toFixed(2)),
      y: Number(((minY + maxY) / 2).toFixed(2)),
      length: Number((maxX - minX).toFixed(2)),
      width: Number((maxY - minY).toFixed(2)),
      geometryType: 'rectangle',
      polygonPoints: undefined,
    };
    try {
      await batchReplaceFloorObjects(
        floor.id,
        [...floorObjects.filter((o) => !selectedIds.includes(o.id)), merged],
        `Merged ${targets.length} objects`
      );
      setSelectedIds([merged.id]);
      setNameDraft(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to merge objects.';
      setStatusMessage(`Merge failed: ${msg}`);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0 || !canEdit || !floor) return;
    if (selectedHasLocked) {
      setStatusMessage('One or more selected objects are locked. Unlock before deleting.');
      return;
    }
    if (selectedIds.length === 1 && selectedObj) {
      void deleteLayoutObject(selectedObj.id)
        .then(() => {
          setSelectedIds([]);
          setNameDraft(null);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Failed to delete object.';
          setStatusMessage(`Delete failed: ${msg}`);
        });
      return;
    }
    const delSet = new Set(selectedIds);
    void batchReplaceFloorObjects(
      floor.id,
      floorObjects.filter((o) => !delSet.has(o.id)),
      `Deleted ${selectedIds.length} selected objects`
    )
      .then(() => {
        setSelectedIds([]);
        setNameDraft(null);
        setStatusMessage(`Deleted ${selectedIds.length} selected objects.`);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to delete selected objects.';
        setStatusMessage(`Delete failed: ${msg}`);
      });
  };

  const fitToScreen = () => {
    if (!floor) return;
    const rect = svgRef.current?.getBoundingClientRect();
    const fit = computeFitViewTransform(
      floor.boundary,
      rect?.width || 860,
      rect?.height || 620,
      PX_PER_METER,
      36
    );
    setZoom(fit.zoom);
    setPan(fit.pan);
  };

  const handleCanvasTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTimestampRef.current = Date.now();
    const action = resolveCanvasTouchAction(tool, e.touches.length);

    if (action === 'pinch_zoom') {
      touchPanRef.current = null;
      panningRef.current = null;
      marqueeRef.current = null;
      setPanning(null);
      setMarquee(null);
      const rect = svgRef.current?.getBoundingClientRect();
      if (rect) {
        touchPinchRef.current = createPinchGestureState(
          e.touches[0],
          e.touches[1],
          rect,
          zoomRef.current,
          panRef.current
        );
      }
      return;
    }

    if (action === 'pan_canvas') {
      touchPinchRef.current = null;
      const touch = e.touches[0];
      touchPanRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        origPanX: panRef.current.x,
        origPanY: panRef.current.y,
      };
      return;
    }

    // Strictly prevent canvas pan/pinch-zoom in Select & Edit tools so mobile/tablet matches PC
    touchPanRef.current = null;
    touchPinchRef.current = null;

    if (action === 'edit_pointer') {
      const touch = e.touches[0];
      if (!touch) return;
      startCanvasBackgroundPointer(touch.clientX, touch.clientY, false, false);
    }
  };

  const handleCanvasTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    const action = resolveCanvasTouchAction(tool, e.touches.length);

    if (action === 'pinch_zoom') {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (!touchPinchRef.current) {
        touchPanRef.current = null;
        panningRef.current = null;
        marqueeRef.current = null;
        setPanning(null);
        setMarquee(null);
        touchPinchRef.current = createPinchGestureState(
          e.touches[0],
          e.touches[1],
          rect,
          zoomRef.current,
          panRef.current
        );
      }
      const next = computePinchTransform(
        touchPinchRef.current,
        e.touches[0],
        e.touches[1],
        rect
      );
      zoomRef.current = next.zoom;
      panRef.current = next.pan;
      setZoom(next.zoom);
      setPan(next.pan);
      return;
    }

    if (action === 'pan_canvas') {
      if (!touchPanRef.current || touchPinchRef.current) return;
      const touch = e.touches[0];
      const drag = touchPanRef.current;
      const nextPan = {
        x: drag.origPanX + (touch.clientX - drag.startX),
        y: drag.origPanY + (touch.clientY - drag.startY),
      };
      panRef.current = nextPan;
      setPan(nextPan);
      return;
    }

    if (action === 'edit_pointer') {
      const touch = e.touches[0];
      if (!touch) return;
      handlePointerMoveCoords(touch.clientX, touch.clientY);
    }
  };

  const handleCanvasTouchEnd = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTimestampRef.current = Date.now();
    if (tool === 'pan') {
      if (e.touches.length >= 2) {
        const rect = svgRef.current?.getBoundingClientRect();
        if (rect) {
          touchPinchRef.current = createPinchGestureState(
            e.touches[0],
            e.touches[1],
            rect,
            zoomRef.current,
            panRef.current
          );
        }
        return;
      }
      if (shouldCommitTouchTransitionToPan(tool, e.touches.length, Boolean(touchPinchRef.current))) {
        touchPinchRef.current = null;
        const remaining = e.touches[0];
        touchPanRef.current = {
          startX: remaining.clientX,
          startY: remaining.clientY,
          origPanX: panRef.current.x,
          origPanY: panRef.current.y,
        };
        return;
      }
      touchPinchRef.current = null;
      touchPanRef.current = null;
      return;
    }

    touchPinchRef.current = null;
    touchPanRef.current = null;
    if (e.touches.length === 0) {
      const changed = e.changedTouches[0];
      void handleCanvasMouseUp(
        changed ? { clientX: changed.clientX, clientY: changed.clientY } : undefined
      );
    }
  };

  const measureDistance =
    measurePts.length === 2
      ? Math.hypot(measurePts[1][0] - measurePts[0][0], measurePts[1][1] - measurePts[0][1])
      : 0;

  if (!floor) {
    const activeSite = sites.find((s) => s.id === selectedSiteId);
    const siteLabel = activeSite ? `${activeSite.code} · ${activeSite.name}` : '';
    return (
      <div className="p-8 max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-lg text-center space-y-3 shadow-sm">
        <div className="text-sm font-semibold text-slate-900">
          {language === 'id'
            ? `Belum ada lantai terdaftar${siteLabel ? ` untuk ${siteLabel}` : ' pada Site / Warehouse yang dipilih'}.`
            : `No floor level configured${siteLabel ? ` for ${siteLabel}` : ' for the selected Site / Warehouse'}.`}
        </div>
        <p className="text-xs text-slate-500">
          {language === 'id'
            ? 'Site ini belum memiliki Warehouse / Lantai sendiri. Buat lantai default di sini atau atur detailnya di Manajemen Fasilitas agar tidak mengubah layout site lain.'
            : 'This site does not have a Warehouse / Floor level yet. Initialize a default Ground Floor below or configure custom dimensions in Facility Management.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {activeSite && permissions.canEditLayout && (
            <button
              type="button"
              data-testid="btn-quick-init-floor"
              disabled={initializingFloor}
              onClick={async () => {
                setInitializingFloor(true);
                try {
                  await initializeDefaultFloorForSite(activeSite.id);
                } catch (err) {
                  setStatusMessage(
                    err instanceof Error ? err.message : 'Failed to create default floor.'
                  );
                } finally {
                  setInitializingFloor(false);
                }
              }}
              className="px-3.5 py-2 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50"
            >
              {initializingFloor
                ? language === 'id'
                  ? 'Membuat Lantai...'
                  : 'Creating Floor...'
                : language === 'id'
                  ? `Buat Warehouse & Lantai Dasar ${activeSite.code} (50×35m)`
                  : `Create Default Warehouse & Ground Floor for ${activeSite.code} (50×35m)`}
            </button>
          )}
          <button
            type="button"
            data-testid="btn-open-facilities-empty"
            onClick={() => setActiveModule('facilities')}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
          >
            {language === 'id' ? 'Buka Manajemen Fasilitas' : 'Open Facility Management'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={isSimulationMode ? 'simulation-editor-2d-root' : 'layout-editor-2d-root'}
      className={`flex flex-col ${
        simulationOverride?.embedded ? 'h-full min-h-[480px] lg:min-h-0' : 'h-[calc(100dvh-56px)] min-h-[540px]'
      } bg-slate-100 select-none`}
    >
      {simulationOverride?.bannerLabel && (
        <div
          data-testid="simulation-editor-banner"
          className="bg-amber-50 border-b border-amber-200 px-3 py-1 flex items-center justify-between gap-2 text-[11px] text-amber-950 shrink-0"
        >
          <span className="font-medium truncate">{simulationOverride.bannerLabel}</span>
          <span className="font-mono text-[10px] text-amber-800 whitespace-nowrap">
            {language === 'id' ? 'Sandbox Terisolasi' : 'Isolated Sandbox'}
          </span>
        </div>
      )}
      {/* Top Engineering Toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex flex-nowrap lg:flex-wrap items-center justify-between gap-2 overflow-x-auto shrink-0">
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="tool-select"
            onClick={() => setTool('select')}
            className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
              tool === 'select' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={t(language, 'toolSelectTitle')}
          >
            <MousePointer className="w-3.5 h-3.5" />
            <span>{t(language, 'toolSelect')}</span>
          </button>

          <button
            type="button"
            data-testid="tool-pan"
            onClick={() => setTool('pan')}
            className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
              isPanMode ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={t(language, 'toolPanTitle')}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>{t(language, 'toolPan')}</span>
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setTool('draw_rect')}
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
                  tool === 'draw_rect' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title={t(language, 'toolRectTitle')}
              >
                <Square className="w-3.5 h-3.5" />
                <span>{t(language, 'toolRect')}</span>
              </button>
              <button
                type="button"
                data-testid="tool-draw-polygon"
                onClick={() => {
                  setDraftPoints([]);
                  if (!pendingTemplate || !SHAPE_EDITABLE_CATEGORIES.has(pendingTemplate.category)) {
                    setPendingTemplate(OBJECT_LIBRARY_BY_TYPE.get('floor_stacking') || null);
                  }
                  setTool('draw_polygon');
                }}
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
                  tool === 'draw_polygon' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title={t(language, 'toolPolygonTitle')}
              >
                <Pentagon className="w-3.5 h-3.5" />
                <span>{t(language, 'toolPolygon')}</span>
              </button>
              <button
                type="button"
                disabled={isBoundaryLocked}
                onClick={() => {
                  setDraftPoints([]);
                  setTool('draw_boundary');
                }}
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 disabled:opacity-40 ${
                  tool === 'draw_boundary' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title={
                  isBoundaryLocked
                    ? t(language, 'toolBoundaryLockedTitle')
                    : t(language, 'toolBoundaryTitle')
                }
              >
                <Move className="w-3.5 h-3.5" />
                <span>{t(language, 'toolBoundary')}</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('draw_aisle')}
                className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
                  tool === 'draw_aisle' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <span>{t(language, 'toolDrawAisle')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setMeasurePts([]);
              setTool('measure');
            }}
            className={`px-2 py-1.5 rounded text-xs font-medium flex items-center gap-1 ${
              tool === 'measure' ? 'bg-slate-900 text-white' : 'hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>{t(language, 'toolMeasure')}</span>
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          {canEdit && (
            <>
              <button
                type="button"
                data-testid="btn-undo"
                onClick={() => void handleUndo()}
                disabled={!canUndo}
                aria-label="Undo"
                title={language === 'id' ? 'Batalkan Perubahan Terakhir (Ctrl+Z)' : 'Undo last change (Ctrl+Z)'}
                className="p-1.5 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="btn-redo"
                onClick={() => void handleRedo()}
                disabled={!canRedo}
                aria-label="Redo"
                title={language === 'id' ? 'Ulangi Perubahan (Ctrl+Y)' : 'Redo change (Ctrl+Y)'}
                className="p-1.5 rounded hover:bg-slate-100 text-slate-700 disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDuplicateSelected}
                disabled={!selectedObj}
                aria-label="Duplicate selected"
                className="p-1.5 rounded hover:bg-slate-100 disabled:opacity-35"
                title={language === 'id' ? 'Duplikasi (membuat salinan terbuka)' : 'Duplicate (creates unlocked copy)'}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleMirrorSelected}
                disabled={!selectedObj || selectedHasLocked}
                aria-label="Mirror selected"
                className="p-1.5 rounded hover:bg-slate-100 disabled:opacity-35"
                title={
                  selectedHasLocked
                    ? language === 'id'
                      ? 'Buka kunci objek untuk mencerminkan'
                      : 'Unlock object to mirror'
                    : language === 'id'
                      ? 'Cerminkan (Mirror)'
                      : 'Mirror'
                }
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleSplitSelected}
                disabled={!selectedObj || selectedHasLocked}
                aria-label="Split area"
                className="p-1.5 rounded hover:bg-slate-100 disabled:opacity-35"
                title={
                  selectedHasLocked
                    ? language === 'id'
                      ? 'Buka kunci objek untuk membagi'
                      : 'Unlock object to split'
                    : language === 'id'
                      ? 'Bagi Area (Split)'
                      : 'Split Area'
                }
              >
                <Scissors className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleMergeSelected}
                disabled={selectedIds.length < 2 || selectedHasLocked}
                className="px-2 py-1 text-xs rounded hover:bg-slate-100 disabled:opacity-35"
                title={
                  selectedHasLocked
                    ? language === 'id'
                      ? 'Buka kunci objek untuk menggabungkan'
                      : 'Unlock objects to merge'
                    : t(language, 'btnMerge')
                }
              >
                {t(language, 'btnMerge')}
              </button>
              <button
                type="button"
                onClick={handleDeleteSelected}
                disabled={!selectedObj || selectedHasLocked}
                aria-label="Delete selected object"
                title={
                  selectedHasLocked
                    ? language === 'id'
                      ? 'Buka kunci objek untuk menghapus'
                      : 'Unlock object to delete'
                    : t(language, 'deleteSelected')
                }
                className="p-1.5 rounded hover:bg-red-50 text-red-600 disabled:opacity-35"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <span className="mx-1 h-4 w-px bg-slate-200" />

              {/* Lock Controls */}
              <button
                type="button"
                data-testid="btn-lock-selected"
                disabled={selectedIds.length === 0}
                onClick={handleToggleSelectedLock}
                title={allSelectedLocked ? t(language, 'btnUnlock') : t(language, 'btnLock')}
                className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border disabled:opacity-35 ${
                  allSelectedLocked
                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {allSelectedLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{allSelectedLocked ? t(language, 'btnUnlock') : t(language, 'btnLock')}</span>
              </button>

              <button
                type="button"
                data-testid="btn-lock-structure"
                onClick={handleToggleStructureLock}
                title={
                  language === 'id'
                    ? 'Kunci atau buka kunci batas bangunan dan semua elemen struktur (kolom, dinding, pintu, void)'
                    : 'Lock or unlock building boundary and all structural elements (columns, walls, doors, voids)'
                }
                className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border ${
                  lockSummary.allStructureLocked
                    ? 'bg-amber-100 border-amber-400 text-amber-900 hover:bg-amber-200/70'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>
                  {lockSummary.allStructureLocked
                    ? t(language, 'btnStructureLocked')
                    : t(language, 'btnLockStructure')}
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-lock-all"
                onClick={handleToggleAllLock}
                title={
                  language === 'id'
                    ? 'Kunci atau buka kunci semua objek dan batas bangunan di lantai ini'
                    : 'Lock or unlock all objects and building boundary on this floor'
                }
                className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border ${
                  allFloorLocked
                    ? 'bg-amber-600 border-amber-700 text-white hover:bg-amber-700'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {allFloorLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{allFloorLocked ? t(language, 'btnUnlockAll') : t(language, 'btnLockAll')}</span>
              </button>
            </>
          )}
        </div>

        {/* Right Controls: Grid, Snap, Zoom, Save/Publish, 3D */}
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`px-2 py-1 rounded text-xs flex items-center gap-1 border ${
              showGrid ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>{t(language, 'btnGrid')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSnapToGrid((s) => !s)}
            className={`px-2 py-1 rounded text-xs flex items-center gap-1 border ${
              snapToGrid ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>{t(language, 'btnSnap')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowDimensions((d) => !d)}
            className={`px-2 py-1 rounded text-xs border ${
              showDimensions ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            {t(language, 'btnDims')}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.2).toFixed(2))))}
            aria-label="Zoom In"
            className="p-1.5 rounded hover:bg-slate-100"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.15, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom Out"
            className="p-1.5 rounded hover:bg-slate-100"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToScreen}
            aria-label="Fit to screen"
            className="p-1.5 rounded hover:bg-slate-100"
            title={t(language, 'btnFit')}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => exportSvgElement(svgRef.current, `${floor.name.replace(/\s+/g, '_')}.svg`)}
            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={() => exportSvgAsPng(svgRef.current, `${floor.name.replace(/\s+/g, '_')}.png`)}
            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-50"
          >
            PNG
          </button>

          {!isSimulationMode && canEdit && (
            <button
              type="button"
              disabled={!floor}
              onClick={() => {
                setVersionError(null);
                setVersionLabel(`Draft-${new Date().toISOString().slice(11, 16)}`);
                setPublishDialog('draft');
              }}
              className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t(language, 'saveDraft')}</span>
            </button>
          )}

          {!isSimulationMode && permissions.canPublishLayout && (
            <button
              type="button"
              disabled={!floor}
              onClick={() => {
                setVersionError(null);
                setVersionLabel(`Published-${new Date().toISOString().slice(0, 10)}`);
                setPublishDialog('published');
              }}
              className="px-2.5 py-1 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-1"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>{t(language, 'btnPublish')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              simulationOverride ? simulationOverride.onOpen2DView() : setActiveModule('viewer_2d')
            }
            className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 flex items-center gap-1"
            title={t(language, 'modViewer2D')}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{t(language, 'btn2DView')}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              simulationOverride ? simulationOverride.onOpen3DView() : setActiveModule('viewer_3d')
            }
            className="px-2.5 py-1 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-1"
          >
            <Box className="w-3.5 h-3.5" />
            <span>{t(language, 'btn3DView')}</span>
          </button>
        </div>
      </div>

      {/* Main 3-Pane CAD Workspace */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {/* Mobile Backdrop when either side drawer is open */}
        {(sidePanels.leftOpen || sidePanels.rightOpen) && (
          <div
            aria-hidden="true"
            onClick={() => setSidePanels({ leftOpen: false, rightOpen: false })}
            className="lg:hidden absolute inset-0 z-20 bg-slate-950/30"
          />
        )}

        {/* LEFT PANEL: Memoized Object Library & Layer Lock Controls (Collapsible to left) */}
        {sidePanels.leftOpen && (
          <ObjectLibrarySidebar
            language={language}
            canEdit={canEdit}
            isBoundaryLocked={isBoundaryLocked}
            hiddenCategories={hiddenCategories}
            categoryLockStats={categoryLockStats}
            onApplyBoundaryPreset={applyBoundaryPreset}
            onToggleBoundaryLock={handleToggleBoundaryLock}
            onToggleCategoryVisibility={handleToggleCategoryVisibility}
            onToggleCategoryLock={handleToggleCategoryLock}
            onPlaceTemplate={handlePlaceFromLibrary}
            onCollapse={closeLeftPanel}
            className="absolute inset-y-0 left-0 z-30 lg:static lg:z-auto w-[min(17.5rem,84vw)] lg:w-60 shadow-2xl lg:shadow-none"
          />
        )}

        {/* CENTER PANEL: Interactive 2D SVG CAD Canvas */}
        <div className="flex-1 min-w-0 relative bg-slate-100 overflow-hidden">
          {/* Left Edge Show Panel Button (Boundary & Objects) */}
          {!sidePanels.leftOpen && (
            <button
              type="button"
              data-testid="show-left-panel-btn"
              onClick={toggleLeftPanel}
              aria-label={language === 'id' ? 'Tampilkan panel Boundary & Objek' : 'Show Boundary & Objects panel'}
              className="absolute left-2.5 top-2.5 z-20 px-2.5 py-1.5 rounded-lg bg-white/95 border border-slate-300 shadow-md text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 backdrop-blur-sm"
            >
              <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-600" />
              <span>{language === 'id' ? 'Boundary & Objek' : 'Boundary & Objects'}</span>
            </button>
          )}

          {/* Right Edge Show Panel Button (Properties, Area Engine & Warnings) */}
          {!sidePanels.rightOpen && (
            <button
              type="button"
              data-testid="show-right-panel-btn"
              onClick={toggleRightPanel}
              aria-label={
                language === 'id'
                  ? 'Tampilkan panel Properti, Area Engine & Peringatan'
                  : 'Show Properties, Area Engine & Warnings panel'
              }
              className="absolute right-2.5 top-2.5 z-20 px-2.5 py-1.5 rounded-lg bg-white/95 border border-slate-300 shadow-md text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 backdrop-blur-sm"
            >
              <PanelRightOpen className="w-3.5 h-3.5 text-emerald-600" />
              <span>{language === 'id' ? 'Properti & Luas' : 'Properties & Area'}</span>
              {(breakdown?.warnings.length || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-mono text-[10px]">
                  {breakdown?.warnings.length}
                </span>
              )}
            </button>
          )}

          {/* Polygon drafting helper bar */}
          {(tool === 'draw_polygon' || tool === 'draw_boundary') && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-slate-900 text-white px-4 py-2 rounded-md flex flex-wrap items-center gap-2.5 text-xs shadow-md max-w-[92%]">
              {tool === 'draw_polygon' && (
                <select
                  data-testid="polygon-draw-type-select"
                  aria-label="Polygon object type"
                  value={
                    pendingTemplate && SHAPE_EDITABLE_CATEGORIES.has(pendingTemplate.category)
                      ? pendingTemplate.type
                      : 'floor_stacking'
                  }
                  onChange={(e) => {
                    const tpl = OBJECT_LIBRARY_BY_TYPE.get(e.target.value as LayoutObjectType) || null;
                    setPendingTemplate(tpl);
                  }}
                  className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1 focus:outline-none focus:border-emerald-400"
                >
                  {OBJECT_CATEGORIES.filter((cat) => SHAPE_EDITABLE_CATEGORIES.has(cat)).map((cat) => (
                    <optgroup key={cat} label={getCategoryLabel(cat, language)}>
                      {(VISIBLE_LIBRARY_BY_CATEGORY.get(cat) || []).map((tpl) => (
                        <option key={tpl.type} value={tpl.type}>
                          {getTemplateLabel(tpl, language)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
              <span>
                {tool === 'draw_boundary'
                  ? t(language, 'polygonDrawHintBoundary')
                  : t(language, 'polygonDrawHintObject')}{' '}
                ({draftPoints.length} {t(language, 'ptsUnit')})
              </span>
              <button
                type="button"
                data-testid="btn-finish-polygon"
                onClick={finishPolygonDraft}
                disabled={draftPoints.length < 3}
                className="px-2.5 py-1 bg-emerald-600 rounded hover:bg-emerald-500 disabled:opacity-40 flex items-center gap-1"
              >
                <Check className="w-3 h-3" /> {t(language, 'btnFinish')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  setTool('select');
                }}
                className="px-2 py-1 bg-slate-700 rounded hover:bg-slate-600"
              >
                {t(language, 'btnCancel')}
              </button>
            </div>
          )}

          {statusMessage && (
            <div className="absolute top-3 right-3 z-20 bg-slate-900 text-white text-xs px-3 py-1.5 rounded flex items-center gap-2 shadow">
              <span>{statusMessage}</span>
              <button type="button" onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-white">
                ×
              </button>
            </div>
          )}

          <svg
            ref={svgRef}
            data-testid="layout-canvas-2d"
            data-zoom={zoom.toFixed(3)}
            className={`w-full h-full bg-white touch-none ${
              panning
                ? 'cursor-grabbing'
                : isPanMode
                  ? 'cursor-grab'
                  : tool === 'select'
                    ? 'cursor-default'
                    : 'cursor-crosshair'
            }`}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={(e) => void handleCanvasMouseUp({ clientX: e.clientX, clientY: e.clientY })}
            onTouchStart={handleCanvasTouchStart}
            onTouchMove={handleCanvasTouchMove}
            onTouchEnd={handleCanvasTouchEnd}
            onTouchCancel={handleCanvasTouchEnd}
          >
            <defs>
              <pattern
                id="wh-grid-1m"
                width={PX_PER_METER * zoom}
                height={PX_PER_METER * zoom}
                patternUnits="userSpaceOnUse"
                x={pan.x}
                y={pan.y}
              >
                <path
                  d={`M ${PX_PER_METER * zoom} 0 L 0 0 0 ${PX_PER_METER * zoom}`}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="0.7"
                />
              </pattern>
              <pattern
                id="wh-grid-5m"
                width={PX_PER_METER * 5 * zoom}
                height={PX_PER_METER * 5 * zoom}
                patternUnits="userSpaceOnUse"
                x={pan.x}
                y={pan.y}
              >
                <rect width={PX_PER_METER * 5 * zoom} height={PX_PER_METER * 5 * zoom} fill="url(#wh-grid-1m)" />
                <path
                  d={`M ${PX_PER_METER * 5 * zoom} 0 L 0 0 0 ${PX_PER_METER * 5 * zoom}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />
              </pattern>
              <WarehouseSvgPatterns />
            </defs>

            {showGrid && <rect width="100%" height="100%" fill="url(#wh-grid-5m)" />}

            <g
              data-testid="editor-transform-group"
              transform={`translate(${pan.x}, ${pan.y}) scale(${PX_PER_METER * zoom})`}
            >
              {/* Building Floor Boundary with concrete expansion-joint pattern */}
              <polygon
                points={boundaryPointsStr}
                fill="url(#wh-pat-concrete-floor)"
                stroke={isBoundaryLocked ? '#b45309' : '#0f172a'}
                strokeWidth={0.42 / zoom}
              />

              {isBoundaryLocked && (
                <text
                  x={boundaryLabelAnchor.x}
                  y={boundaryLabelAnchor.y}
                  fontSize={0.95 / Math.sqrt(zoom)}
                  fill="#b45309"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  pointerEvents="none"
                  data-testid="canvas-boundary-locked-badge"
                >
                  {t(language, 'canvasBoundaryLocked')}
                </text>
              )}

              {/* Floor Boundary Dimension Labels */}
              {showDimensions &&
                activeBoundary.map((pt, idx) => {
                  const next = activeBoundary[(idx + 1) % activeBoundary.length];
                  const len = Math.hypot(next[0] - pt[0], next[1] - pt[1]);
                  const mx = (pt[0] + next[0]) / 2;
                  const my = (pt[1] + next[1]) / 2;
                  return (
                    <text
                      key={`bdim-${idx}`}
                      x={mx}
                      y={my - 0.5}
                      fontSize={1.1 / Math.sqrt(zoom)}
                      textAnchor="middle"
                      fill="#334155"
                      fontFamily="JetBrains Mono, monospace"
                      pointerEvents="none"
                    >
                      {len.toFixed(1)}m
                    </text>
                  );
                })}

              {/* Memoized Layout Objects */}
              {displayFloorObjects.map((obj) => {
                if (obj.visible === false) return null;
                const tpl = OBJECT_LIBRARY_BY_TYPE.get(obj.objectType);
                if (tpl && hiddenCategories[tpl.category]) return null;

                return (
                  <LayoutObjectSvgItem
                    key={obj.id}
                    obj={obj}
                    isSelected={selectedIdSet.has(obj.id)}
                    hasWarning={warningObjectIds.has(obj.id)}
                    showDimensions={showDimensions}
                    isPanMode={isPanMode || (tool !== 'select' && tool !== 'move')}
                    onObjectMouseDown={handleObjectMouseDown}
                    onObjectTouchStart={handleObjectTouchStart}
                  />
                );
              })}

              {/* Interactive Mouse & Touch Resize & Polygon Vertex Handles (Storage, Mezzanine & Rooms, Aisles & MHE, Operations & Zones) */}
              {canEdit &&
                tool === 'select' &&
                !isPanMode &&
                selectedIds.length === 1 &&
                selectedObj &&
                !selectedObj.locked &&
                isShapeEditableObject(selectedObj) &&
                (() => {
                  const invScale = 1 / Math.sqrt(zoom);
                  if (selectedObj.geometryType === 'rectangle') {
                    const handles = getRectResizeHandles(selectedObj);
                    const hSize = 0.68 * invScale;
                    const hitSize = 1.4 * invScale;
                    const beginResize = (handleId: ResizeHandleId) => {
                      const active = document.activeElement as HTMLElement | null;
                      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
                        active.blur();
                      }
                      const nextResize: ResizingObjState = {
                        origObj: selectedObj,
                        handle: handleId,
                        previewObj: selectedObj,
                        hasChanged: false,
                      };
                      resizingObjRef.current = nextResize;
                      setResizingObj(nextResize);
                    };
                    return (
                      <g data-testid="rect-resize-handles-group">
                        {handles.map((h) => (
                          <g
                            key={`rh-${h.id}`}
                            data-testid={`resize-handle-${h.id}`}
                            style={{ cursor: h.cursor }}
                            onMouseDown={(e) => {
                              if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) return;
                              e.stopPropagation();
                              e.preventDefault();
                              beginResize(h.id);
                            }}
                            onTouchStart={(e) => {
                              lastTouchTimestampRef.current = Date.now();
                              if (e.touches.length !== 1) return;
                              touchPanRef.current = null;
                              touchPinchRef.current = null;
                              e.stopPropagation();
                              beginResize(h.id);
                            }}
                          >
                            {/* Generous invisible hit pad for phone/tablet finger accuracy */}
                            <rect
                              x={h.x - hitSize / 2}
                              y={h.y - hitSize / 2}
                              width={hitSize}
                              height={hitSize}
                              fill="transparent"
                            />
                            <rect
                              x={h.x - hSize / 2}
                              y={h.y - hSize / 2}
                              width={hSize}
                              height={hSize}
                              rx={hSize * 0.18}
                              fill="#ffffff"
                              stroke="#0f172a"
                              strokeWidth={0.14 * invScale}
                            />
                          </g>
                        ))}
                        {resizingObj && (
                          <g pointerEvents="none" data-testid="resize-live-callout">
                            <rect
                              x={selectedObj.x - 4.4 * invScale}
                              y={selectedObj.y - selectedObj.width / 2 - 2.3 * invScale}
                              width={8.8 * invScale}
                              height={1.65 * invScale}
                              rx={0.35 * invScale}
                              fill="#0f172a"
                              fillOpacity={0.9}
                            />
                            <text
                              x={selectedObj.x}
                              y={selectedObj.y - selectedObj.width / 2 - 1.45 * invScale}
                              fontSize={0.85 * invScale}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ffffff"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="600"
                            >
                              {selectedObj.length.toFixed(1)} × {selectedObj.width.toFixed(1)} m
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  }

                  if (
                    selectedObj.geometryType === 'polygon' &&
                    selectedObj.polygonPoints &&
                    selectedObj.polygonPoints.length >= 3
                  ) {
                    const pts = selectedObj.polygonPoints;
                    const midpoints = getPolygonEdgeMidpoints(pts);
                    const midR = 0.42 * invScale;
                    const vtxR = 0.52 * invScale;
                    const plusHalf = 0.2 * invScale;
                    return (
                      <g data-testid="polygon-handles-group">
                        {/* Clickable/draggable edge midpoint '+' handles to insert a new vertex */}
                        {midpoints.map((m) => {
                          const beginInsertVertex = () => {
                            const nextPts = insertPolygonVertexAtEdge(pts, m.edgeIdx);
                            const nextPreview = applyPolygonPointsToObject(selectedObj, nextPts);
                            const nextDrag: DraggingPolyVertexState = {
                              origObj: selectedObj,
                              vertexIdx: m.edgeIdx + 1,
                              points: nextPts,
                              previewObj: nextPreview,
                              hasChanged: true,
                            };
                            draggingPolyVertexRef.current = nextDrag;
                            setDraggingPolyVertex(nextDrag);
                          };
                          return (
                          <g
                            key={`pm-${m.edgeIdx}`}
                            data-testid={`poly-midpoint-${m.edgeIdx}`}
                            style={{ cursor: 'copy' }}
                            onMouseDown={(e) => {
                              if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) return;
                              e.stopPropagation();
                              e.preventDefault();
                              beginInsertVertex();
                            }}
                            onTouchStart={(e) => {
                              lastTouchTimestampRef.current = Date.now();
                              if (e.touches.length !== 1) return;
                              touchPanRef.current = null;
                              touchPinchRef.current = null;
                              e.stopPropagation();
                              beginInsertVertex();
                            }}
                          >
                            <circle cx={m.x} cy={m.y} r={midR * 1.8} fill="transparent" />
                            <circle
                              cx={m.x}
                              cy={m.y}
                              r={midR}
                              fill="#ecfdf5"
                              stroke="#059669"
                              strokeWidth={0.12 * invScale}
                            />
                            <line
                              x1={m.x - plusHalf}
                              y1={m.y}
                              x2={m.x + plusHalf}
                              y2={m.y}
                              stroke="#047857"
                              strokeWidth={0.11 * invScale}
                              pointerEvents="none"
                            />
                            <line
                              x1={m.x}
                              y1={m.y - plusHalf}
                              x2={m.x}
                              y2={m.y + plusHalf}
                              stroke="#047857"
                              strokeWidth={0.11 * invScale}
                              pointerEvents="none"
                            />
                          </g>
                          );
                        })}

                        {/* Draggable polygon corner vertices (double-click to remove when > 3 vertices) */}
                        {pts.map(([vx, vy], vIdx) => {
                          const beginPolyVertexDrag = () => {
                            const active = document.activeElement as HTMLElement | null;
                            if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
                              active.blur();
                            }
                            const nextDrag: DraggingPolyVertexState = {
                              origObj: selectedObj,
                              vertexIdx: vIdx,
                              points: pts,
                              previewObj: selectedObj,
                              hasChanged: false,
                            };
                            draggingPolyVertexRef.current = nextDrag;
                            setDraggingPolyVertex(nextDrag);
                          };
                          return (
                          <g
                            key={`pv-${vIdx}`}
                            data-testid={`poly-vertex-${vIdx}`}
                            style={{ cursor: 'grab' }}
                            onMouseDown={(e) => {
                              if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) return;
                              e.stopPropagation();
                              e.preventDefault();
                              beginPolyVertexDrag();
                            }}
                            onTouchStart={(e) => {
                              lastTouchTimestampRef.current = Date.now();
                              if (e.touches.length !== 1) return;
                              touchPanRef.current = null;
                              touchPinchRef.current = null;
                              e.stopPropagation();
                              beginPolyVertexDrag();
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              if (pts.length <= 3) {
                                setStatusMessage('Polygon requires at least 3 vertices.');
                                return;
                              }
                              const nextPts = removePolygonVertex(pts, vIdx);
                              const updated = applyPolygonPointsToObject(selectedObj, nextPts);
                              safeUpsert(updated, true);
                              setStatusMessage(`Removed vertex V${vIdx + 1} (${nextPts.length} vertices left).`);
                            }}
                          >
                            <circle cx={vx} cy={vy} r={vtxR * 1.9} fill="transparent" />
                            <circle
                              cx={vx}
                              cy={vy}
                              r={vtxR}
                              fill="#ffffff"
                              stroke="#059669"
                              strokeWidth={0.18 * invScale}
                            />
                          </g>
                          );
                        })}
                      </g>
                    );
                  }
                  return null;
                })()}

              {/* Editable Building Boundary Vertex Handles (hidden when boundary is locked) */}
              {canEdit &&
                !isBoundaryLocked &&
                activeBoundary.map(([vx, vy], idx) => {
                  const beginBoundaryDrag = () => {
                    draggingBoundaryPtsRef.current = activeBoundary;
                    draggingBoundaryVertexRef.current = idx;
                    setDraggingBoundaryPts(activeBoundary);
                    setDraggingBoundaryVertex(idx);
                  };
                  const bR = 0.55 / Math.sqrt(zoom);
                  return (
                  <g
                    key={`bv-${idx}`}
                    data-testid={`boundary-vertex-${idx}`}
                    style={{ cursor: 'grab' }}
                    onMouseDown={(e) => {
                      if (shouldIgnoreSyntheticMouseAfterTouch(Date.now(), lastTouchTimestampRef.current)) return;
                      e.stopPropagation();
                      beginBoundaryDrag();
                    }}
                    onTouchStart={(e) => {
                      lastTouchTimestampRef.current = Date.now();
                      if (tool === 'pan' || e.touches.length !== 1) return;
                      touchPanRef.current = null;
                      touchPinchRef.current = null;
                      e.stopPropagation();
                      beginBoundaryDrag();
                    }}
                  >
                    <circle cx={vx} cy={vy} r={bR * 2.0} fill="transparent" />
                    <circle
                      cx={vx}
                      cy={vy}
                      r={bR}
                      fill="#0f172a"
                      stroke="#ffffff"
                      strokeWidth={0.12}
                    />
                  </g>
                  );
                })}

              {/* Active Marquee Drag-Box Selection Preview */}
              {marquee && (() => {
                const r = normalizeMarqueeRect(marquee.start, marquee.current);
                if (r.width < 0.05 && r.height < 0.05) return null;
                return (
                  <rect
                    data-testid="marquee-selection-rect"
                    x={r.minX}
                    y={r.minY}
                    width={r.width}
                    height={r.height}
                    fill="rgba(37, 99, 235, 0.12)"
                    stroke="#2563eb"
                    strokeWidth={0.18 / zoom}
                    strokeDasharray={`${0.4 / zoom} ${0.25 / zoom}`}
                    pointerEvents="none"
                  />
                );
              })()}

              {/* Active Rectangle Draw Preview */}
              {rectStart && rectCurrent && (
                <rect
                  x={Math.min(rectStart[0], rectCurrent[0])}
                  y={Math.min(rectStart[1], rectCurrent[1])}
                  width={Math.abs(rectCurrent[0] - rectStart[0])}
                  height={Math.abs(rectCurrent[1] - rectStart[1])}
                  fill="rgba(16, 185, 129, 0.2)"
                  stroke="#059669"
                  strokeWidth={0.18}
                  strokeDasharray="0.4 0.3"
                />
              )}

              {/* Active Polygon Draft Preview */}
              {draftPoints.length > 0 && (
                <g>
                  <polyline
                    points={draftPoints.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="rgba(16, 185, 129, 0.15)"
                    stroke="#059669"
                    strokeWidth={0.2}
                  />
                  {draftPoints.map(([px, py], i) => (
                    <circle key={`dp-${i}`} cx={px} cy={py} r={0.35} fill="#059669" />
                  ))}
                </g>
              )}

              {/* Measure Tool Line */}
              {measurePts.length > 0 && (
                <g>
                  {measurePts.map(([mx, my], i) => (
                    <circle key={`mp-${i}`} cx={mx} cy={my} r={0.35} fill="#dc2626" />
                  ))}
                  {measurePts.length === 2 && (
                    <>
                      <line
                        x1={measurePts[0][0]}
                        y1={measurePts[0][1]}
                        x2={measurePts[1][0]}
                        y2={measurePts[1][1]}
                        stroke="#dc2626"
                        strokeWidth={0.2}
                        strokeDasharray="0.4 0.3"
                      />
                      <text
                        x={(measurePts[0][0] + measurePts[1][0]) / 2}
                        y={(measurePts[0][1] + measurePts[1][1]) / 2 - 0.6}
                        fontSize={1.1}
                        fill="#dc2626"
                        fontWeight="bold"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {measureDistance.toFixed(2)} m
                      </text>
                    </>
                  )}
                </g>
              )}
            </g>
          </svg>
        </div>

        {/* RIGHT PANEL: Properties, Area Breakdown & Warnings (Collapsible to right) */}
        {sidePanels.rightOpen && (
        <aside
          data-testid="editor-right-panel"
          className="absolute inset-y-0 right-0 z-30 lg:static lg:z-auto w-[min(20.5rem,88vw)] lg:w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 shadow-2xl lg:shadow-none"
        >
          <div className="flex items-stretch border-b border-slate-200 text-xs font-medium">
            <div className="flex-1 grid grid-cols-3">
              <button
                type="button"
                data-testid="tab-btn-props"
                onClick={() => setRightTab('props')}
                className={`py-2.5 text-center border-b-2 ${
                  rightTab === 'props' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
                }`}
              >
                {t(language, 'tabProperties')}
              </button>
              <button
                type="button"
                data-testid="tab-btn-area"
                onClick={() => setRightTab('area')}
                className={`py-2.5 text-center border-b-2 ${
                  rightTab === 'area' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
                }`}
              >
                {t(language, 'tabAreaEngine')}
              </button>
              <button
                type="button"
                data-testid="tab-btn-warnings"
                onClick={() => setRightTab('warnings')}
                className={`py-2.5 text-center border-b-2 ${
                  rightTab === 'warnings' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500'
                }`}
              >
                {t(language, 'tabWarnings')} ({breakdown?.warnings.length || 0})
              </button>
            </div>
            <button
              type="button"
              data-testid="hide-right-panel-btn"
              onClick={closeRightPanel}
              title={language === 'id' ? 'Sembunyikan ke kanan' : 'Hide panel to right'}
              aria-label={
                language === 'id'
                  ? 'Sembunyikan panel Properti, Area Engine & Peringatan ke kanan'
                  : 'Hide Properties, Area Engine & Warnings panel to right'
              }
              className="px-2 border-l border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 flex items-center justify-center shrink-0"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 text-xs space-y-4">
            {rightTab === 'props' && (
              <>
                {selectedIds.length > 1 ? (
                  <div data-testid="multi-select-panel" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {selectedIds.length} {t(language, 'objectsSelected')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds([]);
                          setNameDraft(null);
                        }}
                        className="px-2 py-0.5 text-[11px] border border-slate-200 rounded hover:bg-slate-50 text-slate-600"
                      >
                        {t(language, 'btnClear')}
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      {t(language, 'multiSelectHint')}
                    </p>

                    {selectedHasLocked && (
                      <div className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{t(language, 'multiSelectLockedNotice')}</span>
                      </div>
                    )}

                    {canEdit && (
                      <div className="space-y-2">
                        <div className="p-2 rounded bg-slate-50 border border-slate-200 space-y-1.5">
                          <div className="text-[10px] font-semibold text-slate-600">
                            {t(language, 'alignEdgesTitle')}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              data-testid="btn-align-top"
                              disabled={allSelectedLocked}
                              onClick={() => handleAlignSelected('top')}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 disabled:opacity-40"
                            >
                              {t(language, 'alignTop')}
                            </button>
                            <button
                              type="button"
                              data-testid="btn-align-bottom"
                              disabled={allSelectedLocked}
                              onClick={() => handleAlignSelected('bottom')}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 disabled:opacity-40"
                            >
                              {t(language, 'alignBottom')}
                            </button>
                            <button
                              type="button"
                              data-testid="btn-align-left"
                              disabled={allSelectedLocked}
                              onClick={() => handleAlignSelected('left')}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 disabled:opacity-40"
                            >
                              {t(language, 'alignLeft')}
                            </button>
                            <button
                              type="button"
                              data-testid="btn-align-right"
                              disabled={allSelectedLocked}
                              onClick={() => handleAlignSelected('right')}
                              className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 disabled:opacity-40"
                            >
                              {t(language, 'alignRight')}
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={handleToggleSelectedLock}
                            className="px-2 py-1.5 rounded border border-slate-200 hover:bg-slate-50 font-medium flex items-center justify-center gap-1"
                          >
                            {allSelectedLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                            <span>{allSelectedLocked ? t(language, 'btnUnlockAll') : t(language, 'btnLockAll')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={selectedHasLocked}
                            onClick={handleMergeSelected}
                            className="px-2 py-1.5 rounded border border-slate-200 hover:bg-slate-50 font-medium disabled:opacity-40"
                          >
                            {t(language, 'btnMerge')} ({selectedIds.length})
                          </button>
                          <button
                            type="button"
                            disabled={selectedHasLocked}
                            onClick={handleDeleteSelected}
                            className="col-span-2 px-2 py-1.5 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 font-medium disabled:opacity-40 flex items-center justify-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t(language, 'deleteSelected')} ({selectedIds.length})</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1 max-h-72 overflow-y-auto pt-2 border-t border-slate-200">
                      {selectedObjects.map((obj) => (
                        <div
                          key={obj.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-slate-100 bg-slate-50/70"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedIds([obj.id])}
                            className="truncate text-left text-slate-800 font-medium hover:underline flex items-center gap-1.5 min-w-0"
                            title={t(language, 'focusObjectTitle')}
                          >
                            {obj.locked && <Lock className="w-3 h-3 text-amber-600 shrink-0" />}
                            <span className="truncate">{obj.name}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${obj.name} from selection`}
                            onClick={() => setSelectedIds((prev) => prev.filter((id) => id !== obj.id))}
                            className="text-slate-400 hover:text-slate-700 px-1 shrink-0"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : selectedObj ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 truncate">{selectedObj.name}</span>
                      {canEdit && (
                        <button
                          type="button"
                          data-testid="props-toggle-lock"
                          onClick={() => {
                            const nextLocked = !selectedObj.locked;
                            void upsertLayoutObject({ ...selectedObj, locked: nextLocked }, true)
                              .then(() => {
                                setStatusMessage(
                                  nextLocked ? 'Locked 1 selected object.' : 'Unlocked 1 selected object.'
                                );
                              })
                              .catch((err) => {
                                const msg = err instanceof Error ? err.message : String(err);
                                setStatusMessage(`Lock failed: ${msg}`);
                              });
                          }}
                          className={`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 shrink-0 ${
                            selectedObjLocked
                              ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                          title={selectedObjLocked ? t(language, 'btnUnlock') : t(language, 'btnLock')}
                        >
                          {selectedObjLocked ? (
                            <>
                              <Lock className="w-3 h-3 text-amber-600" />
                              <span>{t(language, 'btnLocked')}</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3 h-3 text-slate-500" />
                              <span>{t(language, 'btnLock')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {selectedObjLocked && (
                      <div
                        data-testid="object-locked-banner"
                        className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>{t(language, 'lockedBannerText')}</span>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              void upsertLayoutObject({ ...selectedObj, locked: false }, true)
                                .then(() => setStatusMessage('Unlocked 1 selected object.'))
                                .catch((err) => {
                                  const msg = err instanceof Error ? err.message : String(err);
                                  setStatusMessage(`Lock failed: ${msg}`);
                                });
                            }}
                            className="px-2 py-0.5 text-[11px] font-medium bg-white border border-amber-300 rounded text-amber-800 hover:bg-amber-100 shrink-0"
                          >
                            {t(language, 'btnUnlock')}
                          </button>
                        )}
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'objectName')}</label>
                      <input
                        type="text"
                        data-testid="prop-input-name"
                        disabled={!canEditSelected}
                        value={nameDraft !== null ? nameDraft : selectedObj.name}
                        onFocus={() => setNameDraft(selectedObj.name)}
                        onChange={(e) => {
                          const v = e.target.value;
                          setNameDraft(v);
                          if (v.trim().length > 0) {
                            safeUpsert({ ...selectedObj, name: v }, false);
                          }
                        }}
                        onBlur={() => {
                          if (nameDraft !== null) {
                            const finalName = nameDraft.trim() || 'Unnamed Object';
                            if (finalName !== selectedObj.name) {
                              safeUpsert({ ...selectedObj, name: finalName }, false);
                            }
                            setNameDraft(null);
                          }
                        }}
                        className="w-full border border-slate-200 rounded px-2 py-1.5 disabled:bg-slate-50 disabled:text-slate-500"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'posX')}</label>
                        <NumericInput
                          step={0.5}
                          decimals={2}
                          data-testid="prop-input-x"
                          aria-label={t(language, 'posX')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.x}
                          onChange={(val) => patchSelectedPosition('x', val)}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'posY')}</label>
                        <NumericInput
                          step={0.5}
                          decimals={2}
                          data-testid="prop-input-y"
                          aria-label={t(language, 'posY')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.y}
                          onChange={(val) => patchSelectedPosition('y', val)}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'posZ')}</label>
                        <NumericInput
                          step={0.2}
                          decimals={2}
                          data-testid="prop-input-z"
                          aria-label={t(language, 'posZ')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.z}
                          onChange={(val) => patchSelectedObj((latest) => ({ ...latest, z: val }), false)}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'lengthM')}</label>
                        <NumericInput
                          step={0.1}
                          min={0.1}
                          max={2000}
                          decimals={2}
                          data-testid="prop-input-length"
                          aria-label={t(language, 'lengthM')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.length}
                          onChange={(val) =>
                            patchSelectedObj((latest) => {
                              if (
                                latest.geometryType === 'polygon' &&
                                latest.polygonPoints &&
                                latest.polygonPoints.length >= 3 &&
                                latest.length > 0.05
                              ) {
                                const scaleX = val / latest.length;
                                const scaled = latest.polygonPoints.map(
                                  ([px, py]) =>
                                    [Number((latest.x + (px - latest.x) * scaleX).toFixed(2)), py] as Point2D
                                );
                                return applyPolygonPointsToObject(latest, scaled);
                              }
                              if (latest.properties.spr) {
                                const safeBays = Math.max(1, Math.round(latest.properties.spr.bays || 1));
                                return {
                                  ...latest,
                                  length: val,
                                  properties: {
                                    ...latest.properties,
                                    spr: {
                                      ...latest.properties.spr,
                                      bayWidth: Number((val / safeBays).toFixed(4)),
                                    },
                                  },
                                };
                              }
                              return { ...latest, length: val };
                            }, false)
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'widthM')}</label>
                        <NumericInput
                          step={0.1}
                          min={0.1}
                          max={2000}
                          decimals={2}
                          data-testid="prop-input-width"
                          aria-label={t(language, 'widthM')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.width}
                          onChange={(val) =>
                            patchSelectedObj((latest) => {
                              if (
                                latest.geometryType === 'polygon' &&
                                latest.polygonPoints &&
                                latest.polygonPoints.length >= 3 &&
                                latest.width > 0.05
                              ) {
                                const scaleY = val / latest.width;
                                const scaled = latest.polygonPoints.map(
                                  ([px, py]) =>
                                    [px, Number((latest.y + (py - latest.y) * scaleY).toFixed(2))] as Point2D
                                );
                                return applyPolygonPointsToObject(latest, scaled);
                              }
                              return { ...latest, width: val };
                            }, false)
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'heightM')}</label>
                        <NumericInput
                          step={0.2}
                          min={0.02}
                          max={100}
                          decimals={2}
                          data-testid="prop-input-height"
                          aria-label={t(language, 'heightM')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.properties.mezzanine?.frameHeight ?? selectedObj.height}
                          onChange={(val) =>
                            patchSelectedObj(
                              (latest) =>
                                latest.properties.mezzanine
                                  ? updateMezzanineFrameHeight(latest, val)
                                  : { ...latest, height: val },
                              false
                            )
                          }
                        />
                      </div>
                    </div>

                    {/* Shape Mode & Polygon Editor (Storage, Mezzanine & Rooms, Aisles & MHE, Operations & Zones) */}
                    {isShapeEditableObject(selectedObj) && (
                      <div
                        data-testid="shape-mode-controls"
                        className="pt-2.5 border-t border-slate-200 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-800">{t(language, 'shapeAndResize')}</span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {selectedObj.geometryType === 'polygon'
                              ? `${t(language, 'shapePolygon')} (${selectedObj.polygonPoints?.length || 0} ${t(language, 'ptsUnit')})`
                              : t(language, 'shapeRectangle')}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            data-testid="shape-mode-rect"
                            disabled={!canEditSelected}
                            onClick={() =>
                              patchSelectedObj((latest) => convertObjectToRectangle(latest), true)
                            }
                            className={`px-2 py-1 rounded border text-[11px] font-medium disabled:opacity-40 ${
                              selectedObj.geometryType === 'rectangle'
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {t(language, 'shapeRectangle')}
                          </button>
                          <button
                            type="button"
                            data-testid="shape-mode-polygon"
                            disabled={!canEditSelected}
                            onClick={() =>
                              patchSelectedObj((latest) => convertObjectToPolygon(latest), true)
                            }
                            className={`px-2 py-1 rounded border text-[11px] font-medium disabled:opacity-40 ${
                              selectedObj.geometryType === 'polygon'
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {t(language, 'shapePolygon')}
                          </button>
                          <button
                            type="button"
                            data-testid="shape-preset-l"
                            disabled={!canEditSelected}
                            onClick={() =>
                              patchSelectedObj((latest) => convertObjectToLShapePolygon(latest), true)
                            }
                            className="px-2 py-1 rounded border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            title={t(language, 'shapeLShape')}
                          >
                            {t(language, 'shapeLShape')}
                          </button>
                        </div>

                        <p className="text-[10px] text-slate-500 leading-snug">
                          {selectedObj.geometryType === 'polygon'
                            ? t(language, 'shapeHintPoly')
                            : t(language, 'shapeHintRect')}
                        </p>

                        {selectedObj.geometryType === 'polygon' &&
                          selectedObj.polygonPoints &&
                          selectedObj.polygonPoints.length >= 3 && (
                            <div
                              data-testid="polygon-vertices-panel"
                              className="p-2 rounded bg-slate-50 border border-slate-200 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono text-slate-600">
                                  {t(language, 'areaLabel')}: {polygonArea(selectedObj.polygonPoints).toFixed(1)} m²
                                </span>
                                <button
                                  type="button"
                                  data-testid="btn-add-poly-vertex"
                                  disabled={!canEditSelected || selectedObj.polygonPoints.length >= 100}
                                  onClick={() =>
                                    patchSelectedObj((latest) => {
                                      const pts = latest.polygonPoints || [];
                                      if (pts.length < 3) return latest;
                                      let longestEdge = 0;
                                      let maxLen = -1;
                                      for (let i = 0; i < pts.length; i++) {
                                        const a = pts[i];
                                        const b = pts[(i + 1) % pts.length];
                                        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
                                        if (d > maxLen) {
                                          maxLen = d;
                                          longestEdge = i;
                                        }
                                      }
                                      const nextPts = insertPolygonVertexAtEdge(pts, longestEdge);
                                      return applyPolygonPointsToObject(latest, nextPts);
                                    }, true)
                                  }
                                  className="px-1.5 py-0.5 rounded border border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50 text-[10px] font-medium flex items-center gap-0.5 disabled:opacity-40"
                                >
                                  <Plus className="w-3 h-3" /> {t(language, 'addVertex')}
                                </button>
                              </div>
                              <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                                {selectedObj.polygonPoints.map(([vx, vy], vIdx) => (
                                  <div
                                    key={`vp-${vIdx}`}
                                    className="grid grid-cols-[26px_1fr_1fr_20px] items-center gap-1"
                                  >
                                    <span className="text-[10px] font-mono text-slate-500">V{vIdx + 1}</span>
                                    <NumericInput
                                      step={0.5}
                                      decimals={2}
                                      aria-label={`Vertex ${vIdx + 1} X`}
                                      resetKey={`${selectedObj.id}-v${vIdx}-x`}
                                      disabled={!canEditSelected}
                                      value={vx}
                                      onChange={(val) =>
                                        patchSelectedObj((latest) => {
                                          const pts = latest.polygonPoints;
                                          if (!pts || vIdx >= pts.length) return latest;
                                          const nextPts = pts.map(
                                            (p, i) => (i === vIdx ? [val, p[1]] : p) as Point2D
                                          );
                                          return applyPolygonPointsToObject(latest, nextPts);
                                        }, false)
                                      }
                                    />
                                    <NumericInput
                                      step={0.5}
                                      decimals={2}
                                      aria-label={`Vertex ${vIdx + 1} Y`}
                                      resetKey={`${selectedObj.id}-v${vIdx}-y`}
                                      disabled={!canEditSelected}
                                      value={vy}
                                      onChange={(val) =>
                                        patchSelectedObj((latest) => {
                                          const pts = latest.polygonPoints;
                                          if (!pts || vIdx >= pts.length) return latest;
                                          const nextPts = pts.map(
                                            (p, i) => (i === vIdx ? [p[0], val] : p) as Point2D
                                          );
                                          return applyPolygonPointsToObject(latest, nextPts);
                                        }, false)
                                      }
                                    />
                                    <button
                                      type="button"
                                      aria-label={`Remove vertex ${vIdx + 1}`}
                                      disabled={!canEditSelected || selectedObj.polygonPoints!.length <= 3}
                                      onClick={() =>
                                        patchSelectedObj((latest) => {
                                          const pts = latest.polygonPoints;
                                          if (!pts || pts.length <= 3) return latest;
                                          return applyPolygonPointsToObject(
                                            latest,
                                            removePolygonVertex(pts, vIdx)
                                          );
                                        }, true)
                                      }
                                      className="text-slate-400 hover:text-red-600 text-xs font-bold disabled:opacity-25"
                                      title={t(language, 'removeVertexTitle')}
                                    >
                                      ×
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1 flex items-center gap-1">
                          <RotateCw className="w-3 h-3" /> {t(language, 'rotationDeg')}
                        </label>
                        <NumericInput
                          step={15}
                          min={-360}
                          max={360}
                          decimals={1}
                          data-testid="prop-input-rotation"
                          aria-label={t(language, 'rotationDeg')}
                          resetKey={selectedObj.id}
                          disabled={!canEditSelected}
                          value={selectedObj.rotation}
                          onChange={(val) => patchSelectedObj((latest) => ({ ...latest, rotation: val }), false)}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">{t(language, 'statusLabel')}</label>
                        <select
                          disabled={!canEditSelected}
                          value={selectedObj.status}
                          onChange={(e) => safeUpsert({ ...selectedObj, status: e.target.value as ObjectStatus }, false)}
                          className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          {(['available', 'occupied', 'reserved', 'operational', 'blocked', 'restricted'] as ObjectStatus[]).map(
                            (st) => (
                              <option key={st} value={st}>
                                {getStatusLabel(language, st)}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] text-slate-500">{t(language, 'assignedCustomer')}</label>
                        {canEditSelected && permissions.canManageCustomersAndAllocations && (
                          <button
                            type="button"
                            data-testid="btn-quick-add-customer"
                            onClick={() => {
                              setQcError(null);
                              const cleanName = selectedObj.name.replace(/\s+\d+$/, '').trim();
                              const suggestedCode = cleanName
                                .replace(/[^A-Za-z0-9]/g, '')
                                .slice(0, 6)
                                .toUpperCase();
                              setQcCode(suggestedCode || 'CUST');
                              setQcName(cleanName || '');
                              setQcBiz('Logistics / Distribution');
                              setQuickCustomerOpen(true);
                            }}
                            className="text-[10px] font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>{t(language, 'quickAddCustomerBtn')}</span>
                          </button>
                        )}
                      </div>
                      <select
                        data-testid="prop-select-customer"
                        disabled={!canEditSelected}
                        value={selectedObj.customerId || ''}
                        onChange={(e) => {
                          const nextCustId = e.target.value || undefined;
                          const shouldAutoOccupy =
                            Boolean(nextCustId) &&
                            selectedObj.status === 'available' &&
                            (selectedObj.objectType === 'customer_area' ||
                              selectedObj.objectType === 'mezzanine_type1' ||
                              selectedObj.objectType === 'mezzanine_type2' ||
                              selectedObj.objectType === 'ac_room' ||
                              selectedObj.objectType === 'floor_stacking');
                          const updatedObj: LayoutObject = {
                            ...selectedObj,
                            customerId: nextCustId,
                            ...(shouldAutoOccupy ? { status: 'occupied' as ObjectStatus } : {}),
                          };
                          safeUpsert(updatedObj, false);

                          if (!isSimulationMode && floor && permissions.canManageCustomersAndAllocations) {
                            const nextFloorObjs = floorObjects.map((o) =>
                              o.id === updatedObj.id ? updatedObj : o
                            );
                            if (!nextCustId) {
                              if (
                                selectedLinkedAllocation &&
                                selectedLinkedAllocation.sourceObjectId === selectedObj.id
                              ) {
                                void deleteAllocation(selectedLinkedAllocation.id);
                              }
                            } else if (isSyncableLayoutZone(updatedObj, nextFloorObjs)) {
                              void (async () => {
                                try {
                                  if (
                                    selectedLinkedAllocation &&
                                    selectedLinkedAllocation.customerId !== nextCustId
                                  ) {
                                    await deleteAllocation(selectedLinkedAllocation.id);
                                  }
                                  const nextAlloc = buildAllocationFromLayoutObject({
                                    obj: updatedObj,
                                    floor,
                                    customerId: nextCustId,
                                    existingAllocation:
                                      selectedLinkedAllocation?.customerId === nextCustId
                                        ? selectedLinkedAllocation
                                        : undefined,
                                    floorObjects: nextFloorObjs,
                                  });
                                  await upsertAllocation(nextAlloc);
                                  setStatusMessage(
                                    language === 'id'
                                      ? `Zona "${updatedObj.name}" otomatis tercatat di Pelanggan & Alokasi (${nextAlloc.contractedCapacity} ${nextAlloc.billingMethod}).`
                                      : `Zone "${updatedObj.name}" auto-synced to Customer Allocations (${nextAlloc.contractedCapacity} ${nextAlloc.billingMethod}).`
                                  );
                                } catch (err) {
                                  const msg = err instanceof Error ? err.message : 'Auto-sync failed.';
                                  setStatusMessage(`Sync failed: ${msg}`);
                                }
                              })();
                            }
                          }
                        }}
                        className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                      >
                        <option value="">{t(language, 'unassignedShared')}</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Commercial Lease & Fixed Billing Sync (disabled in simulation mode) */}
                    {!isSimulationMode && isSyncableLayoutZone(selectedObj, floorObjects) && (
                      <div
                        data-testid="commercial-lease-sync-card"
                        className="pt-3 border-t border-slate-200 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900 flex items-center gap-1">
                            <Receipt className="w-3.5 h-3.5 text-emerald-700" />
                            {t(language, 'commercialLeaseTitle')}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                              selectedLinkedAllocation
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {selectedLinkedAllocation
                              ? t(language, 'commercialLeaseSynced')
                              : t(language, 'commercialLeaseNotSynced')}
                          </span>
                        </div>

                        {!selectedObj.customerId ? (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 leading-snug">
                            {t(language, 'assignCustomerFirstHint')}
                          </p>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">Method</label>
                                <select
                                  data-testid="editor-lease-billing-method"
                                  value={leaseBillingMethod}
                                  onChange={(e) => {
                                    const nextM = e.target.value as BillingMethod;
                                    setLeaseBillingMethod(nextM);
                                    if (nextM === 'm2') {
                                      setLeaseContractedQty(Math.max(1, Math.round(selectedObjAreaSqm)));
                                      setLeaseFixedBilling(true);
                                    } else if (nextM === 'fixed') {
                                      setLeaseContractedQty(1);
                                      setLeaseFixedBilling(true);
                                    }
                                  }}
                                  className="w-full border border-slate-200 rounded px-2 py-1 bg-white"
                                >
                                  <option value="m2">m² (Area)</option>
                                  <option value="PP">PP (Pallet)</option>
                                  <option value="m3">m³ (Volume)</option>
                                  <option value="fixed">Fixed Monthly</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  {t(language, 'contractedQtyLabel')}
                                </label>
                                <NumericInput
                                  step={1}
                                  min={1}
                                  max={1000000}
                                  decimals={2}
                                  data-testid="editor-lease-contracted-qty"
                                  aria-label={t(language, 'contractedQtyLabel')}
                                  resetKey={`${selectedObj.id}-${selectedLinkedAllocation?.id || 'new'}`}
                                  value={leaseContractedQty}
                                  onChange={(val) => setLeaseContractedQty(Math.max(1, val))}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  {t(language, 'billingPeriodLabel')}
                                </label>
                                <select
                                  data-testid="editor-lease-billing-period"
                                  aria-label={t(language, 'billingPeriodLabel')}
                                  value={leaseBillingPeriod}
                                  onChange={(e) => setLeaseBillingPeriod(e.target.value as BillingPeriod)}
                                  className="w-full border border-slate-200 rounded px-2 py-1 bg-white"
                                >
                                  <option value="monthly">{t(language, 'periodMonthly')}</option>
                                  <option value="daily">{t(language, 'periodDaily')}</option>
                                  <option value="weekly">{t(language, 'periodWeekly')}</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500 mb-0.5">
                                  {t(language, 'rateIdrLabel')}{' '}
                                  {leaseBillingPeriod === 'daily'
                                    ? t(language, 'perDayShort')
                                    : leaseBillingPeriod === 'weekly'
                                      ? t(language, 'perWeekShort')
                                      : t(language, 'perMonthShort')}
                                </label>
                                <NumericInput
                                  step={leaseBillingPeriod === 'daily' ? 1000 : 5000}
                                  min={0}
                                  max={1000000000}
                                  decimals={0}
                                  data-testid="editor-lease-rate"
                                  aria-label={t(language, 'rateIdrLabel')}
                                  resetKey={`${selectedObj.id}-rate-${selectedLinkedAllocation?.id || 'new'}`}
                                  value={leaseRate}
                                  onChange={(val) => setLeaseRate(Math.max(0, Math.round(val)))}
                                />
                              </div>
                            </div>

                            <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                data-testid="editor-fixed-billing-checkbox"
                                checked={leaseFixedBilling}
                                onChange={(e) => setLeaseFixedBilling(e.target.checked)}
                                className="mt-0.5"
                              />
                              <span className="leading-snug">{t(language, 'fixedContractBillingLabel')}</span>
                            </label>

                            {(() => {
                              const previewAlloc = buildAllocationFromLayoutObject({
                                obj: selectedObj,
                                floor,
                                customerId: selectedObj.customerId!,
                                existingAllocation: selectedLinkedAllocation,
                                billingMethod: leaseBillingMethod,
                                billingPeriod: leaseBillingPeriod,
                                contractRate: leaseRate,
                                contractedCapacity: leaseContractedQty,
                                fixedBilling: leaseFixedBilling,
                                floorObjects,
                              });
                              const previewBill = calculateAllocationBilling(previewAlloc);
                              const periodUnit =
                                leaseBillingPeriod === 'daily'
                                  ? t(language, 'perDayShort')
                                  : leaseBillingPeriod === 'weekly'
                                    ? t(language, 'perWeekShort')
                                    : t(language, 'perMonthShort');
                              return (
                                <div
                                  data-testid="editor-lease-billing-preview"
                                  className="bg-slate-50 border border-slate-200 rounded p-2 font-mono text-[11px] space-y-1"
                                >
                                  {leaseBillingPeriod !== 'monthly' && (
                                    <div className="flex items-center justify-between text-emerald-700 font-semibold">
                                      <span>
                                        {leaseBillingPeriod === 'daily'
                                          ? language === 'id'
                                            ? 'Tagihan Harian'
                                            : 'Daily Charge'
                                          : language === 'id'
                                            ? 'Tagihan Mingguan'
                                            : 'Weekly Charge'}
                                      </span>
                                      <span>
                                        IDR {previewBill.periodAmount.toLocaleString()}
                                        {periodUnit}
                                      </span>
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500">
                                      {selectedObjAreaSqm.toFixed(1)} m²
                                    </span>
                                    <span className="font-semibold text-slate-900">
                                      {leaseBillingPeriod === 'daily'
                                        ? `Est. IDR ${previewBill.monthlyEquivalent.toLocaleString()}${t(language, 'perMonthShort')} (×30)`
                                        : leaseBillingPeriod === 'weekly'
                                          ? `Est. IDR ${previewBill.monthlyEquivalent.toLocaleString()}${t(language, 'perMonthShort')}`
                                          : `IDR ${previewBill.monthlyEquivalent.toLocaleString()}${t(language, 'perMonthShort')}`}
                                    </span>
                                  </div>
                                </div>
                              );
                            })()}

                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                data-testid="btn-sync-zone-allocation"
                                disabled={leaseSyncing || !permissions.canManageCustomersAndAllocations}
                                onClick={async () => {
                                  if (!selectedObj.customerId) return;
                                  setLeaseSyncing(true);
                                  try {
                                    if (
                                      selectedLinkedAllocation &&
                                      selectedLinkedAllocation.customerId !== selectedObj.customerId
                                    ) {
                                      await deleteAllocation(selectedLinkedAllocation.id);
                                    }
                                    const nextAlloc = buildAllocationFromLayoutObject({
                                      obj: selectedObj,
                                      floor,
                                      customerId: selectedObj.customerId,
                                      existingAllocation:
                                        selectedLinkedAllocation?.customerId === selectedObj.customerId
                                          ? selectedLinkedAllocation
                                          : undefined,
                                      billingMethod: leaseBillingMethod,
                                      billingPeriod: leaseBillingPeriod,
                                      contractRate: leaseRate,
                                      contractedCapacity: leaseContractedQty,
                                      fixedBilling: leaseFixedBilling,
                                      floorObjects,
                                    });
                                    await upsertAllocation(nextAlloc);
                                    const pUnit =
                                      nextAlloc.billingPeriod === 'daily'
                                        ? t(language, 'perDayShort')
                                        : nextAlloc.billingPeriod === 'weekly'
                                          ? t(language, 'perWeekShort')
                                          : t(language, 'perMonthShort');
                                    setStatusMessage(
                                      language === 'id'
                                        ? `Zona "${selectedObj.name}" tersinkron ke Alokasi (${nextAlloc.contractedCapacity} ${nextAlloc.billingMethod} · IDR ${nextAlloc.contractRate.toLocaleString()}${pUnit}).`
                                        : `Synced "${selectedObj.name}" to Customer Allocations (${nextAlloc.contractedCapacity} ${nextAlloc.billingMethod} · IDR ${nextAlloc.contractRate.toLocaleString()}${pUnit}).`
                                    );
                                  } catch (err) {
                                    const msg = err instanceof Error ? err.message : 'Sync failed.';
                                    setStatusMessage(`Sync failed: ${msg}`);
                                  } finally {
                                    setLeaseSyncing(false);
                                  }
                                }}
                                className="flex-1 py-1.5 px-2 bg-emerald-600 text-white rounded hover:bg-emerald-700 font-medium disabled:opacity-40"
                              >
                                {selectedLinkedAllocation
                                  ? t(language, 'updateAllocationBtn')
                                  : t(language, 'syncToAllocationBtn')}
                              </button>
                              <button
                                type="button"
                                data-testid="btn-open-allocations-from-editor"
                                onClick={() => {
                                  const targetSite = floor?.siteId || selectedSiteId;
                                  if (targetSite) setPortfolioSiteFilter(targetSite);
                                  setActiveModule('customers');
                                }}
                                title={t(language, 'openAllocationsBtn')}
                                className="px-2 py-1.5 border border-slate-300 text-slate-700 rounded hover:bg-slate-50 flex items-center gap-0.5"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Internal Sub-Layout Builder for Customer Leased Zones (e.g. Fixed 500 m² with 2-stack pallets + aisle + staging) */}
                    {selectedObj.objectType === 'customer_area' && (
                      <div
                        data-testid="internal-zone-layout-builder"
                        className="pt-3 border-t border-slate-200 space-y-2"
                      >
                        <div className="font-semibold text-slate-900 flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-blue-700" />
                          {t(language, 'internalLayoutTitle')}
                        </div>
                        <p className="text-[10px] text-slate-500 leading-snug">
                          {t(language, 'internalLayoutHint')}
                        </p>

                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'fsStackLayers')}
                            </label>
                            <NumericInput
                              step={1}
                              min={1}
                              max={8}
                              decimals={0}
                              data-testid="internal-input-stack-layers"
                              aria-label={t(language, 'fsStackLayers')}
                              value={subStackLayers}
                              onChange={(v) => setSubStackLayers(Math.max(1, Math.min(8, Math.round(v))))}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'internalAisleWidth')}
                            </label>
                            <NumericInput
                              step={0.1}
                              min={0}
                              max={10}
                              decimals={1}
                              data-testid="internal-input-aisle-width"
                              aria-label={t(language, 'internalAisleWidth')}
                              value={subAisleWidth}
                              onChange={(v) => setSubAisleWidth(Math.max(0, v))}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'internalStagingDepth')}
                            </label>
                            <NumericInput
                              step={0.5}
                              min={0}
                              max={20}
                              decimals={1}
                              data-testid="internal-input-staging-depth"
                              aria-label={t(language, 'internalStagingDepth')}
                              value={subStagingDepth}
                              onChange={(v) => setSubStagingDepth(Math.max(0, v))}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'internalOccupiedPct')}
                            </label>
                            <NumericInput
                              step={5}
                              min={0}
                              max={100}
                              decimals={0}
                              data-testid="internal-input-occupied-pct"
                              aria-label={t(language, 'internalOccupiedPct')}
                              value={subOccupiedPct}
                              onChange={(v) => setSubOccupiedPct(Math.max(0, Math.min(100, Math.round(v))))}
                            />
                          </div>
                        </div>

                        {canEdit && (
                          <button
                            type="button"
                            data-testid="btn-generate-internal-layout"
                            onClick={async () => {
                              const generated = generateCustomerZoneInternalLayout(selectedObj, {
                                stackLayers: subStackLayers,
                                palletLength: 1.2,
                                palletWidth: 1.0,
                                aisleWidth: subAisleWidth,
                                stagingDepth: subStagingDepth,
                                occupiedPct: subOccupiedPct,
                              });
                              const remaining = floorObjectsRef.current.filter(
                                (o) => o.properties.parentZoneId !== selectedObj.id
                              );
                              try {
                                await batchReplaceFloorObjects(
                                  floor.id,
                                  [...remaining, ...generated],
                                  `Generated internal visual layout inside ${selectedObj.name}`
                                );
                                setStatusMessage(
                                  language === 'id'
                                    ? `Susunan visual (${generated.length} objek: pallet ${subStackLayers} tumpuk, aisle, staging) dibuat di dalam ${selectedObj.name}.`
                                    : `Generated ${generated.length} visual objects (${subStackLayers}-stack pallets, aisle, staging) inside ${selectedObj.name}.`
                                );
                              } catch (err) {
                                const msg = err instanceof Error ? err.message : 'Failed to generate layout.';
                                setStatusMessage(`Generate failed: ${msg}`);
                              }
                            }}
                            className="w-full py-1.5 px-2 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium"
                          >
                            {selectedZoneVisualSummary && selectedZoneVisualSummary.childCount > 0
                              ? t(language, 'replaceInternalLayoutBtn')
                              : t(language, 'generateInternalLayoutBtn')}
                          </button>
                        )}

                        {selectedZoneVisualSummary && selectedZoneVisualSummary.childCount > 0 && (
                          <div
                            data-testid="visual-sublayout-summary"
                            className="p-2 rounded bg-blue-50/70 border border-blue-200 space-y-1 text-[11px]"
                          >
                            <div className="font-semibold text-blue-950 flex justify-between">
                              <span>{t(language, 'visualBreakdownTitle')}</span>
                              <span className="font-mono">{selectedZoneVisualSummary.childCount} obj</span>
                            </div>
                            <div className="font-mono text-slate-700 flex justify-between">
                              <span>{t(language, 'visualStorageLabel')} ({selectedZoneVisualSummary.maxStackLayers || 1}L):</span>
                              <span>{selectedZoneVisualSummary.storageSqm} m² · {selectedZoneVisualSummary.totalPP} PP</span>
                            </div>
                            <div className="font-mono text-slate-700 flex justify-between">
                              <span>{t(language, 'visualAisleLabel')} / {t(language, 'visualStagingLabel')}:</span>
                              <span>{selectedZoneVisualSummary.aisleSqm} m² / {selectedZoneVisualSummary.stagingSqm} m²</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Specialized Floor Stacking (Pallet Stack) Configurator */}
                    {/* Cargo Visual Type selector for all Storage objects (synced across 2D & 3D) */}
                    {(selectedObj.objectType === 'floor_stacking' ||
                      selectedObj.objectType === 'spr_rack' ||
                      selectedObj.objectType === 'double_rack' ||
                      selectedObj.objectType === 'rack_array' ||
                      selectedObj.objectType === 'nestainer' ||
                      selectedObj.objectType === 'steel_shelving') && (
                      <div className="pt-3 border-t border-slate-200 space-y-1.5">
                        <label className="block text-[10px] font-semibold text-slate-600">
                          {t(language, 'cargoVisualLabel')}
                        </label>
                        <select
                          data-testid="prop-cargo-visual-type"
                          disabled={!canEditSelected}
                          value={selectedObj.properties.cargoVisualType || 'carton_box'}
                          onChange={(e) => {
                            const cargoVisualType = e.target.value as CargoVisualType;
                            patchSelectedObj(
                              (latest) => ({
                                ...latest,
                                properties: { ...latest.properties, cargoVisualType },
                              }),
                              false
                            );
                          }}
                          className="w-full border border-slate-200 rounded px-2 py-1 text-xs disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          <option value="carton_box">{t(language, 'cargoCartonBox')}</option>
                          <option value="small_carton_box">{t(language, 'cargoSmallCartonBox')}</option>
                          <option value="polybox">{t(language, 'cargoPolybox')}</option>
                          <option value="resin_bag">{t(language, 'cargoResinBag')}</option>
                          <option value="drum">{t(language, 'cargoDrum')}</option>
                          <option value="trolley">{t(language, 'cargoTrolley')}</option>
                          <option value="crate">{t(language, 'cargoCrate')}</option>
                          <option value="steel_coil">{t(language, 'cargoSteelCoil')}</option>
                        </select>
                        <div className="text-[10px] text-emerald-700">
                          {t(language, 'availableGreenHint')}
                        </div>
                      </div>
                    )}

                    {selectedObj.objectType === 'floor_stacking' && (
                      <div
                        data-testid="floor-stacking-config"
                        className="pt-3 border-t border-slate-200 space-y-2.5"
                      >
                        <div className="font-semibold text-slate-900">
                          {t(language, 'floorStackingConfigTitle')}
                        </div>
                        {(() => {
                          const fs = selectedObj.properties.floorStacking || {
                            palletLength: 1.2,
                            palletWidth: 1.0,
                            maxStackHeight: 4.5,
                            stackLayers: 2,
                            aisleAccessFactor: 0.85,
                            occupiedPP: 0,
                            mheType: 'Forklift Counterbalance' as MheType,
                          };
                          const aisleMode: 'ratio' | 'aisle_layout' =
                            fs.aisleMode === 'aisle_layout' ? 'aisle_layout' : 'ratio';
                          const fsMetrics = calculateFloorStackingMetrics(selectedObj, selectedObjAreaSqm);
                          const updateFs = (patch: Partial<typeof fs>) => {
                            patchSelectedObj((latest) => {
                              const current = latest.properties.floorStacking || fs;
                              const draftFs = { ...current, ...patch };
                              const nextHeight =
                                patch.stackLayers !== undefined
                                  ? Number((draftFs.stackLayers * 1.45).toFixed(2))
                                  : latest.height;
                              const candidate: LayoutObject = {
                                ...latest,
                                height: nextHeight,
                                properties: {
                                  ...latest.properties,
                                  storageType: 'Floor Stacking',
                                  floorStacking: draftFs,
                                },
                              };
                              const area =
                                candidate.geometryType === 'polygon' && candidate.polygonPoints
                                  ? polygonArea(candidate.polygonPoints)
                                  : candidate.length * candidate.width;
                              const nextMetrics = calculateFloorStackingMetrics(candidate, area);
                              const clampedOcc = Math.min(
                                nextMetrics.totalPP,
                                Math.max(0, Math.round(draftFs.occupiedPP || 0))
                              );
                              return {
                                ...candidate,
                                properties: {
                                  ...candidate.properties,
                                  floorStacking: { ...draftFs, occupiedPP: clampedOcc },
                                },
                              };
                            }, false);
                          };
                          return (
                            <>
                              <div className="grid grid-cols-3 gap-1.5">
                                <div>
                                  <label className="block text-[10px] text-slate-500">{t(language, 'fsPalletLength')}</label>
                                  <NumericInput
                                    step={0.1}
                                    min={0.5}
                                    max={5}
                                    decimals={2}
                                    resetKey={selectedObj.id}
                                    disabled={!canEditSelected}
                                    value={fs.palletLength}
                                    onChange={(val) => updateFs({ palletLength: val })}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500">{t(language, 'fsPalletWidth')}</label>
                                  <NumericInput
                                    step={0.1}
                                    min={0.5}
                                    max={5}
                                    decimals={2}
                                    resetKey={selectedObj.id}
                                    disabled={!canEditSelected}
                                    value={fs.palletWidth}
                                    onChange={(val) => updateFs({ palletWidth: val })}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-500">{t(language, 'fsStackLayers')}</label>
                                  <NumericInput
                                    step={1}
                                    min={1}
                                    max={8}
                                    decimals={0}
                                    data-testid="prop-fs-stack-layers"
                                    resetKey={selectedObj.id}
                                    disabled={!canEditSelected}
                                    value={fs.stackLayers}
                                    onChange={(val) => updateFs({ stackLayers: Math.max(1, Math.round(val)) })}
                                  />
                                </div>
                              </div>

                              {/* Mode toggle: Access Ratio vs Exact Pallet Gap & Internal Aisle */}
                              <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded border border-slate-200">
                                <button
                                  type="button"
                                  data-testid="fs-aisle-mode-ratio"
                                  disabled={!canEditSelected}
                                  onClick={() => updateFs({ aisleMode: 'ratio' })}
                                  className={`py-1 px-1.5 rounded text-[10px] font-medium transition-colors ${
                                    aisleMode === 'ratio'
                                      ? 'bg-slate-900 text-white shadow-sm'
                                      : 'text-slate-600 hover:bg-white'
                                  }`}
                                >
                                  {t(language, 'fsAisleModeRatio')}
                                </button>
                                <button
                                  type="button"
                                  data-testid="fs-aisle-mode-layout"
                                  disabled={!canEditSelected}
                                  onClick={() =>
                                    updateFs({
                                      aisleMode: 'aisle_layout',
                                      palletGap: fs.palletGap ?? 0.1,
                                      internalAisleWidth: fs.internalAisleWidth ?? 3.5,
                                      rowsPerBlock: fs.rowsPerBlock ?? 2,
                                      aisleOrientation: fs.aisleOrientation ?? 'horizontal',
                                    })
                                  }
                                  className={`py-1 px-1.5 rounded text-[10px] font-medium transition-colors ${
                                    aisleMode === 'aisle_layout'
                                      ? 'bg-slate-900 text-white shadow-sm'
                                      : 'text-slate-600 hover:bg-white'
                                  }`}
                                >
                                  {t(language, 'fsAisleModeLayout')}
                                </button>
                              </div>

                              {aisleMode === 'ratio' ? (
                                <div className="space-y-1.5">
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                      <label className="block text-[10px] text-slate-500">{t(language, 'fsAccessFactor')}</label>
                                      <NumericInput
                                        step={0.05}
                                        min={0.1}
                                        max={1}
                                        decimals={2}
                                        data-testid="prop-fs-access-ratio"
                                        resetKey={selectedObj.id}
                                        disabled={!canEditSelected}
                                        value={fs.aisleAccessFactor}
                                        onChange={(val) =>
                                          updateFs({ aisleAccessFactor: Math.min(1, Math.max(0.1, val)) })
                                        }
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] text-slate-500 flex items-center justify-between">
                                        <span>{t(language, 'fsOccupiedPP')}</span>
                                        <span className="font-mono text-[9px] text-slate-400">
                                          {t(language, 'maxPpHint')}: {fsMetrics.totalPP}
                                        </span>
                                      </label>
                                      <NumericInput
                                        step={1}
                                        min={0}
                                        max={fsMetrics.totalPP}
                                        decimals={0}
                                        data-testid="prop-fs-occupied-pp"
                                        resetKey={`${selectedObj.id}-${fsMetrics.totalPP}`}
                                        disabled={!canEditSelected}
                                        value={fsMetrics.occupiedPP}
                                        onChange={(val) =>
                                          updateFs({
                                            occupiedPP: Math.min(fsMetrics.totalPP, Math.max(0, Math.round(val))),
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                  <p className="text-[10px] leading-snug text-slate-600 bg-blue-50/70 border border-blue-200/80 rounded px-2 py-1.5">
                                    {t(language, 'fsAccessRatioExplain')}
                                  </p>
                                </div>
                              ) : (
                                <div className="space-y-2 bg-slate-50/80 border border-slate-200 rounded p-2">
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                      <label className="block text-[10px] text-slate-500">{t(language, 'fsPalletGap')}</label>
                                      <NumericInput
                                        step={0.05}
                                        min={0}
                                        max={2.5}
                                        decimals={2}
                                        data-testid="prop-fs-pallet-gap"
                                        resetKey={selectedObj.id}
                                        disabled={!canEditSelected}
                                        value={fs.palletGap ?? 0.1}
                                        onChange={(val) => updateFs({ palletGap: Math.max(0, Math.min(2.5, val)) })}
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] text-slate-500">{t(language, 'fsInternalAisleW')}</label>
                                      <NumericInput
                                        step={0.1}
                                        min={0}
                                        max={12}
                                        decimals={2}
                                        data-testid="prop-fs-internal-aisle"
                                        resetKey={selectedObj.id}
                                        disabled={!canEditSelected}
                                        value={fs.internalAisleWidth ?? 3.5}
                                        onChange={(val) =>
                                          updateFs({ internalAisleWidth: Math.max(0, Math.min(12, val)) })
                                        }
                                      />
                                    </div>
                                  </div>
                                  {/* Quick MHE width presets for internal aisle */}
                                  <div className="flex flex-wrap gap-1">
                                    {[
                                      { label: '0m', val: 0 },
                                      { label: '1.7m HP', val: 1.7 },
                                      { label: '3.5m RT', val: 3.5 },
                                      { label: '3.8m FL', val: 3.8 },
                                    ].map((preset) => (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        disabled={!canEditSelected}
                                        onClick={() => updateFs({ internalAisleWidth: preset.val })}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                          Math.abs((fs.internalAisleWidth ?? 3.5) - preset.val) < 0.05
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                        }`}
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <div>
                                      <label className="block text-[10px] text-slate-500">{t(language, 'fsRowsPerBlock')}</label>
                                      <NumericInput
                                        step={1}
                                        min={1}
                                        max={20}
                                        decimals={0}
                                        data-testid="prop-fs-rows-per-block"
                                        resetKey={selectedObj.id}
                                        disabled={!canEditSelected}
                                        value={fs.rowsPerBlock ?? 2}
                                        onChange={(val) =>
                                          updateFs({ rowsPerBlock: Math.max(1, Math.min(20, Math.round(val))) })
                                        }
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] text-slate-500">{t(language, 'fsAisleOrientation')}</label>
                                      <select
                                        data-testid="prop-fs-aisle-orientation"
                                        disabled={!canEditSelected}
                                        value={fs.aisleOrientation ?? 'horizontal'}
                                        onChange={(e) =>
                                          updateFs({
                                            aisleOrientation: e.target.value === 'vertical' ? 'vertical' : 'horizontal',
                                          })
                                        }
                                        className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px] bg-white disabled:bg-slate-50"
                                      >
                                        <option value="horizontal">{t(language, 'fsAisleHorizontal')}</option>
                                        <option value="vertical">{t(language, 'fsAisleVertical')}</option>
                                      </select>
                                    </div>
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-slate-500 flex items-center justify-between">
                                      <span>{t(language, 'fsOccupiedPP')}</span>
                                      <span className="font-mono text-[9px] text-slate-400">
                                        {t(language, 'maxPpHint')}: {fsMetrics.totalPP}
                                      </span>
                                    </label>
                                    <NumericInput
                                      step={1}
                                      min={0}
                                      max={fsMetrics.totalPP}
                                      decimals={0}
                                      data-testid="prop-fs-occupied-pp"
                                      resetKey={`${selectedObj.id}-${fsMetrics.totalPP}`}
                                      disabled={!canEditSelected}
                                      value={fsMetrics.occupiedPP}
                                      onChange={(val) =>
                                        updateFs({
                                          occupiedPP: Math.min(fsMetrics.totalPP, Math.max(0, Math.round(val))),
                                        })
                                      }
                                    />
                                  </div>
                                </div>
                              )}

                              <div
                                data-testid="fs-metrics-summary"
                                className="bg-slate-50 border border-slate-200 rounded p-2 font-mono text-[11px] space-y-1"
                              >
                                <div className="flex flex-wrap justify-between gap-1">
                                  <span>{t(language, 'totalShort')}: {fsMetrics.totalPP}</span>
                                  <span className="text-amber-700">{t(language, 'occShort')}: {fsMetrics.occupiedPP}</span>
                                  <span className="text-emerald-700 font-semibold">{t(language, 'availShort')}: {fsMetrics.availablePP}</span>
                                </div>
                                <div className="pt-1 border-t border-slate-200/80 flex flex-wrap justify-between gap-1 text-[10px] text-slate-600">
                                  <span>
                                    {t(language, 'fsInternalAisleArea')}: <b>{fsMetrics.aisleAreaSqm.toFixed(1)}m²</b>
                                  </span>
                                  <span>
                                    {t(language, 'fsNetPalletArea')}: <b>{fsMetrics.usableArea.toFixed(1)}m²</b> ({Math.round(fsMetrics.effectiveAccessRatio * 100)}%)
                                  </span>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    )}

                    {/* Specialized SPR Rack Configurator */}
                    {selectedObj.properties.spr && (() => {
                      const spr = selectedObj.properties.spr!;
                      const sprMetrics = calculateSprRackMetrics(selectedObj);
                      const updateSprClamped = (
                        patch: Partial<typeof spr>,
                        geomPatch?: Partial<Pick<LayoutObject, 'length' | 'width' | 'height'>>
                      ) => {
                        patchSelectedObj((latest) => {
                          if (!latest.properties.spr) return latest;
                          const draftSpr = { ...latest.properties.spr, ...patch };
                          const candidate: LayoutObject = {
                            ...latest,
                            ...(geomPatch || {}),
                            properties: { ...latest.properties, spr: draftSpr },
                          };
                          const nextMetrics = calculateSprRackMetrics(candidate);
                          const clampedOcc = Math.min(
                            nextMetrics.totalPP,
                            Math.max(0, Math.round(draftSpr.occupiedPP || 0))
                          );
                          return {
                            ...candidate,
                            properties: {
                              ...candidate.properties,
                              spr: { ...draftSpr, occupiedPP: clampedOcc },
                            },
                          };
                        }, false);
                      };
                      const handleSyncSprAisleToArray = () => {
                        const aisleW = Math.max(0, spr.aisleWidth ?? 3.5);
                        const rotMod = Math.abs(((selectedObj.rotation || 0) % 180 + 180) % 180);
                        const isRotatedVertical = rotMod > 45 && rotMod < 135;
                        const pitch = Number((selectedObj.width + aisleW).toFixed(2));
                        if (isRotatedVertical) {
                          setArraySpacingX(pitch);
                          setArraySpacingY(0);
                        } else {
                          setArraySpacingX(0);
                          setArraySpacingY(pitch);
                        }
                        setArrayInsertAisle(aisleW >= 0.8);
                        setStatusMessage(
                          language === 'id'
                            ? `Jarak Array diatur ke ${pitch}m (Rak ${selectedObj.width}m + Lorong ${aisleW}m). Klik Terapkan Array untuk menyalin rak beserta lorong.`
                            : `Array spacing set to ${pitch}m (Rack ${selectedObj.width}m + Aisle ${aisleW}m). Click Apply Array to copy racks with aisles.`
                        );
                      };
                      return (
                        <div className="pt-3 border-t border-slate-200 space-y-2">
                          <div className="font-semibold text-slate-900">{t(language, 'sprConfigTitle')}</div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-500">{t(language, 'sprBays')}</label>
                              <NumericInput
                                step={1}
                                min={1}
                                max={200}
                                decimals={0}
                                data-testid="prop-input-spr-bays"
                                aria-label={t(language, 'sprBays')}
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.bays}
                                onChange={(val) => {
                                  const bays = Math.max(1, Math.round(val));
                                  patchSelectedObj((latest) => updateSprRackBayCount(latest, bays, 'start'), false);
                                }}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500">{t(language, 'sprLevels')}</label>
                              <NumericInput
                                step={1}
                                min={1}
                                max={30}
                                decimals={0}
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.levels}
                                onChange={(val) => {
                                  const levels = Math.max(1, Math.round(val));
                                  updateSprClamped(
                                    { levels },
                                    { height: Number((levels * spr.beamHeight).toFixed(2)) }
                                  );
                                }}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500">{t(language, 'sprPpPerBay')}</label>
                              <NumericInput
                                step={1}
                                min={1}
                                max={20}
                                decimals={0}
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.ppPerBayLevel}
                                onChange={(val) => {
                                  const ppPerBayLevel = Math.max(1, Math.round(val));
                                  updateSprClamped({ ppPerBayLevel });
                                }}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-500 flex items-center justify-between">
                                <span>{t(language, 'sprOccupiedPP')}</span>
                                <span className="font-mono text-[9px] text-slate-400">
                                  {t(language, 'maxPpHint')}: {sprMetrics.totalPP}
                                </span>
                              </label>
                              <NumericInput
                                step={1}
                                min={0}
                                max={sprMetrics.totalPP}
                                decimals={0}
                                data-testid="prop-spr-occupied-pp"
                                resetKey={`${selectedObj.id}-${sprMetrics.totalPP}`}
                                disabled={!canEditSelected}
                                value={sprMetrics.occupiedPP}
                                onChange={(val) => {
                                  const occupiedPP = Math.min(sprMetrics.totalPP, Math.max(0, Math.round(val)));
                                  updateSprClamped({ occupiedPP });
                                }}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500">{t(language, 'sprRackType')}</label>
                              <select
                                disabled={!canEditSelected}
                                value={spr.rackType}
                                onChange={(e) => {
                                  const rackType = e.target.value as 'single' | 'double' | 'back_to_back';
                                  updateSprClamped(
                                    { rackType },
                                    { width: rackType === 'single' ? 1.2 : 2.4 }
                                  );
                                }}
                                className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                              >
                                <option value="single">{t(language, 'sprSingle')}</option>
                                <option value="double">{t(language, 'sprDouble')}</option>
                                <option value="back_to_back">{t(language, 'sprBackToBack')}</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-500">
                                {t(language, 'sprPalletLength')}
                              </label>
                              <NumericInput
                                step={0.1}
                                min={0.5}
                                max={3}
                                decimals={2}
                                data-testid="prop-spr-pallet-length"
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.palletLength ?? 1.2}
                                onChange={(val) => {
                                  const palletLength = Math.max(0.5, Math.min(3, val));
                                  updateSprClamped({ palletLength });
                                }}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500">
                                {t(language, 'sprPalletWidth')}
                              </label>
                              <NumericInput
                                step={0.1}
                                min={0.5}
                                max={3}
                                decimals={2}
                                data-testid="prop-spr-pallet-width"
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.palletWidth ?? 1.0}
                                onChange={(val) => {
                                  const palletWidth = Math.max(0.5, Math.min(3, val));
                                  updateSprClamped({ palletWidth });
                                }}
                              />
                            </div>
                          </div>

                          {/* Rack-to-Rack Aisle Width + Area + 1-click Array Tool Sync */}
                          <div className="bg-slate-50/90 border border-slate-200 rounded p-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[10px] font-medium text-slate-600">
                                {t(language, 'sprAisleWidthLabel')}
                              </label>
                              <span className="font-mono text-[10px] text-slate-500">
                                {t(language, 'sprAisleAreaLabel')}: <b>{sprMetrics.adjacentAisleAreaSqm.toFixed(1)}m²</b>
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 items-center">
                              <NumericInput
                                step={0.1}
                                min={0}
                                max={12}
                                decimals={2}
                                data-testid="prop-spr-aisle-width"
                                resetKey={selectedObj.id}
                                disabled={!canEditSelected}
                                value={spr.aisleWidth ?? 3.5}
                                onChange={(val) =>
                                  updateSprClamped({ aisleWidth: Math.max(0, Math.min(12, val)) })
                                }
                              />
                              <div className="flex gap-1">
                                {[
                                  { label: '1.7', val: 1.7 },
                                  { label: '3.5', val: 3.5 },
                                  { label: '3.8', val: 3.8 },
                                ].map((p) => (
                                  <button
                                    key={p.label}
                                    type="button"
                                    disabled={!canEditSelected}
                                    onClick={() => updateSprClamped({ aisleWidth: p.val })}
                                    className={`flex-1 py-1 rounded text-[10px] font-mono border ${
                                      Math.abs((spr.aisleWidth ?? 3.5) - p.val) < 0.05
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {p.label}m
                                  </button>
                                ))}
                              </div>
                            </div>
                            {canEdit && (
                              <button
                                type="button"
                                data-testid="btn-spr-sync-array-aisle"
                                onClick={handleSyncSprAisleToArray}
                                className="w-full py-1 px-2 text-[10px] font-medium bg-white border border-slate-300 text-slate-800 rounded hover:bg-slate-100"
                              >
                                {t(language, 'sprApplyAisleToArrayBtn')} ({Number((selectedObj.width + (spr.aisleWidth ?? 3.5)).toFixed(2))}m)
                              </button>
                            )}
                          </div>

                          <div
                            data-testid="spr-metrics-summary"
                            className="bg-slate-50 border border-slate-200 rounded p-2 font-mono text-[11px] flex flex-wrap justify-between gap-1"
                          >
                            <span>{t(language, 'totalShort')}: {sprMetrics.totalPP}</span>
                            <span className="text-amber-700">{t(language, 'occShort')}: {sprMetrics.occupiedPP}</span>
                            <span className="text-emerald-700 font-semibold">{t(language, 'availShort')}: {sprMetrics.availablePP}</span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Unified Mezzanine Configurator (Type 1 Concrete / Type 2 Steel Frame) */}
                    {selectedObj.properties.mezzanine && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="font-semibold text-slate-900">
                          {t(language, 'mezzanineConfigTitle')}
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-1">
                            {t(language, 'mezzStructureType')}
                          </label>
                          <select
                            data-testid="prop-mezzanine-type"
                            disabled={!canEditSelected}
                            value={selectedObj.properties.mezzanine.mezzanineType}
                            onChange={(e) => {
                              const nextType = Number(e.target.value) === 2 ? 2 : 1;
                              patchSelectedObj((latest) => updateMezzanineType(latest, nextType), false);
                            }}
                            className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                          >
                            <option value={1}>{t(language, 'mezzType1Option')}</option>
                            <option value={2}>{t(language, 'mezzType2Option')}</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500">{t(language, 'mezzFrameHeight')}</label>
                            <NumericInput
                              step={0.1}
                              min={0.5}
                              max={30}
                              decimals={2}
                              data-testid="prop-mezzanine-frame-height"
                              aria-label={t(language, 'mezzFrameHeight')}
                              resetKey={selectedObj.id}
                              disabled={!canEditSelected}
                              value={selectedObj.properties.mezzanine.frameHeight}
                              onChange={(val) => {
                                patchSelectedObj((latest) => updateMezzanineFrameHeight(latest, val), false);
                              }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">{t(language, 'mezzUnderFunction')}</label>
                            <select
                              disabled={!canEditSelected}
                              value={selectedObj.properties.mezzanine.underFunction}
                              onChange={(e) => {
                                const mz = {
                                  ...selectedObj.properties.mezzanine!,
                                  underFunction: e.target.value as 'storage' | 'kantin' | 'office' | 'operational' | 'restricted',
                                };
                                safeUpsert({ ...selectedObj, properties: { ...selectedObj.properties, mezzanine: mz } });
                              }}
                              className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                            >
                              <option value="storage">{t(language, 'mezzUnderStorage')}</option>
                              <option value="office">{t(language, 'mezzUnderOffice')}</option>
                              <option value="kantin">{t(language, 'mezzUnderKantin')}</option>
                              <option value="operational">{t(language, 'mezzUnderOperational')}</option>
                              <option value="restricted">{t(language, 'mezzUnderRestricted')}</option>
                            </select>
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-[11px]">
                          <input
                            type="checkbox"
                            disabled={!canEditSelected}
                            checked={selectedObj.properties.mezzanine.underUsableGround}
                            onChange={(e) => {
                              const mz = { ...selectedObj.properties.mezzanine!, underUsableGround: e.target.checked };
                              safeUpsert({ ...selectedObj, properties: { ...selectedObj.properties, mezzanine: mz } });
                            }}
                          />
                          <span>{t(language, 'mezzUnderUsable')}</span>
                        </label>
                        {(() => {
                          const m = calculateMezzanineMetrics(selectedObj);
                          return (
                            <div className="bg-slate-50 border border-slate-200 rounded p-2 font-mono text-[11px]">
                              {t(language, 'mezzUpperLabel')}: {m.upperFloorArea.toFixed(1)}m² · {t(language, 'totalShort')} PP: {m.totalPP}
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Structural Column Configurator */}
                    {selectedObj.properties.column && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="font-semibold text-slate-900">{t(language, 'columnConfigTitle')}</div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500">{t(language, 'columnClearance')}</label>
                            <NumericInput
                              step={0.05}
                              min={0}
                              max={10}
                              decimals={2}
                              resetKey={selectedObj.id}
                              disabled={!canEditSelected}
                              value={selectedObj.properties.column.clearance}
                              onChange={(val) => {
                                patchSelectedObj((latest) => {
                                  if (!latest.properties.column) return latest;
                                  const col = { ...latest.properties.column, clearance: val };
                                  return { ...latest, properties: { ...latest.properties, column: col } };
                                }, false);
                              }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">{t(language, 'columnExclusionType')}</label>
                            <select
                              disabled={!canEditSelected}
                              value={selectedObj.properties.column.exclusionType}
                              onChange={(e) => {
                                const col = {
                                  ...selectedObj.properties.column!,
                                  exclusionType: e.target.value as 'structural' | 'non_usable',
                                };
                                safeUpsert({ ...selectedObj, properties: { ...selectedObj.properties, column: col } });
                              }}
                              className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                            >
                              <option value="structural">{t(language, 'columnStructural')}</option>
                              <option value="non_usable">{t(language, 'columnNonUsable')}</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Smart Aisle & MHE Configurator (Pedestrian Walkway vs MHE Equipment Class) */}
                    {selectedObj.properties.aisle && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        {selectedObj.objectType === 'pedestrian_path' || selectedObj.properties.aisle.isPedestrian ? (
                          <>
                            <div className="font-semibold text-slate-900">{t(language, 'pedestrianConfigTitle')}</div>
                            <p className="text-[10px] text-slate-500 leading-snug">{t(language, 'pedestrianHint')}</p>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">{t(language, 'aisleDirection')}</label>
                              <select
                                data-testid="prop-aisle-direction"
                                disabled={!canEditSelected}
                                value={selectedObj.properties.aisle.direction}
                                onChange={(e) => {
                                  const direction = e.target.value as 'one_way' | 'two_way';
                                  patchSelectedObj((latest) => {
                                    if (!latest.properties.aisle) return latest;
                                    return {
                                      ...latest,
                                      properties: {
                                        ...latest.properties,
                                        aisle: { ...latest.properties.aisle, direction },
                                      },
                                    };
                                  }, false);
                                }}
                                className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                              >
                                <option value="one_way">{t(language, 'aisleOneWay')}</option>
                                <option value="two_way">{t(language, 'aisleTwoWay')}</option>
                              </select>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-semibold text-slate-900">{t(language, 'aisleConfigTitle')}</div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">{t(language, 'aisleMheClass')}</label>
                              <select
                                data-testid="prop-aisle-mhe-class"
                                disabled={!canEditSelected}
                                value={selectedObj.properties.aisle.mheType}
                                onChange={(e) => {
                                  const mheType = e.target.value as MheType;
                                  const preset = mhePresets.find((p) => p.name === mheType);
                                  patchSelectedObj((latest) => {
                                    if (!latest.properties.aisle) return latest;
                                    const nextObjType = mheTypeToAisleObjectType(mheType, latest.objectType);
                                    const nextWidth =
                                      latest.objectType === 'forklift_aisle'
                                        ? latest.width
                                        : preset
                                          ? preset.defaultAisleWidth
                                          : latest.width;
                                    return {
                                      ...latest,
                                      objectType: nextObjType,
                                      width: nextWidth,
                                      properties: {
                                        ...latest.properties,
                                        aisle: { ...latest.properties.aisle, mheType },
                                      },
                                    };
                                  }, false);
                                }}
                                className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                              >
                                {mhePresets.map((p) => (
                                  <option key={p.id} value={p.name}>
                                    {p.name} ({p.defaultAisleWidth}m)
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">{t(language, 'aisleDirection')}</label>
                              <select
                                data-testid="prop-aisle-direction"
                                disabled={!canEditSelected}
                                value={selectedObj.properties.aisle.direction}
                                onChange={(e) => {
                                  const direction = e.target.value as 'one_way' | 'two_way';
                                  patchSelectedObj((latest) => {
                                    if (!latest.properties.aisle) return latest;
                                    return {
                                      ...latest,
                                      properties: {
                                        ...latest.properties,
                                        aisle: { ...latest.properties.aisle, direction },
                                      },
                                    };
                                  }, false);
                                }}
                                className="w-full border border-slate-200 rounded px-2 py-1 disabled:bg-slate-50 disabled:text-slate-500"
                              >
                                <option value="one_way">{t(language, 'aisleOneWay')}</option>
                                <option value="two_way">{t(language, 'aisleTwoWay')}</option>
                              </select>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Quick Array Generator (Count + X Spacing + Y Spacing) */}
                    {canEdit && (
                      <div data-testid="array-tool-section" className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="font-semibold text-slate-900">{t(language, 'arrayToolTitle')}</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'arrayCountLabel')}
                            </label>
                            <NumericInput
                              step={1}
                              min={2}
                              max={20}
                              decimals={0}
                              data-testid="array-input-count"
                              aria-label={t(language, 'arrayCountLabel')}
                              value={arrayCount}
                              onChange={(val) => setArrayCount(Math.max(2, Math.min(20, Math.round(val))))}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'arraySpacingXLabel')}
                            </label>
                            <NumericInput
                              step={0.5}
                              min={-100}
                              max={100}
                              decimals={2}
                              data-testid="array-input-spacing-x"
                              aria-label={t(language, 'arraySpacingXLabel')}
                              value={arraySpacingX}
                              onChange={(val) => setArraySpacingX(val)}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              {t(language, 'arraySpacingYLabel')}
                            </label>
                            <NumericInput
                              step={0.5}
                              min={-100}
                              max={100}
                              decimals={2}
                              data-testid="array-input-spacing-y"
                              aria-label={t(language, 'arraySpacingYLabel')}
                              value={arraySpacingY}
                              onChange={(val) => setArraySpacingY(val)}
                            />
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            data-testid="array-include-aisle-checkbox"
                            checked={arrayInsertAisle}
                            onChange={(e) => setArrayInsertAisle(e.target.checked)}
                            className="rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                          />
                          <span>{t(language, 'arrayInsertAisleLabel')}</span>
                        </label>
                        {arraySpacingX === 0 && arraySpacingY === 0 && (
                          <p className="text-[10px] text-amber-700">{t(language, 'arrayZeroHint')}</p>
                        )}
                        <button
                          type="button"
                          data-testid="btn-apply-array"
                          disabled={arraySpacingX === 0 && arraySpacingY === 0}
                          onClick={handleArraySelected}
                          className="w-full py-1.5 px-2 bg-slate-900 text-white rounded hover:bg-slate-800 font-medium disabled:opacity-40"
                        >
                          {t(language, 'arrayApplyBtn')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{t(language, 'boundaryVerticesTitle')}</span>
                      {canEdit && (
                        <button
                          type="button"
                          data-testid="props-toggle-boundary-lock"
                          onClick={handleToggleBoundaryLock}
                          className={`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 ${
                            isBoundaryLocked
                              ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {isBoundaryLocked ? (
                            <>
                              <Lock className="w-3 h-3 text-amber-600" />
                              <span>{t(language, 'btnLocked')}</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3 h-3 text-slate-500" />
                              <span>{t(language, 'btnLock')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {isBoundaryLocked ? (
                      <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{t(language, 'boundaryLockedBanner')}</span>
                      </div>
                    ) : (
                      <p className="text-slate-500">
                        {t(language, 'boundaryEditHint')}
                      </p>
                    )}

                    <div className="space-y-1.5 max-h-64 overflow-y-auto">
                      {floor.boundary.map(([vx, vy], idx) => (
                        <div key={`v-edit-${idx}`} className="flex items-center gap-1.5">
                          <span className="w-6 text-slate-400 font-mono">V{idx + 1}</span>
                          <div className="w-24">
                            <NumericInput
                              step={0.5}
                              decimals={2}
                              resetKey={`${floor.id}-vx-${idx}`}
                              disabled={!canEdit || isBoundaryLocked}
                              value={vx}
                              onChange={(val) => {
                                const next = floorBoundaryRef.current.map((p, i) =>
                                  i === idx ? ([val, p[1]] as Point2D) : p
                                );
                                safeBoundaryUpdate(next);
                              }}
                            />
                          </div>
                          <div className="w-24">
                            <NumericInput
                              step={0.5}
                              decimals={2}
                              resetKey={`${floor.id}-vy-${idx}`}
                              disabled={!canEdit || isBoundaryLocked}
                              value={vy}
                              onChange={(val) => {
                                const next = floorBoundaryRef.current.map((p, i) =>
                                  i === idx ? ([p[0], val] as Point2D) : p
                                );
                                safeBoundaryUpdate(next);
                              }}
                            />
                          </div>
                          {canEdit && !isBoundaryLocked && floor.boundary.length > 3 && (
                            <button
                              type="button"
                              aria-label={`Delete vertex ${idx + 1}`}
                              onClick={() => safeBoundaryUpdate(floor.boundary.filter((_, i) => i !== idx))}
                              className="p-1 text-red-500 hover:bg-red-50 rounded"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={isBoundaryLocked}
                        onClick={() => {
                          const last = floor.boundary[floor.boundary.length - 1];
                          const first = floor.boundary[0];
                          safeBoundaryUpdate([
                            ...floor.boundary,
                            [(last[0] + first[0]) / 2, (last[1] + first[1]) / 2],
                          ]);
                        }}
                        className="w-full py-1.5 border border-slate-300 rounded hover:bg-slate-50 font-medium disabled:opacity-40"
                      >
                        {t(language, 'addBoundaryVertex')}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {rightTab === 'area' && breakdown && (
              <div className="space-y-2.5">
                <div className="font-semibold text-slate-900">{t(language, 'areaEngineTitle')}</div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {[
                    [t(language, 'grossFloorArea'), `${breakdown.grossFloorArea.toLocaleString()} m²`, 'text-slate-900 font-semibold'],
                    [`- ${t(language, 'structuralExclusion')}`, `-${breakdown.structuralExclusionArea.toLocaleString()} m²`, 'text-red-600'],
                    [t(language, 'areaNonUsable'), `-${breakdown.permanentNonUsableArea.toLocaleString()} m²`, 'text-red-600'],
                    [`= ${t(language, 'netUsableArea')}`, `${breakdown.netUsableFloorArea.toLocaleString()} m²`, 'text-slate-900 font-semibold bg-slate-50'],
                    [t(language, 'operationalArea'), `${breakdown.operationalArea.toLocaleString()} m²`, 'text-blue-700'],
                    [t(language, 'areaAisleMhe'), `${breakdown.aisleArea.toLocaleString()} m²`, 'text-blue-700'],
                    [t(language, 'storageFootprint'), `${breakdown.storageFootprintArea.toLocaleString()} m²`, 'text-slate-900'],
                    [t(language, 'areaCustomerAlloc'), `${breakdown.customerAllocatedArea.toLocaleString()} m²`, 'text-amber-700'],
                    [t(language, 'commerciallyAvailable'), `${breakdown.commerciallyAvailableArea.toLocaleString()} m²`, 'text-emerald-700 font-semibold'],
                    [t(language, 'areaMezzUpper'), `${breakdown.mezzanineUpperArea.toLocaleString()} m²`, 'text-indigo-700'],
                    [t(language, 'totalPP'), `${breakdown.totalPP.toLocaleString()} PP`, 'text-slate-900 font-semibold'],
                    [t(language, 'availablePP'), `${breakdown.availablePP.toLocaleString()} PP`, 'text-emerald-700 font-semibold'],
                  ].map(([label, val, cls]) => (
                    <div key={label} className={`flex items-center justify-between px-2.5 py-1.5 ${cls}`}>
                      <span>{label}</span>
                      <span className="font-mono tabular-nums">{val}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rightTab === 'warnings' && (
              <div className="space-y-2">
                {breakdown?.warnings.length === 0 ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-emerald-800">
                    {t(language, 'noWarningsMsg')}
                  </div>
                ) : (
                  breakdown?.warnings.map((w) => (
                    <div
                      key={w.id}
                      onClick={() => w.objectIds.length > 0 && setSelectedIds(w.objectIds)}
                      className={`p-2.5 rounded border cursor-pointer ${
                        w.severity === 'error'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-[11px]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{w.code}</span>
                      </div>
                      <p className="mt-1 text-[11px]">{w.message}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
        )}
      </div>

      {/* Bottom Engineering Status Bar */}
      <footer className="bg-slate-900 text-slate-200 px-3 py-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <span ref={cursorReadoutRef} data-testid="cursor-xy-readout">
            XY: 0.00 m, 0.00 m
          </span>
          <span>
            {floor.name} (Z:{floor.elevation}m)
          </span>
          <span>
            {breakdown?.grossFloorArea.toFixed(0)} m² · {t(language, 'footerPerim')} {floorPerimeter.toFixed(0)}m
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span
            data-testid="footer-lock-status"
            className={lockSummary.lockedObjects > 0 || isBoundaryLocked ? 'text-amber-300 font-semibold' : 'text-slate-300'}
          >
            {t(language, 'footerLocked')}: {lockSummary.lockedObjects}/{lockSummary.totalObjects} · {t(language, 'footerBoundary')}:{' '}
            {(isBoundaryLocked ? t(language, 'btnLocked') : t(language, 'btnOpen')).toUpperCase()}
          </span>
          <span data-testid="footer-selection-status">
            {selectedIds.length > 1
              ? `${t(language, 'footerSelection')}: ${selectedIds.length} ${t(language, 'footerObjects')}`
              : selectedObj
                ? `${t(language, 'footerSelection')}: ${selectedObj.name} (${selectedObj.length}×${selectedObj.width}m)`
                : t(language, 'footerNoSelection')}
          </span>
          <span>{Math.round(zoom * 100)}%</span>
          <span className={breakdown && breakdown.warnings.length > 0 ? 'text-amber-400' : 'text-emerald-400'}>
            {t(language, 'footerWarn')}: {breakdown?.warnings.length || 0}
          </span>
        </div>
      </footer>

      {/* Save Draft / Publish Dialog */}
      {publishDialog && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              {publishDialog === 'published' ? t(language, 'modalPublishTitle') : t(language, 'modalDraftTitle')}
            </h3>
            {versionError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                {versionError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(language, 'versionLabelField')}</label>
                <input
                  type="text"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder={`Draft-${new Date().toISOString().slice(11, 16)}`}
                  className="w-full border border-slate-300 rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(language, 'engineeringRemarksField')}</label>
                <textarea
                  rows={3}
                  value={versionRemarks}
                  onChange={(e) => setVersionRemarks(e.target.value)}
                  placeholder={t(language, 'remarksPlaceholder')}
                  className="w-full border border-slate-300 rounded px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingVersion}
                onClick={() => {
                  setVersionError(null);
                  setPublishDialog(null);
                }}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                disabled={savingVersion || !floor}
                onClick={async () => {
                  if (!floor) return;
                  setVersionError(null);
                  setSavingVersion(true);
                  const cleanLabel =
                    versionLabel.trim() ||
                    (publishDialog === 'published'
                      ? `Published-${new Date().toISOString().slice(0, 10)}`
                      : `Draft-${new Date().toISOString().slice(11, 16)}`);
                  try {
                    await saveLayoutVersion(floor.id, cleanLabel, publishDialog, versionRemarks.trim());
                    setVersionRemarks('');
                    setPublishDialog(null);
                    setStatusMessage(`Saved ${publishDialog} version "${cleanLabel}"`);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to save layout version.';
                    setVersionError(msg);
                  } finally {
                    setSavingVersion(false);
                  }
                }}
                className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-50"
              >
                {savingVersion
                  ? t(language, 'saving')
                  : publishDialog === 'published'
                    ? t(language, 'btnConfirmPublish')
                    : t(language, 'btnConfirmSave')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Customer Modal (from 2D Layout Editor) */}
      {quickCustomerOpen && (
        <div
          data-testid="quick-add-customer-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!qcCode.trim() || !qcName.trim()) return;
              setQcError(null);
              setQcSaving(true);
              try {
                const created = await addCustomer({
                  code: qcCode.trim().toUpperCase(),
                  name: qcName.trim(),
                  businessType: qcBiz.trim() || 'Logistics / Distribution',
                  contactName: '-',
                  contactEmail: 'contact@whspace360.example',
                  contactPhone: '-',
                  picName: 'Commercial PIC',
                  status: 'active',
                  notes: 'Created from 2D Layout Editor',
                });
                if (selectedObj && !selectedObj.locked) {
                  const shouldAutoOccupy =
                    selectedObj.status === 'available' &&
                    (selectedObj.objectType === 'customer_area' ||
                      selectedObj.objectType === 'mezzanine_type1' ||
                      selectedObj.objectType === 'mezzanine_type2' ||
                      selectedObj.objectType === 'ac_room' ||
                      selectedObj.objectType === 'floor_stacking');
                  const updatedObj: LayoutObject = {
                    ...selectedObj,
                    customerId: created.id,
                    ...(shouldAutoOccupy ? { status: 'occupied' as ObjectStatus } : {}),
                  };
                  await upsertLayoutObject(updatedObj, false);

                  const nextFloorObjs = floorObjects.map((o) =>
                    o.id === updatedObj.id ? updatedObj : o
                  );
                  if (
                    !isSimulationMode &&
                    floor &&
                    permissions.canManageCustomersAndAllocations &&
                    isSyncableLayoutZone(updatedObj, nextFloorObjs)
                  ) {
                    if (
                      selectedLinkedAllocation &&
                      selectedLinkedAllocation.customerId !== created.id
                    ) {
                      await deleteAllocation(selectedLinkedAllocation.id);
                    }
                    const nextAlloc = buildAllocationFromLayoutObject({
                      obj: updatedObj,
                      floor,
                      customerId: created.id,
                      existingAllocation: undefined,
                      floorObjects: nextFloorObjs,
                    });
                    await upsertAllocation(nextAlloc);
                  }
                }
                setQuickCustomerOpen(false);
                setStatusMessage(
                  language === 'id'
                    ? `Pelanggan ${created.code} (${created.name}) dibuat, dipasang ke zona & tercatat di Alokasi.`
                    : `Customer ${created.code} (${created.name}) created, assigned to zone & synced to Allocations.`
                );
              } catch (err) {
                setQcError(err instanceof Error ? err.message : 'Failed to create customer.');
              } finally {
                setQcSaving(false);
              }
            }}
            className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-5 space-y-3 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-blue-600" />
                {t(language, 'quickAddCustomerTitle')}
              </h3>
              <button
                type="button"
                disabled={qcSaving}
                onClick={() => setQuickCustomerOpen(false)}
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {qcError && (
              <div className="p-2 rounded bg-red-50 border border-red-200 text-red-700 text-[11px]">{qcError}</div>
            )}
            <div>
              <label className="block text-slate-600 mb-1" htmlFor="qc-code">
                {t(language, 'custCodeLabel')}
              </label>
              <input
                id="qc-code"
                data-testid="qc-input-code"
                required
                value={qcCode}
                onChange={(e) => setQcCode(e.target.value)}
                placeholder="MRB"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1" htmlFor="qc-name">
                {t(language, 'custNameLabel')}
              </label>
              <input
                id="qc-name"
                data-testid="qc-input-name"
                required
                value={qcName}
                onChange={(e) => setQcName(e.target.value)}
                placeholder="PT Marubeni Logistics"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1" htmlFor="qc-biz">
                {t(language, 'custBusinessTypeLabel')}
              </label>
              <input
                id="qc-biz"
                data-testid="qc-input-biz"
                value={qcBiz}
                onChange={(e) => setQcBiz(e.target.value)}
                placeholder="Trading / Automotive / FMCG"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={qcSaving}
                onClick={() => setQuickCustomerOpen(false)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded hover:bg-slate-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="submit"
                data-testid="btn-qc-submit"
                disabled={qcSaving}
                className="px-4 py-1.5 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {qcSaving ? t(language, 'saving') : t(language, 'createAndAssignBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

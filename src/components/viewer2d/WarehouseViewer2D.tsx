import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Grid3X3,
  Hand,
  Lock,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  PencilRuler,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { resolveScopedFloor } from '../../utils/siteSelection';
import {
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateNestainerMetrics,
  calculateShelvingMetrics,
  calculateSprRackMetrics,
} from '../../engine/capacity';
import { objectToPolygon, polygonArea, polygonPerimeter } from '../../engine/geometry';
import { AreaBreakdownResult, Floor, LayoutObject, ObjectStatus } from '../../types/warehouse';
import { computeFitViewTransform } from '../../utils/editorSelection';
import { exportSvgAsPng, exportSvgElement } from '../../utils/exports';
import {
  getDefaultViewerSummaryPanelOpen,
  isCompactWorkspaceViewport,
} from '../../utils/panelLayout';
import {
  computePinchTransform,
  createPinchGestureState,
  PinchGestureState,
} from '../../utils/pinchZoom';
import { groupFloorObjectsByType, toggleGroupKey } from '../../utils/floorObjectGroups';
import { getStatusLabel, t } from '../../i18n/translations';
import {
  getCategoryLabel,
  OBJECT_CATEGORIES,
  OBJECT_LIBRARY_BY_TYPE,
  PX_PER_METER,
  STATUS_COLORS,
} from '../editor/editorLibrary';
import {
  getArchitecturalStyle2D,
  ObjectArchitecturalDetails2D,
  StorageOccupancyFill2D,
  WarehouseSvgPatterns,
} from '../editor/svgVisuals2D';

type ColorMode = 'realistic' | 'status' | 'customer' | 'category';

const CATEGORY_COLORS: Record<string, { fill: string; stroke: string; swatch: string }> = {
  Structure: { fill: 'rgba(100, 116, 139, 0.34)', stroke: '#475569', swatch: '#64748b' },
  Storage: { fill: 'rgba(16, 185, 129, 0.25)', stroke: '#059669', swatch: '#10b981' },
  'Mezzanine & Rooms': { fill: 'rgba(99, 102, 241, 0.24)', stroke: '#4f46e5', swatch: '#6366f1' },
  'Aisles & MHE': { fill: 'rgba(59, 130, 246, 0.20)', stroke: '#2563eb', swatch: '#3b82f6' },
  'Operations & Zones': { fill: 'rgba(245, 158, 11, 0.24)', stroke: '#d97706', swatch: '#f59e0b' },
};

const CUSTOMER_PALETTE = [
  { fill: 'rgba(14, 165, 233, 0.26)', stroke: '#0284c7', swatch: '#0ea5e9' },
  { fill: 'rgba(168, 85, 247, 0.26)', stroke: '#7e22ce', swatch: '#a855f7' },
  { fill: 'rgba(244, 63, 94, 0.24)', stroke: '#e11d48', swatch: '#f43f5e' },
  { fill: 'rgba(20, 184, 166, 0.26)', stroke: '#0f766e', swatch: '#14b8a6' },
  { fill: 'rgba(234, 179, 8, 0.28)', stroke: '#ca8a04', swatch: '#eab308' },
  { fill: 'rgba(249, 115, 22, 0.26)', stroke: '#c2410c', swatch: '#f97316' },
];

const STATUS_BADGE: Record<ObjectStatus, string> = {
  available: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  occupied: 'bg-red-50 text-red-700 border-red-200',
  reserved: 'bg-amber-50 text-amber-800 border-amber-200',
  operational: 'bg-blue-50 text-blue-700 border-blue-200',
  blocked: 'bg-slate-100 text-slate-700 border-slate-300',
  restricted: 'bg-orange-50 text-orange-700 border-orange-200',
};

interface PanDragState {
  startX: number;
  startY: number;
  origPanX: number;
  origPanY: number;
  moved: boolean;
}

interface ViewerGeometryItem {
  obj: LayoutObject;
  category: string;
  pointsStr: string;
  clearanceStr: string | null;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  fontSize: number;
  labelText: string;
  badgeX: number;
  badgeY: number;
  badgeScale: number;
}

export interface Viewer2DSimulationOverride {
  floor: Floor;
  objects: LayoutObject[];
  breakdown: AreaBreakdownResult;
  canEdit: boolean;
  bannerLabel?: string;
  embedded?: boolean;
  onOpenEditor: () => void;
  onOpen3DView: () => void;
}

export const WarehouseViewer2D: React.FC<{
  simulationOverride?: Viewer2DSimulationOverride;
}> = ({ simulationOverride }) => {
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
    permissions,
    dbState,
    setActiveModule,
    initializeDefaultFloorForSite,
  } = useApp();

  const floor = useMemo(
    () =>
      simulationOverride?.floor ??
      resolveScopedFloor(floors, selectedSiteId, selectedWarehouseId, selectedFloorId),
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
  const canOpenEditor = simulationOverride ? simulationOverride.canEdit : permissions.canEditLayout;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const cursorReadoutRef = useRef<HTMLSpanElement | null>(null);

  const [zoom, setZoom] = useState(0.75);
  const [pan, setPan] = useState({ x: 36, y: 36 });
  const [colorMode, setColorMode] = useState<ColorMode>('realistic');
  const [showGrid, setShowGrid] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showLocks, setShowLocks] = useState(true);
  const [hiddenCategories, setHiddenCategories] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [initializingFloor, setInitializingFloor] = useState(false);
  const [summaryPanelOpen, setSummaryPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? getDefaultViewerSummaryPanelOpen(window.innerWidth) : true
  );
  const lastCompactRef = useRef<boolean>(
    typeof window !== 'undefined' ? isCompactWorkspaceViewport(window.innerWidth) : false
  );

  const panDragRef = useRef<PanDragState | null>(null);
  const touchPinchRef = useRef<PinchGestureState | null>(null);
  const didPanRef = useRef(false);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const floorRef = useRef(floor);
  floorRef.current = floor;

  const fitToScreen = useCallback(() => {
    const activeFloor = floorRef.current;
    if (!activeFloor) return;
    const rect = svgRef.current?.getBoundingClientRect();
    const fit = computeFitViewTransform(
      activeFloor.boundary,
      rect?.width || 880,
      rect?.height || 640,
      PX_PER_METER,
      36
    );
    setZoom(fit.zoom);
    setPan(fit.pan);
  }, []);

  // Auto-collapse/expand when crossing mobile <-> desktop breakpoint
  useEffect(() => {
    const onResize = () => {
      const compact = isCompactWorkspaceViewport(window.innerWidth);
      if (compact !== lastCompactRef.current) {
        lastCompactRef.current = compact;
        setSummaryPanelOpen(!compact);
      }
      requestAnimationFrame(() => fitToScreen());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitToScreen]);

  // Auto-fit when switching floor or toggling docked panel on desktop
  useEffect(() => {
    setSelectedId(null);
    setExpandedGroups(new Set());
    const id = requestAnimationFrame(() => fitToScreen());
    return () => cancelAnimationFrame(id);
  }, [floor?.id, fitToScreen]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !isCompactWorkspaceViewport(window.innerWidth)) {
      const id = requestAnimationFrame(() => fitToScreen());
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [summaryPanelOpen, isFullscreen, fitToScreen]);

  // Cleanup rAF on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // Non-passive wheel & multi-touch pinch zoom listeners so mobile/tablet browsers never hijack pinch gestures
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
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
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('touchstart', preventNativePinch, { passive: false });
    svg.addEventListener('touchmove', preventNativePinch, { passive: false });
    svg.addEventListener('gesturestart', preventSafariGesture, { passive: false } as AddEventListenerOptions);
    svg.addEventListener('gesturechange', preventSafariGesture, { passive: false } as AddEventListenerOptions);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('touchstart', preventNativePinch);
      svg.removeEventListener('touchmove', preventNativePinch);
      svg.removeEventListener('gesturestart', preventSafariGesture);
      svg.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, [floor?.id]);

  const customerColorMap = useMemo(() => {
    const map = new Map<string, { fill: string; stroke: string; swatch: string; label: string }>();
    customers.forEach((c, idx) => {
      const p = CUSTOMER_PALETTE[idx % CUSTOMER_PALETTE.length];
      map.set(c.id, { ...p, label: `${c.code} · ${c.name}` });
    });
    return map;
  }, [customers]);

  const customerNameMap = useMemo(() => {
    const map = new Map<string, string>();
    customers.forEach((c) => map.set(c.id, `${c.code} · ${c.name}`));
    return map;
  }, [customers]);

  const geometryItems = useMemo<ViewerGeometryItem[]>(() => {
    const sorted = [...floorObjects]
      .filter((o) => o.visible !== false)
      .sort((a, b) => {
        const az = a.objectType === 'customer_area' ? 0 : 1;
        const bz = b.objectType === 'customer_area' ? 0 : 1;
        return az - bz;
      });
    return sorted.map((obj) => {
      const category = OBJECT_LIBRARY_BY_TYPE.get(obj.objectType)?.category || 'Operations & Zones';
      const poly = objectToPolygon(obj, 0);
      const area = polygonArea(poly);
      const pointsStr = poly.map(([x, y]) => `${x},${y}`).join(' ');
      const clearance = obj.properties.column?.clearance;
      const clearanceStr =
        clearance && clearance > 0
          ? objectToPolygon(obj, clearance)
              .map(([x, y]) => `${x},${y}`)
              .join(' ')
          : null;

      let minX = obj.x - obj.length / 2;
      let maxX = obj.x + obj.length / 2;
      let minY = obj.y - obj.width / 2;
      let maxY = obj.y + obj.width / 2;
      if (poly.length > 0) {
        minX = Infinity;
        maxX = -Infinity;
        minY = Infinity;
        maxY = -Infinity;
        for (const [px, py] of poly) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }

      const fontSize = Math.min(
        1.05,
        Math.max(0.4, obj.length * 0.11, Math.min(obj.length, obj.width) * 0.18)
      );
      const maxChars = Math.max(5, Math.floor((obj.length * 0.92) / (fontSize * 0.56)));
      const labelText = obj.name.length > maxChars ? `${obj.name.slice(0, maxChars - 1)}…` : obj.name;
      const badgeScale = Math.min(1.05, Math.max(0.55, Math.min(obj.length, obj.width) * 0.26));

      return {
        obj,
        category,
        pointsStr,
        clearanceStr,
        area,
        minX,
        maxX,
        minY,
        maxY,
        fontSize,
        labelText,
        badgeX: maxX - badgeScale * 0.55,
        badgeY: minY + badgeScale * 0.55,
        badgeScale,
      };
    });
  }, [floorObjects]);

  const visibleItems = useMemo(
    () => geometryItems.filter((item) => !hiddenCategories[item.category]),
    [geometryItems, hiddenCategories]
  );

  const filteredDirectory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return visibleItems;
    return visibleItems.filter(({ obj, category }) => {
      const cust = obj.customerId ? (customerNameMap.get(obj.customerId) || '').toLowerCase() : '';
      const typeLabel = (OBJECT_LIBRARY_BY_TYPE.get(obj.objectType)?.label || '').toLowerCase();
      return (
        obj.name.toLowerCase().includes(q) ||
        obj.objectType.toLowerCase().includes(q) ||
        typeLabel.includes(q) ||
        category.toLowerCase().includes(q) ||
        cust.includes(q)
      );
    });
  }, [visibleItems, searchTerm, customerNameMap]);

  const groupedDirectory = useMemo(
    () =>
      groupFloorObjectsByType(
        filteredDirectory,
        (objectType) => OBJECT_LIBRARY_BY_TYPE.get(objectType as LayoutObject['objectType'])?.label || objectType
      ),
    [filteredDirectory]
  );

  const hasActiveSearch = searchTerm.trim().length > 0;
  const allGroupsExpanded =
    groupedDirectory.length > 0 && groupedDirectory.every((g) => expandedGroups.has(g.groupKey));

  const selectedItem = useMemo(
    () => geometryItems.find((g) => g.obj.id === selectedId) || null,
    [geometryItems, selectedId]
  );

  const boundaryPointsStr = useMemo(
    () => (floor ? floor.boundary.map(([x, y]) => `${x},${y}`).join(' ') : ''),
    [floor]
  );

  const floorPerimeter = useMemo(
    () => (floor ? polygonPerimeter(floor.boundary) : 0),
    [floor]
  );

  const getObjectColors = (obj: LayoutObject, category: string): { fill: string; stroke: string } => {
    if (colorMode === 'realistic') {
      if (obj.objectType === 'customer_area') {
        return STATUS_COLORS[obj.status] || STATUS_COLORS.reserved;
      }
      const arch = getArchitecturalStyle2D(obj.objectType);
      return { fill: arch.fill, stroke: arch.stroke };
    }
    if (colorMode === 'category') {
      return CATEGORY_COLORS[category] || CATEGORY_COLORS['Operations & Zones'];
    }
    if (colorMode === 'customer') {
      if (obj.customerId && customerColorMap.has(obj.customerId)) {
        const c = customerColorMap.get(obj.customerId)!;
        return { fill: c.fill, stroke: c.stroke };
      }
      return { fill: 'rgba(148, 163, 184, 0.22)', stroke: '#64748b' };
    }
    return STATUS_COLORS[obj.status] || STATUS_COLORS.available;
  };

  if (!floor) {
    const activeSite = sites.find((s) => s.id === selectedSiteId);
    const handleQuickInit = async () => {
      if (!selectedSiteId || initializingFloor) return;
      setInitializingFloor(true);
      try {
        await initializeDefaultFloorForSite(selectedSiteId);
      } finally {
        setInitializingFloor(false);
      }
    };
    return (
      <div className="p-8 text-center max-w-lg mx-auto mt-10 bg-white border border-slate-200 rounded-xl shadow-sm">
        <div className="text-base font-bold text-slate-900">
          {language === 'id'
            ? 'Belum ada lantai yang dikonfigurasi untuk Site / Warehouse ini.'
            : 'No floor level configured for the selected Site / Warehouse.'}
        </div>
        <div className="text-xs text-slate-500 mt-2">
          {language === 'id'
            ? `Buat Warehouse, Gedung, dan Lantai Dasar otomatis untuk ${activeSite ? `${activeSite.code} · ${activeSite.name}` : 'site ini'}, atau atur manual di menu Sites, Warehouses & Buildings.`
            : `Create a default Warehouse, Building, and Ground Floor for ${activeSite ? `${activeSite.code} · ${activeSite.name}` : 'this site'}, or configure manually under Sites, Warehouses & Buildings.`}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {permissions.canEditLayout && selectedSiteId && (
            <button
              type="button"
              disabled={initializingFloor}
              onClick={handleQuickInit}
              data-testid="btn-viewer2d-quick-init-floor"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {initializingFloor
                ? language === 'id'
                  ? 'Membuat Lantai Dasar...'
                  : 'Creating Ground Floor...'
                : language === 'id'
                  ? 'Buat Warehouse & Lantai Dasar (50×35m)'
                  : 'Create Default Warehouse & Ground Floor (50×35m)'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveModule('facilities')}
            data-testid="btn-viewer2d-open-facilities-empty"
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
          >
            {language === 'id' ? 'Buka Facility Management' : 'Open Facility Management'}
          </button>
        </div>
      </div>
    );
  }

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    didPanRef.current = false;
    pendingPointerRef.current = null;
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panRef.current.x,
      origPanY: panRef.current.y,
      moved: false,
    };
    setIsPanning(true);
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (svg && cursorReadoutRef.current) {
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left - panRef.current.x) / (PX_PER_METER * zoomRef.current);
      const my = (e.clientY - rect.top - panRef.current.y) / (PX_PER_METER * zoomRef.current);
      cursorReadoutRef.current.textContent = `XY: ${mx.toFixed(2)} m, ${my.toFixed(2)} m`;
    }

    const drag = panDragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
      didPanRef.current = true;
    }

    pendingPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const activeDrag = panDragRef.current;
        const ptr = pendingPointerRef.current;
        if (!activeDrag || !ptr) return;
        const nextX = activeDrag.origPanX + (ptr.clientX - activeDrag.startX);
        const nextY = activeDrag.origPanY + (ptr.clientY - activeDrag.startY);
        setPan((prev) => (prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }));
      });
    }
  };

  const handleMouseUp = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const drag = panDragRef.current;
    const ptr = pendingPointerRef.current;
    if (drag && ptr && drag.moved) {
      const nextX = drag.origPanX + (ptr.clientX - drag.startX);
      const nextY = drag.origPanY + (ptr.clientY - drag.startY);
      setPan((prev) => (prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }));
    }
    panDragRef.current = null;
    pendingPointerRef.current = null;
    setIsPanning(false);
  };

  const handleTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length >= 2) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      panDragRef.current = null;
      pendingPointerRef.current = null;
      setIsPanning(false);
      didPanRef.current = true;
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
    if (e.touches.length !== 1) return;
    touchPinchRef.current = null;
    const touch = e.touches[0];
    didPanRef.current = false;
    pendingPointerRef.current = null;
    panDragRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      origPanX: panRef.current.x,
      origPanY: panRef.current.y,
      moved: false,
    };
    setIsPanning(true);
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length >= 2) {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (!touchPinchRef.current) {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        panDragRef.current = null;
        pendingPointerRef.current = null;
        setIsPanning(false);
        didPanRef.current = true;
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
    if (e.touches.length !== 1 || touchPinchRef.current) return;
    const drag = panDragRef.current;
    if (!drag) return;
    const touch = e.touches[0];
    const dx = touch.clientX - drag.startX;
    const dy = touch.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
      didPanRef.current = true;
    }
    pendingPointerRef.current = { clientX: touch.clientX, clientY: touch.clientY };
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const activeDrag = panDragRef.current;
        const ptr = pendingPointerRef.current;
        if (!activeDrag || !ptr) return;
        const nextX = activeDrag.origPanX + (ptr.clientX - activeDrag.startX);
        const nextY = activeDrag.origPanY + (ptr.clientY - activeDrag.startY);
        panRef.current = { x: nextX, y: nextY };
        setPan((prev) => (prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }));
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<SVGSVGElement>) => {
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
    if (e.touches.length === 1 && touchPinchRef.current) {
      // Smoothly transition from 2-finger pinch to 1-finger pan without jumping or triggering click
      touchPinchRef.current = null;
      didPanRef.current = true;
      const remaining = e.touches[0];
      pendingPointerRef.current = null;
      panDragRef.current = {
        startX: remaining.clientX,
        startY: remaining.clientY,
        origPanX: panRef.current.x,
        origPanY: panRef.current.y,
        moved: true,
      };
      setIsPanning(true);
      return;
    }
    touchPinchRef.current = null;
    handleMouseUp();
  };

  const handleObjectClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (didPanRef.current) {
      didPanRef.current = false;
      return;
    }
    setSelectedId((prev) => (prev === id ? null : id));
  };

  const handleBackgroundClick = () => {
    if (didPanRef.current) {
      didPanRef.current = false;
      return;
    }
    setSelectedId(null);
  };

  const heightClass = isFullscreen
    ? 'fixed inset-0 z-50 h-screen'
    : simulationOverride?.embedded
      ? 'h-full min-h-[480px] lg:min-h-0'
      : 'h-[calc(100dvh-56px)] min-h-[540px]';

  const utilizationPct =
    breakdown && breakdown.totalPP > 0
      ? Math.round((breakdown.occupiedPP / breakdown.totalPP) * 100)
      : 0;

  return (
    <div
      data-testid={simulationOverride ? 'simulation-viewer-2d-root' : 'viewer-2d-root'}
      className={`flex flex-col ${heightClass} bg-slate-100 select-none`}
    >
      {simulationOverride?.bannerLabel && (
        <div
          data-testid="simulation-viewer-2d-banner"
          className="bg-amber-50 border-b border-amber-200 px-3 py-1 flex items-center justify-between gap-2 text-[11px] text-amber-950 shrink-0"
        >
          <span className="font-medium truncate">{simulationOverride.bannerLabel}</span>
          <span className="font-mono text-[10px] text-amber-800 whitespace-nowrap">
            {language === 'id' ? 'Pratinjau 2D Simulasi' : 'Simulation 2D Preview'}
          </span>
        </div>
      )}
      {/* Top Read-Only Viewer Toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex flex-nowrap lg:flex-wrap items-center justify-between gap-2 overflow-x-auto shrink-0">
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-2 shrink-0">
          <div
            data-testid="viewer-2d-readonly-badge"
            className="px-2.5 py-1 rounded bg-slate-900 text-white text-xs font-medium flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5 text-emerald-400" />
            <span>{t(language, 'viewer2DTitle')}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
              {t(language, 'viewer2DReadOnly')}
            </span>
          </div>

          <span className="h-4 w-px bg-slate-200" />

          {/* Color Mode Switcher */}
          <div className="flex items-center gap-1 text-xs">
            <span className="text-slate-500 text-[11px] mr-0.5">{t(language, 'viewer2DColor')}</span>
            {([
              { mode: 'realistic', key: 'colorModeRealistic' },
              { mode: 'status', key: 'colorModeStatus' },
              { mode: 'customer', key: 'colorModeCustomer' },
              { mode: 'category', key: 'colorModeCategory' },
            ] as const).map(({ mode, key }) => (
              <button
                key={mode}
                type="button"
                data-testid={`viewer-2d-color-${mode}`}
                onClick={() => setColorMode(mode)}
                className={`px-2 py-1 rounded text-xs font-medium border ${
                  colorMode === mode
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t(language, key)}
              </button>
            ))}
          </div>

          <span className="h-4 w-px bg-slate-200" />

          {/* Display Toggles */}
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
            onClick={() => setShowDimensions((d) => !d)}
            className={`px-2 py-1 rounded text-xs border ${
              showDimensions ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            {t(language, 'btnDims')}
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((l) => !l)}
            className={`px-2 py-1 rounded text-xs border ${
              showLabels ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            {t(language, 'btnLabels')}
          </button>
          <button
            type="button"
            onClick={() => setShowLocks((l) => !l)}
            className={`px-2 py-1 rounded text-xs flex items-center gap-1 border ${
              showLocks ? 'bg-slate-100 border-slate-300 text-slate-900' : 'border-transparent text-slate-500'
            }`}
          >
            <Lock className="w-3 h-3" />
            <span>{t(language, 'btnLocks')}</span>
          </button>
        </div>

        {/* Right Actions: Zoom, Export, Mode Switchers */}
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-1.5 shrink-0">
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
            aria-label={t(language, 'btnFit')}
            title={t(language, 'btnFit')}
            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{t(language, 'btnFit')}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            aria-label="Toggle Fullscreen"
            className="p-1.5 rounded border border-slate-200 hover:bg-slate-50"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => exportSvgElement(svgRef.current, `WH360_2D_${floor.name.replace(/\s+/g, '_')}.svg`)}
            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={() => exportSvgAsPng(svgRef.current, `WH360_2D_${floor.name.replace(/\s+/g, '_')}.png`)}
            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-50"
          >
            PNG
          </button>

          {canOpenEditor && (
            <button
              type="button"
              onClick={() =>
                simulationOverride ? simulationOverride.onOpenEditor() : setActiveModule('layout_editor')
              }
              className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white hover:bg-slate-50 flex items-center gap-1"
            >
              <PencilRuler className="w-3.5 h-3.5" />
              <span>{t(language, 'btnEditLayout')}</span>
            </button>
          )}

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

      {/* Category Filter Strip */}
      <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex flex-nowrap lg:flex-wrap items-center justify-between gap-2 overflow-x-auto shrink-0">
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-1.5 text-[11px] shrink-0">
          <span className="text-slate-500 font-medium whitespace-nowrap">{t(language, 'viewer2DLayers')}</span>
          {OBJECT_CATEGORIES.map((cat) => {
            const hidden = Boolean(hiddenCategories[cat]);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setHiddenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap transition-colors ${
                  hidden
                    ? 'bg-white border-slate-200 text-slate-400 line-through'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {getCategoryLabel(cat, language)}
              </button>
            );
          })}
        </div>
        <div className="hidden lg:flex text-[11px] text-slate-500 items-center gap-1.5 shrink-0">
          <Hand className="w-3.5 h-3.5 text-slate-400" />
          <span>{t(language, 'viewer2DNavHint')}</span>
        </div>
      </div>

      {/* Main 2-Pane Read-Only Workspace */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {/* CENTER: Read-Only Top-Down 2D Floor Plan Canvas */}
        <div className="flex-1 min-w-0 relative bg-white overflow-hidden">
          {!summaryPanelOpen && (
            <button
              type="button"
              data-testid="viewer2d-show-summary-btn"
              onClick={() => setSummaryPanelOpen(true)}
              aria-label={language === 'id' ? 'Tampilkan panel Ringkasan Lantai' : 'Show Floor Summary panel'}
              className="absolute right-2.5 top-2.5 z-20 px-2.5 py-1.5 rounded-lg bg-white/95 border border-slate-300 shadow-md text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 backdrop-blur-sm"
            >
              <PanelRightOpen className="w-3.5 h-3.5 text-emerald-600" />
              <span>{language === 'id' ? 'Ringkasan' : 'Summary'}</span>
            </button>
          )}

          {!summaryPanelOpen && selectedItem && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 bg-slate-900/95 text-white px-3 py-2 rounded-lg shadow-lg flex items-center gap-2.5 text-xs max-w-[92%]">
              <span className="font-medium truncate">{selectedItem.obj.name}</span>
              <span className="font-mono text-[11px] text-emerald-300 shrink-0">
                {selectedItem.area.toFixed(1)} m²
              </span>
              <button
                type="button"
                onClick={() => setSummaryPanelOpen(true)}
                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium shrink-0"
              >
                {language === 'id' ? 'Detail' : 'Inspect'}
              </button>
            </div>
          )}

          <svg
            ref={svgRef}
            data-testid="viewer-2d-canvas"
            data-zoom={zoom.toFixed(3)}
            className={`w-full h-full bg-white touch-none ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onClick={handleBackgroundClick}
          >
            <defs>
              <pattern
                id="viewer2d-grid-1m"
                width={PX_PER_METER * zoom}
                height={PX_PER_METER * zoom}
                patternUnits="userSpaceOnUse"
                x={pan.x}
                y={pan.y}
              >
                <path
                  d={`M ${PX_PER_METER * zoom} 0 L 0 0 0 ${PX_PER_METER * zoom}`}
                  fill="none"
                  stroke="#eef2f6"
                  strokeWidth="0.7"
                />
              </pattern>
              <pattern
                id="viewer2d-grid-5m"
                width={PX_PER_METER * 5 * zoom}
                height={PX_PER_METER * 5 * zoom}
                patternUnits="userSpaceOnUse"
                x={pan.x}
                y={pan.y}
              >
                <rect width={PX_PER_METER * 5 * zoom} height={PX_PER_METER * 5 * zoom} fill="url(#viewer2d-grid-1m)" />
                <path
                  d={`M ${PX_PER_METER * 5 * zoom} 0 L 0 0 0 ${PX_PER_METER * 5 * zoom}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />
              </pattern>
              <WarehouseSvgPatterns idPrefix="v2d-" />
            </defs>

            {showGrid && <rect width="100%" height="100%" fill="url(#viewer2d-grid-5m)" />}

            <g
              data-testid="viewer-2d-transform-group"
              transform={`translate(${pan.x}, ${pan.y}) scale(${PX_PER_METER * zoom})`}
            >
              {/* Building Floor Footprint with subtle concrete expansion joints */}
              <polygon
                points={boundaryPointsStr}
                fill="url(#v2d-wh-pat-concrete-floor)"
                stroke="#0f172a"
                strokeWidth={0.44 / zoom}
              />

              {/* Floor Boundary Dimension Labels */}
              {showDimensions &&
                floor.boundary.map((pt, idx) => {
                  const next = floor.boundary[(idx + 1) % floor.boundary.length];
                  const len = Math.hypot(next[0] - pt[0], next[1] - pt[1]);
                  const mx = (pt[0] + next[0]) / 2;
                  const my = (pt[1] + next[1]) / 2;
                  return (
                    <text
                      key={`vdim-${idx}`}
                      x={mx}
                      y={my - 0.55}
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

              {/* Read-Only Floor Objects */}
              {visibleItems.map((item) => {
                const {
                  obj,
                  category,
                  pointsStr,
                  clearanceStr,
                  area,
                  minX,
                  maxX,
                  minY,
                  maxY,
                  fontSize,
                  labelText,
                  badgeX,
                  badgeY,
                  badgeScale,
                } = item;
                const colors = getObjectColors(obj, category);
                const archStyle = getArchitecturalStyle2D(obj.objectType);
                const statusColor = STATUS_COLORS[obj.status] || STATUS_COLORS.available;
                const isSelected = selectedId === obj.id;
                const isCustomerZone = obj.objectType === 'customer_area';
                const isTinyColumn = obj.objectType.startsWith('column_') && Math.max(obj.length, obj.width) <= 1.2;
                const matchesSearch =
                  searchTerm.trim().length > 0 &&
                  obj.name.toLowerCase().includes(searchTerm.trim().toLowerCase());

                return (
                  <g
                    key={obj.id}
                    data-testid={`viewer-2d-obj-${obj.id}`}
                    data-object-name={obj.name}
                    onClick={(e) => handleObjectClick(e, obj.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    {clearanceStr && (
                      <polygon
                        points={clearanceStr}
                        fill="rgba(234, 88, 12, 0.08)"
                        stroke="#f97316"
                        strokeDasharray="0.2 0.2"
                        strokeWidth={0.08}
                      />
                    )}
                    <polygon
                      points={pointsStr}
                      fill={colors.fill}
                      fillOpacity={isCustomerZone ? 0.42 : colorMode === 'realistic' ? 0.94 : 1}
                      stroke={isSelected ? '#0f172a' : matchesSearch ? '#059669' : colors.stroke}
                      strokeWidth={isSelected ? 0.34 : isCustomerZone ? 0.22 : matchesSearch ? 0.26 : 0.14}
                      strokeDasharray={isCustomerZone && !isSelected ? '0.7 0.35' : undefined}
                    />
                    {!isCustomerZone &&
                    colorMode === 'realistic' &&
                    (obj.objectType === 'floor_stacking' || obj.objectType === 'nestainer') ? (
                      <StorageOccupancyFill2D
                        obj={obj}
                        polyPointsStr={pointsStr}
                        minX={minX}
                        maxX={maxX}
                        minY={minY}
                        maxY={maxY}
                        area={area}
                        idPrefix="v2d-"
                        patternOpacity={archStyle.patternOpacity ?? 0.9}
                      />
                    ) : !isCustomerZone && archStyle.patternId ? (
                      <polygon
                        points={pointsStr}
                        fill={`url(#v2d-${archStyle.patternId})`}
                        fillOpacity={colorMode === 'realistic' ? (archStyle.patternOpacity ?? 0.85) : 0.4}
                        pointerEvents="none"
                      />
                    ) : null}
                    <ObjectArchitecturalDetails2D
                      obj={obj}
                      statusAccent={colorMode === 'realistic' ? statusColor.stroke : undefined}
                      idPrefix="v2d-"
                    />
                    {showLabels && isCustomerZone ? (
                      <text
                        x={minX + 0.45}
                        y={minY + 0.95}
                        fontSize={Math.min(0.92, Math.max(0.5, fontSize * 0.85))}
                        textAnchor="start"
                        dominantBaseline="central"
                        fill="#0f172a"
                        stroke="rgba(255,255,255,0.94)"
                        strokeWidth={0.28}
                        paintOrder="stroke"
                        fontWeight="700"
                        pointerEvents="none"
                      >
                        {obj.name} ({area.toFixed(0)} m²)
                      </text>
                    ) : !isTinyColumn ? (
                      <>
                        {showLabels && (
                          <text
                            x={obj.x}
                            y={obj.y}
                            fontSize={fontSize}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#0f172a"
                            stroke="rgba(255,255,255,0.92)"
                            strokeWidth={0.26}
                            paintOrder="stroke"
                            fontWeight="600"
                            pointerEvents="none"
                          >
                            {labelText}
                          </text>
                        )}
                        {showDimensions && Math.min(obj.length, obj.width) >= 2.2 && (
                          <text
                            x={obj.x}
                            y={obj.y + 1.15}
                            fontSize={0.68}
                            textAnchor="middle"
                            fill="#334155"
                            stroke="rgba(255,255,255,0.92)"
                            strokeWidth={0.22}
                            paintOrder="stroke"
                            fontFamily="JetBrains Mono, monospace"
                            pointerEvents="none"
                          >
                            {obj.length}×{obj.width}m ({area.toFixed(1)}m²)
                          </text>
                        )}
                      </>
                    ) : null}
                    {showLocks && obj.locked && (
                      <g
                        transform={`translate(${badgeX}, ${badgeY}) scale(${badgeScale})`}
                        pointerEvents="none"
                      >
                        <circle cx={0} cy={0} r={0.5} fill="#fef3c7" stroke="#d97706" strokeWidth={0.08} />
                        <path
                          d="M -0.16 -0.05 V -0.18 A 0.16 0.16 0 0 1 0.16 -0.18 V -0.05"
                          fill="none"
                          stroke="#b45309"
                          strokeWidth={0.08}
                          strokeLinecap="round"
                        />
                        <rect x={-0.22} y={-0.05} width={0.44} height={0.32} rx={0.06} fill="#d97706" />
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Mobile Backdrop when Right Summary Drawer is open */}
        {summaryPanelOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSummaryPanelOpen(false)}
            className="lg:hidden absolute inset-0 z-20 bg-slate-950/30"
          />
        )}

        {/* RIGHT PANEL: Strictly Read-Only Inspector, KPIs & Legend (Collapsible to right) */}
        {summaryPanelOpen && (
          <aside
            data-testid="viewer-2d-summary-panel"
            className="absolute inset-y-0 right-0 z-30 lg:static lg:z-auto w-[min(20.5rem,88vw)] lg:w-80 bg-white border-l border-slate-200 flex flex-col shrink-0 overflow-hidden shadow-2xl lg:shadow-none"
          >
            <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
              <span className="text-xs font-semibold text-slate-800 truncate">
                {floor.name} — {t(language, 'viewer2DSummary')}
              </span>
              <button
                type="button"
                data-testid="viewer2d-hide-summary-btn"
                onClick={() => setSummaryPanelOpen(false)}
                title={language === 'id' ? 'Sembunyikan ke kanan' : 'Hide summary to right'}
                aria-label={language === 'id' ? 'Sembunyikan panel Ringkasan ke kanan' : 'Hide Floor Summary panel to right'}
                className="p-1 rounded border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
              >
                <PanelRightClose className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label={t(language, 'viewer2DSearchPlaceholder')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t(language, 'viewer2DSearchPlaceholder')}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none focus:border-slate-400"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 text-xs space-y-4">
            {selectedItem ? (
              <div data-testid="viewer-2d-inspector" className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{selectedItem.obj.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {getCategoryLabel(selectedItem.category, language)} · {selectedItem.obj.objectType}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="px-2 py-0.5 text-[11px] border border-slate-200 rounded hover:bg-slate-50 text-slate-600"
                  >
                    {t(language, 'btnClose')}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                      STATUS_BADGE[selectedItem.obj.status] || STATUS_BADGE.available
                    }`}
                  >
                    {getStatusLabel(language, selectedItem.obj.status, true)}
                  </span>
                  {selectedItem.obj.locked && (
                    <span className="px-2 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200 text-[11px] font-medium flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {t(language, 'btnLocked')}
                    </span>
                  )}
                </div>

                <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                  <div className="flex justify-between px-2.5 py-1.5">
                    <span className="text-slate-500">{t(language, 'viewer2DFootprintArea')}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {selectedItem.area.toFixed(2)} m²
                    </span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1.5">
                    <span className="text-slate-500">{t(language, 'viewer2DDimensions')}</span>
                    <span className="font-mono text-slate-800">
                      {selectedItem.obj.length} × {selectedItem.obj.width} × {selectedItem.obj.height} m
                    </span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1.5">
                    <span className="text-slate-500">{t(language, 'viewer2DVolume')}</span>
                    <span className="font-mono text-slate-800">
                      {(selectedItem.area * selectedItem.obj.height).toFixed(1)} m³
                    </span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1.5">
                    <span className="text-slate-500">{t(language, 'viewer2DCoordinates')}</span>
                    <span className="font-mono text-slate-800">
                      {selectedItem.obj.x}m, {selectedItem.obj.y}m, {selectedItem.obj.z}m
                    </span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1.5">
                    <span className="text-slate-500">{t(language, 'assignedCustomer')}</span>
                    <span className="font-medium text-slate-800 text-right">
                      {selectedItem.obj.customerId
                        ? customerNameMap.get(selectedItem.obj.customerId) || selectedItem.obj.customerId
                        : t(language, 'unassignedShared')}
                    </span>
                  </div>
                </div>

                {/* Read-only Storage Metrics if applicable */}
                {selectedItem.obj.properties.spr && (() => {
                  const m = calculateSprRackMetrics(selectedItem.obj);
                  return (
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">{t(language, 'sprConfigTitle')}</div>
                      <div className="font-mono text-[11px] text-slate-700 flex justify-between">
                        <span>{selectedItem.obj.properties.spr.bays} bays × {selectedItem.obj.properties.spr.levels} levels</span>
                        <span>{selectedItem.obj.properties.spr.rackType}</span>
                      </div>
                      <div className="font-mono text-[11px] flex justify-between pt-1 border-t border-slate-200">
                        <span>{t(language, 'totalShort')}: {m.totalPP} PP</span>
                        <span className="text-emerald-700 font-semibold">{t(language, 'availShort')}: {m.availablePP} PP</span>
                      </div>
                    </div>
                  );
                })()}

                {selectedItem.obj.properties.mezzanine && (() => {
                  const m = calculateMezzanineMetrics(selectedItem.obj);
                  return (
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">
                        {t(language, 'mezzanineConfigTitle')} ({selectedItem.obj.properties.mezzanine.mezzanineType === 2 ? 'Type 2' : 'Type 1'})
                      </div>
                      <div className="font-mono text-[11px] flex justify-between">
                        <span>{t(language, 'mezzUpperLabel')}: {m.upperFloorArea.toFixed(1)} m²</span>
                        <span>{t(language, 'totalShort')}: {m.totalPP} PP</span>
                      </div>
                    </div>
                  );
                })()}

                {selectedItem.obj.properties.floorStacking && (() => {
                  const m = calculateFloorStackingMetrics(selectedItem.obj, selectedItem.area);
                  return (
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">
                        {t(language, 'floorStackingConfigTitle')} ({selectedItem.obj.properties.floorStacking.stackLayers}L)
                      </div>
                      <div className="font-mono text-[11px] flex justify-between">
                        <span>{t(language, 'totalShort')}: {m.totalPP} PP</span>
                        <span className="text-emerald-700 font-semibold">{t(language, 'availShort')}: {m.availablePP} PP</span>
                      </div>
                    </div>
                  );
                })()}

                {selectedItem.obj.properties.nestainer && (() => {
                  const m = calculateNestainerMetrics(selectedItem.obj);
                  return (
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">Nestainer</div>
                      <div className="font-mono text-[11px] flex justify-between">
                        <span>{t(language, 'totalShort')}: {m.totalPP} PP</span>
                        <span className="text-emerald-700 font-semibold">{t(language, 'availShort')}: {m.availablePP} PP</span>
                      </div>
                    </div>
                  );
                })()}

                {selectedItem.obj.properties.shelving && (() => {
                  const m = calculateShelvingMetrics(selectedItem.obj);
                  return (
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">Steel Shelving</div>
                      <div className="font-mono text-[11px] flex justify-between">
                        <span>{m.shelfCount} shelves · {m.storageVolumeCbm.toFixed(1)} m³</span>
                        <span>Cap: {m.totalCapacityKg} kg</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <>
                {/* Floor Executive Summary */}
                {breakdown && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-900">{floor.name} — {t(language, 'viewer2DSummary')}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2 rounded border border-slate-200 bg-slate-50">
                        <div className="text-[10px] text-slate-500">{t(language, 'viewer2DGrossArea')}</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {breakdown.grossFloorArea.toLocaleString()} m²
                        </div>
                      </div>
                      <div className="p-2 rounded border border-slate-200 bg-slate-50">
                        <div className="text-[10px] text-slate-500">{t(language, 'viewer2DNetUsable')}</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {breakdown.netUsableFloorArea.toLocaleString()} m²
                        </div>
                      </div>
                      <div className="p-2 rounded border border-emerald-200 bg-emerald-50/60">
                        <div className="text-[10px] text-emerald-700">{t(language, 'viewer2DAvailSpace')}</div>
                        <div className="font-mono font-semibold text-emerald-800">
                          {breakdown.commerciallyAvailableArea.toLocaleString()} m²
                        </div>
                      </div>
                      <div className="p-2 rounded border border-slate-200 bg-slate-50">
                        <div className="text-[10px] text-slate-500">{t(language, 'viewer2DPalletPos')}</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {breakdown.availablePP.toLocaleString()} / {breakdown.totalPP.toLocaleString()} PP
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
                      <span>{t(language, 'viewer2DOccupancyRate')}</span>
                      <span className="font-mono font-semibold">{utilizationPct}%</span>
                    </div>
                  </div>
                )}

                {/* Active Color Legend */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200">
                  <div className="font-semibold text-slate-900">
                    {t(language, 'viewer2DLegend')} (
                    {colorMode === 'realistic'
                      ? t(language, 'colorModeRealistic')
                      : colorMode === 'status'
                        ? t(language, 'colorModeStatus')
                        : colorMode === 'customer'
                          ? t(language, 'colorModeCustomer')
                          : t(language, 'colorModeCategory')}
                    )
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {colorMode === 'realistic' &&
                      [
                        { fill: '#e6eef8', stroke: '#ea580c', label: language === 'id' ? 'Rak SPR / Array' : 'SPR / Array Racks' },
                        { fill: '#e6cfa8', stroke: '#92400e', label: 'Floor Stacking' },
                        { fill: '#bae6fd', stroke: '#0369a1', label: 'Nestainer' },
                        { fill: '#dde5f0', stroke: '#eab308', label: 'Mezzanine' },
                        { fill: '#dbe3ec', stroke: '#eab308', label: language === 'id' ? 'Lorong MHE' : 'MHE Aisles' },
                        { fill: '#dcfce7', stroke: '#15803d', label: language === 'id' ? 'Pejalan Kaki' : 'Pedestrian' },
                        { fill: '#dbeafe', stroke: '#1d4ed8', label: 'Staging / Dock' },
                        { fill: '#e0f2fe', stroke: '#0284c7', label: language === 'id' ? 'Kantor / Ruang AC' : 'Office / AC Room' },
                      ].map((entry) => (
                        <div key={entry.label} className="flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-sm border shrink-0"
                            style={{ backgroundColor: entry.fill, borderColor: entry.stroke }}
                          />
                          <span className="truncate text-slate-700">{entry.label}</span>
                        </div>
                      ))}
                    {colorMode === 'status' &&
                      (Object.keys(STATUS_COLORS) as ObjectStatus[]).map((st) => (
                        <div key={st} className="flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-sm border shrink-0"
                            style={{
                              backgroundColor: STATUS_COLORS[st].fill,
                              borderColor: STATUS_COLORS[st].stroke,
                            }}
                          />
                          <span className="text-slate-700">{getStatusLabel(language, st, true)}</span>
                        </div>
                      ))}
                    {colorMode === 'category' &&
                      OBJECT_CATEGORIES.map((cat) => (
                        <div key={cat} className="flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-sm border shrink-0"
                            style={{
                              backgroundColor: CATEGORY_COLORS[cat]?.fill,
                              borderColor: CATEGORY_COLORS[cat]?.stroke,
                            }}
                          />
                          <span className="truncate text-slate-700">{getCategoryLabel(cat, language)}</span>
                        </div>
                      ))}
                    {colorMode === 'customer' && (
                      <>
                        {Array.from(customerColorMap.entries()).map(([cid, info]) => (
                          <div key={cid} className="flex items-center gap-1.5 col-span-2">
                            <span
                              className="w-3 h-3 rounded-sm border shrink-0"
                              style={{ backgroundColor: info.fill, borderColor: info.stroke }}
                            />
                            <span className="truncate text-slate-700">{info.label}</span>
                          </div>
                        ))}
                        <div className="flex items-center gap-1.5 col-span-2">
                          <span
                            className="w-3 h-3 rounded-sm border shrink-0"
                            style={{ backgroundColor: 'rgba(148, 163, 184, 0.22)', borderColor: '#64748b' }}
                          />
                          <span className="text-slate-600">{t(language, 'unassignedShared')}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Clickable Grouped Floor Object Directory */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {t(language, 'viewer2DFloorObjects')} ({filteredDirectory.length})
                    </span>
                    {groupedDirectory.length > 0 && !hasActiveSearch ? (
                      <button
                        type="button"
                        data-testid="viewer-2d-toggle-all-groups"
                        onClick={() =>
                          setExpandedGroups(
                            allGroupsExpanded ? new Set() : new Set(groupedDirectory.map((g) => g.groupKey))
                          )
                        }
                        className="text-[10px] font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
                      >
                        {allGroupsExpanded
                          ? language === 'id'
                            ? 'Tutup Semua'
                            : 'Collapse All'
                          : language === 'id'
                            ? 'Buka Semua'
                            : 'Expand All'}
                      </button>
                    ) : (
                      <span className="text-[10px] text-slate-400">{t(language, 'viewer2DClickInspect')}</span>
                    )}
                  </div>
                  <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
                    {groupedDirectory.map((group) => {
                      const isExpanded = hasActiveSearch || expandedGroups.has(group.groupKey);
                      const swatchStyle = getArchitecturalStyle2D(group.groupKey as LayoutObject['objectType']);
                      return (
                        <div
                          key={group.groupKey}
                          data-testid={`viewer-2d-group-${group.groupKey}`}
                          className="rounded border border-slate-200 bg-white overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            data-testid={`viewer-2d-group-toggle-${group.groupKey}`}
                            onClick={() => setExpandedGroups((prev) => toggleGroupKey(prev, group.groupKey))}
                            className="w-full text-left px-2 py-1.5 hover:bg-slate-50 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              )}
                              <span
                                className="w-2.5 h-2.5 rounded-sm border shrink-0"
                                style={{ backgroundColor: swatchStyle.fill, borderColor: swatchStyle.stroke }}
                              />
                              <span className="truncate text-slate-800 font-medium">{group.label}</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] shrink-0">
                                {group.count}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 shrink-0">
                              {group.totalArea.toFixed(0)}m²
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="border-t border-slate-100 bg-slate-50/60 divide-y divide-slate-100">
                              {group.items.map(({ obj, area }) => (
                                <button
                                  key={obj.id}
                                  type="button"
                                  data-testid={`viewer-2d-dir-${obj.id}`}
                                  onClick={() => setSelectedId(obj.id)}
                                  className="w-full text-left pl-6 pr-2 py-1.5 hover:bg-emerald-50/70 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="truncate text-slate-700 font-medium">{obj.name}</span>
                                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                    {area.toFixed(1)}m²
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Read-Only Status Bar */}
      <footer className="bg-slate-900 text-slate-200 px-3 py-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <span ref={cursorReadoutRef} data-testid="viewer-2d-xy">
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
          <span className="text-emerald-400">{t(language, 'viewer2DModeFooter')}</span>
          <span>{visibleItems.length} {t(language, 'viewer2DObjectsCount')}</span>
          <span>{Math.round(zoom * 100)}%</span>
        </div>
      </footer>
    </div>
  );
};

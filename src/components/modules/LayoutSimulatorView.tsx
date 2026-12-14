import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Map as MapIcon,
  PencilRuler,
  Plus,
  RefreshCw,
  Rocket,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/translations';
import { LayoutObject, LayoutSimulation, Point2D, SimulationStatus } from '../../types/warehouse';
import {
  buildSimulatedFloorAndObjects,
  cloneSimulationSnapshot,
  computeSimulationComparison,
  findBaseFloorForSimulation,
  popSimulationRedo,
  popSimulationUndo,
  pushSimulationHistory,
  SimulationHistoryMap,
} from '../../utils/layoutSimulation';
import { upsertById } from '../../utils/floorHistory';
import { formatCloudSyncError } from '../../utils/simulationSyncCache';
import { filterByPortfolioSite } from '../../utils/workspaceScope';
import { LayoutEditor2D } from '../editor/LayoutEditor2D';
import { WarehouseViewer2D } from '../viewer2d/WarehouseViewer2D';
import { WarehouseViewer3D } from '../viewer3d/WarehouseViewer3D';

type SimulatorTab = 'editor_2d' | 'view_2d' | 'view_3d';

const STATUS_OPTIONS: Array<{ value: SimulationStatus; labelKey: string; textClass: string }> = [
  { value: 'draft', labelKey: 'simStatusDraft', textClass: 'text-slate-700' },
  { value: 'presented', labelKey: 'simStatusPresented', textClass: 'text-blue-700' },
  { value: 'ready_to_apply', labelKey: 'simStatusReady', textClass: 'text-amber-700' },
  { value: 'applied', labelKey: 'simStatusApplied', textClass: 'text-emerald-700' },
  { value: 'archived', labelKey: 'simStatusArchived', textClass: 'text-slate-500' },
];

function formatSignedDelta(value: number, suffix = ''): string {
  const rounded = Number.isInteger(value) ? value : Number(value.toFixed(1));
  if (rounded > 0) return `+${rounded.toLocaleString()}${suffix}`;
  if (rounded < 0) return `${rounded.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

export const LayoutSimulatorView: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    buildings,
    floors,
    layoutObjects,
    allocations,
    mhePresets,
    salesOpportunities,
    layoutSimulations,
    selectedSimulationId,
    setSelectedSimulationId,
    selectedSiteId,
    selectedFloorId,
    portfolioSiteFilter,
    permissions,
    authResolved,
    dbState,
    workspaceAccessMode,
    cloudSyncStatus,
    cloudSyncError,
    unsyncedSimulationIds,
    loginWithGoogle,
    createSimulationFromLiveFloor,
    mutateLayoutSimulation,
    deleteLayoutSimulation,
    promoteSimulationToLive,
    flushPendingLayoutWrites,
    retrySimulationSync,
    syncSimulationsFromCloud,
  } = useApp();

  const [activeTab, setActiveTab] = useState<SimulatorTab>('editor_2d');
  const [showDetails, setShowDetails] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [simHistoryMap, setSimHistoryMap] = useState<SimulationHistoryMap>({});
  const simHistoryRef = useRef<SimulationHistoryMap>({});
  const lastPropUndoAtRef = useRef<Map<string, number>>(new Map());
  const [simBoundaryLockedMap, setSimBoundaryLockedMap] = useState<Record<string, boolean>>({});

  // Keep fresh ref to avoid stale closures on rapid CAD edits
  const simulationsRef = useRef(layoutSimulations);
  simulationsRef.current = layoutSimulations;

  // Modals & toast notice
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);
  const [dismissedErrorText, setDismissedErrorText] = useState<string | null>(null);

  // Create Simulation modal form state
  const [createSiteId, setCreateSiteId] = useState(
    portfolioSiteFilter !== 'ALL' ? portfolioSiteFilter : selectedSiteId || sites[0]?.id || ''
  );
  const [createWarehouseId, setCreateWarehouseId] = useState('');
  const [createFloorId, setCreateFloorId] = useState('');
  const [createName, setCreateName] = useState('');
  const [createProspect, setCreateProspect] = useState('');
  const [createPeriod, setCreatePeriod] = useState('2027 Q1');
  const [createOppId, setCreateOppId] = useState('');
  const [createNotes, setCreateNotes] = useState('');

  // Filtered simulations respecting global site portfolio filter
  const visibleSimulations = useMemo(
    () => filterByPortfolioSite(layoutSimulations, portfolioSiteFilter),
    [layoutSimulations, portfolioSiteFilter]
  );

  // Resolve active simulation (falls back to first visible simulation)
  const activeSim = useMemo(() => {
    if (visibleSimulations.length === 0) return null;
    return (
      visibleSimulations.find((s) => s.id === selectedSimulationId) ||
      visibleSimulations[0]
    );
  }, [visibleSimulations, selectedSimulationId]);

  useEffect(() => {
    if (activeSim && activeSim.id !== selectedSimulationId) {
      setSelectedSimulationId(activeSim.id);
    }
  }, [activeSim, selectedSimulationId, setSelectedSimulationId]);

  useEffect(() => {
    return () => {
      void flushPendingLayoutWrites();
    };
  }, [flushPendingLayoutWrites]);

  useEffect(() => {
    if (!noticeMsg) return;
    const timer = window.setTimeout(() => setNoticeMsg(null), 4000);
    return () => window.clearTimeout(timer);
  }, [noticeMsg]);

  const baseFloor = useMemo(() => {
    if (!activeSim) return undefined;
    return findBaseFloorForSimulation(activeSim, floors);
  }, [activeSim, floors]);

  const effectiveBoundaryLocked = useMemo(() => {
    if (!activeSim || !baseFloor) return true;
    const override = simBoundaryLockedMap[activeSim.id];
    return typeof override === 'boolean' ? override : Boolean(baseFloor.boundaryLocked);
  }, [activeSim, baseFloor, simBoundaryLockedMap]);

  const simulatedData = useMemo(() => {
    if (!activeSim || !baseFloor) return null;
    const built = buildSimulatedFloorAndObjects(activeSim, baseFloor);
    const simFloor = {
      ...built.simFloor,
      boundaryLocked: effectiveBoundaryLocked,
    };
    const buildingFloors = floors
      .filter((f) => f.buildingId === baseFloor.buildingId)
      .map((f) => (f.id === simFloor.id ? simFloor : f));
    return {
      simFloor,
      simObjects: built.simObjects,
      buildingFloors: buildingFloors.length > 0 ? buildingFloors : [simFloor],
    };
  }, [activeSim, baseFloor, effectiveBoundaryLocked, floors]);

  const comparison = useMemo(() => {
    if (!activeSim || !baseFloor) return null;
    return computeSimulationComparison({
      simulation: activeSim,
      baseFloor,
      liveObjects: layoutObjects,
      allocations,
      mhePresets,
    });
  }, [activeSim, baseFloor, layoutObjects, allocations, mhePresets]);

  // Helper to pre-populate Create Modal selectors cleanly
  const openCreateModal = useCallback(() => {
    const prefSiteId =
      portfolioSiteFilter !== 'ALL' ? portfolioSiteFilter : selectedSiteId || sites[0]?.id || '';
    const siteWhs = warehouses.filter((w) => w.siteId === prefSiteId);
    const prefWh = siteWhs[0] || warehouses[0];
    const whFloors = floors.filter((f) => f.warehouseId === prefWh?.id);
    const matchedLiveFloor =
      floors.find((f) => f.id === selectedFloorId && f.siteId === prefSiteId) ||
      whFloors[0] ||
      floors.find((f) => f.siteId === prefSiteId) ||
      floors[0];
    const siteCode = sites.find((s) => s.id === (matchedLiveFloor?.siteId || prefSiteId))?.code || 'WH';

    setCreateSiteId(matchedLiveFloor?.siteId || prefSiteId);
    setCreateWarehouseId(matchedLiveFloor?.warehouseId || prefWh?.id || '');
    setCreateFloorId(matchedLiveFloor?.id || '');
    setCreateName(`${siteCode} Project 2027`);
    setCreateProspect('');
    setCreatePeriod('2027 Q1');
    setCreateOppId('');
    setCreateNotes('');
    setShowCreateModal(true);
  }, [portfolioSiteFilter, selectedSiteId, sites, warehouses, floors, selectedFloorId]);

  const createModalWarehouses = useMemo(
    () => warehouses.filter((w) => w.siteId === createSiteId),
    [warehouses, createSiteId]
  );

  const createModalFloors = useMemo(
    () => floors.filter((f) => f.warehouseId === createWarehouseId),
    [floors, createWarehouseId]
  );

  // Sync warehouse / floor selectors inside Create Modal when parent changes
  useEffect(() => {
    if (!showCreateModal) return;
    if (!createModalWarehouses.some((w) => w.id === createWarehouseId)) {
      setCreateWarehouseId(createModalWarehouses[0]?.id || '');
    }
  }, [showCreateModal, createModalWarehouses, createWarehouseId]);

  useEffect(() => {
    if (!showCreateModal) return;
    if (!createModalFloors.some((f) => f.id === createFloorId)) {
      setCreateFloorId(createModalFloors[0]?.id || '');
    }
  }, [showCreateModal, createModalFloors, createFloorId]);

  const handleOppLinkChange = (oppId: string) => {
    setCreateOppId(oppId);
    const opp = salesOpportunities.find((o) => o.id === oppId);
    if (!opp) return;
    const siteCode = sites.find((s) => s.id === opp.siteId)?.code || 'WH';
    setCreateSiteId(opp.siteId);
    if (opp.warehouseId) {
      setCreateWarehouseId(opp.warehouseId);
      const flr = floors.find((f) => f.warehouseId === opp.warehouseId) || floors.find((f) => f.siteId === opp.siteId);
      if (flr) setCreateFloorId(flr.id);
    }
    setCreateProspect(opp.prospectName);
    setCreateName(`${siteCode} · ${opp.prospectName}`);
    if (opp.targetStart) setCreatePeriod(opp.targetStart.slice(0, 7));
    if (opp.notes) setCreateNotes(opp.notes);
  };

  const duplicateScenarioKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of visibleSimulations) {
      const k = `${s.name.trim().toLowerCase()}||${s.targetPeriod.trim().toLowerCase()}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const dupes = new Set<string>();
    counts.forEach((c, k) => {
      if (c > 1) dupes.add(k);
    });
    return dupes;
  }, [visibleSimulations]);

  const activeSimUnsynced = Boolean(activeSim && unsyncedSimulationIds.includes(activeSim.id));
  const activeSyncErrorText =
    syncErrorMsg ||
    cloudSyncError ||
    (activeSimUnsynced
      ? language === 'id'
        ? 'Sebagian perubahan simulasi di perangkat ini belum terkirim ke Cloud Firestore.'
        : 'Some simulation changes on this device have not yet synced to Cloud Firestore.'
      : null);

  useEffect(() => {
    if (!activeSyncErrorText) {
      setDismissedErrorText(null);
    }
  }, [activeSyncErrorText]);

  const saveSimulationMutation = useCallback(
    async (
      simId: string,
      updater: (latest: LayoutSimulation) => LayoutSimulation,
      debounceCloudWrite = false
    ) => {
      try {
        await mutateLayoutSimulation(simId, updater, debounceCloudWrite);
        setSyncErrorMsg(null);
      } catch (err) {
        setSyncErrorMsg(formatCloudSyncError(err, language));
        throw err;
      }
    },
    [language, mutateLayoutSimulation]
  );

  const handleManualCloudSync = useCallback(async () => {
    setSyncingNow(true);
    setDismissedErrorText(null);
    try {
      await retrySimulationSync();
      await syncSimulationsFromCloud();
      setSyncErrorMsg(null);
      setNoticeMsg(
        language === 'id'
          ? 'Simulasi tersinkron dengan Cloud Firestore.'
          : 'Simulation synchronized with Cloud Firestore.'
      );
    } catch (err) {
      setSyncErrorMsg(formatCloudSyncError(err, language));
    } finally {
      setSyncingNow(false);
    }
  }, [language, retrySimulationSync, syncSimulationsFromCloud]);

  const switchSimulatorTab = useCallback(
    (nextTab: SimulatorTab) => {
      void flushPendingLayoutWrites().catch(() => {});
      setActiveTab(nextTab);
    },
    [flushPendingLayoutWrites]
  );

  const handleSelectSimulation = useCallback(
    (simId: string) => {
      void flushPendingLayoutWrites().catch(() => {});
      setSelectedSimulationId(simId);
    },
    [flushPendingLayoutWrites, setSelectedSimulationId]
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createFloorId || !permissions.canManageSimulations) return;
    setBusyAction(true);
    setSyncErrorMsg(null);
    try {
      const created = await createSimulationFromLiveFloor({
        floorId: createFloorId,
        name: createName.trim() || 'Project Simulation',
        prospectName: createProspect.trim(),
        targetPeriod: createPeriod.trim() || '2027 Q1',
        notes: createNotes.trim(),
        linkedOpportunityId: createOppId || undefined,
      });
      setSelectedSimulationId(created.id);
      setShowCreateModal(false);
      setActiveTab('editor_2d');
      setNoticeMsg(
        language === 'id'
          ? `Simulasi "${created.name}" siap diedit di sandbox terpisah.`
          : `Simulation "${created.name}" created in isolated sandbox.`
      );
    } catch (err) {
      setSyncErrorMsg(formatCloudSyncError(err, language));
    } finally {
      setBusyAction(false);
    }
  };

  // --- Isolated Simulation Undo/Redo & CAD Mutations ---
  const pushUndoSnapshot = useCallback((simId: string, snapshot: ReturnType<typeof cloneSimulationSnapshot>) => {
    const nextMap = pushSimulationHistory(simHistoryRef.current, simId, snapshot);
    simHistoryRef.current = nextMap;
    setSimHistoryMap(nextMap);
  }, []);

  const canSimUndo = activeSim ? (simHistoryMap[activeSim.id]?.past.length || 0) > 0 : false;
  const canSimRedo = activeSim ? (simHistoryMap[activeSim.id]?.future.length || 0) > 0 : false;

  const handleSimUndo = useCallback(async () => {
    if (!activeSim) return;
    const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
    const currentSnap = cloneSimulationSnapshot(latest);
    const { nextMap, restored } = popSimulationUndo(simHistoryRef.current, latest.id, currentSnap);
    if (!restored) return;
    simHistoryRef.current = nextMap;
    setSimHistoryMap(nextMap);
    lastPropUndoAtRef.current.delete(latest.id);
    await saveSimulationMutation(
      latest.id,
      (curr) => ({
        ...curr,
        simulatedBoundary: restored.boundary,
        simulatedObjects: restored.objects,
      }),
      false
    );
  }, [activeSim, saveSimulationMutation]);

  const handleSimRedo = useCallback(async () => {
    if (!activeSim) return;
    const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
    const currentSnap = cloneSimulationSnapshot(latest);
    const { nextMap, restored } = popSimulationRedo(simHistoryRef.current, latest.id, currentSnap);
    if (!restored) return;
    simHistoryRef.current = nextMap;
    setSimHistoryMap(nextMap);
    lastPropUndoAtRef.current.delete(latest.id);
    await saveSimulationMutation(
      latest.id,
      (curr) => ({
        ...curr,
        simulatedBoundary: restored.boundary,
        simulatedObjects: restored.objects,
      }),
      false
    );
  }, [activeSim, saveSimulationMutation]);

  const handleUpsertSimObject = useCallback(
    async (obj: LayoutObject, recordUndo = true) => {
      if (!activeSim) return;
      const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
      if (recordUndo) {
        pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
        lastPropUndoAtRef.current.delete(latest.id);
      } else {
        const nowMs = Date.now();
        const prevAt = lastPropUndoAtRef.current.get(latest.id) || 0;
        if (nowMs - prevAt > 1200) {
          pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
        }
        lastPropUndoAtRef.current.set(latest.id, nowMs);
      }
      await saveSimulationMutation(
        latest.id,
        (curr) => ({
          ...curr,
          simulatedObjects: upsertById(curr.simulatedObjects, {
            ...obj,
            siteId: curr.siteId,
            warehouseId: curr.warehouseId,
            buildingId: curr.buildingId,
            floorId: curr.floorId,
          }),
        }),
        true
      );
    },
    [activeSim, pushUndoSnapshot, saveSimulationMutation]
  );

  const handleDeleteSimObject = useCallback(
    async (id: string) => {
      if (!activeSim) return;
      const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
      pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
      await saveSimulationMutation(
        latest.id,
        (curr) => ({
          ...curr,
          simulatedObjects: curr.simulatedObjects.filter((o) => o.id !== id),
        }),
        true
      );
    },
    [activeSim, pushUndoSnapshot, saveSimulationMutation]
  );

  const handleBatchReplaceSimObjects = useCallback(
    async (_floorId: string, nextObjects: LayoutObject[]) => {
      if (!activeSim) return;
      const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
      pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
      await saveSimulationMutation(
        latest.id,
        (curr) => ({
          ...curr,
          simulatedObjects: nextObjects.map((o) => ({
            ...o,
            siteId: curr.siteId,
            warehouseId: curr.warehouseId,
            buildingId: curr.buildingId,
            floorId: curr.floorId,
          })),
        }),
        true
      );
    },
    [activeSim, pushUndoSnapshot, saveSimulationMutation]
  );

  const handleBatchSetSimObjectsLocked = useCallback(
    async (_floorId: string, objectIds: string[], locked: boolean) => {
      if (!activeSim || objectIds.length === 0) return;
      const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
      pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
      const idSet = new Set(objectIds);
      await saveSimulationMutation(
        latest.id,
        (curr) => ({
          ...curr,
          simulatedObjects: curr.simulatedObjects.map((o) =>
            idSet.has(o.id) ? { ...o, locked } : o
          ),
        }),
        true
      );
    },
    [activeSim, pushUndoSnapshot, saveSimulationMutation]
  );

  const handleUpdateSimBoundary = useCallback(
    async (_floorId: string, boundary: Point2D[]) => {
      if (!activeSim) return;
      const latest = simulationsRef.current.find((s) => s.id === activeSim.id) || activeSim;
      pushUndoSnapshot(latest.id, cloneSimulationSnapshot(latest));
      await saveSimulationMutation(
        latest.id,
        (curr) => ({
          ...curr,
          simulatedBoundary: boundary,
        }),
        true
      );
    },
    [activeSim, pushUndoSnapshot, saveSimulationMutation]
  );

  const handleSetSimBoundaryLocked = useCallback(async (_floorId: string, locked: boolean) => {
    if (!activeSim) return;
    setSimBoundaryLockedMap((prev) => ({ ...prev, [activeSim.id]: locked }));
  }, [activeSim]);

  const handleDeleteConfirm = async () => {
    if (!activeSim) return;
    setBusyAction(true);
    setSyncErrorMsg(null);
    try {
      const removedName = activeSim.name;
      await deleteLayoutSimulation(activeSim.id);
      setShowDeleteModal(false);
      setNoticeMsg(
        language === 'id'
          ? `Skenario "${removedName}" telah dihapus.`
          : `Simulation "${removedName}" deleted.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncErrorMsg(
        language === 'id' ? `Gagal menghapus simulasi: ${msg}` : `Failed to delete simulation: ${msg}`
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handlePromoteConfirm = async () => {
    if (!activeSim) return;
    setBusyAction(true);
    setSyncErrorMsg(null);
    try {
      await promoteSimulationToLive(activeSim.id);
      setShowPromoteModal(false);
      setNoticeMsg(t(language, 'simPromoteSuccess'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncErrorMsg(
        language === 'id' ? `Gagal menerapkan simulasi ke aktual: ${msg}` : `Failed to apply simulation: ${msg}`
      );
    } finally {
      setBusyAction(false);
    }
  };

  const siteInfo = activeSim ? sites.find((s) => s.id === activeSim.siteId) : undefined;
  const whInfo = activeSim ? warehouses.find((w) => w.id === activeSim.warehouseId) : undefined;
  const bldInfo = activeSim ? buildings.find((b) => b.id === activeSim.buildingId) : undefined;

  return (
    <div
      data-testid="layout-simulator-root"
      className="flex flex-col min-w-0 bg-slate-50 lg:h-[calc(100dvh-57px)] lg:overflow-hidden"
    >
      {/* Compact Workspace Header */}
      <section className="bg-white border-b border-slate-200 px-4 lg:px-6 py-2.5 space-y-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FlaskConical className="w-5 h-5 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-base lg:text-lg font-display font-bold text-slate-900 truncate">
                {t(language, 'modLayoutSimulator')}
              </h1>
              {activeSim && (
                <div className="text-xs text-slate-500 truncate flex items-center gap-1.5">
                  <span>{siteInfo?.code || 'SITE'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{whInfo?.code || 'WH'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{baseFloor?.name || bldInfo?.name || 'Floor'}</span>
                  {activeSim.prospectName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-700 font-medium">{activeSim.prospectName}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{activeSim.targetPeriod}</span>
                </div>
              )}
            </div>
          </div>

          {/* Primary Scenario Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {visibleSimulations.length > 0 && activeSim && (
              <>
                <label className="sr-only" htmlFor="sim-scenario-select">
                  {t(language, 'simSelectScenario')}
                </label>
                <select
                  id="sim-scenario-select"
                  data-testid="sim-scenario-select"
                  value={activeSim.id}
                  onChange={(e) => handleSelectSimulation(e.target.value)}
                  className="border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800 max-w-[240px]"
                >
                  {visibleSimulations.map((s) => {
                    const key = `${s.name.trim().toLowerCase()}||${s.targetPeriod.trim().toLowerCase()}`;
                    const isDupe = duplicateScenarioKeys.has(key);
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.targetPeriod})
                        {isDupe ? ` · ${s.createdBy || s.id.slice(-4)} · ${s.simulatedObjects.length} obj` : ''}
                      </option>
                    );
                  })}
                </select>

                <label className="sr-only" htmlFor="sim-status-select">
                  Status
                </label>
                <select
                  id="sim-status-select"
                  data-testid="sim-status-select"
                  disabled={!permissions.canManageSimulations}
                  value={activeSim.status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as SimulationStatus;
                    void saveSimulationMutation(
                      activeSim.id,
                      (curr) => ({ ...curr, status: nextStatus }),
                      false
                    ).catch(() => {});
                  }}
                  className="border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-medium bg-white text-slate-800"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {t(language, opt.labelKey)}
                    </option>
                  ))}
                </select>
              </>
            )}

            {permissions.canManageSimulations && (
              <button
                type="button"
                data-testid="btn-new-simulation"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t(language, 'simCreateBtn')}</span>
              </button>
            )}

            {dbState === 'connected_live' && workspaceAccessMode !== 'demo' && (
              <button
                type="button"
                data-testid="btn-sync-sim-cloud"
                disabled={syncingNow}
                onClick={() => void handleManualCloudSync()}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${
                  unsyncedSimulationIds.length > 0 || cloudSyncStatus === 'error'
                    ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                }`}
                title={
                  language === 'id'
                    ? 'Sinkronkan perubahan simulasi dengan Cloud Firestore'
                    : 'Sync simulation changes with Cloud Firestore'
                }
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncingNow || cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span>
                  {unsyncedSimulationIds.length > 0
                    ? language === 'id'
                      ? 'Sync Ulang'
                      : 'Retry Sync'
                    : language === 'id'
                      ? 'Sync Cloud'
                      : 'Sync Cloud'}
                </span>
              </button>
            )}

            {activeSim && (
              <>
                <button
                  type="button"
                  data-testid="btn-toggle-sim-details"
                  onClick={() => setShowDetails((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
                >
                  <span>{t(language, 'simDetailsLabel')}</span>
                  {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                {permissions.canManageSimulations && (
                  <button
                    type="button"
                    data-testid="btn-delete-simulation"
                    aria-label={t(language, 'simDeleteScenarioBtn')}
                    onClick={() => setShowDeleteModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-red-600 hover:bg-red-50 text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  data-testid="btn-promote-simulation"
                  disabled={!permissions.canPromoteSimulationToLive || !baseFloor}
                  title={
                    permissions.canPromoteSimulationToLive
                      ? t(language, 'simPromoteGoalBtn')
                      : t(language, 'simPromoteLockedHint')
                  }
                  onClick={() => setShowPromoteModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>{t(language, 'simPromoteGoalBtn')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Actionable Connection Warning Only When Not Signed In / Isolated */}
        {authResolved && dbState === 'auth_required_demo' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {language === 'id'
                  ? 'Perangkat ini belum masuk Google Cloud — edit simulasi hanya tersimpan lokal dan belum sinkron ke PC/tim lain.'
                  : 'This device is not signed into Google Cloud — simulation edits stay local and will not sync to other PCs.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loginWithGoogle()}
              className="px-2.5 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-medium shrink-0"
            >
              {language === 'id' ? 'Masuk Google' : 'Sign in with Google'}
            </button>
          </div>
        )}

        {authResolved && dbState === 'connected_live' && workspaceAccessMode === 'personal_isolated' && (
          <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {language === 'id'
                ? 'Akun ini berjalan dalam mode terisolasi karena email belum aktif di tim workspace. Minta Admin menambahkan email & klik Sync Team Access di Governance.'
                : 'This account is running in isolated mode because its email is not active in the team workspace yet.'}
            </span>
          </div>
        )}

        {/* Collapsible Scenario Metadata & Notes Drawer */}
        {activeSim && showDetails && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 text-xs">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1" htmlFor="edit-sim-name">
                {t(language, 'simScenarioName')}
              </label>
              <input
                id="edit-sim-name"
                disabled={!permissions.canManageSimulations}
                value={activeSim.name}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  void saveSimulationMutation(
                    activeSim.id,
                    (curr) => ({ ...curr, name: nextVal }),
                    true
                  ).catch(() => {});
                }}
                onBlur={() => void flushPendingLayoutWrites().catch(() => {})}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1" htmlFor="edit-sim-prospect">
                {t(language, 'simProspectName')}
              </label>
              <input
                id="edit-sim-prospect"
                disabled={!permissions.canManageSimulations}
                value={activeSim.prospectName}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  void saveSimulationMutation(
                    activeSim.id,
                    (curr) => ({ ...curr, prospectName: nextVal }),
                    true
                  ).catch(() => {});
                }}
                onBlur={() => void flushPendingLayoutWrites().catch(() => {})}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1" htmlFor="edit-sim-period">
                {t(language, 'simTargetPeriod')}
              </label>
              <input
                id="edit-sim-period"
                disabled={!permissions.canManageSimulations}
                value={activeSim.targetPeriod}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  void saveSimulationMutation(
                    activeSim.id,
                    (curr) => ({ ...curr, targetPeriod: nextVal }),
                    true
                  ).catch(() => {});
                }}
                onBlur={() => void flushPendingLayoutWrites().catch(() => {})}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1" htmlFor="edit-sim-notes">
                {t(language, 'simNotes')}
              </label>
              <input
                id="edit-sim-notes"
                disabled={!permissions.canManageSimulations}
                value={activeSim.notes}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  void saveSimulationMutation(
                    activeSim.id,
                    (curr) => ({ ...curr, notes: nextVal }),
                    true
                  ).catch(() => {});
                }}
                onBlur={() => void flushPendingLayoutWrites().catch(() => {})}
                placeholder={t(language, 'simNotesPlaceholder')}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
              />
            </div>
          </div>
        )}

        {/* Actual vs Simulation Comparison Strip + View Tabs */}
        {activeSim && comparison && (
          <div className="space-y-2.5 pt-1">
            <div
              data-testid="sim-comparison-strip"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs"
            >
              {[
                {
                  label: t(language, 'simNetUsableSqm'),
                  live: Math.round(comparison.liveBreakdown.netUsableFloorArea).toLocaleString(),
                  sim: Math.round(comparison.simBreakdown.netUsableFloorArea).toLocaleString(),
                  delta: formatSignedDelta(comparison.deltaNetUsableSqm),
                  rawDelta: comparison.deltaNetUsableSqm,
                },
                {
                  label: t(language, 'simTotalPP'),
                  live: comparison.liveBreakdown.totalPP.toLocaleString(),
                  sim: comparison.simBreakdown.totalPP.toLocaleString(),
                  delta: formatSignedDelta(comparison.deltaTotalPP),
                  rawDelta: comparison.deltaTotalPP,
                },
                {
                  label: t(language, 'simOccupiedPP'),
                  live: comparison.liveBreakdown.occupiedPP.toLocaleString(),
                  sim: comparison.simBreakdown.occupiedPP.toLocaleString(),
                  delta: formatSignedDelta(comparison.deltaOccupiedPP),
                  rawDelta: comparison.deltaOccupiedPP,
                },
                {
                  label: t(language, 'simAvailablePP'),
                  live: comparison.liveBreakdown.availablePP.toLocaleString(),
                  sim: comparison.simBreakdown.availablePP.toLocaleString(),
                  delta: formatSignedDelta(comparison.deltaAvailablePP),
                  rawDelta: comparison.deltaAvailablePP,
                },
                {
                  label: t(language, 'simAvailableSqm'),
                  live: Math.round(comparison.liveBreakdown.commerciallyAvailableArea).toLocaleString(),
                  sim: Math.round(comparison.simBreakdown.commerciallyAvailableArea).toLocaleString(),
                  delta: formatSignedDelta(comparison.deltaAvailableSqm),
                  rawDelta: comparison.deltaAvailableSqm,
                },
                {
                  label: t(language, 'simUtilizationPct'),
                  live: `${comparison.liveUtilizationPct}%`,
                  sim: `${comparison.simUtilizationPct}%`,
                  delta: formatSignedDelta(comparison.deltaUtilizationPct, '%'),
                  rawDelta: comparison.deltaUtilizationPct,
                },
              ].map((m) => (
                <div key={m.label} className="border border-slate-200 rounded-md px-3 py-2 bg-slate-50/70">
                  <div className="text-[11px] text-slate-500 truncate">{m.label}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="text-sm font-semibold text-slate-900">{m.sim}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        m.rawDelta > 0
                          ? 'text-emerald-700'
                          : m.rawDelta < 0
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {m.delta}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {t(language, 'simLiveActualLabel')}: {m.live}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Segmented Workspace Tabs */}
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  data-testid="sim-tab-editor-2d"
                  onClick={() => switchSimulatorTab('editor_2d')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'editor_2d'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PencilRuler className="w-3.5 h-3.5" />
                  <span>{t(language, 'simTab2DEditor')}</span>
                </button>
                <button
                  type="button"
                  data-testid="sim-tab-view-2d"
                  onClick={() => switchSimulatorTab('view_2d')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'view_2d'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>{t(language, 'simTab2DView')}</span>
                </button>
                <button
                  type="button"
                  data-testid="sim-tab-view-3d"
                  onClick={() => switchSimulatorTab('view_3d')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'view_3d'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>{t(language, 'simTab3DView')}</span>
                </button>
              </div>

              {/* Clean Diff Counter Summary */}
              <div className="text-xs text-slate-500 flex items-center gap-2 tabular-nums">
                <span className="text-emerald-700 font-medium">
                  +{comparison.addedObjectCount} {t(language, 'simObjectsAdded')}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-blue-700 font-medium">
                  ~{comparison.modifiedObjectCount} {t(language, 'simObjectsModified')}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  -{comparison.removedObjectCount} {t(language, 'simObjectsRemoved')}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Main Sandbox Canvas / Viewer Viewport */}
      {!activeSim || !simulatedData || !comparison ? (
        <div className="p-6 lg:p-10 flex items-center justify-center min-h-[460px]">
          <div
            data-testid="sim-empty-state"
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 text-center space-y-4"
          >
            <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-display font-semibold text-slate-900">
                {t(language, 'simNoScenariosTitle')}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {t(language, 'simNoScenariosDesc')}
              </p>
            </div>
            {permissions.canManageSimulations && floors.length > 0 && (
              <button
                type="button"
                data-testid="btn-empty-create-simulation"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
              >
                <Plus className="w-4 h-4" />
                <span>{t(language, 'simCreateBtn')}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-[480px] lg:min-h-0 w-full min-w-0">
          {activeTab === 'editor_2d' && (
            <LayoutEditor2D
              simulationOverride={{
                floor: simulatedData.simFloor,
                objects: simulatedData.simObjects,
                breakdown: comparison.simBreakdown,
                bannerLabel: `${activeSim.name} · ${t(language, 'simSimulatedBanner')}`,
                canEdit: permissions.canManageSimulations,
                canUndo: canSimUndo,
                canRedo: canSimRedo,
                embedded: true,
                onUndo: handleSimUndo,
                onRedo: handleSimRedo,
                onUpsertObject: handleUpsertSimObject,
                onDeleteObject: handleDeleteSimObject,
                onBatchReplaceObjects: handleBatchReplaceSimObjects,
                onBatchSetObjectsLocked: handleBatchSetSimObjectsLocked,
                onUpdateBoundary: handleUpdateSimBoundary,
                onSetBoundaryLocked: handleSetSimBoundaryLocked,
                onOpen2DView: () => switchSimulatorTab('view_2d'),
                onOpen3DView: () => switchSimulatorTab('view_3d'),
              }}
            />
          )}

          {activeTab === 'view_2d' && (
            <WarehouseViewer2D
              simulationOverride={{
                floor: simulatedData.simFloor,
                objects: simulatedData.simObjects,
                breakdown: comparison.simBreakdown,
                canEdit: permissions.canManageSimulations,
                bannerLabel: `${activeSim.name} · ${t(language, 'simSimulatedBanner')}`,
                embedded: true,
                onOpenEditor: () => switchSimulatorTab('editor_2d'),
                onOpen3DView: () => switchSimulatorTab('view_3d'),
              }}
            />
          )}

          {activeTab === 'view_3d' && (
            <WarehouseViewer3D
              simulationOverride={{
                floor: simulatedData.simFloor,
                buildingFloors: simulatedData.buildingFloors,
                objects: simulatedData.simObjects,
                canEdit: permissions.canManageSimulations,
                bannerLabel: `${activeSim.name} · 3D Simulation`,
                embedded: true,
                onOpen2DView: () => switchSimulatorTab('view_2d'),
                onOpenEditor: () => switchSimulatorTab('editor_2d'),
              }}
            />
          )}
        </div>
      )}

      {/* Non-shifting Floating Sync & Status Toast Overlay */}
      {((activeSyncErrorText && dismissedErrorText !== activeSyncErrorText) || noticeMsg) && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-40 flex flex-col gap-2 max-w-md w-[calc(100%-2rem)]">
          {activeSyncErrorText && dismissedErrorText !== activeSyncErrorText && (
            <div
              data-testid="sim-sync-error-toast"
              className="pointer-events-auto flex items-center justify-between gap-3 px-3 py-2.5 bg-red-50/95 backdrop-blur-sm border border-red-200 rounded-lg shadow-lg text-xs text-red-900"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span className="line-clamp-2">{activeSyncErrorText}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={syncingNow}
                  onClick={() => void handleManualCloudSync()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-700 hover:bg-red-800 text-white font-medium disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingNow ? 'animate-spin' : ''}`} />
                  <span>{language === 'id' ? 'Sync Ulang' : 'Retry Sync'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncErrorMsg(null);
                    setDismissedErrorText(activeSyncErrorText);
                  }}
                  className="text-red-700 hover:text-red-950 p-1 shrink-0"
                  aria-label="Dismiss sync error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {noticeMsg && (
            <div
              data-testid="sim-notice-toast"
              className="pointer-events-auto flex items-center justify-between gap-3 px-3 py-2 bg-emerald-50/95 backdrop-blur-sm border border-emerald-200 rounded-lg shadow-lg text-xs text-emerald-900"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">{noticeMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setNoticeMsg(null)}
                className="text-emerald-700 hover:text-emerald-950 p-0.5 shrink-0"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create Simulation Modal */}
      {showCreateModal && (
        <div
          data-testid="create-simulation-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  {t(language, 'simNewModalTitle')}
                </h2>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowCreateModal(false)}
                aria-label="Close new simulation dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {salesOpportunities.length > 0 && (
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-opp">
                  {t(language, 'simLinkOpp')}
                </label>
                <select
                  id="new-sim-opp"
                  value={createOppId}
                  onChange={(e) => handleOppLinkChange(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                >
                  <option value="">{t(language, 'simLinkOppNone')}</option>
                  {salesOpportunities.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.prospectName} · {o.storageType} ({o.proposedCapacity.toLocaleString()} {o.billingMethod})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-site">
                  Site
                </label>
                <select
                  id="new-sim-site"
                  data-testid="new-sim-site"
                  value={createSiteId}
                  onChange={(e) => setCreateSiteId(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-wh">
                  Warehouse
                </label>
                <select
                  id="new-sim-wh"
                  value={createWarehouseId}
                  onChange={(e) => setCreateWarehouseId(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  {createModalWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-floor">
                  {t(language, 'simTargetFloor')}
                </label>
                <select
                  id="new-sim-floor"
                  data-testid="new-sim-floor"
                  required
                  value={createFloorId}
                  onChange={(e) => setCreateFloorId(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  {createModalFloors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.elevation}m)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-name">
                {t(language, 'simScenarioName')}
              </label>
              <input
                id="new-sim-name"
                data-testid="new-sim-name"
                required
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={t(language, 'simScenarioNamePlaceholder')}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-prospect">
                  {t(language, 'simProspectName')}
                </label>
                <input
                  id="new-sim-prospect"
                  data-testid="new-sim-prospect"
                  value={createProspect}
                  onChange={(e) => setCreateProspect(e.target.value)}
                  placeholder={t(language, 'simProspectPlaceholder')}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-period">
                  {t(language, 'simTargetPeriod')}
                </label>
                <input
                  id="new-sim-period"
                  data-testid="new-sim-period"
                  value={createPeriod}
                  onChange={(e) => setCreatePeriod(e.target.value)}
                  placeholder="2027 Q1"
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-600 mb-1" htmlFor="new-sim-notes">
                {t(language, 'simNotes')}
              </label>
              <textarea
                id="new-sim-notes"
                rows={2}
                value={createNotes}
                onChange={(e) => setCreateNotes(e.target.value)}
                placeholder={t(language, 'simNotesPlaceholder')}
                className="w-full border border-slate-300 rounded px-3 py-1.5 resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowCreateModal(false)}
                className="px-3.5 py-2 border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="submit"
                data-testid="submit-create-simulation-btn"
                disabled={busyAction || !createFloorId}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-medium disabled:opacity-50"
              >
                {t(language, 'simCreateBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Promote (Goal · Apply to Live Layout) Confirmation Modal */}
      {showPromoteModal && activeSim && comparison && (
        <div
          data-testid="promote-simulation-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-emerald-700">
                <Rocket className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t(language, 'simPromoteModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowPromoteModal(false)}
                aria-label="Close apply simulation dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3 space-y-1.5">
              <div className="font-semibold text-emerald-950">
                {activeSim.name} → {siteInfo?.code} · {whInfo?.code} · {baseFloor?.name}
              </div>
              <div className="font-mono text-[11px] text-emerald-900 tabular-nums">
                Total PP: {comparison.liveBreakdown.totalPP.toLocaleString()} →{' '}
                {comparison.simBreakdown.totalPP.toLocaleString()} ({formatSignedDelta(comparison.deltaTotalPP)})
                {' · '}
                Avail PP: {comparison.liveBreakdown.availablePP.toLocaleString()} →{' '}
                {comparison.simBreakdown.availablePP.toLocaleString()} ({formatSignedDelta(comparison.deltaAvailablePP)})
              </div>
              <p className="text-[11px] text-emerald-900 pt-1 leading-relaxed">
                {t(language, 'simPromoteWarning')}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowPromoteModal(false)}
                className="px-3.5 py-2 border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-promote-simulation-btn"
                disabled={busyAction}
                onClick={() => void handlePromoteConfirm()}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>
                  {busyAction ? t(language, 'simPromotingBtn') : t(language, 'simPromoteConfirmBtn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Simulation Confirmation Modal */}
      {showDeleteModal && activeSim && (
        <div
          data-testid="delete-simulation-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t(language, 'simDeleteConfirmTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowDeleteModal(false)}
                aria-label="Close delete simulation dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-md p-3 space-y-1">
              <div className="font-semibold text-red-900">
                {activeSim.name} ({activeSim.targetPeriod})
              </div>
              <p className="text-[11px] text-red-800 pt-1 leading-relaxed">
                {t(language, 'simDeleteConfirmMsg')}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowDeleteModal(false)}
                className="px-3.5 py-2 border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-simulation-btn"
                disabled={busyAction}
                onClick={() => void handleDeleteConfirm()}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-md font-medium disabled:opacity-50"
              >
                {t(language, 'confirmDeleteOpportunityBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

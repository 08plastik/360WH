import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  buildLayoutObjectPayload,
  getUserSeedPrefix,
  sanitizeFirestoreCode,
  scopeAllocations,
  scopeBuildings,
  scopeCustomers,
  scopeFloors,
  scopeKaizenProjects,
  scopeLayoutObjects,
  scopeLayoutVersions,
  scopePresentations,
  scopeSalesOpportunities,
  scopeSeedId,
  scopeSites,
  scopeWarehouses,
} from '../utils/seedScoping';
import { computeBulkLockUpdates } from '../utils/layoutLock';
import { diffFloorObjects } from '../utils/numericInput';
import {
  appendMissingMemberEmails,
  buildActiveTeamEmails,
  buildMemberDocId,
  hydrateOrMergeRealtimeSnapshot,
  isSampleExampleEmail,
  mergeMemberEmailLists,
  mergeRealtimeCollectionSnapshot,
  normalizeEmail,
  SnapshotDocChange,
} from '../utils/realtimeSync';
import {
  filterOutDeleted,
  loadDeletedKeysFromStorage,
  makeDocKey,
  normalizeDeletedDocKeys,
  saveDeletedKeysToStorage,
  scopeDeletedDocKey,
} from '../utils/deletedSeedStore';
import {
  DEFAULT_MHE_PRESETS,
  INITIAL_ALLOCATIONS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BUILDINGS,
  INITIAL_CUSTOMERS,
  INITIAL_FLOORS,
  INITIAL_KAIZEN_PROJECTS,
  INITIAL_LAYOUT_OBJECTS,
  INITIAL_LAYOUT_VERSIONS,
  INITIAL_OPERATIONAL_UPDATES,
  INITIAL_PRESENTATIONS,
  INITIAL_SALES_OPPORTUNITIES,
  INITIAL_SITES,
  INITIAL_USERS,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import { calculateFloorAreaBreakdown } from '../engine/geometry';
import { getRolePermissions, RolePermissions } from '../engine/rbac';
import {
  OperationType,
  auth,
  db,
  firebaseConfigured,
  handleFirestoreError,
  signInWithGooglePopup,
  signOutFirebase,
  testConnection,
} from '../firebase/config';
import {
  AppUser,
  AreaBreakdownResult,
  AuditLogEntry,
  Building,
  Customer,
  CustomerAllocation,
  CustomerPresentation,
  Floor,
  KaizenProject,
  LanguageCode,
  LayoutObject,
  LayoutSimulation,
  LayoutVersion,
  MhePreset,
  OperationalUpdate,
  Point2D,
  SalesOpportunity,
  Site,
  UserRole,
  Warehouse,
} from '../types/warehouse';
import {
  assertSimulationWithinFirestoreLimits,
  buildLayoutSimulationFirestorePayload,
  computeSimulationPayloadSignature,
  createSimulationFromFloor,
  findBaseFloorForSimulation,
  normalizeLayoutSimulationRecord,
  preparePromotedFloorObjects,
  sortLayoutSimulations,
} from '../utils/layoutSimulation';
import {
  formatCloudSyncError,
  loadUnsyncedSimulations,
  reconcileCloudAndUnsyncedSimulations,
  removeUnsyncedSimulation,
  saveUnsyncedSimulation,
} from '../utils/simulationSyncCache';
import { collectCustomerCascadeDeleteIds, collectSiteCascadeDeleteIds } from '../utils/commercialSync';
import {
  boundariesDiffer,
  clearFloorHistory,
  cloneFloorSnapshot,
  collectBuildingCascadeDeleteIds,
  collectFloorCascadeDeleteIds,
  collectWarehouseCascadeDeleteIds,
  FloorHistoryMap,
  hasFloorRedo,
  hasFloorUndo,
  popFloorRedo,
  popFloorUndo,
  pushFloorHistory,
  upsertById,
} from '../utils/floorHistory';
import {
  reconcileSelection,
  resolveScopedFloor,
  selectBuildingCascade,
  selectFloorCascade,
  selectSiteCascade,
  selectWarehouseCascade,
} from '../utils/siteSelection';

export type ModuleKey =
  | 'dashboard'
  | 'layout_editor'
  | 'viewer_2d'
  | 'viewer_3d'
  | 'facilities'
  | 'mezzanine'
  | 'storage_config'
  | 'availability'
  | 'customers'
  | 'billing'
  | 'sales'
  | 'layout_simulator'
  | 'operations'
  | 'area_report'
  | 'capacity_report'
  | 'presentation'
  | 'import_export'
  | 'governance'
  | 'users_settings';

export type DbConnectionState = 'connected_live' | 'auth_required_demo' | 'offline_demo';
export type WorkspaceAccessMode = 'demo' | 'admin_shared' | 'team_shared' | 'personal_isolated';

export interface UpsertUserResult {
  savedToCloud: boolean;
  reason?: 'invalid_email' | 'demo_mode' | 'not_admin';
  error?: string;
}

interface AppContextValue {
  activeModule: ModuleKey;
  setActiveModule: (mod: ModuleKey) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;

  // Auth & DB state
  firebaseUser: User | null;
  authResolved: boolean;
  dbState: DbConnectionState;
  dbMessage: string;
  workspaceAccessMode: WorkspaceAccessMode;
  teamSyncProgress: string | null;
  lastRealtimeSyncAt: string | null;
  cloudSyncStatus: 'synced' | 'syncing' | 'error';
  cloudSyncError: string | null;
  unsyncedSimulationIds: string[];
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  activeCustomerViewerId: string;
  setActiveCustomerViewerId: (id: string) => void;
  permissions: RolePermissions;
  authInProgress: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;

  // Selected Workspace Context
  selectedSiteId: string;
  setSelectedSiteId: (id: string) => void;
  selectedWarehouseId: string;
  setSelectedWarehouseId: (id: string) => void;
  selectedBuildingId: string;
  setSelectedBuildingId: (id: string) => void;
  selectedFloorId: string;
  setSelectedFloorId: (id: string) => void;
  portfolioSiteFilter: string;
  setPortfolioSiteFilter: (siteIdOrAll: string) => void;

  // Master & Operational Data
  sites: Site[];
  warehouses: Warehouse[];
  buildings: Building[];
  floors: Floor[];
  layoutObjects: LayoutObject[];
  layoutVersions: LayoutVersion[];
  layoutSimulations: LayoutSimulation[];
  selectedSimulationId: string;
  setSelectedSimulationId: (id: string) => void;
  customers: Customer[];
  allocations: CustomerAllocation[];
  salesOpportunities: SalesOpportunity[];
  kaizenProjects: KaizenProject[];
  operationalUpdates: OperationalUpdate[];
  presentations: CustomerPresentation[];
  auditLogs: AuditLogEntry[];
  mhePresets: MhePreset[];
  users: AppUser[];

  // Computed Geometry & Capacity
  floorBreakdowns: Record<string, AreaBreakdownResult>;

  // Undo / Redo for Layout Editor (strictly per-floor)
  canUndo: boolean;
  canRedo: boolean;
  undoLayout: () => Promise<void>;
  redoLayout: () => Promise<void>;

  // CRUD & Mutations
  addSite: (site: Omit<Site, 'id'>) => Promise<void>;
  updateSite: (site: Site) => Promise<void>;
  deleteSite: (siteId: string) => Promise<void>;
  addWarehouse: (wh: Omit<Warehouse, 'id'>) => Promise<void>;
  updateWarehouse: (wh: Warehouse) => Promise<void>;
  deleteWarehouse: (warehouseId: string) => Promise<void>;
  addBuilding: (bld: Omit<Building, 'id'>) => Promise<void>;
  updateBuilding: (bld: Building) => Promise<void>;
  deleteBuilding: (buildingId: string) => Promise<void>;
  addFloor: (flr: Omit<Floor, 'id'>) => Promise<void>;
  deleteFloor: (floorId: string) => Promise<void>;
  initializeDefaultFloorForSite: (siteId: string) => Promise<void>;
  updateFloorBoundary: (floorId: string, boundary: Point2D[], label?: string) => Promise<void>;
  setFloorBoundaryLocked: (floorId: string, locked: boolean) => Promise<void>;
  upsertLayoutObject: (obj: LayoutObject, recordUndo?: boolean) => Promise<void>;
  batchSetObjectsLocked: (floorId: string, objectIds: string[], locked: boolean, actionLabel?: string) => Promise<void>;
  batchReplaceFloorObjects: (floorId: string, objects: LayoutObject[], actionLabel?: string) => Promise<void>;
  deleteLayoutObject: (id: string) => Promise<void>;
  saveLayoutVersion: (floorId: string, label: string, status: 'draft' | 'published', remarks: string) => Promise<void>;
  restoreLayoutVersion: (versionId: string) => Promise<void>;
  createSimulationFromLiveFloor: (input: {
    floorId: string;
    name: string;
    prospectName?: string;
    targetPeriod?: string;
    notes?: string;
    linkedOpportunityId?: string;
    linkedCustomerId?: string;
  }) => Promise<LayoutSimulation>;
  upsertLayoutSimulation: (sim: LayoutSimulation, debounceCloudWrite?: boolean) => Promise<void>;
  mutateLayoutSimulation: (
    simId: string,
    updater: (latest: LayoutSimulation) => LayoutSimulation,
    debounceCloudWrite?: boolean
  ) => Promise<void>;
  deleteLayoutSimulation: (id: string) => Promise<void>;
  promoteSimulationToLive: (simulationId: string) => Promise<void>;
  flushPendingLayoutWrites: () => Promise<void>;
  retrySimulationSync: (simId?: string) => Promise<void>;
  syncSimulationsFromCloud: () => Promise<void>;
  addCustomer: (cust: Omit<Customer, 'id'>) => Promise<Customer>;
  updateCustomer: (cust: Customer) => Promise<void>;
  deleteCustomer: (customerId: string) => Promise<void>;
  upsertAllocation: (alloc: CustomerAllocation) => Promise<void>;
  deleteAllocation: (id: string) => Promise<void>;
  upsertSalesOpportunity: (opp: SalesOpportunity) => Promise<void>;
  deleteSalesOpportunity: (id: string) => Promise<void>;
  upsertKaizenProject: (kz: KaizenProject) => Promise<void>;
  addOperationalUpdate: (op: Omit<OperationalUpdate, 'id'>) => Promise<void>;
  upsertPresentation: (pres: CustomerPresentation) => Promise<void>;
  updateMhePreset: (preset: MhePreset) => void;
  upsertUser: (user: AppUser) => Promise<UpsertUserResult>;
  deleteUser: (uid: string) => Promise<void>;
  syncTeamAccessToWorkspace: (overrideMembers?: AppUser[]) => Promise<void>;
  syncDemoDataToFirestore: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizePointList(raw: unknown): Point2D[] {
  if (!Array.isArray(raw)) return [];
  const out: Point2D[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const x = Number(item[0]);
      const y = Number(item[1]);
      if (!Number.isNaN(x) && !Number.isNaN(y)) out.push([x, y]);
    } else if (item && typeof item === 'object' && 'x' in item && 'y' in item) {
      const rec = item as { x: unknown; y: unknown };
      const x = Number(rec.x);
      const y = Number(rec.y);
      if (!Number.isNaN(x) && !Number.isNaN(y)) out.push([x, y]);
    }
  }
  return out;
}

function timestampToIso(val: unknown): string {
  if (typeof val === 'string' && val.trim().length > 0) return val;
  if (val instanceof Date) return val.toISOString();
  if (val && typeof val === 'object') {
    const rec = val as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') {
      try {
        return rec.toDate().toISOString();
      } catch {
        return new Date().toISOString();
      }
    }
    if (typeof rec.seconds === 'number') {
      return new Date(rec.seconds * 1000).toISOString();
    }
  }
  return new Date().toISOString();
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [language, setLanguage] = useState<LanguageCode>('en');

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState<boolean>(() => !firebaseConfigured || !auth);
  const [dbState, setDbState] = useState<DbConnectionState>('auth_required_demo');
  const [dbMessage, setDbMessage] = useState<string>('Checking Firestore connectivity...');
  const [workspaceAccessMode, setWorkspaceAccessMode] = useState<WorkspaceAccessMode>('demo');
  const [teamSyncProgress, setTeamSyncProgress] = useState<string | null>(null);
  const [lastRealtimeSyncAt, setLastRealtimeSyncAt] = useState<string | null>(null);
  const [cloudSyncPendingCount, setCloudSyncPendingCount] = useState<number>(0);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [unsyncedSimMap, setUnsyncedSimMap] = useState<Record<string, LayoutSimulation>>({});
  const [failedSimulationIds, setFailedSimulationIds] = useState<string[]>([]);
  const autoBootstrappedAdminRef = useRef<boolean>(false);
  const [authInProgress, setAuthInProgress] = useState<boolean>(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeRole, setActiveRole] = useState<UserRole>('super_admin');
  const [activeCustomerViewerId, setActiveCustomerViewerId] = useState<string>('cust-01');

  const initialDeletedKeysRef = useRef<Set<string> | null>(null);
  if (initialDeletedKeysRef.current === null) {
    initialDeletedKeysRef.current = loadDeletedKeysFromStorage('demo');
  }
  const bootDeleted = initialDeletedKeysRef.current;

  const [sites, setSites] = useState<Site[]>(() => filterOutDeleted(INITIAL_SITES, 'sites', bootDeleted));
  const [warehouses, setWarehouses] = useState<Warehouse[]>(() =>
    filterOutDeleted(INITIAL_WAREHOUSES, 'warehouses', bootDeleted)
  );
  const [buildings, setBuildings] = useState<Building[]>(() =>
    filterOutDeleted(INITIAL_BUILDINGS, 'buildings', bootDeleted)
  );
  const [floors, setFloors] = useState<Floor[]>(() => filterOutDeleted(INITIAL_FLOORS, 'floors', bootDeleted));
  const [layoutObjects, setLayoutObjects] = useState<LayoutObject[]>(() =>
    filterOutDeleted(INITIAL_LAYOUT_OBJECTS, 'layoutObjects', bootDeleted)
  );
  const [layoutVersions, setLayoutVersions] = useState<LayoutVersion[]>(() =>
    filterOutDeleted(INITIAL_LAYOUT_VERSIONS, 'layoutVersions', bootDeleted)
  );
  const [layoutSimulations, setLayoutSimulations] = useState<LayoutSimulation[]>([]);
  const [selectedSimulationId, setSelectedSimulationId] = useState<string>('');
  const [customers, setCustomers] = useState<Customer[]>(() =>
    filterOutDeleted(INITIAL_CUSTOMERS, 'customers', bootDeleted)
  );
  const [allocations, setAllocations] = useState<CustomerAllocation[]>(() =>
    filterOutDeleted(INITIAL_ALLOCATIONS, 'allocations', bootDeleted)
  );
  const [salesOpportunities, setSalesOpportunities] = useState<SalesOpportunity[]>(() =>
    filterOutDeleted(INITIAL_SALES_OPPORTUNITIES, 'salesOpportunities', bootDeleted)
  );
  const [kaizenProjects, setKaizenProjects] = useState<KaizenProject[]>(() =>
    filterOutDeleted(INITIAL_KAIZEN_PROJECTS, 'kaizenProjects', bootDeleted)
  );
  const [operationalUpdates, setOperationalUpdates] = useState<OperationalUpdate[]>(INITIAL_OPERATIONAL_UPDATES);
  const [presentations, setPresentations] = useState<CustomerPresentation[]>(() =>
    filterOutDeleted(INITIAL_PRESENTATIONS, 'presentations', bootDeleted)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);
  const [mhePresets, setMhePresets] = useState<MhePreset[]>(DEFAULT_MHE_PRESETS);
  const [users, setUsers] = useState<AppUser[]>(INITIAL_USERS);

  const [selectedSiteId, setSelectedSiteIdState] = useState<string>(() => {
    const activeSites = filterOutDeleted(INITIAL_SITES, 'sites', bootDeleted);
    return activeSites[0]?.id || '';
  });
  const [selectedWarehouseId, setSelectedWarehouseIdState] = useState<string>(() => {
    const activeWhs = filterOutDeleted(INITIAL_WAREHOUSES, 'warehouses', bootDeleted);
    return activeWhs[0]?.id || '';
  });
  const [selectedBuildingId, setSelectedBuildingIdState] = useState<string>(() => {
    const activeBlds = filterOutDeleted(INITIAL_BUILDINGS, 'buildings', bootDeleted);
    return activeBlds[0]?.id || '';
  });
  const [selectedFloorId, setSelectedFloorIdState] = useState<string>(() => {
    const activeFlrs = filterOutDeleted(INITIAL_FLOORS, 'floors', bootDeleted);
    return activeFlrs[0]?.id || '';
  });
  const [portfolioSiteFilter, setPortfolioSiteFilterState] = useState<string>('ALL');

  // Refs for synchronous access in async Firestore hierarchy, atomic selection, & team-sync helpers
  const sitesRef = useRef<Site[]>(sites);
  const warehousesRef = useRef<Warehouse[]>(warehouses);
  const buildingsRef = useRef<Building[]>(buildings);
  const floorsRef = useRef<Floor[]>(floors);
  const customersRef = useRef<Customer[]>(customers);
  const usersRef = useRef<AppUser[]>(users);
  const selectedSiteIdRef = useRef<string>(selectedSiteId);
  const selectedWarehouseIdRef = useRef<string>(selectedWarehouseId);
  const selectedBuildingIdRef = useRef<string>(selectedBuildingId);
  const selectedFloorIdRef = useRef<string>(selectedFloorId);
  const workspaceAccessModeRef = useRef<WorkspaceAccessMode>(workspaceAccessMode);
  const activeRoleRef = useRef<UserRole>(activeRole);
  sitesRef.current = sites;
  warehousesRef.current = warehouses;
  buildingsRef.current = buildings;
  floorsRef.current = floors;
  customersRef.current = customers;
  usersRef.current = users;
  selectedSiteIdRef.current = selectedSiteId;
  selectedWarehouseIdRef.current = selectedWarehouseId;
  selectedBuildingIdRef.current = selectedBuildingId;
  selectedFloorIdRef.current = selectedFloorId;
  workspaceAccessModeRef.current = workspaceAccessMode;
  activeRoleRef.current = activeRole;

  const applySelectionAtomically = useCallback(
    (next: { siteId: string; warehouseId: string; buildingId: string; floorId: string }) => {
      selectedSiteIdRef.current = next.siteId;
      selectedWarehouseIdRef.current = next.warehouseId;
      selectedBuildingIdRef.current = next.buildingId;
      selectedFloorIdRef.current = next.floorId;
      setSelectedSiteIdState(next.siteId);
      setSelectedWarehouseIdState(next.warehouseId);
      setSelectedBuildingIdState(next.buildingId);
      setSelectedFloorIdState(next.floorId);
    },
    []
  );

  const setSelectedSiteId = useCallback(
    (siteId: string) => {
      const next = selectSiteCascade(siteId, warehousesRef.current, buildingsRef.current, floorsRef.current);
      applySelectionAtomically(next);
    },
    [applySelectionAtomically]
  );

  const setSelectedWarehouseId = useCallback(
    (warehouseId: string) => {
      const next = selectWarehouseCascade(
        warehouseId,
        warehousesRef.current,
        buildingsRef.current,
        floorsRef.current,
        { siteId: selectedSiteIdRef.current }
      );
      applySelectionAtomically(next);
    },
    [applySelectionAtomically]
  );

  const setSelectedBuildingId = useCallback(
    (buildingId: string) => {
      const next = selectBuildingCascade(
        buildingId,
        buildingsRef.current,
        floorsRef.current,
        {
          siteId: selectedSiteIdRef.current,
          warehouseId: selectedWarehouseIdRef.current,
        }
      );
      applySelectionAtomically(next);
    },
    [applySelectionAtomically]
  );

  const setSelectedFloorId = useCallback(
    (floorId: string) => {
      const next = selectFloorCascade(floorId, floorsRef.current, {
        siteId: selectedSiteIdRef.current,
        warehouseId: selectedWarehouseIdRef.current,
        buildingId: selectedBuildingIdRef.current,
        floorId: selectedFloorIdRef.current,
      });
      applySelectionAtomically(next);
    },
    [applySelectionAtomically]
  );

  const setPortfolioSiteFilter = useCallback(
    (siteIdOrAll: string) => {
      const normalized = !siteIdOrAll || siteIdOrAll === 'all' ? 'ALL' : siteIdOrAll;
      setPortfolioSiteFilterState(normalized);
      if (normalized !== 'ALL') {
        setSelectedSiteId(normalized);
      }
    },
    [setSelectedSiteId]
  );

  const activeTeamEmailsRef = useRef<string[]>(buildActiveTeamEmails(INITIAL_USERS, null));
  activeTeamEmailsRef.current = buildActiveTeamEmails(users, firebaseUser?.email);

  const profilePromiseRef = useRef<Map<string, Promise<void>>>(new Map());
  const docWriteQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const ensuredDocsRef = useRef<Set<string>>(new Set());
  const knownExistingDocsRef = useRef<Set<string>>(new Set());
  const docMemberEmailsRef = useRef<Map<string, string[]>>(new Map());
  const docRawMemberEmailsRef = useRef<Map<string, string[]>>(new Map());
  const deferredReconcileTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const latestSnapshotDocsRef = useRef<Map<string, ReadonlyArray<{ docId: string; data: unknown }>>>(new Map());
  const autoBackfilledSimKeyRef = useRef<string>('');
  const autoSyncedUserRolesSigRef = useRef<string>('');
  const pendingDocCountsRef = useRef<Map<string, number>>(new Map());
  const lastLocalCommitAtRef = useRef<Map<string, number>>(new Map());
  const debouncedObjectWritesRef = useRef<
    Map<
      string,
      {
        timer: ReturnType<typeof setTimeout>;
        obj: LayoutObject;
        resolvers: Array<() => void>;
        rejecters?: Array<(err: unknown) => void>;
      }
    >
  >(new Map());
  const debouncedSimulationWritesRef = useRef<
    Map<
      string,
      {
        timer: ReturnType<typeof setTimeout>;
        sim: LayoutSimulation;
        revision: number;
        resolvers: Array<() => void>;
        rejecters?: Array<(err: unknown) => void>;
      }
    >
  >(new Map());
  const layoutObjectsRef = useRef<LayoutObject[]>(layoutObjects);
  layoutObjectsRef.current = layoutObjects;
  const layoutSimulationsRef = useRef<LayoutSimulation[]>(layoutSimulations);
  layoutSimulationsRef.current = layoutSimulations;
  const unsyncedSimMapRef = useRef<Record<string, LayoutSimulation>>(unsyncedSimMap);
  unsyncedSimMapRef.current = unsyncedSimMap;
  const failedSimIdsRef = useRef<Set<string>>(new Set());
  const ackedSimulationSigsRef = useRef<Map<string, string>>(new Map());
  const latestLocalSimRevisionRef = useRef<Map<string, number>>(new Map());
  const failedDocKeysRef = useRef<Set<string>>(new Set());
  const failedDocPayloadsRef = useRef<
    Map<
      string,
      {
        colName: string;
        id: string;
        payload: Record<string, unknown>;
        isCreate: boolean;
      }
    >
  >(new Map());
  const lastSimServerPullAtRef = useRef<number>(0);
  const languageRef = useRef<LanguageCode>(language);
  languageRef.current = language;

  const syncFailedSimIdsState = useCallback(() => {
    setFailedSimulationIds(Array.from(failedSimIdsRef.current));
  }, []);

  const setSimulationFailed = useCallback(
    (simId: string, failed: boolean) => {
      const changed = failed
        ? !failedSimIdsRef.current.has(simId) && (failedSimIdsRef.current.add(simId), true)
        : failedSimIdsRef.current.delete(simId);
      if (changed) {
        syncFailedSimIdsState();
      }
    },
    [syncFailedSimIdsState]
  );

  const incrementPendingDoc = useCallback((docKey: string) => {
    pendingDocCountsRef.current.set(docKey, (pendingDocCountsRef.current.get(docKey) || 0) + 1);
  }, []);

  const decrementPendingDoc = useCallback((docKey: string, markCommitted = true) => {
    const next = Math.max(0, (pendingDocCountsRef.current.get(docKey) || 1) - 1);
    if (next === 0) {
      pendingDocCountsRef.current.delete(docKey);
    } else {
      pendingDocCountsRef.current.set(docKey, next);
    }
    if (markCommitted) {
      lastLocalCommitAtRef.current.set(docKey, Date.now());
    }
  }, []);
  const floorBreakdownCacheRef = useRef<
    Map<
      string,
      {
        floor: Floor;
        objs: LayoutObject[];
        allocs: CustomerAllocation[];
        mhePresets: MhePreset[];
        result: AreaBreakdownResult;
      }
    >
  >(new Map());

  const enqueueDocOp = useCallback(async <T,>(docKey: string, task: () => Promise<T>): Promise<T> => {
    const DOC_OP_TIMEOUT_MS = 45000;
    const previous = docWriteQueuesRef.current.get(docKey) || Promise.resolve();
    const runWithTimeout = async () => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          task(),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error(`Cloud Firestore request timed out for ${docKey}`)),
              DOC_OP_TIMEOUT_MS
            );
          }),
        ]);
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      }
    };
    const run = previous.catch(() => undefined).then(() => runWithTimeout());
    const settled = run.then(
      () => undefined,
      () => undefined
    );
    docWriteQueuesRef.current.set(docKey, settled);
    try {
      return await run;
    } finally {
      if (docWriteQueuesRef.current.get(docKey) === settled) {
        docWriteQueuesRef.current.delete(docKey);
      }
    }
  }, []);

  // Track deleted doc keys persistently so reload/restart and real-time snapshot merges never resurrect removed seed/cloud docs
  const deletedDocKeysRef = useRef<Set<string>>(new Set(bootDeleted));
  const firebaseUserRef = useRef<User | null>(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  const syncDeletedDocKeysToProfile = useCallback(
    async (keys: ReadonlySet<string>, uOverride?: User | null) => {
      const u = uOverride ?? auth?.currentUser ?? firebaseUserRef.current;
      const scopeKey = u?.uid || 'demo';
      saveDeletedKeysToStorage(scopeKey, keys);
      if (!db || !u || !u.emailVerified) return;
      const normalized = normalizeDeletedDocKeys(keys);
      await enqueueDocOp(`users/${u.uid}`, async () => {
        try {
          const userRef = doc(db!, 'users', u.uid);
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            await updateDoc(userRef, {
              deletedDocKeys: normalized,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.warn('Could not sync deletedDocKeys to user profile:', err);
        }
      });
    },
    [enqueueDocOp]
  );

  const recordDeletedDocKeys = useCallback(
    (docKeys: string[]) => {
      if (docKeys.length === 0) return;
      let changed = false;
      docKeys.forEach((k) => {
        if (!deletedDocKeysRef.current.has(k)) {
          deletedDocKeysRef.current.add(k);
          changed = true;
        }
      });
      if (changed) {
        void syncDeletedDocKeysToProfile(deletedDocKeysRef.current);
      }
    },
    [syncDeletedDocKeysToProfile]
  );

  const unmarkDeletedDocKeys = useCallback(
    (docKeys: string[]) => {
      if (docKeys.length === 0) return;
      let changed = false;
      docKeys.forEach((k) => {
        if (deletedDocKeysRef.current.delete(k)) {
          changed = true;
        }
      });
      if (changed) {
        void syncDeletedDocKeysToProfile(deletedDocKeysRef.current);
      }
    },
    [syncDeletedDocKeysToProfile]
  );

  // Strictly per-floor Undo / Redo history (boundary + objects isolated per floorId)
  const [floorHistory, setFloorHistory] = useState<FloorHistoryMap>({});
  const floorHistoryRef = useRef<FloorHistoryMap>({});
  floorHistoryRef.current = floorHistory;
  const lastPropertyUndoAtRef = useRef<Map<string, number>>(new Map());

  // Single atomic reconciliation when data arrays change (e.g. Cloud sync or delete)
  useEffect(() => {
    const next = reconcileSelection(
      {
        siteId: selectedSiteId,
        warehouseId: selectedWarehouseId,
        buildingId: selectedBuildingId,
        floorId: selectedFloorId,
      },
      sites,
      warehouses,
      buildings,
      floors
    );
    if (
      next.siteId !== selectedSiteId ||
      next.warehouseId !== selectedWarehouseId ||
      next.buildingId !== selectedBuildingId ||
      next.floorId !== selectedFloorId
    ) {
      applySelectionAtomically(next);
    }
  }, [
    sites,
    warehouses,
    buildings,
    floors,
    selectedSiteId,
    selectedWarehouseId,
    selectedBuildingId,
    selectedFloorId,
    applySelectionAtomically,
  ]);

  const ensureCurrentUserProfile = useCallback(
    async (uOverride?: User | null, roleHint?: UserRole) => {
      const u = uOverride ?? auth?.currentUser ?? firebaseUserRef.current;
      if (!db || !u || !u.emailVerified) return;
      const existingPromise = profilePromiseRef.current.get(u.uid);
      if (existingPromise) {
        await existingPromise;
        return;
      }
      const syncPromise = (async () => {
        const userRef = doc(db!, 'users', u.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const isBoot = normalizeEmail(u.email) === BOOTSTRAPPED_ADMIN_EMAIL;
          const initialRole: UserRole = isBoot
            ? 'super_admin'
            : roleHint === 'customer_viewer'
              ? 'customer_viewer'
              : 'operational_user';
          await setDoc(userRef, {
            uid: u.uid,
            email: normalizeEmail(u.email || `${u.uid}@user.local`).slice(0, 254),
            displayName: (u.displayName || u.email || 'User').slice(0, 120),
            role: initialRole,
            status: 'active',
            assignedSiteIds: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      })().catch((err) => {
        profilePromiseRef.current.delete(u.uid);
        throw err;
      });
      profilePromiseRef.current.set(u.uid, syncPromise);
      await syncPromise;
    },
    []
  );

  // Firebase Auth & Connectivity Check + Multi-Email Shared Workspace Detection
  useEffect(() => {
    let mounted = true;
    testConnection().then((res) => {
      if (!mounted) return;
      if (!firebaseConfigured || res.offline) {
        setDbState('offline_demo');
        setDbMessage(res.message || 'Firebase offline — running in local demo sandbox.');
      } else if (auth?.currentUser) {
        setDbState('connected_live');
        setDbMessage('Connected to Cloud Firestore');
      } else {
        setDbMessage('Firestore reachable. Sign in with Google to sync live data.');
      }
    });

    if (!auth) {
      setAuthResolved(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u && firebaseConfigured) {
        ensuredDocsRef.current.clear();
        const normEmail = normalizeEmail(u.email);
        const isBootAdmin = Boolean(u.emailVerified && normEmail === BOOTSTRAPPED_ADMIN_EMAIL);

        let resolvedMode: WorkspaceAccessMode = isBootAdmin ? 'admin_shared' : 'personal_isolated';
        let matchedMember: AppUser | null = null;

        if (!isBootAdmin && db && u.emailVerified && normEmail) {
          const extractActiveMember = (docId: string, d: Record<string, unknown>): AppUser | null => {
            if (d.status !== 'active') return null;
            return {
              uid: String(d.id || docId),
              email: normalizeEmail(String(d.email || normEmail)),
              displayName: String(d.displayName || u.displayName || normEmail),
              role: (d.role as UserRole) || 'operational_user',
              assignedSiteIds: Array.isArray(d.assignedSiteIds) ? (d.assignedSiteIds as string[]) : [],
              assignedCustomerId:
                typeof d.assignedCustomerId === 'string' && d.assignedCustomerId
                  ? d.assignedCustomerId
                  : undefined,
              status: 'active',
            };
          };

          try {
            // Primary: deterministic point lookup (never subject to Firestore list-query static analyzer limits)
            const deterministicId = buildMemberDocId(normEmail);
            const directSnap = await getDoc(doc(db, 'workspaceMembers', deterministicId));
            if (directSnap.exists()) {
              const candidate = extractActiveMember(
                directSnap.id,
                directSnap.data() as Record<string, unknown>
              );
              if (candidate) {
                matchedMember = candidate;
                resolvedMode = 'team_shared';
              }
            }
          } catch (err) {
            console.warn('Direct workspace membership lookup check:', err);
          }

          // Fallback: query by email in case a legacy membership doc was saved with a non-deterministic ID
          if (!matchedMember) {
            try {
              const memSnap = await getDocs(
                query(collection(db, 'workspaceMembers'), where('email', '==', normEmail))
              );
              for (const docSnap of memSnap.docs) {
                const candidate = extractActiveMember(
                  docSnap.id,
                  docSnap.data() as Record<string, unknown>
                );
                if (candidate) {
                  matchedMember = candidate;
                  resolvedMode = 'team_shared';
                  break;
                }
              }
            } catch (err) {
              console.warn('Fallback workspace membership query check:', err);
            }
          }
        }

        const prefix =
          resolvedMode === 'admin_shared' || resolvedMode === 'team_shared'
            ? null
            : getUserSeedPrefix(u.uid, u.email);
        const storedDeleted = loadDeletedKeysFromStorage(u.uid);
        const scopedDeleted = new Set<string>(
          Array.from(storedDeleted).map((k) => scopeDeletedDocKey(k, prefix))
        );
        deletedDocKeysRef.current = scopedDeleted;

        const applyScopedAndFiltered = (deletedSet: ReadonlySet<string>) => {
          const nextSites = filterOutDeleted(scopeSites(INITIAL_SITES, prefix), 'sites', deletedSet);
          const nextWhs = filterOutDeleted(scopeWarehouses(INITIAL_WAREHOUSES, prefix), 'warehouses', deletedSet);
          const nextBlds = filterOutDeleted(scopeBuildings(INITIAL_BUILDINGS, prefix), 'buildings', deletedSet);
          const nextFlrs = filterOutDeleted(scopeFloors(INITIAL_FLOORS, prefix), 'floors', deletedSet);
          const nextObjs = filterOutDeleted(scopeLayoutObjects(INITIAL_LAYOUT_OBJECTS, prefix), 'layoutObjects', deletedSet);
          const nextVers = filterOutDeleted(scopeLayoutVersions(INITIAL_LAYOUT_VERSIONS, prefix), 'layoutVersions', deletedSet);
          const nextCusts = filterOutDeleted(scopeCustomers(INITIAL_CUSTOMERS, prefix), 'customers', deletedSet);
          const nextAllocs = filterOutDeleted(scopeAllocations(INITIAL_ALLOCATIONS, prefix), 'allocations', deletedSet);
          const nextOpps = filterOutDeleted(scopeSalesOpportunities(INITIAL_SALES_OPPORTUNITIES, prefix), 'salesOpportunities', deletedSet);
          const nextKz = filterOutDeleted(scopeKaizenProjects(INITIAL_KAIZEN_PROJECTS, prefix), 'kaizenProjects', deletedSet);
          const nextPres = filterOutDeleted(scopePresentations(INITIAL_PRESENTATIONS, prefix), 'presentations', deletedSet);

          sitesRef.current = nextSites;
          warehousesRef.current = nextWhs;
          buildingsRef.current = nextBlds;
          floorsRef.current = nextFlrs;
          layoutObjectsRef.current = nextObjs;
          customersRef.current = nextCusts;

          const recoveredUnsynced = loadUnsyncedSimulations(u.uid);
          const filteredUnsynced: Record<string, LayoutSimulation> = {};
          for (const [sid, sVal] of Object.entries(recoveredUnsynced)) {
            if (!deletedSet.has(makeDocKey('layoutSimulations', sid))) {
              filteredUnsynced[sid] = sVal;
            }
          }
          unsyncedSimMapRef.current = filteredUnsynced;
          setUnsyncedSimMap(filteredUnsynced);
          failedSimIdsRef.current.clear();
          setFailedSimulationIds([]);
          const initialSims = sortLayoutSimulations(Object.values(filteredUnsynced));

          setSites(nextSites);
          setWarehouses(nextWhs);
          setBuildings(nextBlds);
          setFloors(nextFlrs);
          setLayoutObjects(nextObjs);
          setLayoutVersions(nextVers);
          layoutSimulationsRef.current = initialSims;
          setLayoutSimulations(initialSims);
          setSelectedSimulationId(initialSims[0]?.id || '');
          ackedSimulationSigsRef.current.clear();
          latestLocalSimRevisionRef.current.clear();
          setCloudSyncError(null);
          setCustomers(nextCusts);
          setAllocations(nextAllocs);
          setSalesOpportunities(nextOpps);
          setKaizenProjects(nextKz);
          setPresentations(nextPres);
          const scopedSite = scopeSeedId(selectedSiteIdRef.current, prefix);
          const resolvedSiteId = nextSites.some((s) => s.id === scopedSite) ? scopedSite : nextSites[0]?.id || '';
          const scopedFlr = scopeSeedId(selectedFloorIdRef.current, prefix);
          const matchedFlr = nextFlrs.find((f) => f.id === scopedFlr && f.siteId === resolvedSiteId);
          const nextSel = matchedFlr
            ? {
                siteId: matchedFlr.siteId,
                warehouseId: matchedFlr.warehouseId,
                buildingId: matchedFlr.buildingId,
                floorId: matchedFlr.id,
              }
            : selectSiteCascade(resolvedSiteId, nextWhs, nextBlds, nextFlrs);
          applySelectionAtomically(nextSel);
          setActiveCustomerViewerId((prev) => scopeSeedId(prev, prefix));
          floorHistoryRef.current = {};
          setFloorHistory({});
          lastPropertyUndoAtRef.current.clear();
        };

        applyScopedAndFiltered(scopedDeleted);

        workspaceAccessModeRef.current = resolvedMode;
        setWorkspaceAccessMode(resolvedMode);
        setFirebaseUser(u);
        setDbState('connected_live');
        setDbMessage(`Connected as ${u.email}`);
        setAuthResolved(true);

        if (isBootAdmin) {
          setActiveRole('super_admin');
        } else if (matchedMember) {
          setActiveRole(matchedMember.role);
          if (matchedMember.role === 'customer_viewer') {
            if (matchedMember.assignedCustomerId) {
              setActiveCustomerViewerId(matchedMember.assignedCustomerId);
            }
            setActiveModule('presentation');
          }
        } else {
          const matchedSeed = usersRef.current.find((usr) => normalizeEmail(usr.email) === normEmail);
          setActiveRole(matchedSeed ? matchedSeed.role : 'operational_user');
        }

        // Ensure Firestore /users/{uid} profile exists and pull cloud deletedDocKeys tombstones
        try {
          await ensureCurrentUserProfile(u, matchedMember?.role);
          if (db) {
            const profileSnap = await getDoc(doc(db, 'users', u.uid));
            if (profileSnap.exists()) {
              const cloudKeys = (profileSnap.data() as { deletedDocKeys?: unknown }).deletedDocKeys;
              if (Array.isArray(cloudKeys) && cloudKeys.length > 0) {
                const normalizedCloud = normalizeDeletedDocKeys(cloudKeys).map((k) =>
                  scopeDeletedDocKey(k, prefix)
                );
                let added = false;
                normalizedCloud.forEach((k) => {
                  if (!deletedDocKeysRef.current.has(k)) {
                    deletedDocKeysRef.current.add(k);
                    added = true;
                  }
                });
                if (added) {
                  saveDeletedKeysToStorage(u.uid, deletedDocKeysRef.current);
                  const dSet = deletedDocKeysRef.current;
                  setSites((prev) => {
                    const next = filterOutDeleted(prev, 'sites', dSet);
                    sitesRef.current = next;
                    return next;
                  });
                  setWarehouses((prev) => {
                    const next = filterOutDeleted(prev, 'warehouses', dSet);
                    warehousesRef.current = next;
                    return next;
                  });
                  setBuildings((prev) => {
                    const next = filterOutDeleted(prev, 'buildings', dSet);
                    buildingsRef.current = next;
                    return next;
                  });
                  setFloors((prev) => {
                    const next = filterOutDeleted(prev, 'floors', dSet);
                    floorsRef.current = next;
                    return next;
                  });
                  setLayoutObjects((prev) => {
                    const next = filterOutDeleted(prev, 'layoutObjects', dSet);
                    layoutObjectsRef.current = next;
                    return next;
                  });
                  setLayoutVersions((prev) => filterOutDeleted(prev, 'layoutVersions', dSet));
                  setLayoutSimulations((prev) => {
                    const next = filterOutDeleted(prev, 'layoutSimulations', dSet);
                    layoutSimulationsRef.current = next;
                    return next;
                  });
                  setCustomers((prev) => {
                    const next = filterOutDeleted(prev, 'customers', dSet);
                    customersRef.current = next;
                    return next;
                  });
                  setAllocations((prev) => filterOutDeleted(prev, 'allocations', dSet));
                  setSalesOpportunities((prev) => filterOutDeleted(prev, 'salesOpportunities', dSet));
                  setKaizenProjects((prev) => filterOutDeleted(prev, 'kaizenProjects', dSet));
                  setPresentations((prev) => filterOutDeleted(prev, 'presentations', dSet));
                }
              }
            }
          }
        } catch (err) {
          console.warn('User profile sync check:', err);
        }
      } else {
        ensuredDocsRef.current.clear();
        knownExistingDocsRef.current.clear();
        docMemberEmailsRef.current.clear();
        docRawMemberEmailsRef.current.clear();
        latestSnapshotDocsRef.current.clear();
        deferredReconcileTimersRef.current.forEach((tm) => clearTimeout(tm));
        deferredReconcileTimersRef.current.clear();
        autoBackfilledSimKeyRef.current = '';
        autoSyncedUserRolesSigRef.current = '';
        pendingDocCountsRef.current.clear();
        lastLocalCommitAtRef.current.clear();
        failedDocKeysRef.current.clear();
        failedDocPayloadsRef.current.clear();
        debouncedObjectWritesRef.current.forEach((entry) => {
          clearTimeout(entry.timer);
          entry.resolvers.forEach((r) => r());
        });
        debouncedObjectWritesRef.current.clear();
        debouncedSimulationWritesRef.current.forEach((entry) => {
          clearTimeout(entry.timer);
          entry.resolvers.forEach((r) => r());
        });
        debouncedSimulationWritesRef.current.clear();
        ackedSimulationSigsRef.current.clear();
        latestLocalSimRevisionRef.current.clear();
        unsyncedSimMapRef.current = {};
        setUnsyncedSimMap({});
        failedSimIdsRef.current.clear();
        setFailedSimulationIds([]);
        setCloudSyncPendingCount(0);
        setCloudSyncError(null);
        workspaceAccessModeRef.current = 'demo';
        setWorkspaceAccessMode('demo');
        setFirebaseUser(null);
        setUsers(INITIAL_USERS);
        usersRef.current = INITIAL_USERS;
        // Reset workspace back to demo seed dataset while honoring locally deleted tombstones
        const demoDeleted = loadDeletedKeysFromStorage('demo');
        deletedDocKeysRef.current = demoDeleted;
        const nextSites = filterOutDeleted(INITIAL_SITES, 'sites', demoDeleted);
        const nextWhs = filterOutDeleted(INITIAL_WAREHOUSES, 'warehouses', demoDeleted);
        const nextBlds = filterOutDeleted(INITIAL_BUILDINGS, 'buildings', demoDeleted);
        const nextFlrs = filterOutDeleted(INITIAL_FLOORS, 'floors', demoDeleted);
        const nextObjs = filterOutDeleted(INITIAL_LAYOUT_OBJECTS, 'layoutObjects', demoDeleted);
        const nextCusts = filterOutDeleted(INITIAL_CUSTOMERS, 'customers', demoDeleted);
        sitesRef.current = nextSites;
        warehousesRef.current = nextWhs;
        buildingsRef.current = nextBlds;
        floorsRef.current = nextFlrs;
        layoutObjectsRef.current = nextObjs;
        customersRef.current = nextCusts;
        setSites(nextSites);
        setWarehouses(nextWhs);
        setBuildings(nextBlds);
        setFloors(nextFlrs);
        setLayoutObjects(nextObjs);
        setLayoutVersions(filterOutDeleted(INITIAL_LAYOUT_VERSIONS, 'layoutVersions', demoDeleted));
        layoutSimulationsRef.current = [];
        setLayoutSimulations([]);
        setSelectedSimulationId('');
        setCustomers(nextCusts);
        setAllocations(filterOutDeleted(INITIAL_ALLOCATIONS, 'allocations', demoDeleted));
        setSalesOpportunities(filterOutDeleted(INITIAL_SALES_OPPORTUNITIES, 'salesOpportunities', demoDeleted));
        setKaizenProjects(filterOutDeleted(INITIAL_KAIZEN_PROJECTS, 'kaizenProjects', demoDeleted));
        setPresentations(filterOutDeleted(INITIAL_PRESENTATIONS, 'presentations', demoDeleted));
        applySelectionAtomically(selectSiteCascade(nextSites[0]?.id || '', nextWhs, nextBlds, nextFlrs));
        setActiveCustomerViewerId(nextCusts[0]?.id || 'cust-01');
        floorHistoryRef.current = {};
        setFloorHistory({});
        lastPropertyUndoAtRef.current.clear();
        if (firebaseConfigured) {
          setDbState('auth_required_demo');
          setDbMessage('Demo Sandbox Mode (Sign in to persist to Firestore)');
        }
        setAuthResolved(true);
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [ensureCurrentUserProfile]);

  // Real-time multi-device & multi-email Firestore subscriptions
  useEffect(() => {
    if (!db || !firebaseUser || workspaceAccessMode === 'demo') return;
    const uid = firebaseUser.uid;
    const normEmail = normalizeEmail(firebaseUser.email);
    const isBootAdmin = Boolean(firebaseUser.emailVerified && normEmail === BOOTSTRAPPED_ADMIN_EMAIL);
    const unsubs: Array<() => void> = [];

    // 1. Live team membership roster & instant role/revocation updates
    const mapMemberDoc = (docId: string, d: Record<string, unknown>): AppUser => ({
      uid: String(d.id || docId),
      email: normalizeEmail(String(d.email || '')),
      displayName: String(d.displayName || d.email || 'Team Member'),
      role: (d.role as UserRole) || 'operational_user',
      assignedSiteIds: Array.isArray(d.assignedSiteIds) ? (d.assignedSiteIds as string[]) : [],
      assignedCustomerId:
        typeof d.assignedCustomerId === 'string' && d.assignedCustomerId ? d.assignedCustomerId : undefined,
      status: d.status === 'inactive' ? 'inactive' : 'active',
    });

    if (isBootAdmin) {
      const unsubMembers = onSnapshot(
        collection(db, 'workspaceMembers'),
        (snap) => {
          const cloudMembers = snap.docs
            .map((d) => mapMemberDoc(d.id, d.data() as Record<string, unknown>))
            .filter((m) => m.email.includes('@'));
          const hasAdmin = cloudMembers.some((m) => normalizeEmail(m.email) === BOOTSTRAPPED_ADMIN_EMAIL);
          const merged: AppUser[] = hasAdmin
            ? cloudMembers
            : [
                {
                  uid: buildMemberDocId(BOOTSTRAPPED_ADMIN_EMAIL),
                  email: BOOTSTRAPPED_ADMIN_EMAIL,
                  displayName: firebaseUser.displayName || 'Super Admin',
                  role: 'super_admin',
                  assignedSiteIds: sitesRef.current.map((s) => s.id),
                  status: 'active',
                },
                ...cloudMembers,
              ];
          usersRef.current = merged;
          activeTeamEmailsRef.current = buildActiveTeamEmails(merged, firebaseUser.email);
          setUsers(merged);

          const rosterSig = merged
            .map((m) => `${normalizeEmail(m.email)}:${m.role}:${m.status}`)
            .sort()
            .join('|');
          if (rosterSig && autoSyncedUserRolesSigRef.current !== rosterSig) {
            autoSyncedUserRolesSigRef.current = rosterSig;
            void (async () => {
              try {
                const usersSnap = await getDocs(collection(db!, 'users'));
                const byEmail = new Map(
                  merged
                    .map((m) => [normalizeEmail(m.email), m] as const)
                    .filter(([em]) => Boolean(em && em.includes('@')))
                );
                for (const uDoc of usersSnap.docs) {
                  const uData = uDoc.data() as { email?: string; role?: string; status?: string };
                  const uEmail = normalizeEmail(uData.email);
                  if (!uEmail || uEmail === BOOTSTRAPPED_ADMIN_EMAIL) continue;
                  const member = byEmail.get(uEmail);
                  if (member && (uData.role !== member.role || uData.status !== member.status)) {
                    await updateDoc(uDoc.ref, {
                      role: member.role,
                      status: member.status,
                      updatedAt: serverTimestamp(),
                    }).catch(() => {});
                  }
                }
              } catch {
                autoSyncedUserRolesSigRef.current = '';
              }
            })();
          }
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'workspaceMembers')
      );
      unsubs.push(unsubMembers);
    } else if (firebaseUser.emailVerified && normEmail) {
      // Listen directly to own deterministic membership doc so role updates, invites, or revocations apply live
      const selfMemberDocRef = doc(db, 'workspaceMembers', buildMemberDocId(normEmail));
      const unsubSelfMember = onSnapshot(
        selfMemberDocRef,
        (docSnap) => {
          if (docSnap.exists() && (docSnap.data() as { status?: string }).status === 'active') {
            const member = mapMemberDoc(docSnap.id, docSnap.data() as Record<string, unknown>);
            setActiveRole(member.role);
            if (member.role === 'customer_viewer') {
              if (member.assignedCustomerId) setActiveCustomerViewerId(member.assignedCustomerId);
              setActiveModule('presentation');
            }
            if (workspaceAccessModeRef.current !== 'team_shared') {
              workspaceAccessModeRef.current = 'team_shared';
              setWorkspaceAccessMode('team_shared');
            }
          } else if (workspaceAccessModeRef.current === 'team_shared') {
            workspaceAccessModeRef.current = 'personal_isolated';
            setWorkspaceAccessMode('personal_isolated');
          }
        },
        (err) => {
          console.warn('Self membership doc listener warning:', err);
        }
      );
      unsubs.push(unsubSelfMember);

      if (workspaceAccessMode === 'team_shared' && activeRoleRef.current !== 'customer_viewer') {
        const unsubTeamRoster = onSnapshot(
          query(collection(db, 'workspaceMembers'), where('memberEmails', 'array-contains', normEmail)),
          (snap) => {
            const roster = snap.docs
              .map((d) => mapMemberDoc(d.id, d.data() as Record<string, unknown>))
              .filter((m) => m.email.includes('@'));
            if (roster.length > 0) {
              usersRef.current = roster;
              activeTeamEmailsRef.current = buildActiveTeamEmails(roster, firebaseUser.email);
              setUsers(roster);
            }
          },
          (err) => {
            console.warn('Team roster listener warning:', err);
          }
        );
        unsubs.push(unsubTeamRoster);
      }
    }

    // 2. Real-time operational collections with added / modified / removed propagation
    const buildCollectionQuery = (colName: string) => {
      if (workspaceAccessMode === 'admin_shared') {
        return collection(db!, colName);
      }
      if (workspaceAccessMode === 'team_shared' && firebaseUser.emailVerified && normEmail) {
        if (colName === 'presentations' && activeRoleRef.current === 'customer_viewer') {
          return query(
            collection(db!, colName),
            where('viewerEmail', '==', normEmail),
            where('approved', '==', true)
          );
        }
        return query(collection(db!, colName), where('memberEmails', 'array-contains', normEmail));
      }
      return query(collection(db!, colName), where('ownerId', '==', uid));
    };

    const hydratedCollections = new Set<string>();
    const deferredDocSets = new Map<string, Set<string>>();
    let cloudWorkspaceDetected = false;

    const finalizeCollectionState = <T extends { id: string }>(
      colName: string,
      items: T[]
    ): T[] => {
      if (colName === 'layoutSimulations') {
        return sortLayoutSimulations(items as unknown as LayoutSimulation[]) as unknown as T[];
      }
      return items;
    };

    const scheduleDeferredReconcile = <T extends { id: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      refSync?: React.MutableRefObject<T[]>,
      transform?: (raw: T, existing?: T) => T
    ) => {
      const prevTimer = deferredReconcileTimersRef.current.get(colName);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        deferredReconcileTimersRef.current.delete(colName);
        const pendingIds = Array.from(deferredDocSets.get(colName) || []);
        if (pendingIds.length === 0) return;

        const latestDocs = (latestSnapshotDocsRef.current.get(colName) || []) as ReadonlyArray<{
          docId: string;
          data: T;
        }>;
        const latestMap = new Map(latestDocs.map((d) => [d.docId, d.data]));
        const now = Date.now();
        const readyChanges: SnapshotDocChange<T>[] = [];
        const stillWaiting: string[] = [];

        for (const docId of pendingIds) {
          const docKey = `${colName}/${docId}`;
          if (colName !== 'layoutSimulations' && failedDocKeysRef.current.has(docKey)) {
            continue;
          }
          const inFlightCount = pendingDocCountsRef.current.get(docKey) || 0;
          const lastCommit = lastLocalCommitAtRef.current.get(docKey);
          const inCooldown = typeof lastCommit === 'number' && now - lastCommit < 1500;
          if (inFlightCount > 0 || inCooldown) {
            stillWaiting.push(docId);
            continue;
          }
          if (colName === 'layoutSimulations' && docId in unsyncedSimMapRef.current) {
            const latestData = latestMap.get(docId);
            if (latestData) {
              readyChanges.push({ type: 'modified', docId, data: latestData });
            }
            continue;
          }
          const latestData = latestMap.get(docId);
          if (latestData) {
            readyChanges.push({ type: 'modified', docId, data: latestData });
          } else {
            readyChanges.push({ type: 'removed', docId });
          }
        }

        const nextSet = new Set(stillWaiting);
        if (nextSet.size > 0) {
          deferredDocSets.set(colName, nextSet);
          scheduleDeferredReconcile(colName, setter, refSync, transform);
        } else {
          deferredDocSets.delete(colName);
        }

        if (readyChanges.length === 0) return;
        setter((prev) => {
          const res = mergeRealtimeCollectionSnapshot<T>({
            prev,
            colName,
            changes: readyChanges,
            deletedDocKeys: deletedDocKeysRef.current,
            dirtyDocKeys: failedDocKeysRef.current,
            pendingDocCounts: pendingDocCountsRef.current,
            lastLocalCommitAt: lastLocalCommitAtRef.current,
            nowMs: now,
            cooldownMs: 1500,
            transform,
          });
          let orderedNext = res.changed ? finalizeCollectionState(colName, res.next) : res.next;

          if (colName === 'layoutSimulations') {
            const cloudSims = orderedNext as unknown as LayoutSimulation[];
            const currentUnsynced = unsyncedSimMapRef.current;
            const deletedSimIds = new Set(
              Array.from(deletedDocKeysRef.current)
                .filter((k) => k.startsWith('layoutSimulations/'))
                .map((k) => k.slice('layoutSimulations/'.length))
            );
            for (const cs of cloudSims) {
              if (!(cs.id in currentUnsynced)) {
                ackedSimulationSigsRef.current.set(cs.id, computeSimulationPayloadSignature(cs));
              }
            }
            const reconciled = reconcileCloudAndUnsyncedSimulations(
              cloudSims,
              currentUnsynced,
              deletedSimIds
            );
            if (reconciled.clearedSimIds.length > 0) {
              let updatedUnsynced = currentUnsynced;
              let failedChanged = false;
              for (const clearedId of reconciled.clearedSimIds) {
                const cloudMatch = cloudSims.find((c) => c.id === clearedId);
                if (cloudMatch) {
                  ackedSimulationSigsRef.current.set(
                    clearedId,
                    computeSimulationPayloadSignature(cloudMatch)
                  );
                }
                updatedUnsynced = removeUnsyncedSimulation(uid, clearedId, updatedUnsynced);
                if (failedSimIdsRef.current.delete(clearedId)) {
                  failedChanged = true;
                }
              }
              unsyncedSimMapRef.current = updatedUnsynced;
              setUnsyncedSimMap(updatedUnsynced);
              if (failedChanged) {
                syncFailedSimIdsState();
              }
              if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
                setCloudSyncError(null);
              }
            }
            orderedNext = reconciled.merged as unknown as T[];
            if (refSync) {
              refSync.current = orderedNext;
            }
            return orderedNext;
          }

          if (res.changed && refSync) {
            refSync.current = orderedNext;
          }
          return orderedNext;
        });
        setLastRealtimeSyncAt(new Date(now).toISOString());
      }, 1600);
      deferredReconcileTimersRef.current.set(colName, timer);
    };

    const subscribeRealtime = <T extends { id: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      refSync?: React.MutableRefObject<T[]>,
      transform?: (raw: T, existing?: T) => T
    ) => {
      const q = buildCollectionQuery(colName);
      const u = onSnapshot(
        q,
        (snap) => {
          const isInitialSnapshot = !hydratedCollections.has(colName);
          hydratedCollections.add(colName);

          if (colName === 'sites') {
            if (!snap.empty) {
              cloudWorkspaceDetected = true;
            } else if (
              isInitialSnapshot &&
              workspaceAccessMode === 'admin_shared' &&
              !autoBootstrappedAdminRef.current &&
              sitesRef.current.length > 0
            ) {
              autoBootstrappedAdminRef.current = true;
              void syncDemoDataToFirestoreRef.current();
            }
          } else if (!snap.empty) {
            cloudWorkspaceDetected = true;
          }

          const nowMs = Date.now();
          const allSnapshotDocs = snap.docs.map((d) => {
            const raw = d.data() as T & { memberEmails?: unknown };
            const docId = (raw as { id?: string }).id || d.id;
            knownExistingDocsRef.current.add(`${uid}:${colName}/${docId}`);
            if (Array.isArray(raw.memberEmails)) {
              const rawStrings = raw.memberEmails.filter((em): em is string => typeof em === 'string');
              docRawMemberEmailsRef.current.set(`${colName}/${docId}`, rawStrings);
              docMemberEmailsRef.current.set(
                `${colName}/${docId}`,
                rawStrings.map((em) => normalizeEmail(em)).filter(Boolean)
              );
            }
            return { docId, data: { ...raw, id: docId } as T };
          });
          latestSnapshotDocsRef.current.set(colName, allSnapshotDocs);

          const docChanges = snap.docChanges();
          const changes: SnapshotDocChange<T>[] = docChanges.map((ch) => {
            const raw = ch.doc.data() as T;
            const docId = (raw as { id?: string }).id || ch.doc.id;
            const knownKey = `${uid}:${colName}/${docId}`;
            if (ch.type === 'removed') {
              knownExistingDocsRef.current.delete(knownKey);
              docMemberEmailsRef.current.delete(`${colName}/${docId}`);
              docRawMemberEmailsRef.current.delete(`${colName}/${docId}`);
              return { type: 'removed', docId };
            }
            knownExistingDocsRef.current.add(knownKey);
            return { type: ch.type, docId, data: { ...raw, id: docId } };
          });

          if (!isInitialSnapshot && changes.length === 0) return;

          const deferredForCol: string[] = [];
          setter((prev) => {
            const res = hydrateOrMergeRealtimeSnapshot<T>({
              isInitialSnapshot,
              allSnapshotDocs,
              replaceEvenIfEmpty: cloudWorkspaceDetected,
              prev,
              colName,
              changes,
              deletedDocKeys: deletedDocKeysRef.current,
              dirtyDocKeys: failedDocKeysRef.current,
              pendingDocCounts: pendingDocCountsRef.current,
              lastLocalCommitAt: lastLocalCommitAtRef.current,
              nowMs,
              cooldownMs: 1500,
              transform,
            });
            if (res.deferredDocIds.length > 0) {
              deferredForCol.push(...res.deferredDocIds);
            }
            let orderedNext = res.changed ? finalizeCollectionState(colName, res.next) : res.next;

            if (colName === 'layoutSimulations') {
              const cloudSims = orderedNext as unknown as LayoutSimulation[];
              const currentUnsynced = unsyncedSimMapRef.current;
              const deletedSimIds = new Set(
                Array.from(deletedDocKeysRef.current)
                  .filter((k) => k.startsWith('layoutSimulations/'))
                  .map((k) => k.slice('layoutSimulations/'.length))
              );
              for (const cs of cloudSims) {
                if (!(cs.id in currentUnsynced)) {
                  ackedSimulationSigsRef.current.set(cs.id, computeSimulationPayloadSignature(cs));
                }
              }
              if (Object.keys(currentUnsynced).length > 0 || isInitialSnapshot) {
                const reconciled = reconcileCloudAndUnsyncedSimulations(
                  cloudSims,
                  currentUnsynced,
                  deletedSimIds
                );
                if (reconciled.clearedSimIds.length > 0) {
                  let updatedUnsynced = currentUnsynced;
                  let failedChanged = false;
                  for (const clearedId of reconciled.clearedSimIds) {
                    const cloudMatch = cloudSims.find((c) => c.id === clearedId);
                    if (cloudMatch) {
                      ackedSimulationSigsRef.current.set(
                        clearedId,
                        computeSimulationPayloadSignature(cloudMatch)
                      );
                    }
                    updatedUnsynced = removeUnsyncedSimulation(uid, clearedId, updatedUnsynced);
                    if (failedSimIdsRef.current.delete(clearedId)) {
                      failedChanged = true;
                    }
                  }
                  unsyncedSimMapRef.current = updatedUnsynced;
                  setUnsyncedSimMap(updatedUnsynced);
                  if (failedChanged) {
                    syncFailedSimIdsState();
                  }
                }
                if (isInitialSnapshot) {
                  let addedStale = false;
                  for (const remainingId of Object.keys(reconciled.stillUnsynced)) {
                    const isActivelyPending =
                      debouncedSimulationWritesRef.current.has(remainingId) ||
                      (pendingDocCountsRef.current.get(`layoutSimulations/${remainingId}`) || 0) > 0;
                    if (!isActivelyPending && !failedSimIdsRef.current.has(remainingId)) {
                      failedSimIdsRef.current.add(remainingId);
                      addedStale = true;
                    }
                  }
                  if (addedStale) {
                    syncFailedSimIdsState();
                  }
                }
                if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
                  setCloudSyncError(null);
                }
                orderedNext = reconciled.merged as unknown as T[];
                if (refSync) {
                  refSync.current = orderedNext;
                }
                return orderedNext;
              }
            }

            if (res.changed && refSync) {
              refSync.current = orderedNext;
            }
            return orderedNext;
          });

          if (deferredForCol.length > 0) {
            const setForCol = deferredDocSets.get(colName) || new Set<string>();
            deferredForCol.forEach((id) => setForCol.add(id));
            deferredDocSets.set(colName, setForCol);
            scheduleDeferredReconcile(colName, setter, refSync, transform);
          }

          setLastRealtimeSyncAt(new Date(nowMs).toISOString());
        },
        (err) => {
          console.error(`Realtime subscription error on ${colName}:`, err);
          setCloudSyncError(formatCloudSyncError(err, languageRef.current));
        }
      );
      unsubs.push(u);
    };

    subscribeRealtime<Site>('sites', setSites, sitesRef);
    subscribeRealtime<Warehouse>('warehouses', setWarehouses, warehousesRef);
    subscribeRealtime<Building>('buildings', setBuildings, buildingsRef);
    subscribeRealtime<Floor>('floors', setFloors, floorsRef, (f) => ({
      ...f,
      boundary: normalizePointList((f as { boundary?: unknown }).boundary),
      boundaryLocked: Boolean((f as { boundaryLocked?: unknown }).boundaryLocked),
    }));
    subscribeRealtime<LayoutObject>('layoutObjects', setLayoutObjects, layoutObjectsRef, (o) => {
      const pts = normalizePointList((o as { polygonPoints?: unknown }).polygonPoints);
      return pts.length > 0 ? { ...o, polygonPoints: pts } : o;
    });
    subscribeRealtime<LayoutVersion>('layoutVersions', setLayoutVersions, undefined, (v, existing) => ({
      ...v,
      remarks: typeof v.remarks === 'string' ? v.remarks : '',
      createdBy:
        typeof v.createdBy === 'string' && v.createdBy
          ? v.createdBy
          : existing?.createdBy || firebaseUser.displayName || firebaseUser.email || 'User',
      createdAt: timestampToIso((v as { createdAt?: unknown }).createdAt),
      snapshotBoundary:
        Array.isArray(v.snapshotBoundary) && v.snapshotBoundary.length >= 3
          ? normalizePointList(v.snapshotBoundary)
          : existing?.snapshotBoundary || [],
      snapshotObjects:
        Array.isArray(v.snapshotObjects) && v.snapshotObjects.length > 0
          ? v.snapshotObjects
          : existing?.snapshotObjects || [],
      grossArea: Number(v.grossArea) || 0,
      netUsableArea: Number(v.netUsableArea) || 0,
    }));
    subscribeRealtime<LayoutSimulation>(
      'layoutSimulations',
      setLayoutSimulations,
      layoutSimulationsRef,
      (sim, existing) => normalizeLayoutSimulationRecord(sim, timestampToIso, existing)
    );
    subscribeRealtime<Customer>('customers', setCustomers, customersRef);
    subscribeRealtime<CustomerAllocation>('allocations', setAllocations, undefined, (a) => ({
      ...a,
      polygonPoints: normalizePointList((a as { polygonPoints?: unknown }).polygonPoints),
    }));
    subscribeRealtime<SalesOpportunity>('salesOpportunities', setSalesOpportunities);
    subscribeRealtime<KaizenProject>('kaizenProjects', setKaizenProjects);
    subscribeRealtime<CustomerPresentation>('presentations', setPresentations, undefined, (p) => ({
      ...p,
      proposedAllocationIds: Array.isArray(p.proposedAllocationIds) ? p.proposedAllocationIds : [],
    }));

    // 3. Real-time Audit Log subscription
    const auditQuery =
      workspaceAccessMode === 'admin_shared'
        ? collection(db, 'auditLogs')
        : workspaceAccessMode === 'team_shared' && firebaseUser.emailVerified && normEmail
          ? query(collection(db, 'auditLogs'), where('memberEmails', 'array-contains', normEmail))
          : query(collection(db, 'auditLogs'), where('userId', '==', uid));

    const unsubAudit = onSnapshot(
      auditQuery,
      (snap) => {
        if (snap.empty) return;
        const cloudLogs: AuditLogEntry[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: String(raw.id || d.id),
              timestamp: timestampToIso(raw.createdAt),
              userId: String(raw.userId || ''),
              userName: String(raw.userName || 'User'),
              siteId: typeof raw.siteId === 'string' && raw.siteId ? raw.siteId : undefined,
              warehouseId: typeof raw.warehouseId === 'string' && raw.warehouseId ? raw.warehouseId : undefined,
              floorId: typeof raw.floorId === 'string' && raw.floorId ? raw.floorId : undefined,
              entityType: String(raw.entityType || 'Update'),
              action: String(raw.action || 'CHANGE'),
              previousValue: String(raw.previousSummary ?? ''),
              newValue: String(raw.newSummary ?? ''),
              remarks: String(raw.remarks ?? ''),
            };
          })
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
          .slice(0, 300);
        setAuditLogs(cloudLogs);
        setLastRealtimeSyncAt(new Date().toISOString());
      },
      (err) => {
        console.error('Realtime auditLogs subscription error:', err);
      }
    );
    unsubs.push(unsubAudit);

    return () => {
      deferredReconcileTimersRef.current.forEach((tm) => clearTimeout(tm));
      deferredReconcileTimersRef.current.clear();
      unsubs.forEach((fn) => fn());
    };
  }, [firebaseUser, workspaceAccessMode]);

  const getActiveMemberEmails = useCallback(() => {
    return buildActiveTeamEmails(usersRef.current, firebaseUserRef.current?.email);
  }, []);

  const isCurrentUserBootAdmin = useCallback(() => {
    const u = firebaseUserRef.current;
    return Boolean(u?.emailVerified && normalizeEmail(u.email) === BOOTSTRAPPED_ADMIN_EMAIL);
  }, []);

  const appendAuditLog = useCallback(
    async (entry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'userId' | 'userName'>) => {
      const log: AuditLogEntry = {
        ...entry,
        id: makeId('log'),
        timestamp: new Date().toISOString(),
        userId: firebaseUser?.uid || 'demo-user',
        userName: firebaseUser?.displayName || firebaseUser?.email || `Demo (${activeRole})`,
      };
      setAuditLogs((prev) => upsertById(prev, log, true).slice(0, 300));

      if (db && firebaseUser) {
        try {
          await ensureCurrentUserProfile();
          await setDoc(doc(db, 'auditLogs', log.id), {
            id: log.id,
            userId: firebaseUser.uid,
            userName: log.userName.slice(0, 120),
            siteId: log.siteId || '',
            warehouseId: log.warehouseId || '',
            floorId: log.floorId || '',
            entityType: log.entityType.slice(0, 48),
            action: log.action.slice(0, 48),
            previousSummary: log.previousValue.slice(0, 400),
            newSummary: log.newValue.slice(0, 400),
            remarks: log.remarks.slice(0, 400),
            memberEmails: getActiveMemberEmails(),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `auditLogs/${log.id}`);
        }
      }
    },
    [firebaseUser, activeRole, ensureCurrentUserProfile, getActiveMemberEmails]
  );

  const persistDoc = useCallback(
    async (
      colName: string,
      id: string,
      payload: Record<string, unknown>,
      isCreate = true,
      forceSyncMembers = false
    ) => {
      if (!db || !firebaseUser) return;
      const docKey = `${colName}/${id}`;
      const knownKey = `${firebaseUser.uid}:${docKey}`;
      const teamEmails = getActiveMemberEmails();
      const knownDocEmails = docMemberEmailsRef.current.get(docKey);
      const knownRawDocEmails = docRawMemberEmailsRef.current.get(docKey);
      const isBootAdminUser = isCurrentUserBootAdmin();
      const mergedEmails = isBootAdminUser
        ? mergeMemberEmailLists(knownDocEmails, teamEmails)
        : appendMissingMemberEmails(knownRawDocEmails ?? knownDocEmails, teamEmails);
      const hasMissingTeamEmail = mergedEmails.some(
        (e) => !(knownDocEmails || []).includes(normalizeEmail(e))
      );
      const canStampMembersOnUpdate =
        isBootAdminUser ||
        forceSyncMembers ||
        (colName === 'layoutSimulations' && hasMissingTeamEmail);
      incrementPendingDoc(docKey);
      setCloudSyncPendingCount((c) => c + 1);
      let succeeded = false;
      try {
        await enqueueDocOp(docKey, async () => {
          const docRef = doc(db!, colName, id);
          try {
            await ensureCurrentUserProfile();
            if (!isCreate) {
              const updatePayload: Record<string, unknown> = {
                ...payload,
                ...(canStampMembersOnUpdate ? { memberEmails: mergedEmails } : {}),
                updatedAt: serverTimestamp(),
              };
              if (knownExistingDocsRef.current.has(knownKey)) {
                try {
                  await updateDoc(docRef, updatePayload);
                  if (canStampMembersOnUpdate) {
                    docRawMemberEmailsRef.current.set(docKey, mergedEmails);
                    docMemberEmailsRef.current.set(
                      docKey,
                      mergedEmails.map((em) => normalizeEmail(em)).filter(Boolean)
                    );
                  }
                  succeeded = true;
                  setLastRealtimeSyncAt(new Date().toISOString());
                  return;
                } catch (updateErr) {
                  const code = (updateErr as { code?: string })?.code;
                  if (code !== 'not-found') throw updateErr;
                  knownExistingDocsRef.current.delete(knownKey);
                }
              }
              const existingSnap = await getDoc(docRef);
              if (existingSnap.exists()) {
                knownExistingDocsRef.current.add(knownKey);
                const existingData = existingSnap.data() as { ownerId?: string; memberEmails?: unknown };
                const isOwner = existingData?.ownerId === firebaseUser.uid;
                const serverRawEmails = Array.isArray(existingData?.memberEmails)
                  ? existingData.memberEmails.filter((em): em is string => typeof em === 'string')
                  : knownRawDocEmails ?? knownDocEmails ?? [];
                const serverNormEmails = serverRawEmails.map((em) => normalizeEmail(em)).filter(Boolean);
                const unionedEmails =
                  isBootAdminUser || isOwner
                    ? mergeMemberEmailLists(serverNormEmails, teamEmails)
                    : appendMissingMemberEmails(serverRawEmails, teamEmails);
                const serverMissingTeamEmail = teamEmails.some((em) => !serverNormEmails.includes(em));
                const shouldStampEmails =
                  isBootAdminUser ||
                  forceSyncMembers ||
                  (colName === 'layoutSimulations' && serverMissingTeamEmail);
                await updateDoc(docRef, {
                  ...payload,
                  ...(shouldStampEmails ? { memberEmails: unionedEmails } : {}),
                  updatedAt: serverTimestamp(),
                });
                docRawMemberEmailsRef.current.set(docKey, unionedEmails);
                docMemberEmailsRef.current.set(
                  docKey,
                  unionedEmails.map((em) => normalizeEmail(em)).filter(Boolean)
                );
                succeeded = true;
                setLastRealtimeSyncAt(new Date().toISOString());
                return;
              }
            }
            const cleanPayload = {
              ...payload,
              id,
              ownerId: firebaseUser.uid,
              memberEmails: mergedEmails,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(docRef, cleanPayload);
            knownExistingDocsRef.current.add(knownKey);
            docRawMemberEmailsRef.current.set(docKey, mergedEmails);
            docMemberEmailsRef.current.set(
              docKey,
              mergedEmails.map((em) => normalizeEmail(em)).filter(Boolean)
            );
            succeeded = true;
            setLastRealtimeSyncAt(new Date().toISOString());
          } catch (err) {
            if (colName !== 'layoutSimulations') {
              failedDocKeysRef.current.add(docKey);
              failedDocPayloadsRef.current.set(docKey, { colName, id, payload, isCreate });
              setCloudSyncError(formatCloudSyncError(err, languageRef.current));
            }
            handleFirestoreError(err, isCreate ? OperationType.CREATE : OperationType.UPDATE, docKey);
          }
        });
      } catch (outerErr) {
        if (!succeeded && colName !== 'layoutSimulations') {
          failedDocKeysRef.current.add(docKey);
          failedDocPayloadsRef.current.set(docKey, { colName, id, payload, isCreate });
          setCloudSyncError(formatCloudSyncError(outerErr, languageRef.current));
        }
        throw outerErr;
      } finally {
        if (succeeded) {
          failedDocKeysRef.current.delete(docKey);
          failedDocPayloadsRef.current.delete(docKey);
          if (
            failedDocKeysRef.current.size === 0 &&
            failedSimIdsRef.current.size === 0
          ) {
            setCloudSyncError(null);
          }
        }
        decrementPendingDoc(docKey, succeeded);
        setCloudSyncPendingCount((c) => Math.max(0, c - 1));
      }
    },
    [
      firebaseUser,
      ensureCurrentUserProfile,
      enqueueDocOp,
      incrementPendingDoc,
      decrementPendingDoc,
      getActiveMemberEmails,
      isCurrentUserBootAdmin,
    ]
  );

  // Ensure parent seed records exist in Firestore before creating child records
  const ensureSiteInFirestore = useCallback(
    async (siteId: string) => {
      if (!db || !firebaseUser || !siteId) return;
      const cacheKey = `${firebaseUser.uid}:sites/${siteId}`;
      if (ensuredDocsRef.current.has(cacheKey)) return;
      if (knownExistingDocsRef.current.has(cacheKey)) {
        ensuredDocsRef.current.add(cacheKey);
        return;
      }
      const s = sitesRef.current.find((item) => item.id === siteId);
      if (!s) return;
      await enqueueDocOp(`sites/${s.id}`, async () => {
        if (ensuredDocsRef.current.has(cacheKey) || knownExistingDocsRef.current.has(cacheKey)) {
          ensuredDocsRef.current.add(cacheKey);
          return;
        }
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db!, 'sites', s.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              id: s.id,
              code: sanitizeFirestoreCode(s.code, 'SITE', 24),
              name: (s.name || '').trim().slice(0, 120) || 'Site',
              region: (s.region || '').slice(0, 80),
              address: (s.address || '').slice(0, 300),
              picName: (s.picName || '').slice(0, 120),
              picEmail: (s.picEmail || '').slice(0, 254),
              status: s.status,
              ownerId: firebaseUser.uid,
              memberEmails: getActiveMemberEmails(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          knownExistingDocsRef.current.add(cacheKey);
          ensuredDocsRef.current.add(cacheKey);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `sites/${s.id}`);
        }
      });
    },
    [firebaseUser, ensureCurrentUserProfile, enqueueDocOp, getActiveMemberEmails]
  );

  const ensureWarehouseInFirestore = useCallback(
    async (warehouseId: string) => {
      if (!db || !firebaseUser || !warehouseId) return;
      const cacheKey = `${firebaseUser.uid}:warehouses/${warehouseId}`;
      if (ensuredDocsRef.current.has(cacheKey)) return;
      if (knownExistingDocsRef.current.has(cacheKey)) {
        ensuredDocsRef.current.add(cacheKey);
        return;
      }
      const w = warehousesRef.current.find((item) => item.id === warehouseId);
      if (!w) return;
      await ensureSiteInFirestore(w.siteId);
      await enqueueDocOp(`warehouses/${w.id}`, async () => {
        if (ensuredDocsRef.current.has(cacheKey) || knownExistingDocsRef.current.has(cacheKey)) {
          ensuredDocsRef.current.add(cacheKey);
          return;
        }
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db!, 'warehouses', w.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              id: w.id,
              siteId: w.siteId,
              code: sanitizeFirestoreCode(w.code, 'WH', 32),
              name: (w.name || '').trim().slice(0, 120) || 'Warehouse',
              picName: (w.picName || '').slice(0, 120),
              status: w.status,
              ownerId: firebaseUser.uid,
              memberEmails: getActiveMemberEmails(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          knownExistingDocsRef.current.add(cacheKey);
          ensuredDocsRef.current.add(cacheKey);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `warehouses/${w.id}`);
        }
      });
    },
    [firebaseUser, ensureSiteInFirestore, ensureCurrentUserProfile, enqueueDocOp, getActiveMemberEmails]
  );

  const ensureBuildingInFirestore = useCallback(
    async (buildingId: string) => {
      if (!db || !firebaseUser || !buildingId) return;
      const cacheKey = `${firebaseUser.uid}:buildings/${buildingId}`;
      if (ensuredDocsRef.current.has(cacheKey)) return;
      if (knownExistingDocsRef.current.has(cacheKey)) {
        ensuredDocsRef.current.add(cacheKey);
        return;
      }
      const b = buildingsRef.current.find((item) => item.id === buildingId);
      if (!b) return;
      await ensureWarehouseInFirestore(b.warehouseId);
      await enqueueDocOp(`buildings/${b.id}`, async () => {
        if (ensuredDocsRef.current.has(cacheKey) || knownExistingDocsRef.current.has(cacheKey)) {
          ensuredDocsRef.current.add(cacheKey);
          return;
        }
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db!, 'buildings', b.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              id: b.id,
              siteId: b.siteId,
              warehouseId: b.warehouseId,
              code: sanitizeFirestoreCode(b.code, 'BLD', 32),
              name: (b.name || '').trim().slice(0, 120) || 'Building',
              roofHeight: Math.min(100, Math.max(0.5, Number(b.roofHeight) || 10)),
              wallThickness: Math.min(5, Math.max(0, Number(b.wallThickness) || 0.3)),
              status: b.status,
              ownerId: firebaseUser.uid,
              memberEmails: getActiveMemberEmails(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          knownExistingDocsRef.current.add(cacheKey);
          ensuredDocsRef.current.add(cacheKey);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `buildings/${b.id}`);
        }
      });
    },
    [firebaseUser, ensureWarehouseInFirestore, ensureCurrentUserProfile, enqueueDocOp, getActiveMemberEmails]
  );

  const ensureFloorHierarchyInFirestore = useCallback(
    async (floorId: string) => {
      if (!db || !firebaseUser || !floorId) return;
      const cacheKey = `${firebaseUser.uid}:floors/${floorId}`;
      if (ensuredDocsRef.current.has(cacheKey)) return;
      if (knownExistingDocsRef.current.has(cacheKey)) {
        ensuredDocsRef.current.add(cacheKey);
        return;
      }
      const f = floorsRef.current.find((item) => item.id === floorId);
      if (!f) return;
      await ensureBuildingInFirestore(f.buildingId);
      await enqueueDocOp(`floors/${f.id}`, async () => {
        if (ensuredDocsRef.current.has(cacheKey) || knownExistingDocsRef.current.has(cacheKey)) {
          ensuredDocsRef.current.add(cacheKey);
          return;
        }
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db!, 'floors', f.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            const boundaryPts =
              f.boundary.length >= 3
                ? f.boundary.slice(0, 100)
                : ([
                    [0, 0],
                    [40, 0],
                    [40, 30],
                    [0, 30],
                  ] as Point2D[]);
            await setDoc(ref, {
              id: f.id,
              siteId: f.siteId,
              warehouseId: f.warehouseId,
              buildingId: f.buildingId,
              name: (f.name || '').trim().slice(0, 120) || 'Floor',
              level: Math.min(50, Math.max(-10, Math.round(Number(f.level) || 0))),
              elevation: Math.min(200, Math.max(-50, Number(f.elevation) || 0)),
              height: Math.min(60, Math.max(0.5, Number(f.height) || 10)),
              floorType: f.floorType,
              boundary: boundaryPts.map(([x, y]) => ({ x, y })),
              boundaryLocked: Boolean(f.boundaryLocked),
              ownerId: firebaseUser.uid,
              memberEmails: getActiveMemberEmails(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          knownExistingDocsRef.current.add(cacheKey);
          ensuredDocsRef.current.add(cacheKey);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `floors/${f.id}`);
        }
      });
    },
    [firebaseUser, ensureBuildingInFirestore, ensureCurrentUserProfile, enqueueDocOp, getActiveMemberEmails]
  );

  const ensureCustomerInFirestore = useCallback(
    async (customerId: string) => {
      if (!db || !firebaseUser || !customerId) return;
      const cacheKey = `${firebaseUser.uid}:customers/${customerId}`;
      if (ensuredDocsRef.current.has(cacheKey)) return;
      if (knownExistingDocsRef.current.has(cacheKey)) {
        ensuredDocsRef.current.add(cacheKey);
        return;
      }
      const c = customersRef.current.find((item) => item.id === customerId);
      if (!c) return;
      await enqueueDocOp(`customers/${c.id}`, async () => {
        if (ensuredDocsRef.current.has(cacheKey) || knownExistingDocsRef.current.has(cacheKey)) {
          ensuredDocsRef.current.add(cacheKey);
          return;
        }
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db!, 'customers', c.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              id: c.id,
              code: sanitizeFirestoreCode(c.code, 'CUST', 32),
              name: (c.name || '').trim().slice(0, 120) || 'Customer',
              businessType: (c.businessType || '').slice(0, 80),
              contactName: (c.contactName || '').slice(0, 120),
              contactEmail: (c.contactEmail || '').slice(0, 254),
              picName: (c.picName || '').slice(0, 120),
              status: c.status,
              notes: (c.notes || '').slice(0, 1000),
              ownerId: firebaseUser.uid,
              memberEmails: getActiveMemberEmails(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          knownExistingDocsRef.current.add(cacheKey);
          ensuredDocsRef.current.add(cacheKey);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `customers/${c.id}`);
        }
      });
    },
    [firebaseUser, ensureCurrentUserProfile, enqueueDocOp, getActiveMemberEmails]
  );

  const addSite = useCallback(
    async (siteInput: Omit<Site, 'id'>) => {
      const id = makeId('site');
      const code = sanitizeFirestoreCode(siteInput.code, 'SITE', 24);
      const newSite: Site = { ...siteInput, code, id };
      await persistDoc('sites', id, {
        code,
        name: newSite.name.slice(0, 120),
        region: newSite.region.slice(0, 80),
        address: newSite.address.slice(0, 300),
        picName: newSite.picName.slice(0, 120),
        picEmail: newSite.picEmail.slice(0, 254),
        status: newSite.status,
      });
      setSites((prev) => {
        const next = upsertById(prev, newSite);
        sitesRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: id,
        entityType: 'Site',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${newSite.code} (${newSite.name})`,
        remarks: `Site created with PIC ${newSite.picName}`,
      });
    },
    [persistDoc, appendAuditLog]
  );

  const updateSite = useCallback(
    async (site: Site) => {
      const code = sanitizeFirestoreCode(site.code, 'SITE', 24);
      const cleanSite: Site = { ...site, code };
      await persistDoc(
        'sites',
        cleanSite.id,
        {
          code,
          name: cleanSite.name.slice(0, 120),
          region: cleanSite.region.slice(0, 80),
          address: cleanSite.address.slice(0, 300),
          picName: cleanSite.picName.slice(0, 120),
          picEmail: cleanSite.picEmail.slice(0, 254),
          status: cleanSite.status,
        },
        false
      );
      setSites((prev) => {
        const next = prev.map((s) => (s.id === cleanSite.id ? cleanSite : s));
        sitesRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: cleanSite.id,
        entityType: 'Site',
        action: 'UPDATE',
        previousValue: cleanSite.code,
        newValue: `${cleanSite.name} (${cleanSite.status})`,
        remarks: `Updated site settings / PIC ${cleanSite.picName}`,
      });
    },
    [persistDoc, appendAuditLog]
  );

  const deleteSite = useCallback(
    async (siteId: string) => {
      const targetSite = sitesRef.current.find((s) => s.id === siteId);
      if (!targetSite) return;

      const cascade = collectSiteCascadeDeleteIds(siteId, {
        warehouses: warehousesRef.current,
        buildings: buildingsRef.current,
        floors: floorsRef.current,
        layoutObjects: layoutObjectsRef.current,
        layoutVersions,
        layoutSimulations: layoutSimulationsRef.current,
        allocations,
        salesOpportunities,
        kaizenProjects,
        presentations,
      });

      const whSet = new Set(cascade.warehouseIds);
      const bldSet = new Set(cascade.buildingIds);
      const flrSet = new Set(cascade.floorIds);
      const objSet = new Set(cascade.layoutObjectIds);
      const verSet = new Set(cascade.layoutVersionIds);
      const simSet = new Set(cascade.layoutSimulationIds);
      const allocSet = new Set(cascade.allocationIds);
      const oppSet = new Set(cascade.salesOpportunityIds);
      const kzSet = new Set(cascade.kaizenProjectIds);
      const presSet = new Set(cascade.presentationIds);

      // Cancel any pending debounced object writes belonging to this site
      cascade.layoutObjectIds.forEach((oid) => {
        const pending = debouncedObjectWritesRef.current.get(oid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedObjectWritesRef.current.delete(oid);
          decrementPendingDoc(`layoutObjects/${oid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });
      cascade.layoutSimulationIds.forEach((sid) => {
        const pending = debouncedSimulationWritesRef.current.get(sid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedSimulationWritesRef.current.delete(sid);
          decrementPendingDoc(`layoutSimulations/${sid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });

      // Mark all deleted keys persistently so reload/restart and snapshot listeners never resurrect them
      const deletedKeysToPersist: string[] = [
        makeDocKey('sites', siteId),
        ...cascade.warehouseIds.map((id) => makeDocKey('warehouses', id)),
        ...cascade.buildingIds.map((id) => makeDocKey('buildings', id)),
        ...cascade.floorIds.map((id) => makeDocKey('floors', id)),
        ...cascade.layoutObjectIds.map((id) => makeDocKey('layoutObjects', id)),
        ...cascade.layoutVersionIds.map((id) => makeDocKey('layoutVersions', id)),
        ...cascade.layoutSimulationIds.map((id) => makeDocKey('layoutSimulations', id)),
        ...cascade.allocationIds.map((id) => makeDocKey('allocations', id)),
        ...cascade.salesOpportunityIds.map((id) => makeDocKey('salesOpportunities', id)),
        ...cascade.kaizenProjectIds.map((id) => makeDocKey('kaizenProjects', id)),
        ...cascade.presentationIds.map((id) => makeDocKey('presentations', id)),
      ];
      recordDeletedDocKeys(deletedKeysToPersist);

      // Update local React state & refs immediately
      const remainingSites = sitesRef.current.filter((s) => s.id !== siteId);
      sitesRef.current = remainingSites;
      setSites(remainingSites);

      setWarehouses((prev) => {
        const next = prev.filter((w) => !whSet.has(w.id));
        warehousesRef.current = next;
        return next;
      });
      setBuildings((prev) => {
        const next = prev.filter((b) => !bldSet.has(b.id));
        buildingsRef.current = next;
        return next;
      });
      setFloors((prev) => {
        const next = prev.filter((f) => !flrSet.has(f.id));
        floorsRef.current = next;
        return next;
      });
      setLayoutObjects((prev) => {
        const next = prev.filter((o) => !objSet.has(o.id));
        layoutObjectsRef.current = next;
        return next;
      });
      setLayoutVersions((prev) => prev.filter((v) => !verSet.has(v.id)));
      setLayoutSimulations((prev) => {
        const next = prev.filter((s) => !simSet.has(s.id));
        layoutSimulationsRef.current = next;
        return next;
      });
      setSelectedSimulationId((prev) => (simSet.has(prev) ? '' : prev));
      setAllocations((prev) => prev.filter((a) => !allocSet.has(a.id)));
      setSalesOpportunities((prev) => prev.filter((o) => !oppSet.has(o.id)));
      setKaizenProjects((prev) => prev.filter((k) => !kzSet.has(k.id)));
      setPresentations((prev) => prev.filter((p) => !presSet.has(p.id)));
      let cleanedHistory = floorHistoryRef.current;
      cascade.floorIds.forEach((fid) => {
        cleanedHistory = clearFloorHistory(cleanedHistory, fid);
      });
      floorHistoryRef.current = cleanedHistory;
      setFloorHistory(cleanedHistory);

      // Retarget selectedSiteId & portfolioSiteFilter cleanly if the deleted site was active
      if (selectedSiteId === siteId) {
        const nextSite = remainingSites[0];
        setSelectedSiteId(nextSite ? nextSite.id : '');
      }
      setPortfolioSiteFilterState((prev) => (prev === siteId ? 'ALL' : prev));

      // Cascade delete from Firestore (leaves -> parents) when authenticated
      if (db && firebaseUser) {
        const safeDeleteCollectionIds = async (colName: string, ids: string[]) => {
          await Promise.all(
            ids.map(async (docId) => {
              const docKey = `${colName}/${docId}`;
              await enqueueDocOp(docKey, async () => {
                try {
                  await ensureCurrentUserProfile();
                  const ref = doc(db!, colName, docId);
                  const snap = await getDoc(ref);
                  if (snap.exists()) {
                    await deleteDoc(ref);
                  }
                  knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                } catch (err) {
                  handleFirestoreError(err, OperationType.DELETE, docKey);
                }
              });
            })
          );
        };

        await safeDeleteCollectionIds('layoutObjects', cascade.layoutObjectIds);
        await safeDeleteCollectionIds('layoutVersions', cascade.layoutVersionIds);
        await safeDeleteCollectionIds('layoutSimulations', cascade.layoutSimulationIds);
        await safeDeleteCollectionIds('allocations', cascade.allocationIds);
        await safeDeleteCollectionIds('salesOpportunities', cascade.salesOpportunityIds);
        await safeDeleteCollectionIds('kaizenProjects', cascade.kaizenProjectIds);
        await safeDeleteCollectionIds('presentations', cascade.presentationIds);
        await safeDeleteCollectionIds('floors', cascade.floorIds);
        await safeDeleteCollectionIds('buildings', cascade.buildingIds);
        await safeDeleteCollectionIds('warehouses', cascade.warehouseIds);
        await safeDeleteCollectionIds('sites', [siteId]);
      }

      await appendAuditLog({
        siteId,
        entityType: 'Site',
        action: 'DELETE',
        previousValue: `${targetSite.code} (${targetSite.name})`,
        newValue: 'Deleted',
        remarks: `Deleted site with ${cascade.warehouseIds.length} warehouses, ${cascade.floorIds.length} floors, ${cascade.layoutObjectIds.length} layout objects, ${cascade.allocationIds.length} allocations`,
      });
    },
    [
      layoutVersions,
      allocations,
      salesOpportunities,
      kaizenProjects,
      presentations,
      selectedSiteId,
      firebaseUser,
      recordDeletedDocKeys,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
      appendAuditLog,
    ]
  );

  const addWarehouse = useCallback(
    async (whInput: Omit<Warehouse, 'id'>) => {
      const id = makeId('wh');
      const code = sanitizeFirestoreCode(whInput.code, 'WH', 32);
      const wh: Warehouse = { ...whInput, code, id };
      await ensureSiteInFirestore(wh.siteId);
      await persistDoc('warehouses', id, {
        siteId: wh.siteId,
        code,
        name: wh.name.slice(0, 120),
        picName: wh.picName.slice(0, 120),
        status: wh.status,
      });
      setWarehouses((prev) => {
        const next = upsertById(prev, wh);
        warehousesRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: wh.siteId,
        warehouseId: id,
        entityType: 'Warehouse',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${wh.code} (${wh.name})`,
        remarks: `Assigned PIC ${wh.picName}`,
      });
    },
    [ensureSiteInFirestore, persistDoc, appendAuditLog]
  );

  const updateWarehouse = useCallback(
    async (wh: Warehouse) => {
      const code = sanitizeFirestoreCode(wh.code, 'WH', 32);
      const cleanWh: Warehouse = { ...wh, code };
      await ensureSiteInFirestore(cleanWh.siteId);
      await persistDoc(
        'warehouses',
        cleanWh.id,
        {
          siteId: cleanWh.siteId,
          code,
          name: cleanWh.name.slice(0, 120),
          picName: cleanWh.picName.slice(0, 120),
          status: cleanWh.status,
        },
        false
      );
      setWarehouses((prev) => {
        const next = prev.map((w) => (w.id === cleanWh.id ? cleanWh : w));
        warehousesRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: cleanWh.siteId,
        warehouseId: cleanWh.id,
        entityType: 'Warehouse',
        action: 'UPDATE',
        previousValue: cleanWh.code,
        newValue: `${cleanWh.name} (${cleanWh.status})`,
        remarks: `Updated warehouse / PIC ${cleanWh.picName}`,
      });
    },
    [ensureSiteInFirestore, persistDoc, appendAuditLog]
  );

  const addBuilding = useCallback(
    async (bldInput: Omit<Building, 'id'>) => {
      const id = makeId('bld');
      const code = sanitizeFirestoreCode(bldInput.code, 'BLD', 32);
      const bld: Building = { ...bldInput, code, id };
      await ensureWarehouseInFirestore(bld.warehouseId);
      await persistDoc('buildings', id, {
        siteId: bld.siteId,
        warehouseId: bld.warehouseId,
        code,
        name: bld.name.slice(0, 120),
        roofHeight: Math.min(100, Math.max(0.5, Number(bld.roofHeight) || 10)),
        wallThickness: Math.min(5, Math.max(0, Number(bld.wallThickness) || 0.3)),
        status: bld.status,
      });
      setBuildings((prev) => {
        const next = upsertById(prev, bld);
        buildingsRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: bld.siteId,
        warehouseId: bld.warehouseId,
        entityType: 'Building',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${bld.code} (${bld.name})`,
        remarks: `Roof height ${bld.roofHeight}m`,
      });
    },
    [ensureWarehouseInFirestore, persistDoc, appendAuditLog]
  );

  const updateBuilding = useCallback(
    async (bld: Building) => {
      const code = sanitizeFirestoreCode(bld.code, 'BLD', 32);
      const cleanBld: Building = { ...bld, code };
      await ensureWarehouseInFirestore(cleanBld.warehouseId);
      await persistDoc(
        'buildings',
        cleanBld.id,
        {
          siteId: cleanBld.siteId,
          warehouseId: cleanBld.warehouseId,
          code,
          name: cleanBld.name.slice(0, 120),
          roofHeight: Math.min(100, Math.max(0.5, Number(cleanBld.roofHeight) || 10)),
          wallThickness: Math.min(5, Math.max(0, Number(cleanBld.wallThickness) || 0.3)),
          status: cleanBld.status,
        },
        false
      );
      setBuildings((prev) => {
        const next = prev.map((b) => (b.id === cleanBld.id ? cleanBld : b));
        buildingsRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: cleanBld.siteId,
        warehouseId: cleanBld.warehouseId,
        entityType: 'Building',
        action: 'UPDATE',
        previousValue: cleanBld.code,
        newValue: `${cleanBld.name} (${cleanBld.roofHeight}m, ${cleanBld.status})`,
        remarks: 'Updated building specifications',
      });
    },
    [ensureWarehouseInFirestore, persistDoc, appendAuditLog]
  );

  const addFloor = useCallback(
    async (flrInput: Omit<Floor, 'id'>) => {
      const id = makeId('flr');
      const flr: Floor = { ...flrInput, id, level: Math.round(Number(flrInput.level) || 0) };
      await ensureBuildingInFirestore(flr.buildingId);
      await persistDoc('floors', id, {
        siteId: flr.siteId,
        warehouseId: flr.warehouseId,
        buildingId: flr.buildingId,
        name: flr.name.slice(0, 120),
        level: Math.min(50, Math.max(-10, flr.level)),
        elevation: Math.min(200, Math.max(-50, Number(flr.elevation) || 0)),
        height: Math.min(60, Math.max(0.5, Number(flr.height) || 10)),
        floorType: flr.floorType,
        boundary: flr.boundary.slice(0, 100).map(([x, y]) => ({ x, y })),
      });
      setFloors((prev) => {
        const next = upsertById(prev, flr);
        floorsRef.current = next;
        return next;
      });
      await appendAuditLog({
        siteId: flr.siteId,
        warehouseId: flr.warehouseId,
        floorId: id,
        entityType: 'Floor',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${flr.name} (Elev ${flr.elevation}m)`,
        remarks: `Boundary vertices: ${flr.boundary.length}`,
      });
    },
    [ensureBuildingInFirestore, persistDoc, appendAuditLog]
  );

  const initializeDefaultFloorForSite = useCallback(
    async (siteId: string) => {
      const site = sitesRef.current.find((s) => s.id === siteId);
      if (!site) return;

      await ensureSiteInFirestore(site.id);

      // 1) Reuse existing warehouse for this site or create a default one
      let warehouse = warehousesRef.current.find((w) => w.siteId === site.id);
      if (!warehouse) {
        const whId = makeId('wh');
        const whCode = sanitizeFirestoreCode(`${site.code}-WH1`, 'WH1', 32);
        const newWh: Warehouse = {
          id: whId,
          siteId: site.id,
          code: whCode,
          name: `${site.name} Main Warehouse`.slice(0, 120),
          picName: site.picName || 'Site PIC',
          status: 'active',
        };
        await persistDoc('warehouses', whId, {
          siteId: newWh.siteId,
          code: newWh.code,
          name: newWh.name,
          picName: newWh.picName.slice(0, 120),
          status: newWh.status,
        });
        setWarehouses((prev) => {
          const next = upsertById(prev, newWh);
          warehousesRef.current = next;
          return next;
        });
        warehouse = newWh;
      }

      // 2) Reuse existing building for this warehouse or create a default one
      let building = buildingsRef.current.find(
        (b) => b.warehouseId === warehouse!.id && b.siteId === site.id
      );
      if (!building) {
        const bldId = makeId('bld');
        const bldCode = sanitizeFirestoreCode('BLD-A', 'BLD', 32);
        const newBld: Building = {
          id: bldId,
          siteId: site.id,
          warehouseId: warehouse.id,
          code: bldCode,
          name: `${warehouse.code} Main Hall`.slice(0, 120),
          roofHeight: 10,
          wallThickness: 0.3,
          status: 'active',
        };
        await persistDoc('buildings', bldId, {
          siteId: newBld.siteId,
          warehouseId: newBld.warehouseId,
          code: newBld.code,
          name: newBld.name,
          roofHeight: newBld.roofHeight,
          wallThickness: newBld.wallThickness,
          status: newBld.status,
        });
        setBuildings((prev) => {
          const next = upsertById(prev, newBld);
          buildingsRef.current = next;
          return next;
        });
        building = newBld;
      }

      // 3) Create default Ground Floor (50m x 35m, 10m clear height)
      const flrId = makeId('flr');
      const boundary: Point2D[] = [
        [0, 0],
        [50, 0],
        [50, 35],
        [0, 35],
      ];
      const newFlr: Floor = {
        id: flrId,
        siteId: site.id,
        warehouseId: warehouse.id,
        buildingId: building.id,
        name: 'Ground Floor',
        level: 0,
        elevation: 0,
        height: 10,
        floorType: 'ground',
        boundary,
      };
      await persistDoc('floors', flrId, {
        siteId: newFlr.siteId,
        warehouseId: newFlr.warehouseId,
        buildingId: newFlr.buildingId,
        name: newFlr.name,
        level: newFlr.level,
        elevation: newFlr.elevation,
        height: newFlr.height,
        floorType: newFlr.floorType,
        boundary: boundary.map(([x, y]) => ({ x, y })),
      });
      setFloors((prev) => {
        const next = upsertById(prev, newFlr);
        floorsRef.current = next;
        return next;
      });

      applySelectionAtomically({
        siteId: site.id,
        warehouseId: warehouse.id,
        buildingId: building.id,
        floorId: newFlr.id,
      });

      await appendAuditLog({
        siteId: site.id,
        warehouseId: warehouse.id,
        floorId: flrId,
        entityType: 'Floor',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${warehouse.code} / Ground Floor (50m × 35m)`,
        remarks: 'Quick-initialized default warehouse, building, and ground floor for site',
      });
    },
    [ensureSiteInFirestore, persistDoc, applySelectionAtomically, appendAuditLog]
  );

  const recordFloorHistory = useCallback((floorId: string) => {
    const flr = floorsRef.current.find((f) => f.id === floorId);
    if (!flr) return;
    const floorObjs = layoutObjectsRef.current.filter((o) => o.floorId === floorId);
    const snap = cloneFloorSnapshot(floorId, flr.boundary, floorObjs);
    const nextMap = pushFloorHistory(floorHistoryRef.current, snap);
    floorHistoryRef.current = nextMap;
    setFloorHistory(nextMap);
  }, []);

  const deleteFloor = useCallback(
    async (floorId: string) => {
      const targetFloor = floorsRef.current.find((f) => f.id === floorId);
      if (!targetFloor) return;

      const cascade = collectFloorCascadeDeleteIds(floorId, {
        layoutObjects: layoutObjectsRef.current,
        layoutVersions,
        layoutSimulations: layoutSimulationsRef.current,
        allocations,
        presentations,
      });

      const objSet = new Set(cascade.layoutObjectIds);
      const verSet = new Set(cascade.layoutVersionIds);
      const simSet = new Set(cascade.layoutSimulationIds);
      const allocSet = new Set(cascade.allocationIds);
      const presSet = new Set(cascade.presentationIds);

      // Cancel any pending debounced object writes belonging to this floor
      cascade.layoutObjectIds.forEach((oid) => {
        const pending = debouncedObjectWritesRef.current.get(oid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedObjectWritesRef.current.delete(oid);
          decrementPendingDoc(`layoutObjects/${oid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });
      cascade.layoutSimulationIds.forEach((sid) => {
        const pending = debouncedSimulationWritesRef.current.get(sid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedSimulationWritesRef.current.delete(sid);
          decrementPendingDoc(`layoutSimulations/${sid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });

      // Persist deleted tombstones so Cloud sync & reload never resurrect this floor
      const deletedKeysToPersist: string[] = [
        makeDocKey('floors', floorId),
        ...cascade.layoutObjectIds.map((id) => makeDocKey('layoutObjects', id)),
        ...cascade.layoutVersionIds.map((id) => makeDocKey('layoutVersions', id)),
        ...cascade.layoutSimulationIds.map((id) => makeDocKey('layoutSimulations', id)),
        ...cascade.allocationIds.map((id) => makeDocKey('allocations', id)),
        ...cascade.presentationIds.map((id) => makeDocKey('presentations', id)),
      ];
      recordDeletedDocKeys(deletedKeysToPersist);

      // Update local state & refs immediately
      const remainingFloors = floorsRef.current.filter((f) => f.id !== floorId);
      floorsRef.current = remainingFloors;
      setFloors(remainingFloors);

      setLayoutObjects((prev) => {
        const next = prev.filter((o) => !objSet.has(o.id));
        layoutObjectsRef.current = next;
        return next;
      });
      setLayoutVersions((prev) => prev.filter((v) => !verSet.has(v.id)));
      setLayoutSimulations((prev) => {
        const next = prev.filter((s) => !simSet.has(s.id));
        layoutSimulationsRef.current = next;
        return next;
      });
      setSelectedSimulationId((prev) => (simSet.has(prev) ? '' : prev));
      setAllocations((prev) => prev.filter((a) => !allocSet.has(a.id)));
      setPresentations((prev) => prev.filter((p) => !presSet.has(p.id)));

      const cleanedHistory = clearFloorHistory(floorHistoryRef.current, floorId);
      floorHistoryRef.current = cleanedHistory;
      setFloorHistory(cleanedHistory);

      // Retarget selection cleanly within the same site/warehouse if this floor was active
      if (selectedFloorIdRef.current === floorId) {
        const nextSel = reconcileSelection(
          {
            siteId: selectedSiteIdRef.current,
            warehouseId: selectedWarehouseIdRef.current,
            buildingId: selectedBuildingIdRef.current,
            floorId: '',
          },
          sitesRef.current,
          warehousesRef.current,
          buildingsRef.current,
          remainingFloors
        );
        applySelectionAtomically(nextSel);
      }

      // Cascade delete from Firestore (leaves -> floor) when authenticated
      if (db && firebaseUser) {
        const safeDeleteCollectionIds = async (colName: string, ids: string[]) => {
          await Promise.all(
            ids.map(async (docId) => {
              const docKey = `${colName}/${docId}`;
              incrementPendingDoc(docKey);
              try {
                await enqueueDocOp(docKey, async () => {
                  try {
                    await ensureCurrentUserProfile();
                    const ref = doc(db!, colName, docId);
                    const snap = await getDoc(ref);
                    if (snap.exists()) {
                      await deleteDoc(ref);
                    }
                    knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                    ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  } catch (err) {
                    handleFirestoreError(err, OperationType.DELETE, docKey);
                  }
                });
              } finally {
                decrementPendingDoc(docKey, true);
              }
            })
          );
        };

        await safeDeleteCollectionIds('layoutObjects', cascade.layoutObjectIds);
        await safeDeleteCollectionIds('layoutVersions', cascade.layoutVersionIds);
        await safeDeleteCollectionIds('layoutSimulations', cascade.layoutSimulationIds);
        await safeDeleteCollectionIds('allocations', cascade.allocationIds);
        await safeDeleteCollectionIds('presentations', cascade.presentationIds);
        await safeDeleteCollectionIds('floors', [floorId]);
      }

      await appendAuditLog({
        siteId: targetFloor.siteId,
        warehouseId: targetFloor.warehouseId,
        floorId,
        entityType: 'Floor',
        action: 'DELETE',
        previousValue: `${targetFloor.name} (Elev ${targetFloor.elevation}m)`,
        newValue: 'Deleted',
        remarks: `Deleted floor with ${cascade.layoutObjectIds.length} objects, ${cascade.layoutVersionIds.length} versions, ${cascade.allocationIds.length} allocations`,
      });
    },
    [
      layoutVersions,
      allocations,
      presentations,
      firebaseUser,
      recordDeletedDocKeys,
      incrementPendingDoc,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
      applySelectionAtomically,
      appendAuditLog,
    ]
  );

  const deleteBuilding = useCallback(
    async (buildingId: string) => {
      const targetBld = buildingsRef.current.find((b) => b.id === buildingId);
      if (!targetBld) return;

      const cascade = collectBuildingCascadeDeleteIds(buildingId, {
        floors: floorsRef.current,
        layoutObjects: layoutObjectsRef.current,
        layoutVersions,
        layoutSimulations: layoutSimulationsRef.current,
        allocations,
        presentations,
      });

      const flrSet = new Set(cascade.floorIds);
      const objSet = new Set(cascade.layoutObjectIds);
      const verSet = new Set(cascade.layoutVersionIds);
      const simSet = new Set(cascade.layoutSimulationIds);
      const allocSet = new Set(cascade.allocationIds);
      const presSet = new Set(cascade.presentationIds);

      cascade.layoutObjectIds.forEach((oid) => {
        const pending = debouncedObjectWritesRef.current.get(oid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedObjectWritesRef.current.delete(oid);
          decrementPendingDoc(`layoutObjects/${oid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });
      cascade.layoutSimulationIds.forEach((sid) => {
        const pending = debouncedSimulationWritesRef.current.get(sid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedSimulationWritesRef.current.delete(sid);
          decrementPendingDoc(`layoutSimulations/${sid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });

      const deletedKeysToPersist: string[] = [
        makeDocKey('buildings', buildingId),
        ...cascade.floorIds.map((id) => makeDocKey('floors', id)),
        ...cascade.layoutObjectIds.map((id) => makeDocKey('layoutObjects', id)),
        ...cascade.layoutVersionIds.map((id) => makeDocKey('layoutVersions', id)),
        ...cascade.layoutSimulationIds.map((id) => makeDocKey('layoutSimulations', id)),
        ...cascade.allocationIds.map((id) => makeDocKey('allocations', id)),
        ...cascade.presentationIds.map((id) => makeDocKey('presentations', id)),
      ];
      recordDeletedDocKeys(deletedKeysToPersist);

      const remainingBuildings = buildingsRef.current.filter((b) => b.id !== buildingId);
      buildingsRef.current = remainingBuildings;
      setBuildings(remainingBuildings);

      const remainingFloors = floorsRef.current.filter((f) => !flrSet.has(f.id));
      floorsRef.current = remainingFloors;
      setFloors(remainingFloors);

      setLayoutObjects((prev) => {
        const next = prev.filter((o) => !objSet.has(o.id));
        layoutObjectsRef.current = next;
        return next;
      });
      setLayoutVersions((prev) => prev.filter((v) => !verSet.has(v.id)));
      setLayoutSimulations((prev) => {
        const next = prev.filter((s) => !simSet.has(s.id));
        layoutSimulationsRef.current = next;
        return next;
      });
      setSelectedSimulationId((prev) => (simSet.has(prev) ? '' : prev));
      setAllocations((prev) => prev.filter((a) => !allocSet.has(a.id)));
      setPresentations((prev) => prev.filter((p) => !presSet.has(p.id)));

      let nextHistory = floorHistoryRef.current;
      cascade.floorIds.forEach((fid) => {
        nextHistory = clearFloorHistory(nextHistory, fid);
      });
      floorHistoryRef.current = nextHistory;
      setFloorHistory(nextHistory);

      if (selectedBuildingIdRef.current === buildingId || flrSet.has(selectedFloorIdRef.current)) {
        const nextSel = reconcileSelection(
          {
            siteId: selectedSiteIdRef.current,
            warehouseId: selectedWarehouseIdRef.current,
            buildingId: '',
            floorId: '',
          },
          sitesRef.current,
          warehousesRef.current,
          remainingBuildings,
          remainingFloors
        );
        applySelectionAtomically(nextSel);
      }

      if (db && firebaseUser) {
        const safeDeleteCollectionIds = async (colName: string, ids: string[]) => {
          await Promise.all(
            ids.map(async (docId) => {
              const docKey = `${colName}/${docId}`;
              incrementPendingDoc(docKey);
              try {
                await enqueueDocOp(docKey, async () => {
                  try {
                    await ensureCurrentUserProfile();
                    const ref = doc(db!, colName, docId);
                    const snap = await getDoc(ref);
                    if (snap.exists()) {
                      await deleteDoc(ref);
                    }
                    knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                    ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  } catch (err) {
                    handleFirestoreError(err, OperationType.DELETE, docKey);
                  }
                });
              } finally {
                decrementPendingDoc(docKey, true);
              }
            })
          );
        };

        await safeDeleteCollectionIds('layoutObjects', cascade.layoutObjectIds);
        await safeDeleteCollectionIds('layoutVersions', cascade.layoutVersionIds);
        await safeDeleteCollectionIds('layoutSimulations', cascade.layoutSimulationIds);
        await safeDeleteCollectionIds('allocations', cascade.allocationIds);
        await safeDeleteCollectionIds('presentations', cascade.presentationIds);
        await safeDeleteCollectionIds('floors', cascade.floorIds);
        await safeDeleteCollectionIds('buildings', [buildingId]);
      }

      await appendAuditLog({
        siteId: targetBld.siteId,
        warehouseId: targetBld.warehouseId,
        entityType: 'Building',
        action: 'DELETE',
        previousValue: `${targetBld.code} (${targetBld.name})`,
        newValue: 'Deleted',
        remarks: `Deleted building with ${cascade.floorIds.length} floors, ${cascade.layoutObjectIds.length} objects`,
      });
    },
    [
      layoutVersions,
      allocations,
      presentations,
      firebaseUser,
      recordDeletedDocKeys,
      incrementPendingDoc,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
      applySelectionAtomically,
      appendAuditLog,
    ]
  );

  const deleteWarehouse = useCallback(
    async (warehouseId: string) => {
      const targetWh = warehousesRef.current.find((w) => w.id === warehouseId);
      if (!targetWh) return;

      const cascade = collectWarehouseCascadeDeleteIds(warehouseId, {
        buildings: buildingsRef.current,
        floors: floorsRef.current,
        layoutObjects: layoutObjectsRef.current,
        layoutVersions,
        layoutSimulations: layoutSimulationsRef.current,
        allocations,
        presentations,
        salesOpportunities,
        kaizenProjects,
      });

      const bldSet = new Set(cascade.buildingIds);
      const flrSet = new Set(cascade.floorIds);
      const objSet = new Set(cascade.layoutObjectIds);
      const verSet = new Set(cascade.layoutVersionIds);
      const simSet = new Set(cascade.layoutSimulationIds);
      const allocSet = new Set(cascade.allocationIds);
      const presSet = new Set(cascade.presentationIds);
      const oppSet = new Set(cascade.salesOpportunityIds);
      const kzSet = new Set(cascade.kaizenProjectIds);

      cascade.layoutObjectIds.forEach((oid) => {
        const pending = debouncedObjectWritesRef.current.get(oid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedObjectWritesRef.current.delete(oid);
          decrementPendingDoc(`layoutObjects/${oid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });
      cascade.layoutSimulationIds.forEach((sid) => {
        const pending = debouncedSimulationWritesRef.current.get(sid);
        if (pending) {
          clearTimeout(pending.timer);
          debouncedSimulationWritesRef.current.delete(sid);
          decrementPendingDoc(`layoutSimulations/${sid}`, false);
          pending.resolvers.forEach((r) => r());
        }
      });

      const deletedKeysToPersist: string[] = [
        makeDocKey('warehouses', warehouseId),
        ...cascade.buildingIds.map((id) => makeDocKey('buildings', id)),
        ...cascade.floorIds.map((id) => makeDocKey('floors', id)),
        ...cascade.layoutObjectIds.map((id) => makeDocKey('layoutObjects', id)),
        ...cascade.layoutVersionIds.map((id) => makeDocKey('layoutVersions', id)),
        ...cascade.layoutSimulationIds.map((id) => makeDocKey('layoutSimulations', id)),
        ...cascade.allocationIds.map((id) => makeDocKey('allocations', id)),
        ...cascade.presentationIds.map((id) => makeDocKey('presentations', id)),
        ...cascade.salesOpportunityIds.map((id) => makeDocKey('salesOpportunities', id)),
        ...cascade.kaizenProjectIds.map((id) => makeDocKey('kaizenProjects', id)),
      ];
      recordDeletedDocKeys(deletedKeysToPersist);

      const remainingWarehouses = warehousesRef.current.filter((w) => w.id !== warehouseId);
      warehousesRef.current = remainingWarehouses;
      setWarehouses(remainingWarehouses);

      const remainingBuildings = buildingsRef.current.filter((b) => !bldSet.has(b.id));
      buildingsRef.current = remainingBuildings;
      setBuildings(remainingBuildings);

      const remainingFloors = floorsRef.current.filter((f) => !flrSet.has(f.id));
      floorsRef.current = remainingFloors;
      setFloors(remainingFloors);

      setLayoutObjects((prev) => {
        const next = prev.filter((o) => !objSet.has(o.id));
        layoutObjectsRef.current = next;
        return next;
      });
      setLayoutVersions((prev) => prev.filter((v) => !verSet.has(v.id)));
      setLayoutSimulations((prev) => {
        const next = prev.filter((s) => !simSet.has(s.id));
        layoutSimulationsRef.current = next;
        return next;
      });
      setSelectedSimulationId((prev) => (simSet.has(prev) ? '' : prev));
      setAllocations((prev) => prev.filter((a) => !allocSet.has(a.id)));
      setPresentations((prev) => prev.filter((p) => !presSet.has(p.id)));
      setSalesOpportunities((prev) => prev.filter((o) => !oppSet.has(o.id)));
      setKaizenProjects((prev) => prev.filter((k) => !kzSet.has(k.id)));

      let nextHistory = floorHistoryRef.current;
      cascade.floorIds.forEach((fid) => {
        nextHistory = clearFloorHistory(nextHistory, fid);
      });
      floorHistoryRef.current = nextHistory;
      setFloorHistory(nextHistory);

      if (selectedWarehouseIdRef.current === warehouseId) {
        const nextSel = reconcileSelection(
          {
            siteId: selectedSiteIdRef.current,
            warehouseId: '',
            buildingId: '',
            floorId: '',
          },
          sitesRef.current,
          remainingWarehouses,
          remainingBuildings,
          remainingFloors
        );
        applySelectionAtomically(nextSel);
      }

      if (db && firebaseUser) {
        const safeDeleteCollectionIds = async (colName: string, ids: string[]) => {
          await Promise.all(
            ids.map(async (docId) => {
              const docKey = `${colName}/${docId}`;
              incrementPendingDoc(docKey);
              try {
                await enqueueDocOp(docKey, async () => {
                  try {
                    await ensureCurrentUserProfile();
                    const ref = doc(db!, colName, docId);
                    const snap = await getDoc(ref);
                    if (snap.exists()) {
                      await deleteDoc(ref);
                    }
                    knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                    ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  } catch (err) {
                    handleFirestoreError(err, OperationType.DELETE, docKey);
                  }
                });
              } finally {
                decrementPendingDoc(docKey, true);
              }
            })
          );
        };

        await safeDeleteCollectionIds('layoutObjects', cascade.layoutObjectIds);
        await safeDeleteCollectionIds('layoutVersions', cascade.layoutVersionIds);
        await safeDeleteCollectionIds('layoutSimulations', cascade.layoutSimulationIds);
        await safeDeleteCollectionIds('allocations', cascade.allocationIds);
        await safeDeleteCollectionIds('presentations', cascade.presentationIds);
        await safeDeleteCollectionIds('salesOpportunities', cascade.salesOpportunityIds);
        await safeDeleteCollectionIds('kaizenProjects', cascade.kaizenProjectIds);
        await safeDeleteCollectionIds('floors', cascade.floorIds);
        await safeDeleteCollectionIds('buildings', cascade.buildingIds);
        await safeDeleteCollectionIds('warehouses', [warehouseId]);
      }

      await appendAuditLog({
        siteId: targetWh.siteId,
        warehouseId,
        entityType: 'Warehouse',
        action: 'DELETE',
        previousValue: `${targetWh.code} (${targetWh.name})`,
        newValue: 'Deleted',
        remarks: `Deleted warehouse with ${cascade.buildingIds.length} buildings, ${cascade.floorIds.length} floors`,
      });
    },
    [
      layoutVersions,
      allocations,
      presentations,
      salesOpportunities,
      kaizenProjects,
      firebaseUser,
      recordDeletedDocKeys,
      incrementPendingDoc,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
      applySelectionAtomically,
      appendAuditLog,
    ]
  );

  const updateFloorBoundary = useCallback(
    async (floorId: string, boundary: Point2D[], label?: string) => {
      const target = floorsRef.current.find((f) => f.id === floorId);
      if (target && boundariesDiffer(target.boundary, boundary)) {
        recordFloorHistory(floorId);
      }
      setFloors((prev) => {
        const next = prev.map((f) => (f.id === floorId ? { ...f, boundary } : f));
        floorsRef.current = next;
        return next;
      });
      if (target) {
        await ensureBuildingInFirestore(target.buildingId);
        await persistDoc(
          'floors',
          floorId,
          {
            siteId: target.siteId,
            warehouseId: target.warehouseId,
            buildingId: target.buildingId,
            name: target.name.slice(0, 120),
            level: Math.round(Number(target.level) || 0),
            elevation: target.elevation,
            height: target.height,
            floorType: target.floorType,
            boundary: boundary.slice(0, 100).map(([x, y]) => ({ x, y })),
            boundaryLocked: Boolean(target.boundaryLocked),
          },
          false
        );
        await appendAuditLog({
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          floorId,
          entityType: 'FloorBoundary',
          action: 'UPDATE_BOUNDARY',
          previousValue: `${target.boundary.length} vertices`,
          newValue: `${boundary.length} vertices`,
          remarks: label || 'Edited building floor boundary geometry',
        });
      }
    },
    [recordFloorHistory, ensureBuildingInFirestore, persistDoc, appendAuditLog]
  );

  const setFloorBoundaryLocked = useCallback(
    async (floorId: string, locked: boolean) => {
      const target = floorsRef.current.find((f) => f.id === floorId);
      if (!target) return;
      setFloors((prev) => {
        const next = prev.map((f) => (f.id === floorId ? { ...f, boundaryLocked: locked } : f));
        floorsRef.current = next;
        return next;
      });
      await ensureBuildingInFirestore(target.buildingId);
      await persistDoc(
        'floors',
        floorId,
        {
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          buildingId: target.buildingId,
          name: target.name.slice(0, 120),
          level: Math.round(Number(target.level) || 0),
          elevation: target.elevation,
          height: target.height,
          floorType: target.floorType,
          boundary: target.boundary.slice(0, 100).map(([x, y]) => ({ x, y })),
          boundaryLocked: locked,
        },
        false
      );
      await appendAuditLog({
        siteId: target.siteId,
        warehouseId: target.warehouseId,
        floorId,
        entityType: 'FloorBoundary',
        action: locked ? 'LOCK_BOUNDARY' : 'UNLOCK_BOUNDARY',
        previousValue: target.boundaryLocked ? 'Locked' : 'Unlocked',
        newValue: locked ? 'Locked' : 'Unlocked',
        remarks: locked ? 'Locked floor boundary geometry' : 'Unlocked floor boundary geometry',
      });
    },
    [ensureBuildingInFirestore, persistDoc, appendAuditLog]
  );

  const cancelDebouncedObjectWrite = useCallback(
    (objectId: string) => {
      const existing = debouncedObjectWritesRef.current.get(objectId);
      if (!existing) return;
      clearTimeout(existing.timer);
      debouncedObjectWritesRef.current.delete(objectId);
      decrementPendingDoc(`layoutObjects/${objectId}`, false);
      existing.resolvers.forEach((r) => r());
    },
    [decrementPendingDoc]
  );

  const flushDebouncedObjectWrites = useCallback(async () => {
    const entries = Array.from(debouncedObjectWritesRef.current.entries());
    if (entries.length === 0) return;
    await Promise.all(
      entries.map(async ([objectId, entry]) => {
        clearTimeout(entry.timer);
        debouncedObjectWritesRef.current.delete(objectId);
        let succeeded = false;
        try {
          await ensureFloorHierarchyInFirestore(entry.obj.floorId);
          await persistDoc('layoutObjects', entry.obj.id, buildLayoutObjectPayload(entry.obj), false);
          succeeded = true;
          entry.resolvers.forEach((r) => r());
        } catch (err) {
          entry.rejecters?.forEach((rj) => rj(err));
        } finally {
          decrementPendingDoc(`layoutObjects/${objectId}`, succeeded);
        }
      })
    );
  }, [ensureFloorHierarchyInFirestore, persistDoc, decrementPendingDoc]);

  const upsertLayoutObject = useCallback(
    async (obj: LayoutObject, recordUndo = true) => {
      const now = Date.now();
      if (recordUndo) {
        recordFloorHistory(obj.floorId);
        lastPropertyUndoAtRef.current.delete(obj.id);
      } else {
        const lastAt = lastPropertyUndoAtRef.current.get(obj.id) || 0;
        if (now - lastAt > 700) {
          recordFloorHistory(obj.floorId);
        }
        lastPropertyUndoAtRef.current.set(obj.id, now);
      }

      unmarkDeletedDocKeys([makeDocKey('layoutObjects', obj.id)]);
      setLayoutObjects((prev) => {
        const inList = prev.some((o) => o.id === obj.id);
        const next = inList ? prev.map((o) => (o.id === obj.id ? obj : o)) : [...prev, obj];
        layoutObjectsRef.current = next;
        return next;
      });
      if (!db || !firebaseUser) return;

      const docKey = `layoutObjects/${obj.id}`;

      // Coalesce rapid non-undo property edits (typing/scrolling X,Y,Z,L,W,H) with a 280ms
      // trailing debounce so we don't flood Firestore or trigger stale snapshot echoes.
      if (!recordUndo) {
        await new Promise<void>((resolve, reject) => {
          const existing = debouncedObjectWritesRef.current.get(obj.id);
          if (existing) {
            clearTimeout(existing.timer);
            existing.obj = obj;
            existing.resolvers.push(resolve);
            existing.rejecters = existing.rejecters ? [...existing.rejecters, reject] : [reject];
          } else {
            incrementPendingDoc(docKey);
            debouncedObjectWritesRef.current.set(obj.id, {
              timer: setTimeout(() => {}, 0),
              obj,
              resolvers: [resolve],
              rejecters: [reject],
            });
          }
          const entry = debouncedObjectWritesRef.current.get(obj.id)!;
          entry.timer = setTimeout(() => {
            debouncedObjectWritesRef.current.delete(obj.id);
            void (async () => {
              let succeeded = false;
              try {
                await ensureFloorHierarchyInFirestore(entry.obj.floorId);
                await persistDoc('layoutObjects', entry.obj.id, buildLayoutObjectPayload(entry.obj), false);
                succeeded = true;
                entry.resolvers.forEach((r) => r());
              } catch (err) {
                entry.rejecters?.forEach((rj) => rj(err));
              } finally {
                decrementPendingDoc(docKey, succeeded);
              }
            })();
          }, 280);
        });
        return;
      }

      // Discrete actions (drag drop, place, mirror, duplicate) cancel any pending debounce and flush immediately
      cancelDebouncedObjectWrite(obj.id);
      await ensureFloorHierarchyInFirestore(obj.floorId);
      const payload = buildLayoutObjectPayload(obj);
      await persistDoc('layoutObjects', obj.id, payload, false);
    },
    [
      firebaseUser,
      ensureFloorHierarchyInFirestore,
      recordFloorHistory,
      unmarkDeletedDocKeys,
      persistDoc,
      incrementPendingDoc,
      decrementPendingDoc,
      cancelDebouncedObjectWrite,
    ]
  );

  const batchSetObjectsLocked = useCallback(
    async (floorId: string, objectIds: string[], locked: boolean, actionLabel?: string) => {
      const targetSet = new Set(objectIds);
      const floorObjs = layoutObjectsRef.current.filter((o) => o.floorId === floorId);
      const changed = computeBulkLockUpdates(floorObjs, targetSet, locked);
      if (changed.length === 0) return;

      changed.forEach((o) => cancelDebouncedObjectWrite(o.id));
      const changedMap = new Map(changed.map((o) => [o.id, o]));
      setLayoutObjects((prev) => {
        const next = prev.map((o) => changedMap.get(o.id) || o);
        layoutObjectsRef.current = next;
        return next;
      });

      await ensureFloorHierarchyInFirestore(floorId);
      if (db && firebaseUser) {
        await Promise.all(
          changed.map((obj) => persistDoc('layoutObjects', obj.id, buildLayoutObjectPayload(obj), false))
        );
      }
      const flr = floorsRef.current.find((f) => f.id === floorId);
      await appendAuditLog({
        siteId: flr?.siteId,
        warehouseId: flr?.warehouseId,
        floorId,
        entityType: 'LayoutLock',
        action: locked ? 'LOCK_OBJECTS' : 'UNLOCK_OBJECTS',
        previousValue: `${changed.length} objects`,
        newValue: locked ? 'Locked' : 'Unlocked',
        remarks: actionLabel || `${locked ? 'Locked' : 'Unlocked'} ${changed.length} layout objects`,
      });
    },
    [ensureFloorHierarchyInFirestore, firebaseUser, persistDoc, appendAuditLog, cancelDebouncedObjectWrite]
  );

  const batchReplaceFloorObjects = useCallback(
    async (floorId: string, newFloorObjs: LayoutObject[], actionLabel = 'Batch layout update') => {
      recordFloorHistory(floorId);
      const prevFloorObjs = layoutObjectsRef.current.filter((o) => o.floorId === floorId);
      const { upserted, deletedIds } = diffFloorObjects(prevFloorObjs, newFloorObjs);

      upserted.forEach((o) => cancelDebouncedObjectWrite(o.id));
      deletedIds.forEach((id) => cancelDebouncedObjectWrite(id));
      if (upserted.length > 0) {
        unmarkDeletedDocKeys(upserted.map((o) => makeDocKey('layoutObjects', o.id)));
      }
      if (deletedIds.length > 0) {
        recordDeletedDocKeys(deletedIds.map((id) => makeDocKey('layoutObjects', id)));
      }

      setLayoutObjects((prev) => {
        const next = [...prev.filter((o) => o.floorId !== floorId), ...newFloorObjs];
        layoutObjectsRef.current = next;
        return next;
      });
      await ensureFloorHierarchyInFirestore(floorId);
      if (db && firebaseUser) {
        await Promise.all([
          ...upserted.map((obj) => persistDoc('layoutObjects', obj.id, buildLayoutObjectPayload(obj), false)),
          ...deletedIds.map(async (delId) => {
            const docKey = `layoutObjects/${delId}`;
            incrementPendingDoc(docKey);
            try {
              await enqueueDocOp(docKey, async () => {
                try {
                  await ensureCurrentUserProfile();
                  const ref = doc(db!, 'layoutObjects', delId);
                  const snap = await getDoc(ref);
                  if (snap.exists()) {
                    await deleteDoc(ref);
                  }
                  knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                } catch (err) {
                  handleFirestoreError(err, OperationType.DELETE, docKey);
                }
              });
            } finally {
              decrementPendingDoc(docKey, true);
            }
          }),
        ]);
      }
      const flr = floorsRef.current.find((f) => f.id === floorId);
      await appendAuditLog({
        siteId: flr?.siteId,
        warehouseId: flr?.warehouseId,
        floorId,
        entityType: 'Layout',
        action: 'BATCH_EDIT',
        previousValue: '-',
        newValue: `${newFloorObjs.length} objects`,
        remarks: actionLabel,
      });
    },
    [
      ensureFloorHierarchyInFirestore,
      recordFloorHistory,
      firebaseUser,
      persistDoc,
      appendAuditLog,
      cancelDebouncedObjectWrite,
      incrementPendingDoc,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
      recordDeletedDocKeys,
      unmarkDeletedDocKeys,
    ]
  );

  const deleteLayoutObject = useCallback(
    async (id: string) => {
      cancelDebouncedObjectWrite(id);
      const target = layoutObjectsRef.current.find((o) => o.id === id);
      if (target) {
        recordFloorHistory(target.floorId);
      }
      recordDeletedDocKeys([makeDocKey('layoutObjects', id)]);
      setLayoutObjects((prev) => {
        const next = prev.filter((o) => o.id !== id);
        layoutObjectsRef.current = next;
        return next;
      });
      if (db && firebaseUser) {
        const docKey = `layoutObjects/${id}`;
        incrementPendingDoc(docKey);
        try {
          await enqueueDocOp(docKey, async () => {
            try {
              await ensureCurrentUserProfile();
              const ref = doc(db!, 'layoutObjects', id);
              const snap = await getDoc(ref);
              if (snap.exists()) {
                await deleteDoc(ref);
              }
              knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
            } catch (err) {
              handleFirestoreError(err, OperationType.DELETE, docKey);
            }
          });
        } finally {
          decrementPendingDoc(docKey, true);
        }
      }
      if (target) {
        await appendAuditLog({
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          floorId: target.floorId,
          objectId: id,
          entityType: 'LayoutObject',
          action: 'DELETE',
          previousValue: target.name,
          newValue: 'Deleted',
          remarks: `Removed ${target.objectType}`,
        });
      }
    },
    [
      recordFloorHistory,
      firebaseUser,
      ensureCurrentUserProfile,
      enqueueDocOp,
      appendAuditLog,
      cancelDebouncedObjectWrite,
      incrementPendingDoc,
      decrementPendingDoc,
      recordDeletedDocKeys,
    ]
  );

  const applyFloorHistoryStep = useCallback(
    async (direction: 'undo' | 'redo') => {
      const activeFloor = resolveScopedFloor(
        floorsRef.current,
        selectedSiteIdRef.current,
        selectedWarehouseIdRef.current,
        selectedFloorIdRef.current
      );
      if (!activeFloor) return;

      const floorId = activeFloor.id;
      const currentFloorObjs = layoutObjectsRef.current.filter((o) => o.floorId === floorId);
      // Cancel any pending debounced object writes on this floor before applying history
      currentFloorObjs.forEach((o) => cancelDebouncedObjectWrite(o.id));
      lastPropertyUndoAtRef.current.clear();

      const currentSnapshot = cloneFloorSnapshot(floorId, activeFloor.boundary, currentFloorObjs);
      const step =
        direction === 'undo'
          ? popFloorUndo(floorHistoryRef.current, floorId, currentSnapshot)
          : popFloorRedo(floorHistoryRef.current, floorId, currentSnapshot);
      if (!step.restored) return;

      floorHistoryRef.current = step.nextMap;
      setFloorHistory(step.nextMap);

      const restored = step.restored;
      const boundaryChanged = boundariesDiffer(activeFloor.boundary, restored.boundary);
      const { upserted, deletedIds } = diffFloorObjects(currentFloorObjs, restored.objects);

      if (upserted.length > 0) {
        unmarkDeletedDocKeys(upserted.map((o) => makeDocKey('layoutObjects', o.id)));
      }
      if (deletedIds.length > 0) {
        recordDeletedDocKeys(deletedIds.map((id) => makeDocKey('layoutObjects', id)));
      }

      if (boundaryChanged) {
        setFloors((prev) => {
          const next = prev.map((f) => (f.id === floorId ? { ...f, boundary: restored.boundary } : f));
          floorsRef.current = next;
          return next;
        });
      }

      // Strictly update ONLY this floor's objects so sibling sites/floors are NEVER touched
      setLayoutObjects((prev) => {
        const next = [...prev.filter((o) => o.floorId !== floorId), ...restored.objects];
        layoutObjectsRef.current = next;
        return next;
      });

      // Persist restored state to Cloud Firestore when authenticated
      if (db && firebaseUser) {
        await ensureFloorHierarchyInFirestore(floorId);
        const tasks: Array<Promise<unknown>> = [];
        if (boundaryChanged) {
          tasks.push(
            persistDoc(
              'floors',
              floorId,
              {
                siteId: activeFloor.siteId,
                warehouseId: activeFloor.warehouseId,
                buildingId: activeFloor.buildingId,
                name: activeFloor.name.slice(0, 120),
                level: Math.round(Number(activeFloor.level) || 0),
                elevation: activeFloor.elevation,
                height: activeFloor.height,
                floorType: activeFloor.floorType,
                boundary: restored.boundary.slice(0, 100).map(([x, y]) => ({ x, y })),
                boundaryLocked: Boolean(activeFloor.boundaryLocked),
              },
              false
            )
          );
        }
        upserted.forEach((obj) => {
          tasks.push(persistDoc('layoutObjects', obj.id, buildLayoutObjectPayload(obj), false));
        });
        deletedIds.forEach((delId) => {
          const docKey = `layoutObjects/${delId}`;
          tasks.push(
            (async () => {
              incrementPendingDoc(docKey);
              try {
                await enqueueDocOp(docKey, async () => {
                  try {
                    await ensureCurrentUserProfile();
                    const ref = doc(db!, 'layoutObjects', delId);
                    const snap = await getDoc(ref);
                    if (snap.exists()) {
                      await deleteDoc(ref);
                    }
                    knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  } catch (err) {
                    handleFirestoreError(err, OperationType.DELETE, docKey);
                  }
                });
              } finally {
                decrementPendingDoc(docKey, true);
              }
            })()
          );
        });
        await Promise.all(tasks);
      }
    },
    [
      firebaseUser,
      cancelDebouncedObjectWrite,
      unmarkDeletedDocKeys,
      recordDeletedDocKeys,
      ensureFloorHierarchyInFirestore,
      persistDoc,
      incrementPendingDoc,
      decrementPendingDoc,
      enqueueDocOp,
      ensureCurrentUserProfile,
    ]
  );

  const undoLayout = useCallback(() => applyFloorHistoryStep('undo'), [applyFloorHistoryStep]);
  const redoLayout = useCallback(() => applyFloorHistoryStep('redo'), [applyFloorHistoryStep]);

  const floorBreakdowns = useMemo(() => {
    const objsByFloor = new Map<string, LayoutObject[]>();
    for (const o of layoutObjects) {
      let arr = objsByFloor.get(o.floorId);
      if (!arr) {
        arr = [];
        objsByFloor.set(o.floorId, arr);
      }
      arr.push(o);
    }
    const allocsByFloor = new Map<string, CustomerAllocation[]>();
    for (const a of allocations) {
      let arr = allocsByFloor.get(a.floorId);
      if (!arr) {
        arr = [];
        allocsByFloor.set(a.floorId, arr);
      }
      arr.push(a);
    }

    const cache = floorBreakdownCacheRef.current;
    const map: Record<string, AreaBreakdownResult> = {};
    const activeFloorIds = new Set<string>();

    for (const flr of floors) {
      activeFloorIds.add(flr.id);
      const fObjs = objsByFloor.get(flr.id) || [];
      const fAllocs = allocsByFloor.get(flr.id) || [];
      const cached = cache.get(flr.id);

      const sameObjs =
        cached !== undefined &&
        cached.objs.length === fObjs.length &&
        cached.objs.every((o, i) => o === fObjs[i]);
      const sameAllocs =
        cached !== undefined &&
        cached.allocs.length === fAllocs.length &&
        cached.allocs.every((a, i) => a === fAllocs[i]);

      if (cached && cached.floor === flr && cached.mhePresets === mhePresets && sameObjs && sameAllocs) {
        map[flr.id] = cached.result;
      } else {
        const result = calculateFloorAreaBreakdown(flr, fObjs, fAllocs, mhePresets);
        cache.set(flr.id, { floor: flr, objs: fObjs, allocs: fAllocs, mhePresets, result });
        map[flr.id] = result;
      }
    }

    for (const key of cache.keys()) {
      if (!activeFloorIds.has(key)) cache.delete(key);
    }

    return map;
  }, [floors, layoutObjects, allocations, mhePresets]);

  const saveLayoutVersion = useCallback(
    async (floorId: string, label: string, status: 'draft' | 'published', remarks: string) => {
      await flushDebouncedObjectWrites();
      const flr = floorsRef.current.find((f) => f.id === floorId);
      if (!flr) {
        throw new Error('Active floor could not be resolved.');
      }
      const fObjs = layoutObjectsRef.current.filter((o) => o.floorId === floorId);
      const bd = floorBreakdowns[floorId];
      const existingCount = layoutVersions.filter((v) => v.floorId === floorId).length;
      const versionNumber = Math.max(1, Math.round(existingCount + 1));
      const cleanLabel = (label || '').trim().slice(0, 120) || `v${versionNumber}.0`;
      const cleanRemarks = (remarks || '').trim().slice(0, 500);
      const grossArea = Math.max(0, Number(bd?.grossFloorArea) || 0);
      const netUsableArea = Math.max(0, Number(bd?.netUsableFloorArea) || 0);
      const objectCount = Math.max(0, Math.round(fObjs.length));
      const id = makeId('ver');
      const now = new Date().toISOString();
      const ver: LayoutVersion = {
        id,
        siteId: flr.siteId,
        warehouseId: flr.warehouseId,
        floorId,
        versionNumber,
        label: cleanLabel,
        status,
        remarks: cleanRemarks,
        createdBy: firebaseUser?.displayName || firebaseUser?.email || activeRole,
        createdAt: now,
        publishedBy: status === 'published' ? firebaseUser?.displayName || firebaseUser?.email || activeRole : undefined,
        publishedAt: status === 'published' ? now : undefined,
        snapshotBoundary: flr.boundary.map((p) => [...p] as Point2D),
        snapshotObjects: JSON.parse(JSON.stringify(fObjs)),
        objectCount,
        grossArea,
        netUsableArea,
      };
      await ensureFloorHierarchyInFirestore(floorId);
      await persistDoc('layoutVersions', id, {
        siteId: ver.siteId,
        warehouseId: ver.warehouseId,
        floorId: ver.floorId,
        versionNumber: ver.versionNumber,
        label: ver.label,
        status: ver.status,
        remarks: ver.remarks,
        objectCount,
        grossArea: ver.grossArea,
        netUsableArea: ver.netUsableArea,
      });
      setLayoutVersions((prev) => upsertById(prev, ver, true));
      await appendAuditLog({
        siteId: ver.siteId,
        warehouseId: ver.warehouseId,
        floorId,
        entityType: 'LayoutVersion',
        action: status === 'published' ? 'PUBLISH' : 'SAVE_DRAFT',
        previousValue: `v${existingCount}`,
        newValue: `${ver.label} (${status})`,
        remarks: cleanRemarks || 'Saved layout snapshot',
      });
    },
    [
      floors,
      layoutObjects,
      floorBreakdowns,
      layoutVersions,
      firebaseUser,
      activeRole,
      flushDebouncedObjectWrites,
      ensureFloorHierarchyInFirestore,
      persistDoc,
      appendAuditLog,
    ]
  );

  const restoreLayoutVersion = useCallback(
    async (versionId: string) => {
      const ver = layoutVersions.find((v) => v.id === versionId);
      if (!ver) return;
      if (ver.snapshotBoundary && ver.snapshotBoundary.length >= 3) {
        await updateFloorBoundary(ver.floorId, ver.snapshotBoundary, `Restored boundary from ${ver.label}`);
      }
      if (ver.snapshotObjects && (ver.snapshotObjects.length > 0 || (ver.snapshotBoundary && ver.snapshotBoundary.length >= 3))) {
        await batchReplaceFloorObjects(ver.floorId, ver.snapshotObjects, `Restored objects from ${ver.label}`);
      }
      await appendAuditLog({
        siteId: ver.siteId,
        warehouseId: ver.warehouseId,
        floorId: ver.floorId,
        entityType: 'LayoutVersion',
        action: 'RESTORE',
        previousValue: 'Current working layout',
        newValue: ver.label,
        remarks: `Restored version #${ver.versionNumber}`,
      });
    },
    [layoutVersions, updateFloorBoundary, batchReplaceFloorObjects, appendAuditLog]
  );

  const markSimulationUnsynced = useCallback((sim: LayoutSimulation) => {
    const uid = firebaseUserRef.current?.uid;
    if (!uid) return;
    const nextMap = saveUnsyncedSimulation(uid, sim, unsyncedSimMapRef.current);
    unsyncedSimMapRef.current = nextMap;
    setUnsyncedSimMap(nextMap);
  }, []);

  const markSimulationSynced = useCallback(
    (sim: LayoutSimulation, revisionAtStart: number) => {
      ackedSimulationSigsRef.current.set(sim.id, computeSimulationPayloadSignature(sim));
      setSimulationFailed(sim.id, false);
      const currentRev = latestLocalSimRevisionRef.current.get(sim.id) || 0;
      if (currentRev > revisionAtStart) return;
      const uid = firebaseUserRef.current?.uid;
      if (!uid) return;
      const nextMap = removeUnsyncedSimulation(uid, sim.id, unsyncedSimMapRef.current);
      unsyncedSimMapRef.current = nextMap;
      setUnsyncedSimMap(nextMap);
      if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
        setCloudSyncError(null);
      }
    },
    [setSimulationFailed]
  );

  const pushSimulationToCloud = useCallback(
    async (sim: LayoutSimulation, isCreate: boolean, revisionAtStart: number) => {
      if (!db || !firebaseUserRef.current) return;
      if (!isCreate && (latestLocalSimRevisionRef.current.get(sim.id) || 0) > revisionAtStart) {
        return;
      }
      const payload = buildLayoutSimulationFirestorePayload(sim);
      try {
        assertSimulationWithinFirestoreLimits(sim, payload);
        const sig = JSON.stringify(payload);
        const isUnsynced = sim.id in unsyncedSimMapRef.current;
        if (!isCreate && !isUnsynced && ackedSimulationSigsRef.current.get(sim.id) === sig) {
          markSimulationSynced(sim, revisionAtStart);
          return;
        }
        await ensureFloorHierarchyInFirestore(sim.floorId);
        if (!isCreate && (latestLocalSimRevisionRef.current.get(sim.id) || 0) > revisionAtStart) {
          return;
        }
        await persistDoc('layoutSimulations', sim.id, payload, isCreate);
        markSimulationSynced(sim, revisionAtStart);
      } catch (err) {
        if (!isCreate && (latestLocalSimRevisionRef.current.get(sim.id) || 0) > revisionAtStart) {
          return;
        }
        markSimulationUnsynced(sim);
        setSimulationFailed(sim.id, true);
        setCloudSyncError(formatCloudSyncError(err, languageRef.current));
        throw err;
      }
    },
    [ensureFloorHierarchyInFirestore, persistDoc, markSimulationSynced, markSimulationUnsynced, setSimulationFailed]
  );

  const flushDebouncedSimulationWrites = useCallback(async () => {
    const entries = Array.from(debouncedSimulationWritesRef.current.entries());
    if (entries.length === 0) return;
    const results = await Promise.allSettled(
      entries.map(async ([simId, entry]) => {
        clearTimeout(entry.timer);
        debouncedSimulationWritesRef.current.delete(simId);
        let succeeded = false;
        try {
          await pushSimulationToCloud(entry.sim, false, entry.revision);
          succeeded = true;
          entry.resolvers.forEach((r) => r());
        } catch (err) {
          entry.rejecters?.forEach((rj) => rj(err));
          throw err;
        } finally {
          decrementPendingDoc(`layoutSimulations/${simId}`, succeeded);
        }
      })
    );
    const firstFailure = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (firstFailure) {
      throw firstFailure.reason;
    }
  }, [pushSimulationToCloud, decrementPendingDoc]);

  const flushPendingLayoutWrites = useCallback(async () => {
    await Promise.all([flushDebouncedObjectWrites(), flushDebouncedSimulationWrites()]);
  }, [flushDebouncedObjectWrites, flushDebouncedSimulationWrites]);

  const syncSimulationsFromCloud = useCallback(async () => {
    const u = firebaseUserRef.current;
    const mode = workspaceAccessModeRef.current;
    if (!db || !u || mode === 'demo') return;
    const normEmail = normalizeEmail(u.email);
    const q =
      mode === 'admin_shared'
        ? collection(db, 'layoutSimulations')
        : mode === 'team_shared' && u.emailVerified && normEmail
          ? query(collection(db, 'layoutSimulations'), where('memberEmails', 'array-contains', normEmail))
          : query(collection(db, 'layoutSimulations'), where('ownerId', '==', u.uid));
    lastSimServerPullAtRef.current = Date.now();
    setCloudSyncPendingCount((c) => c + 1);
    try {
      const snap = await getDocsFromServer(q);
      const existingById = new Map(layoutSimulationsRef.current.map((s) => [s.id, s]));
      const deletedSimIds = new Set(
        Array.from(deletedDocKeysRef.current)
          .filter((k) => k.startsWith('layoutSimulations/'))
          .map((k) => k.slice('layoutSimulations/'.length))
      );
      const cloudSims: LayoutSimulation[] = [];
      for (const d of snap.docs) {
        const raw = d.data() as Partial<LayoutSimulation> & { memberEmails?: unknown };
        const docId = raw.id || d.id;
        if (deletedSimIds.has(docId)) continue;
        knownExistingDocsRef.current.add(`${u.uid}:layoutSimulations/${docId}`);
        if (Array.isArray(raw.memberEmails)) {
          const rawStrings = raw.memberEmails.filter((em): em is string => typeof em === 'string');
          docRawMemberEmailsRef.current.set(`layoutSimulations/${docId}`, rawStrings);
          docMemberEmailsRef.current.set(
            `layoutSimulations/${docId}`,
            rawStrings.map((em) => normalizeEmail(em)).filter(Boolean)
          );
        }
        const normalized = normalizeLayoutSimulationRecord(
          { ...raw, id: docId },
          timestampToIso,
          existingById.get(docId)
        );
        cloudSims.push(normalized);
        if (!(docId in unsyncedSimMapRef.current)) {
          ackedSimulationSigsRef.current.set(docId, computeSimulationPayloadSignature(normalized));
        }
      }
      const reconciled = reconcileCloudAndUnsyncedSimulations(
        cloudSims,
        unsyncedSimMapRef.current,
        deletedSimIds
      );
      if (reconciled.clearedSimIds.length > 0) {
        let updatedUnsynced = unsyncedSimMapRef.current;
        let failedChanged = false;
        for (const clearedId of reconciled.clearedSimIds) {
          const cloudMatch = cloudSims.find((c) => c.id === clearedId);
          if (cloudMatch) {
            ackedSimulationSigsRef.current.set(
              clearedId,
              computeSimulationPayloadSignature(cloudMatch)
            );
          }
          updatedUnsynced = removeUnsyncedSimulation(u.uid, clearedId, updatedUnsynced);
          if (failedSimIdsRef.current.delete(clearedId)) {
            failedChanged = true;
          }
        }
        unsyncedSimMapRef.current = updatedUnsynced;
        setUnsyncedSimMap(updatedUnsynced);
        if (failedChanged) {
          syncFailedSimIdsState();
        }
      }
      layoutSimulationsRef.current = reconciled.merged;
      setLayoutSimulations(reconciled.merged);
      setLastRealtimeSyncAt(new Date().toISOString());
      if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
        setCloudSyncError(null);
      }
    } catch (err) {
      setCloudSyncError(formatCloudSyncError(err, languageRef.current));
      throw err;
    } finally {
      setCloudSyncPendingCount((c) => Math.max(0, c - 1));
    }
  }, [syncFailedSimIdsState]);

  // Flush any buffered CAD/simulator edits before switching apps/tabs, and catch up from Cloud when waking back up or returning online
  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingLayoutWrites().catch(() => {});
      } else if (document.visibilityState === 'visible') {
        if (Date.now() - lastSimServerPullAtRef.current > 45_000) {
          void syncSimulationsFromCloud().catch(() => {});
        }
      }
    };
    const handleOnline = () => {
      if (Date.now() - lastSimServerPullAtRef.current > 10_000) {
        void syncSimulationsFromCloud().catch(() => {});
      }
    };
    const handlePageHide = () => {
      void flushPendingLayoutWrites().catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
    };
  }, [flushPendingLayoutWrites, syncSimulationsFromCloud]);

  // Automatically backfill missing team memberEmails on existing layoutSimulations (non-destructive)
  // so legacy or newly-invited teammates see all simulations in real time across devices without touching designs.
  useEffect(() => {
    if (!db || !firebaseUser || workspaceAccessMode !== 'admin_shared' || !isCurrentUserBootAdmin()) return;
    if (layoutSimulations.length === 0) return;

    const targetEmails = buildActiveTeamEmails(users, firebaseUser.email);
    const missingForSims = layoutSimulations.filter((sim) => {
      const docKey = `layoutSimulations/${sim.id}`;
      const knownKey = `${firebaseUser.uid}:${docKey}`;
      if (!knownExistingDocsRef.current.has(knownKey)) return false;
      const currentEmails = docMemberEmailsRef.current.get(docKey);
      if (!currentEmails) return false;
      if (sim.id in unsyncedSimMapRef.current) return false;
      if ((pendingDocCountsRef.current.get(docKey) || 0) > 0) return false;
      return targetEmails.some((em) => !currentEmails.includes(em));
    });
    if (missingForSims.length === 0) return;

    const backfillSignature = `${targetEmails.join('|')}::${missingForSims.map((s) => s.id).sort().join(',')}`;
    if (autoBackfilledSimKeyRef.current === backfillSignature) return;

    const timer = setTimeout(() => {
      autoBackfilledSimKeyRef.current = backfillSignature;
      void Promise.all(
        missingForSims.map(async (sim) => {
          const docKey = `layoutSimulations/${sim.id}`;
          if (
            sim.id in unsyncedSimMapRef.current ||
            (pendingDocCountsRef.current.get(docKey) || 0) > 0
          ) {
            return;
          }
          const existingEmails = docMemberEmailsRef.current.get(docKey) || [];
          const unioned = mergeMemberEmailLists(existingEmails, targetEmails);
          if (!targetEmails.some((em) => !existingEmails.includes(em))) return;
          incrementPendingDoc(docKey);
          let ok = false;
          try {
            await enqueueDocOp(docKey, async () => {
              if (sim.id in unsyncedSimMapRef.current) return;
              await ensureCurrentUserProfile();
              await updateDoc(doc(db!, 'layoutSimulations', sim.id), {
                memberEmails: unioned,
                updatedAt: serverTimestamp(),
              });
              docRawMemberEmailsRef.current.set(docKey, unioned);
              docMemberEmailsRef.current.set(docKey, unioned);
              ok = true;
            });
          } catch (err) {
            console.warn(`Non-destructive simulation access sync deferred for ${sim.id}:`, err);
            autoBackfilledSimKeyRef.current = '';
          } finally {
            decrementPendingDoc(docKey, ok);
          }
        })
      );
    }, 1200);

    return () => clearTimeout(timer);
  }, [
    firebaseUser,
    workspaceAccessMode,
    users,
    layoutSimulations,
    isCurrentUserBootAdmin,
    ensureCurrentUserProfile,
    enqueueDocOp,
    incrementPendingDoc,
    decrementPendingDoc,
  ]);

  const createSimulationFromLiveFloor = useCallback(
    async (input: {
      floorId: string;
      name: string;
      prospectName?: string;
      targetPeriod?: string;
      notes?: string;
      linkedOpportunityId?: string;
      linkedCustomerId?: string;
    }): Promise<LayoutSimulation> => {
      const targetFloor = findBaseFloorForSimulation({ floorId: input.floorId }, floorsRef.current);
      if (!targetFloor) {
        throw new Error('Target live floor could not be found for simulation.');
      }
      const simId = makeId('sim');
      const createdBy = firebaseUser?.displayName || firebaseUser?.email || activeRoleRef.current;
      const sim = createSimulationFromFloor({
        id: simId,
        floor: targetFloor,
        liveObjects: layoutObjectsRef.current,
        allocations,
        mhePresets,
        name: input.name,
        prospectName: input.prospectName,
        targetPeriod: input.targetPeriod,
        notes: input.notes,
        linkedOpportunityId: input.linkedOpportunityId,
        linkedCustomerId: input.linkedCustomerId,
        createdBy,
      });

      unmarkDeletedDocKeys([makeDocKey('layoutSimulations', sim.id)]);
      const rev = (latestLocalSimRevisionRef.current.get(sim.id) || 0) + 1;
      latestLocalSimRevisionRef.current.set(sim.id, rev);
      const nextCreatedList = sortLayoutSimulations(upsertById(layoutSimulationsRef.current, sim, true));
      layoutSimulationsRef.current = nextCreatedList;
      setLayoutSimulations(nextCreatedList);
      setSelectedSimulationId(sim.id);

      if (db && firebaseUser) {
        markSimulationUnsynced(sim);
        await pushSimulationToCloud(sim, true, rev);
      }

      await appendAuditLog({
        siteId: sim.siteId,
        warehouseId: sim.warehouseId,
        floorId: sim.floorId,
        entityType: 'LayoutSimulation',
        action: 'CREATE',
        previousValue: `${targetFloor.name} (Live)`,
        newValue: `${sim.name} (${sim.simulatedObjects.length} objects)`,
        remarks: `Created isolated layout simulation${sim.prospectName ? ` for ${sim.prospectName}` : ''}`,
      });
      return sim;
    },
    [
      allocations,
      mhePresets,
      firebaseUser,
      unmarkDeletedDocKeys,
      markSimulationUnsynced,
      pushSimulationToCloud,
      appendAuditLog,
    ]
  );

  const upsertLayoutSimulation = useCallback(
    async (sim: LayoutSimulation, debounceCloudWrite = false) => {
      const updatedSim: LayoutSimulation = {
        ...sim,
        updatedAt: new Date().toISOString(),
      };
      unmarkDeletedDocKeys([makeDocKey('layoutSimulations', updatedSim.id)]);
      const rev = (latestLocalSimRevisionRef.current.get(updatedSim.id) || 0) + 1;
      latestLocalSimRevisionRef.current.set(updatedSim.id, rev);
      const prevSims = layoutSimulationsRef.current;
      const inList = prevSims.some((s) => s.id === updatedSim.id);
      const rawNext = inList
        ? prevSims.map((s) => (s.id === updatedSim.id ? updatedSim : s))
        : [updatedSim, ...prevSims];
      const nextSims = sortLayoutSimulations(rawNext);
      layoutSimulationsRef.current = nextSims;
      setLayoutSimulations(nextSims);
      if (!db || !firebaseUser) return;

      markSimulationUnsynced(updatedSim);
      setSimulationFailed(updatedSim.id, false);
      if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
        setCloudSyncError(null);
      }

      const docKey = `layoutSimulations/${updatedSim.id}`;
      if (debounceCloudWrite) {
        await new Promise<void>((resolve, reject) => {
          const existing = debouncedSimulationWritesRef.current.get(updatedSim.id);
          if (existing) {
            clearTimeout(existing.timer);
            existing.sim = updatedSim;
            existing.revision = rev;
            existing.resolvers.push(resolve);
            existing.rejecters = existing.rejecters ? [...existing.rejecters, reject] : [reject];
          } else {
            incrementPendingDoc(docKey);
            debouncedSimulationWritesRef.current.set(updatedSim.id, {
              timer: setTimeout(() => {}, 0),
              sim: updatedSim,
              revision: rev,
              resolvers: [resolve],
              rejecters: [reject],
            });
          }
          const entry = debouncedSimulationWritesRef.current.get(updatedSim.id)!;
          entry.timer = setTimeout(() => {
            debouncedSimulationWritesRef.current.delete(updatedSim.id);
            void (async () => {
              let succeeded = false;
              try {
                await pushSimulationToCloud(entry.sim, false, entry.revision);
                succeeded = true;
                entry.resolvers.forEach((r) => r());
              } catch (err) {
                entry.rejecters?.forEach((rj) => rj(err));
              } finally {
                decrementPendingDoc(docKey, succeeded);
              }
            })();
          }, 600);
        });
        return;
      }

      const existingPending = debouncedSimulationWritesRef.current.get(updatedSim.id);
      if (existingPending) {
        clearTimeout(existingPending.timer);
        debouncedSimulationWritesRef.current.delete(updatedSim.id);
      }
      let succeeded = false;
      try {
        await pushSimulationToCloud(updatedSim, false, rev);
        succeeded = true;
        existingPending?.resolvers.forEach((r) => r());
      } catch (err) {
        existingPending?.rejecters?.forEach((rj) => rj(err));
        throw err;
      } finally {
        if (existingPending) {
          decrementPendingDoc(docKey, succeeded);
        }
      }
    },
    [
      firebaseUser,
      unmarkDeletedDocKeys,
      markSimulationUnsynced,
      setSimulationFailed,
      incrementPendingDoc,
      decrementPendingDoc,
      pushSimulationToCloud,
    ]
  );

  const mutateLayoutSimulation = useCallback(
    async (
      simId: string,
      updater: (latest: LayoutSimulation) => LayoutSimulation,
      debounceCloudWrite = false
    ) => {
      const current = layoutSimulationsRef.current.find((s) => s.id === simId);
      if (!current) {
        throw new Error('Simulation scenario not found.');
      }
      const next = updater(current);
      await upsertLayoutSimulation(next, debounceCloudWrite);
    },
    [upsertLayoutSimulation]
  );

  const retrySimulationSync = useCallback(
    async (simId?: string) => {
      await flushPendingLayoutWrites();
      if (!db || !firebaseUserRef.current) return;

      // Retry any failed non-simulation document edits first
      if (!simId && failedDocPayloadsRef.current.size > 0) {
        const failedEntries = Array.from(failedDocPayloadsRef.current.values());
        for (const entry of failedEntries) {
          await persistDoc(entry.colName, entry.id, entry.payload, entry.isCreate);
        }
      }

      const targets: LayoutSimulation[] = [];
      if (simId) {
        const candidate =
          unsyncedSimMapRef.current[simId] ||
          layoutSimulationsRef.current.find((s) => s.id === simId);
        if (candidate) targets.push(candidate);
      } else {
        for (const s of Object.values(unsyncedSimMapRef.current)) {
          targets.push(s);
        }
      }
      if (targets.length === 0) {
        await syncSimulationsFromCloud();
        return;
      }
      for (const target of targets) {
        const rev = (latestLocalSimRevisionRef.current.get(target.id) || 0) + 1;
        latestLocalSimRevisionRef.current.set(target.id, rev);
        await pushSimulationToCloud(target, false, rev);
      }
    },
    [flushPendingLayoutWrites, persistDoc, pushSimulationToCloud, syncSimulationsFromCloud]
  );

  const deleteLayoutSimulation = useCallback(
    async (id: string) => {
      const target = layoutSimulationsRef.current.find((s) => s.id === id);
      const pending = debouncedSimulationWritesRef.current.get(id);
      if (pending) {
        clearTimeout(pending.timer);
        debouncedSimulationWritesRef.current.delete(id);
        decrementPendingDoc(`layoutSimulations/${id}`, false);
        pending.resolvers.forEach((r) => r());
      }
      const uid = firebaseUserRef.current?.uid;
      if (uid) {
        const cleanedUnsynced = removeUnsyncedSimulation(uid, id, unsyncedSimMapRef.current);
        unsyncedSimMapRef.current = cleanedUnsynced;
        setUnsyncedSimMap(cleanedUnsynced);
      }
      setSimulationFailed(id, false);
      if (failedSimIdsRef.current.size === 0 && failedDocKeysRef.current.size === 0) {
        setCloudSyncError(null);
      }
      ackedSimulationSigsRef.current.delete(id);
      latestLocalSimRevisionRef.current.delete(id);
      recordDeletedDocKeys([makeDocKey('layoutSimulations', id)]);
      const remainingSims = layoutSimulationsRef.current.filter((s) => s.id !== id);
      layoutSimulationsRef.current = remainingSims;
      setLayoutSimulations(remainingSims);
      setSelectedSimulationId((prev) => (prev === id ? '' : prev));

      if (db && firebaseUser) {
        const docKey = `layoutSimulations/${id}`;
        await enqueueDocOp(docKey, async () => {
          try {
            await ensureCurrentUserProfile();
            const ref = doc(db!, 'layoutSimulations', id);
            const snap = await getDoc(ref);
            if (snap.exists()) {
              await deleteDoc(ref);
            }
            knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
            ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
            docMemberEmailsRef.current.delete(docKey);
            docRawMemberEmailsRef.current.delete(docKey);
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, docKey);
          }
        });
      }

      if (target) {
        await appendAuditLog({
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          floorId: target.floorId,
          entityType: 'LayoutSimulation',
          action: 'DELETE',
          previousValue: target.name,
          newValue: 'Deleted',
          remarks: 'Deleted layout simulation scenario',
        });
      }
    },
    [
      firebaseUser,
      decrementPendingDoc,
      recordDeletedDocKeys,
      enqueueDocOp,
      ensureCurrentUserProfile,
      appendAuditLog,
    ]
  );

  const promoteSimulationToLive = useCallback(
    async (simulationId: string) => {
      const rolePerms = getRolePermissions(activeRoleRef.current);
      if (!rolePerms.canPromoteSimulationToLive) {
        throw new Error('Only Super Admin, Site Admin, or Warehouse PIC can apply a simulation to live layout.');
      }
      await flushDebouncedSimulationWrites();
      const sim = layoutSimulationsRef.current.find((s) => s.id === simulationId);
      if (!sim) {
        throw new Error('Simulation scenario not found.');
      }
      const targetFloor = findBaseFloorForSimulation(sim, floorsRef.current);
      if (!targetFloor) {
        throw new Error('Target live floor no longer exists.');
      }

      // 1. Save automatic backup snapshot of live layout before mutating
      await saveLayoutVersion(
        targetFloor.id,
        `Pre-Apply Backup: ${sim.name.slice(0, 80)}`,
        'draft',
        `Auto backup before applying simulation "${sim.name}"`
      );

      // 2. Apply simulated boundary if changed
      if (sim.simulatedBoundary.length >= 3 && boundariesDiffer(targetFloor.boundary, sim.simulatedBoundary)) {
        await updateFloorBoundary(
          targetFloor.id,
          sim.simulatedBoundary,
          `Applied boundary from simulation "${sim.name}"`
        );
      }

      // 3. Apply simulated objects cleanly onto the live floor
      const promotedObjs = preparePromotedFloorObjects(targetFloor, sim.simulatedObjects);
      await batchReplaceFloorObjects(
        targetFloor.id,
        promotedObjs,
        `Applied simulation "${sim.name}"`
      );

      // 4. Mark simulation as applied and retarget live selection to promoted floor
      const now = new Date().toISOString();
      const appliedBy = firebaseUser?.displayName || firebaseUser?.email || activeRoleRef.current;
      await upsertLayoutSimulation({
        ...sim,
        status: 'applied',
        appliedAt: now,
        appliedBy,
        updatedAt: now,
      });

      applySelectionAtomically({
        siteId: targetFloor.siteId,
        warehouseId: targetFloor.warehouseId,
        buildingId: targetFloor.buildingId,
        floorId: targetFloor.id,
      });

      await appendAuditLog({
        siteId: sim.siteId,
        warehouseId: sim.warehouseId,
        floorId: sim.floorId,
        entityType: 'LayoutSimulation',
        action: 'PROMOTE_TO_LIVE',
        previousValue: `Live (${targetFloor.name})`,
        newValue: `Applied "${sim.name}" (${promotedObjs.length} objects)`,
        remarks: `Promoted simulation${sim.prospectName ? ` for ${sim.prospectName}` : ''} to live layout with Pre-Apply Backup`,
      });
    },
    [
      firebaseUser,
      flushDebouncedSimulationWrites,
      saveLayoutVersion,
      updateFloorBoundary,
      batchReplaceFloorObjects,
      upsertLayoutSimulation,
      applySelectionAtomically,
      appendAuditLog,
    ]
  );

  const addCustomer = useCallback(
    async (custInput: Omit<Customer, 'id'>): Promise<Customer> => {
      const id = makeId('cust');
      const code = sanitizeFirestoreCode(custInput.code, 'CUST', 32);
      const cust: Customer = { ...custInput, code, id };
      await persistDoc('customers', id, {
        code,
        name: cust.name.slice(0, 120),
        businessType: cust.businessType.slice(0, 80),
        contactName: cust.contactName.slice(0, 120),
        contactEmail: cust.contactEmail.slice(0, 254),
        picName: cust.picName.slice(0, 120),
        status: cust.status,
        notes: cust.notes.slice(0, 1000),
      });
      setCustomers((prev) => {
        const next = upsertById(prev, cust);
        customersRef.current = next;
        return next;
      });
      await appendAuditLog({
        entityType: 'Customer',
        action: 'CREATE',
        previousValue: '-',
        newValue: `${cust.code} - ${cust.name}`,
        remarks: 'Customer master created',
      });
      return cust;
    },
    [persistDoc, appendAuditLog]
  );

  const updateCustomer = useCallback(
    async (cust: Customer) => {
      const code = sanitizeFirestoreCode(cust.code, 'CUST', 32);
      const cleanCust: Customer = { ...cust, code };
      await persistDoc(
        'customers',
        cleanCust.id,
        {
          code,
          name: cleanCust.name.slice(0, 120),
          businessType: cleanCust.businessType.slice(0, 80),
          contactName: cleanCust.contactName.slice(0, 120),
          contactEmail: cleanCust.contactEmail.slice(0, 254),
          picName: cleanCust.picName.slice(0, 120),
          status: cleanCust.status,
          notes: cleanCust.notes.slice(0, 1000),
        },
        false
      );
      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === cleanCust.id ? cleanCust : c));
        customersRef.current = next;
        return next;
      });
      await appendAuditLog({
        entityType: 'Customer',
        action: 'UPDATE',
        previousValue: cleanCust.code,
        newValue: `${cleanCust.name} (${cleanCust.status})`,
        remarks: `Updated customer PIC ${cleanCust.picName}`,
      });
    },
    [persistDoc, appendAuditLog]
  );

  const deleteCustomer = useCallback(
    async (customerId: string) => {
      const targetCustomer = customersRef.current.find((c) => c.id === customerId);
      if (!targetCustomer) return;

      const cascade = collectCustomerCascadeDeleteIds(customerId, {
        allocations,
        presentations,
        layoutObjects: layoutObjectsRef.current,
        salesOpportunities,
      });

      const deletedKeys: string[] = [
        makeDocKey('customers', customerId),
        ...cascade.allocationIds.map((id) => makeDocKey('allocations', id)),
        ...cascade.presentationIds.map((id) => makeDocKey('presentations', id)),
      ];
      recordDeletedDocKeys(deletedKeys);

      const allocIdSet = new Set(cascade.allocationIds);
      const presIdSet = new Set(cascade.presentationIds);
      const affectedObjIdSet = new Set(cascade.affectedLayoutObjectIds);
      const affectedOppIdSet = new Set(cascade.affectedSalesOpportunityIds);

      const updatedObjects: LayoutObject[] = [];
      cascade.affectedLayoutObjectIds.forEach((id) => cancelDebouncedObjectWrite(id));

      setCustomers((prev) => {
        const next = prev.filter((c) => c.id !== customerId);
        customersRef.current = next;
        return next;
      });
      setAllocations((prev) => prev.filter((a) => !allocIdSet.has(a.id)));
      setPresentations((prev) => prev.filter((p) => !presIdSet.has(p.id)));
      setLayoutObjects((prev) => {
        const next = prev.map((o) => {
          if (!affectedObjIdSet.has(o.id)) return o;
          const cleaned: LayoutObject = { ...o, customerId: undefined };
          updatedObjects.push(cleaned);
          return cleaned;
        });
        layoutObjectsRef.current = next;
        return next;
      });

      const updatedOpps: SalesOpportunity[] = [];
      setSalesOpportunities((prev) =>
        prev.map((o) => {
          if (!affectedOppIdSet.has(o.id)) return o;
          const cleaned: SalesOpportunity = { ...o, customerId: undefined };
          updatedOpps.push(cleaned);
          return cleaned;
        })
      );

      if (activeCustomerViewerId === customerId) {
        const nextCust = customersRef.current.find((c) => c.id !== customerId);
        setActiveCustomerViewerId(nextCust?.id || '');
      }

      if (db && firebaseUser) {
        const safeDeleteCollectionIds = async (colName: string, ids: string[]) => {
          await Promise.all(
            ids.map(async (id) => {
              const docKey = `${colName}/${id}`;
              await enqueueDocOp(docKey, async () => {
                try {
                  await ensureCurrentUserProfile();
                  const ref = doc(db!, colName, id);
                  const snap = await getDoc(ref);
                  if (snap.exists()) {
                    await deleteDoc(ref);
                  }
                  knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                  ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
                } catch (err) {
                  handleFirestoreError(err, OperationType.DELETE, docKey);
                }
              });
            })
          );
        };

        await Promise.all([
          ...updatedObjects.map(async (obj) => {
            await ensureFloorHierarchyInFirestore(obj.floorId);
            await persistDoc('layoutObjects', obj.id, buildLayoutObjectPayload(obj), false);
          }),
          ...updatedOpps.map(async (opp) => {
            await ensureWarehouseInFirestore(opp.warehouseId);
            await persistDoc(
              'salesOpportunities',
              opp.id,
              {
                prospectName: opp.prospectName.slice(0, 120),
                customerId: '',
                siteId: opp.siteId,
                warehouseId: opp.warehouseId,
                storageType: opp.storageType,
                proposedCapacity: opp.proposedCapacity,
                billingMethod: opp.billingMethod,
                estimatedRate: opp.estimatedRate,
                estimatedMonthlyRevenue: opp.estimatedMonthlyRevenue,
                stage: opp.stage,
                salesPic: opp.salesPic.slice(0, 120),
                targetStart: opp.targetStart,
                notes: opp.notes.slice(0, 1000),
              },
              false
            );
          }),
        ]);

        await safeDeleteCollectionIds('allocations', cascade.allocationIds);
        await safeDeleteCollectionIds('presentations', cascade.presentationIds);
        await safeDeleteCollectionIds('customers', [customerId]);
      }

      await appendAuditLog({
        entityType: 'Customer',
        action: 'DELETE',
        previousValue: `${targetCustomer.code} - ${targetCustomer.name}`,
        newValue: 'Deleted',
        remarks: `Deleted customer master (${cascade.allocationIds.length} allocations, ${cascade.presentationIds.length} presentations removed; ${cascade.affectedLayoutObjectIds.length} layout zones unassigned)`,
      });
    },
    [
      allocations,
      presentations,
      salesOpportunities,
      activeCustomerViewerId,
      firebaseUser,
      recordDeletedDocKeys,
      cancelDebouncedObjectWrite,
      enqueueDocOp,
      ensureCurrentUserProfile,
      ensureFloorHierarchyInFirestore,
      ensureWarehouseInFirestore,
      persistDoc,
      appendAuditLog,
    ]
  );

  const upsertAllocation = useCallback(
    async (alloc: CustomerAllocation) => {
      const exists = allocations.some((a) => a.id === alloc.id);
      const flr = floorsRef.current.find((f) => f.id === alloc.floorId);
      const resolvedSiteId = alloc.siteId || flr?.siteId || '';
      const resolvedWarehouseId = alloc.warehouseId || flr?.warehouseId || '';
      const resolvedBuildingId = alloc.buildingId || flr?.buildingId || '';
      const cleanAlloc: CustomerAllocation = {
        ...alloc,
        siteId: resolvedSiteId,
        warehouseId: resolvedWarehouseId,
        buildingId: resolvedBuildingId,
        projectName: (alloc.projectName || '').trim().slice(0, 120) || 'Customer Lease',
        zoneName: (alloc.zoneName || '').trim().slice(0, 80) || 'Zone',
        contractRate: Math.max(0, Number(alloc.contractRate) || 0),
        contractedCapacity: Math.max(0, Number(alloc.contractedCapacity) || 0),
        actualCapacity: Math.max(0, Number(alloc.actualCapacity) || 0),
        reservedCapacity: Math.max(0, Number(alloc.reservedCapacity) || 0),
        effectiveHeight: Math.min(60, Math.max(0.1, Number(alloc.effectiveHeight) || 6)),
      };
      await ensureFloorHierarchyInFirestore(cleanAlloc.floorId);
      await ensureCustomerInFirestore(cleanAlloc.customerId);
      setAllocations((prev) => {
        const inList = prev.some((a) => a.id === cleanAlloc.id);
        return inList ? prev.map((a) => (a.id === cleanAlloc.id ? cleanAlloc : a)) : [...prev, cleanAlloc];
      });
      const payload: Record<string, unknown> = {
        customerId: cleanAlloc.customerId,
        projectName: cleanAlloc.projectName,
        siteId: cleanAlloc.siteId,
        warehouseId: cleanAlloc.warehouseId,
        floorId: cleanAlloc.floorId,
        zoneName: cleanAlloc.zoneName,
        storageType: cleanAlloc.storageType,
        billingMethod: cleanAlloc.billingMethod,
        contractRate: cleanAlloc.contractRate,
        billingPeriod: cleanAlloc.billingPeriod,
        contractedCapacity: cleanAlloc.contractedCapacity,
        actualCapacity: cleanAlloc.actualCapacity,
        reservedCapacity: cleanAlloc.reservedCapacity,
        effectiveHeight: cleanAlloc.effectiveHeight,
        status: cleanAlloc.status,
      };
      if (cleanAlloc.buildingId) {
        payload.buildingId = cleanAlloc.buildingId;
      }
      if (cleanAlloc.polygonPoints && cleanAlloc.polygonPoints.length > 0) {
        payload.polygonPoints = cleanAlloc.polygonPoints.slice(0, 100).map(([x, y]) => ({ x, y }));
      }
      if (cleanAlloc.sourceObjectId) {
        payload.sourceObjectId = cleanAlloc.sourceObjectId.slice(0, 128);
      }
      if (typeof cleanAlloc.fixedBilling === 'boolean') {
        payload.fixedBilling = cleanAlloc.fixedBilling;
      }
      await persistDoc('allocations', cleanAlloc.id, payload, false);
      await appendAuditLog({
        siteId: cleanAlloc.siteId,
        warehouseId: cleanAlloc.warehouseId,
        floorId: cleanAlloc.floorId,
        entityType: 'Allocation',
        action: exists ? 'UPDATE' : 'CREATE',
        previousValue: cleanAlloc.projectName,
        newValue: `${cleanAlloc.billingMethod} ${cleanAlloc.contractedCapacity} (${cleanAlloc.status})`,
        remarks: `Customer allocation updated`,
      });
    },
    [allocations, ensureFloorHierarchyInFirestore, ensureCustomerInFirestore, persistDoc, appendAuditLog]
  );

  const deleteAllocation = useCallback(
    async (id: string) => {
      const target = allocations.find((a) => a.id === id);
      recordDeletedDocKeys([makeDocKey('allocations', id)]);
      setAllocations((prev) => prev.filter((a) => a.id !== id));
      if (db && firebaseUser) {
        await enqueueDocOp(`allocations/${id}`, async () => {
          try {
            await ensureCurrentUserProfile();
            const ref = doc(db!, 'allocations', id);
            const snap = await getDoc(ref);
            if (snap.exists()) {
              await deleteDoc(ref);
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `allocations/${id}`);
          }
        });
      }
      if (target) {
        await appendAuditLog({
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          entityType: 'Allocation',
          action: 'DELETE',
          previousValue: target.projectName,
          newValue: 'Removed',
          remarks: 'Deleted customer allocation',
        });
      }
    },
    [allocations, firebaseUser, ensureCurrentUserProfile, enqueueDocOp, appendAuditLog, recordDeletedDocKeys]
  );

  const upsertSalesOpportunity = useCallback(
    async (opp: SalesOpportunity) => {
      const exists = salesOpportunities.some((o) => o.id === opp.id);
      const cleanCap = Math.max(0, Number(opp.proposedCapacity) || 0);
      const cleanRate = Math.max(0, Number(opp.estimatedRate) || 0);
      const cleanRev = Math.max(
        0,
        Number(opp.estimatedMonthlyRevenue) ||
          (opp.billingMethod === 'fixed' ? cleanRate : cleanCap * cleanRate)
      );
      const cleanOpp: SalesOpportunity = {
        ...opp,
        prospectName: (opp.prospectName || '').trim().slice(0, 120) || 'Prospect',
        proposedCapacity: cleanCap,
        estimatedRate: cleanRate,
        estimatedMonthlyRevenue: cleanRev,
        salesPic: (opp.salesPic || '').trim().slice(0, 120) || 'Sales Team',
        targetStart: (opp.targetStart || new Date().toISOString().slice(0, 10)).slice(0, 32),
        notes: (opp.notes || '').slice(0, 1000),
      };
      await ensureWarehouseInFirestore(cleanOpp.warehouseId);
      setSalesOpportunities((prev) => {
        const inList = prev.some((o) => o.id === cleanOpp.id);
        return inList ? prev.map((o) => (o.id === cleanOpp.id ? cleanOpp : o)) : [...prev, cleanOpp];
      });
      await persistDoc(
        'salesOpportunities',
        cleanOpp.id,
        {
          prospectName: cleanOpp.prospectName,
          customerId: cleanOpp.customerId || '',
          siteId: cleanOpp.siteId,
          warehouseId: cleanOpp.warehouseId,
          storageType: cleanOpp.storageType,
          proposedCapacity: cleanOpp.proposedCapacity,
          billingMethod: cleanOpp.billingMethod,
          estimatedRate: cleanOpp.estimatedRate,
          estimatedMonthlyRevenue: cleanOpp.estimatedMonthlyRevenue,
          stage: cleanOpp.stage,
          salesPic: cleanOpp.salesPic,
          targetStart: cleanOpp.targetStart,
          notes: cleanOpp.notes,
        },
        false
      );
      await appendAuditLog({
        siteId: cleanOpp.siteId,
        warehouseId: cleanOpp.warehouseId,
        entityType: 'SalesOpportunity',
        action: exists ? 'UPDATE' : 'CREATE',
        previousValue: cleanOpp.prospectName,
        newValue: `Stage: ${cleanOpp.stage} · Est. ${cleanOpp.estimatedMonthlyRevenue.toLocaleString()}`,
        remarks: 'Updated sales pipeline opportunity',
      });
    },
    [salesOpportunities, ensureWarehouseInFirestore, persistDoc, appendAuditLog]
  );

  const deleteSalesOpportunity = useCallback(
    async (id: string) => {
      const target = salesOpportunities.find((o) => o.id === id);
      recordDeletedDocKeys([makeDocKey('salesOpportunities', id)]);
      setSalesOpportunities((prev) => prev.filter((o) => o.id !== id));
      if (db && firebaseUser) {
        const docKey = `salesOpportunities/${id}`;
        await enqueueDocOp(docKey, async () => {
          try {
            await ensureCurrentUserProfile();
            const ref = doc(db!, 'salesOpportunities', id);
            const snap = await getDoc(ref);
            if (snap.exists()) {
              await deleteDoc(ref);
            }
            knownExistingDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
            ensuredDocsRef.current.delete(`${firebaseUser.uid}:${docKey}`);
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, docKey);
          }
        });
      }
      if (target) {
        await appendAuditLog({
          siteId: target.siteId,
          warehouseId: target.warehouseId,
          entityType: 'SalesOpportunity',
          action: 'DELETE',
          previousValue: `${target.prospectName} (${target.stage})`,
          newValue: 'Deleted',
          remarks: 'Deleted sales pipeline opportunity',
        });
      }
    },
    [salesOpportunities, firebaseUser, recordDeletedDocKeys, enqueueDocOp, ensureCurrentUserProfile, appendAuditLog]
  );

  const upsertKaizenProject = useCallback(
    async (kz: KaizenProject) => {
      const exists = kaizenProjects.some((k) => k.id === kz.id);
      await ensureWarehouseInFirestore(kz.warehouseId);
      setKaizenProjects((prev) => {
        const inList = prev.some((k) => k.id === kz.id);
        return inList ? prev.map((k) => (k.id === kz.id ? kz : k)) : [...prev, kz];
      });
      await persistDoc(
        'kaizenProjects',
        kz.id,
        {
          code: sanitizeFirestoreCode(kz.code, 'KZ', 32),
          siteId: kz.siteId,
          warehouseId: kz.warehouseId,
          title: kz.title.slice(0, 140),
          problem: kz.problem.slice(0, 600),
          improvement: kz.improvement.slice(0, 600),
          capacityImpactPP: kz.capacityImpactPP,
          areaImpactSqm: kz.areaImpactSqm,
          revenueImpactMonthly: kz.revenueImpactMonthly,
          picName: kz.picName.slice(0, 120),
          status: kz.status,
        },
        false
      );
      await appendAuditLog({
        siteId: kz.siteId,
        warehouseId: kz.warehouseId,
        entityType: 'KaizenProject',
        action: exists ? 'UPDATE' : 'CREATE',
        previousValue: kz.code,
        newValue: `${kz.title} (${kz.status})`,
        remarks: `+${kz.capacityImpactPP} PP impact`,
      });
    },
    [kaizenProjects, ensureWarehouseInFirestore, persistDoc, appendAuditLog]
  );

  const addOperationalUpdate = useCallback(
    async (opInput: Omit<OperationalUpdate, 'id'>) => {
      const id = makeId('op');
      const op: OperationalUpdate = { ...opInput, id };
      setOperationalUpdates((prev) => upsertById(prev, op, true));
      await appendAuditLog({
        siteId: op.siteId,
        warehouseId: op.warehouseId,
        floorId: op.floorId,
        entityType: 'OperationalUpdate',
        action: 'LOG_UPDATE',
        previousValue: '-',
        newValue: `Occ: ${op.occupiedPP} PP · ${op.occupiedSqm} m²`,
        remarks: op.notes,
      });
    },
    [appendAuditLog]
  );

  const upsertPresentation = useCallback(
    async (pres: CustomerPresentation) => {
      await ensureFloorHierarchyInFirestore(pres.floorId);
      await ensureCustomerInFirestore(pres.customerId);
      setPresentations((prev) => {
        const inList = prev.some((p) => p.id === pres.id);
        return inList ? prev.map((p) => (p.id === pres.id ? pres : p)) : [...prev, pres];
      });
      await persistDoc(
        'presentations',
        pres.id,
        {
          title: pres.title.slice(0, 140),
          customerId: pres.customerId,
          viewerEmail: pres.viewerEmail.slice(0, 254),
          siteId: pres.siteId,
          warehouseId: pres.warehouseId,
          floorId: pres.floorId,
          approved: pres.approved,
        },
        false
      );
    },
    [ensureFloorHierarchyInFirestore, ensureCustomerInFirestore, persistDoc]
  );

  const updateMhePreset = useCallback((preset: MhePreset) => {
    setMhePresets((prev) => prev.map((p) => (p.id === preset.id ? preset : p)));
  }, []);

  const syncDemoDataToFirestoreRef = useRef<() => Promise<void>>(async () => {});

  const syncTeamAccessToWorkspace = useCallback(
    async (overrideMembers?: AppUser[]) => {
      const membersList = overrideMembers ?? usersRef.current;
      const targetEmails = buildActiveTeamEmails(membersList, firebaseUserRef.current?.email);
      activeTeamEmailsRef.current = targetEmails;

      if (!db || !firebaseUser || !isCurrentUserBootAdmin()) return;

      setTeamSyncProgress(
        language === 'id'
          ? 'Menyinkronkan akses email tim ke semua data cloud...'
          : 'Syncing team email access across all cloud records...'
      );
      try {
        await ensureCurrentUserProfile();
        const sharedCollections = [
          'workspaceMembers',
          'sites',
          'warehouses',
          'buildings',
          'floors',
          'layoutObjects',
          'layoutVersions',
          'layoutSimulations',
          'customers',
          'allocations',
          'salesOpportunities',
          'kaizenProjects',
          'presentations',
        ];

        // Ensure any configured non-example team members in memory also have Cloud workspaceMembers docs
        const existingMembersSnap = await getDocs(collection(db, 'workspaceMembers'));
        const existingMemberIds = new Set(existingMembersSnap.docs.map((d) => d.id));
        const configuredMembers = membersList.filter((m) => {
          const em = normalizeEmail(m.email);
          return (
            Boolean(em) &&
            em.includes('@') &&
            em !== BOOTSTRAPPED_ADMIN_EMAIL &&
            !isSampleExampleEmail(em)
          );
        });
        for (const m of configuredMembers) {
          const normM = normalizeEmail(m.email);
          const mId = buildMemberDocId(normM);
          if (existingMemberIds.has(mId)) continue;
          const memberPayload: Record<string, unknown> = {
            id: mId,
            email: normM,
            displayName: (m.displayName || normM).trim().slice(0, 120),
            role: m.role,
            assignedSiteIds: (m.assignedSiteIds || []).slice(0, 50),
            status: m.status === 'inactive' ? 'inactive' : 'active',
            ownerId: firebaseUser.uid,
            memberEmails: targetEmails,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (m.role === 'customer_viewer' && m.assignedCustomerId) {
            memberPayload.assignedCustomerId = m.assignedCustomerId.slice(0, 128);
          }
          await setDoc(doc(db, 'workspaceMembers', mId), memberPayload).catch((err) => {
            handleFirestoreError(err, OperationType.CREATE, `workspaceMembers/${mId}`);
          });
          existingMemberIds.add(mId);
        }

        // If Admin has never pushed initial workspace to cloud yet, push it now so teammates immediately see all sites & layouts
        const existingSitesSnap = await getDocs(collection(db, 'sites'));
        if (existingSitesSnap.empty && sitesRef.current.length > 0) {
          await syncDemoDataToFirestoreRef.current();
        }

        const targetKey = targetEmails.join('|');
        let updatedCount = 0;

        // Also synchronize matching /users/{uid} docs' role & status so Firestore rules isInternalStaff()
        // never drifts if a teammate signed in prior to role assignment or promotion
        const usersSnap = await getDocs(collection(db, 'users'));
        const memberByEmail = new Map(
          membersList
            .map((m) => [normalizeEmail(m.email), m] as const)
            .filter(([em]) => Boolean(em && em.includes('@')))
        );
        for (const uDoc of usersSnap.docs) {
          const uData = uDoc.data() as { email?: string; role?: string; status?: string };
          const uEmail = normalizeEmail(uData.email);
          if (!uEmail || uEmail === BOOTSTRAPPED_ADMIN_EMAIL) continue;
          const m = memberByEmail.get(uEmail);
          if (m && (uData.role !== m.role || uData.status !== m.status)) {
            await updateDoc(uDoc.ref, {
              role: m.role,
              status: m.status,
              updatedAt: serverTimestamp(),
            }).catch((err) => {
              console.warn(`Could not sync /users/${uDoc.id} role/status:`, err);
            });
          }
        }

        for (const colName of sharedCollections) {
          const snap = await getDocs(collection(db, colName));
          const toUpdate = snap.docs.filter((d) => {
            const cur = (d.data() as { memberEmails?: unknown }).memberEmails;
            const curKey = Array.isArray(cur) ? cur.map(String).sort().join('|') : '';
            return curKey !== targetKey;
          });
          for (let i = 0; i < toUpdate.length; i += 15) {
            const chunk = toUpdate.slice(i, i + 15);
            await Promise.all(
              chunk.map((d) =>
                updateDoc(d.ref, {
                  memberEmails: targetEmails,
                  updatedAt: serverTimestamp(),
                }).catch((err) => {
                  handleFirestoreError(err, OperationType.UPDATE, `${colName}/${d.id}`);
                })
              )
            );
            updatedCount += chunk.length;
          }
        }

        setTeamSyncProgress(
          language === 'id'
            ? `Akses tim tersinkron (${targetEmails.length} email aktif, ${updatedCount} dokumen diperbarui).`
            : `Team access synced (${targetEmails.length} active emails, ${updatedCount} documents updated).`
        );
        setTimeout(() => setTeamSyncProgress(null), 5000);
      } catch (err) {
        setTeamSyncProgress(null);
        handleFirestoreError(err, OperationType.UPDATE, 'workspaceMembers');
      }
    },
    [firebaseUser, language, ensureCurrentUserProfile, isCurrentUserBootAdmin]
  );

  const upsertUser = useCallback(
    async (usr: AppUser): Promise<UpsertUserResult> => {
      const normEmail = normalizeEmail(usr.email);
      if (!normEmail || !normEmail.includes('@')) {
        return { savedToCloud: false, reason: 'invalid_email' };
      }
      const docId = buildMemberDocId(normEmail);
      const cleanUser: AppUser = {
        ...usr,
        uid: docId,
        email: normEmail,
        displayName: (usr.displayName || normEmail).trim().slice(0, 120),
        assignedSiteIds: (usr.assignedSiteIds || []).slice(0, 50),
        assignedCustomerId: usr.role === 'customer_viewer' ? usr.assignedCustomerId || '' : undefined,
        status: usr.status === 'inactive' ? 'inactive' : 'active',
      };

      const nextUsers = (() => {
        const prev = usersRef.current;
        const exists = prev.some((u) => u.uid === docId || normalizeEmail(u.email) === normEmail);
        return exists
          ? prev.map((u) => (u.uid === docId || normalizeEmail(u.email) === normEmail ? cleanUser : u))
          : [...prev, cleanUser];
      })();
      usersRef.current = nextUsers;
      activeTeamEmailsRef.current = buildActiveTeamEmails(nextUsers, firebaseUserRef.current?.email);
      setUsers(nextUsers);

      let result: UpsertUserResult = {
        savedToCloud: false,
        reason: !db || !firebaseUser ? 'demo_mode' : 'not_admin',
      };

      if (db && firebaseUser && isCurrentUserBootAdmin()) {
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db, 'workspaceMembers', docId);
          const existingSnap = await getDoc(ref);
          const payload: Record<string, unknown> = {
            email: cleanUser.email,
            displayName: cleanUser.displayName,
            role: cleanUser.role,
            assignedSiteIds: cleanUser.assignedSiteIds,
            status: cleanUser.status,
            memberEmails: activeTeamEmailsRef.current,
          };
          if (cleanUser.assignedCustomerId) {
            payload.assignedCustomerId = cleanUser.assignedCustomerId.slice(0, 128);
          }
          if (existingSnap.exists()) {
            await updateDoc(ref, {
              ...payload,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...payload,
              id: docId,
              ownerId: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await syncTeamAccessToWorkspace(nextUsers);
          result = { savedToCloud: true };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error('Failed to persist workspace member:', msg);
          result = { savedToCloud: false, error: msg };
        }
      }

      await appendAuditLog({
        entityType: 'UserRole',
        action: 'UPDATE_RBAC',
        previousValue: cleanUser.email,
        newValue: `${cleanUser.role} (${cleanUser.status})`,
        remarks: `Sites: ${cleanUser.assignedSiteIds.join(', ') || 'All'}`,
      });

      return result;
    },
    [
      firebaseUser,
      ensureCurrentUserProfile,
      isCurrentUserBootAdmin,
      syncTeamAccessToWorkspace,
      appendAuditLog,
    ]
  );

  const deleteUser = useCallback(
    async (uid: string) => {
      const target = usersRef.current.find((u) => u.uid === uid);
      if (!target) return;
      if (normalizeEmail(target.email) === BOOTSTRAPPED_ADMIN_EMAIL) return;

      const nextUsers = usersRef.current.filter((u) => u.uid !== uid);
      usersRef.current = nextUsers;
      activeTeamEmailsRef.current = buildActiveTeamEmails(nextUsers, firebaseUserRef.current?.email);
      setUsers(nextUsers);

      if (db && firebaseUser && isCurrentUserBootAdmin()) {
        try {
          await ensureCurrentUserProfile();
          const ref = doc(db, 'workspaceMembers', uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await deleteDoc(ref);
          }
          await syncTeamAccessToWorkspace(nextUsers);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaceMembers/${uid}`);
        }
      }

      await appendAuditLog({
        entityType: 'UserRole',
        action: 'DELETE_USER',
        previousValue: `${target.displayName} (${target.email})`,
        newValue: 'Removed',
        remarks: 'Revoked workspace team access',
      });
    },
    [
      firebaseUser,
      ensureCurrentUserProfile,
      isCurrentUserBootAdmin,
      syncTeamAccessToWorkspace,
      appendAuditLog,
    ]
  );

  const syncDemoDataToFirestore = useCallback(async () => {
    if (!db || !firebaseUser) return;
    await ensureCurrentUserProfile();
    for (const s of sites) {
      await persistDoc(
        'sites',
        s.id,
        {
          code: sanitizeFirestoreCode(s.code, 'SITE', 24),
          name: s.name.slice(0, 120),
          region: s.region.slice(0, 80),
          address: s.address.slice(0, 300),
          picName: s.picName.slice(0, 120),
          picEmail: s.picEmail.slice(0, 254),
          status: s.status,
        },
        false
      );
    }
    for (const w of warehouses) {
      await persistDoc(
        'warehouses',
        w.id,
        {
          siteId: w.siteId,
          code: sanitizeFirestoreCode(w.code, 'WH', 32),
          name: w.name.slice(0, 120),
          picName: w.picName.slice(0, 120),
          status: w.status,
        },
        false
      );
    }
    for (const b of buildings) {
      await persistDoc(
        'buildings',
        b.id,
        {
          siteId: b.siteId,
          warehouseId: b.warehouseId,
          code: sanitizeFirestoreCode(b.code, 'BLD', 32),
          name: b.name.slice(0, 120),
          roofHeight: Math.min(100, Math.max(0.5, Number(b.roofHeight) || 10)),
          wallThickness: Math.min(5, Math.max(0, Number(b.wallThickness) || 0.3)),
          status: b.status,
        },
        false
      );
    }
    for (const f of floors) {
      await persistDoc(
        'floors',
        f.id,
        {
          siteId: f.siteId,
          warehouseId: f.warehouseId,
          buildingId: f.buildingId,
          name: f.name.slice(0, 120),
          level: Math.min(50, Math.max(-10, Math.round(Number(f.level) || 0))),
          elevation: Math.min(200, Math.max(-50, Number(f.elevation) || 0)),
          height: Math.min(60, Math.max(0.5, Number(f.height) || 10)),
          floorType: f.floorType,
          boundary: f.boundary.slice(0, 100).map(([x, y]) => ({ x, y })),
          boundaryLocked: Boolean(f.boundaryLocked),
        },
        false
      );
    }
    for (const c of customers) {
      await persistDoc(
        'customers',
        c.id,
        {
          code: sanitizeFirestoreCode(c.code, 'CUST', 32),
          name: c.name.slice(0, 120),
          businessType: c.businessType.slice(0, 80),
          contactName: c.contactName.slice(0, 120),
          contactEmail: c.contactEmail.slice(0, 254),
          picName: c.picName.slice(0, 120),
          status: c.status,
          notes: c.notes.slice(0, 1000),
        },
        false
      );
    }
    for (const obj of layoutObjects) {
      const payload = buildLayoutObjectPayload(obj);
      await persistDoc('layoutObjects', obj.id, payload, false);
    }
    for (const a of allocations) {
      const payload: Record<string, unknown> = {
        customerId: a.customerId,
        projectName: a.projectName.slice(0, 120),
        siteId: a.siteId,
        warehouseId: a.warehouseId,
        buildingId: a.buildingId,
        floorId: a.floorId,
        zoneName: a.zoneName.slice(0, 80),
        storageType: a.storageType,
        billingMethod: a.billingMethod,
        contractRate: a.contractRate,
        billingPeriod: a.billingPeriod,
        contractedCapacity: a.contractedCapacity,
        actualCapacity: a.actualCapacity,
        reservedCapacity: a.reservedCapacity,
        effectiveHeight: a.effectiveHeight,
        status: a.status,
      };
      if (a.polygonPoints && a.polygonPoints.length > 0) {
        payload.polygonPoints = a.polygonPoints.slice(0, 100).map(([x, y]) => ({ x, y }));
      }
      if (a.sourceObjectId) {
        payload.sourceObjectId = a.sourceObjectId.slice(0, 128);
      }
      if (typeof a.fixedBilling === 'boolean') {
        payload.fixedBilling = a.fixedBilling;
      }
      await persistDoc('allocations', a.id, payload, false);
    }
    for (const o of salesOpportunities) {
      await persistDoc(
        'salesOpportunities',
        o.id,
        {
          prospectName: o.prospectName.slice(0, 120),
          customerId: o.customerId || '',
          siteId: o.siteId,
          warehouseId: o.warehouseId,
          storageType: o.storageType,
          proposedCapacity: o.proposedCapacity,
          billingMethod: o.billingMethod,
          estimatedRate: o.estimatedRate,
          estimatedMonthlyRevenue: o.estimatedMonthlyRevenue,
          stage: o.stage,
          salesPic: o.salesPic.slice(0, 120),
          targetStart: o.targetStart.slice(0, 32),
          notes: o.notes.slice(0, 1000),
        },
        false
      );
    }
    for (const kz of kaizenProjects) {
      await persistDoc(
        'kaizenProjects',
        kz.id,
        {
          code: sanitizeFirestoreCode(kz.code, 'KZ', 32),
          siteId: kz.siteId,
          warehouseId: kz.warehouseId,
          title: kz.title.slice(0, 140),
          problem: kz.problem.slice(0, 600),
          improvement: kz.improvement.slice(0, 600),
          capacityImpactPP: kz.capacityImpactPP,
          areaImpactSqm: kz.areaImpactSqm,
          revenueImpactMonthly: kz.revenueImpactMonthly,
          picName: kz.picName.slice(0, 120),
          status: kz.status,
        },
        false
      );
    }
    for (const p of presentations) {
      await persistDoc(
        'presentations',
        p.id,
        {
          title: p.title.slice(0, 140),
          customerId: p.customerId,
          viewerEmail: p.viewerEmail.slice(0, 254),
          siteId: p.siteId,
          warehouseId: p.warehouseId,
          floorId: p.floorId,
          approved: p.approved,
        },
        false
      );
    }
    for (const v of layoutVersions) {
      await persistDoc(
        'layoutVersions',
        v.id,
        {
          siteId: v.siteId,
          warehouseId: v.warehouseId,
          floorId: v.floorId,
          versionNumber: Math.max(1, Math.round(Number(v.versionNumber) || 1)),
          label: (v.label || `v${v.versionNumber}.0`).slice(0, 120),
          status: v.status,
          remarks: (v.remarks || '').slice(0, 500),
          objectCount: Math.max(0, Math.round(v.snapshotObjects?.length ?? v.objectCount ?? 0)),
          grossArea: Math.max(0, Number(v.grossArea) || 0),
          netUsableArea: Math.max(0, Number(v.netUsableArea) || 0),
        },
        false
      );
    }
    await appendAuditLog({
      entityType: 'WorkspaceSync',
      action: 'SYNC_CLOUD',
      previousValue: 'Local Demo',
      newValue: `${sites.length} sites, ${warehouses.length} warehouses, ${layoutObjects.length} objects`,
      remarks: 'Synced full multi-site workspace dataset to Cloud Firestore',
    });
  }, [
    firebaseUser,
    sites,
    warehouses,
    buildings,
    floors,
    customers,
    layoutObjects,
    layoutVersions,
    allocations,
    salesOpportunities,
    kaizenProjects,
    presentations,
    ensureCurrentUserProfile,
    persistDoc,
    appendAuditLog,
  ]);
  syncDemoDataToFirestoreRef.current = syncDemoDataToFirestore;

  const loginWithGoogle = useCallback(async () => {
    if (authInProgress) return;
    setAuthNotice(null);
    setAuthInProgress(true);
    try {
      const res = await signInWithGooglePopup();
      if (!res.user && res.errorMessage) {
        setAuthNotice(res.errorMessage);
      }
    } finally {
      setAuthInProgress(false);
    }
  }, [authInProgress]);

  const logout = useCallback(async () => {
    setAuthNotice(null);
    await signOutFirebase();
  }, []);

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const permissions = useMemo(() => getRolePermissions(activeRole), [activeRole]);

  const activeScopedFloorId = useMemo(
    () => resolveScopedFloor(floors, selectedSiteId, selectedWarehouseId, selectedFloorId)?.id || '',
    [floors, selectedSiteId, selectedWarehouseId, selectedFloorId]
  );
  const canUndo = hasFloorUndo(floorHistory, activeScopedFloorId);
  const canRedo = hasFloorRedo(floorHistory, activeScopedFloorId);
  const unsyncedSimulationIds = failedSimulationIds;
  const cloudSyncStatus: 'synced' | 'syncing' | 'error' =
    cloudSyncError || failedSimulationIds.length > 0
      ? 'error'
      : cloudSyncPendingCount > 0
        ? 'syncing'
        : 'synced';

  const value: AppContextValue = useMemo(
    () => ({
      activeModule,
      setActiveModule,
      language,
      setLanguage,
      firebaseUser,
      authResolved,
      dbState,
      dbMessage,
      workspaceAccessMode,
      teamSyncProgress,
      lastRealtimeSyncAt,
      cloudSyncStatus,
      cloudSyncError,
      unsyncedSimulationIds,
      activeRole,
      setActiveRole,
      activeCustomerViewerId,
      setActiveCustomerViewerId,
      permissions,
      authInProgress,
      authNotice,
      clearAuthNotice,
      loginWithGoogle,
      logout,
      selectedSiteId,
      setSelectedSiteId,
      selectedWarehouseId,
      setSelectedWarehouseId,
      selectedBuildingId,
      setSelectedBuildingId,
      selectedFloorId,
      setSelectedFloorId,
      portfolioSiteFilter,
      setPortfolioSiteFilter,
      sites,
      warehouses,
      buildings,
      floors,
      layoutObjects,
      layoutVersions,
      layoutSimulations,
      selectedSimulationId,
      setSelectedSimulationId,
      customers,
      allocations,
      salesOpportunities,
      kaizenProjects,
      operationalUpdates,
      presentations,
      auditLogs,
      mhePresets,
      users,
      floorBreakdowns,
      canUndo,
      canRedo,
      undoLayout,
      redoLayout,
      addSite,
      updateSite,
      deleteSite,
      addWarehouse,
      updateWarehouse,
      deleteWarehouse,
      addBuilding,
      updateBuilding,
      deleteBuilding,
      addFloor,
      deleteFloor,
      initializeDefaultFloorForSite,
      updateFloorBoundary,
      setFloorBoundaryLocked,
      upsertLayoutObject,
      batchSetObjectsLocked,
      batchReplaceFloorObjects,
      deleteLayoutObject,
      saveLayoutVersion,
      restoreLayoutVersion,
      createSimulationFromLiveFloor,
      upsertLayoutSimulation,
      mutateLayoutSimulation,
      deleteLayoutSimulation,
      promoteSimulationToLive,
      flushPendingLayoutWrites,
      retrySimulationSync,
      syncSimulationsFromCloud,
      addCustomer,
      updateCustomer,
      deleteCustomer,
      upsertAllocation,
      deleteAllocation,
      upsertSalesOpportunity,
      deleteSalesOpportunity,
      upsertKaizenProject,
      addOperationalUpdate,
      upsertPresentation,
      updateMhePreset,
      upsertUser,
      deleteUser,
      syncTeamAccessToWorkspace,
      syncDemoDataToFirestore,
    }),
    [
      activeModule,
      language,
      firebaseUser,
      authResolved,
      dbState,
      dbMessage,
      workspaceAccessMode,
      teamSyncProgress,
      lastRealtimeSyncAt,
      cloudSyncStatus,
      cloudSyncError,
      unsyncedSimulationIds,
      activeRole,
      activeCustomerViewerId,
      permissions,
      authInProgress,
      authNotice,
      clearAuthNotice,
      loginWithGoogle,
      logout,
      selectedSiteId,
      setSelectedSiteId,
      selectedWarehouseId,
      setSelectedWarehouseId,
      selectedBuildingId,
      setSelectedBuildingId,
      selectedFloorId,
      setSelectedFloorId,
      portfolioSiteFilter,
      setPortfolioSiteFilter,
      sites,
      warehouses,
      buildings,
      floors,
      layoutObjects,
      layoutVersions,
      layoutSimulations,
      selectedSimulationId,
      customers,
      allocations,
      salesOpportunities,
      kaizenProjects,
      operationalUpdates,
      presentations,
      auditLogs,
      mhePresets,
      users,
      floorBreakdowns,
      canUndo,
      canRedo,
      undoLayout,
      redoLayout,
      addSite,
      updateSite,
      deleteSite,
      addWarehouse,
      updateWarehouse,
      deleteWarehouse,
      addBuilding,
      updateBuilding,
      deleteBuilding,
      addFloor,
      deleteFloor,
      initializeDefaultFloorForSite,
      updateFloorBoundary,
      setFloorBoundaryLocked,
      upsertLayoutObject,
      batchSetObjectsLocked,
      batchReplaceFloorObjects,
      deleteLayoutObject,
      saveLayoutVersion,
      restoreLayoutVersion,
      createSimulationFromLiveFloor,
      upsertLayoutSimulation,
      mutateLayoutSimulation,
      deleteLayoutSimulation,
      promoteSimulationToLive,
      flushPendingLayoutWrites,
      retrySimulationSync,
      syncSimulationsFromCloud,
      addCustomer,
      updateCustomer,
      deleteCustomer,
      upsertAllocation,
      deleteAllocation,
      upsertSalesOpportunity,
      deleteSalesOpportunity,
      upsertKaizenProject,
      addOperationalUpdate,
      upsertPresentation,
      updateMhePreset,
      upsertUser,
      deleteUser,
      syncTeamAccessToWorkspace,
      syncDemoDataToFirestore,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

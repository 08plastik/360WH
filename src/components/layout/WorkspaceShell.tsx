import React, { useCallback, useMemo, useState } from 'react';
import {
  Box,
  Building2,
  Calculator,
  Compass,
  FileSpreadsheet,
  FlaskConical,
  History,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Package,
  PencilRuler,
  Presentation,
  RefreshCw,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { ModuleKey, useApp } from '../../context/AppContext';
import { ROLE_LABELS } from '../../engine/rbac';
import { t } from '../../i18n/translations';
import { UserRole } from '../../types/warehouse';
import {
  filterSidebarGroupsByRole,
  getModuleHeaderScopeMode,
  resolveCanonicalModuleKey,
} from '../../utils/workspaceScope';
import {
  buildWorkspaceNotifications,
  filterActiveWorkspaceNotifications,
  loadPersistedDismissedToastKeys,
  savePersistedDismissedToastKeys,
  WorkspaceToastItem,
} from '../../utils/workspaceNotifications';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { OfflineIndicator } from '../common/OfflineIndicator';
import { WorkspaceToastStack } from '../common/WorkspaceToastStack';
import { forceRefreshAppBuild, getCurrentAppBuildVersion } from '../../utils/appUpdater';

const MODULE_ICONS: Partial<Record<ModuleKey, React.FC<{ className?: string }>>> = {
  dashboard: LayoutDashboard,
  area_report: Calculator,
  layout_editor: PencilRuler,
  viewer_2d: MapIcon,
  viewer_3d: Box,
  storage_config: Package,
  facilities: Building2,
  availability: Compass,
  customers: Users,
  sales: TrendingUp,
  layout_simulator: FlaskConical,
  operations: Wrench,
  presentation: Presentation,
  import_export: FileSpreadsheet,
  governance: History,
};

export const WorkspaceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeModule,
    setActiveModule,
    language,
    setLanguage,
    authResolved,
    dbState,
    workspaceAccessMode,
    cloudSyncStatus,
    unsyncedSimulationIds,
    retrySimulationSync,
    firebaseUser,
    authInProgress,
    authNotice,
    clearAuthNotice,
    loginWithGoogle,
    logout,
    activeRole,
    setActiveRole,
    permissions,
    sites,
    warehouses,
    floors,
    selectedSiteId,
    setSelectedSiteId,
    selectedWarehouseId,
    setSelectedWarehouseId,
    selectedFloorId,
    setSelectedFloorId,
    portfolioSiteFilter,
    setPortfolioSiteFilter,
  } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [dismissedToastKeys, setDismissedToastKeys] = useState<Set<string>>(() =>
    loadPersistedDismissedToastKeys()
  );

  const activeNotifications = useMemo(() => {
    const all = buildWorkspaceNotifications({
      language,
      authResolved,
      dbState,
      workspaceAccessMode,
      userEmail: firebaseUser?.email,
      authNotice,
      demoModeMessage: t(language, 'demoModeBanner'),
      offlineModeLabel: t(language, 'offlineMode'),
      localDemoActiveLabel: t(language, 'localDemoActive'),
    });
    return filterActiveWorkspaceNotifications(all, dismissedToastKeys);
  }, [
    language,
    authResolved,
    dbState,
    workspaceAccessMode,
    firebaseUser?.email,
    authNotice,
    dismissedToastKeys,
  ]);

  const handleDismissNotification = useCallback(
    (item: WorkspaceToastItem, manual: boolean) => {
      if (item.id === 'auth') {
        clearAuthNotice();
        return;
      }
      setDismissedToastKeys((prev) => {
        if (prev.has(item.key)) return prev;
        const next = new Set(prev);
        next.add(item.key);
        if (manual) {
          savePersistedDismissedToastKeys(next);
        }
        return next;
      });
    },
    [clearAuthNotice]
  );

  const handleToastAction = useCallback(
    (item: WorkspaceToastItem) => {
      if (item.id === 'demo') {
        void loginWithGoogle();
      }
    },
    [loginWithGoogle]
  );

  const visibleWarehouses = warehouses.filter((w) => w.siteId === selectedSiteId);
  const visibleFloors = floors.filter((f) => f.warehouseId === selectedWarehouseId);
  const visibleGroups = filterSidebarGroupsByRole(permissions);
  const canonicalActive = resolveCanonicalModuleKey(activeModule);
  const headerScopeMode = getModuleHeaderScopeMode(activeModule);
  const rawBuildVersion = getCurrentAppBuildVersion();
  const buildLabel =
    rawBuildVersion === 'dev' ? 'dev' : rawBuildVersion.slice(0, 16).replace('T', ' ');

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 bg-slate-950 text-slate-100 border-r border-slate-800 shrink-0">
        <div className="px-4 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-md overflow-hidden border border-slate-700 bg-slate-900 shrink-0 shadow-sm">
              <img
                src="/assets/aistudio/image_539bf38f.png"
                alt="Roosseno & Ucup Logo"
                data-testid="brand-logo-nx"
                className="w-full h-full object-cover object-center select-none"
              />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm tracking-tight text-white truncate">WH SPACE 360</div>
              <div className="text-[11px] font-medium tracking-tight text-slate-400 truncate">By Roosseno &amp; Ucup</div>
            </div>
          </div>
        </div>

        <nav aria-label="Primary modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.labelKey}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
                {t(language, group.labelKey)}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = MODULE_ICONS[item.key] || LayoutDashboard;
                  const active = canonicalActive === item.key;
                  return (
                    <li key={item.key}>
                      <button
                        type="button"
                        data-testid={`nav-${item.key}`}
                        onClick={() => setActiveModule(item.key)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors text-left whitespace-nowrap ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{t(language, item.labelKey)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800 text-xs text-slate-400 space-y-1">
          <div className="flex items-center justify-between">
            <span>{t(language, 'databaseLabel')}</span>
            {dbState === 'connected_live' && (cloudSyncStatus === 'error' || unsyncedSimulationIds.length > 0) ? (
              <button
                type="button"
                onClick={() => void retrySimulationSync().catch(() => {})}
                className="text-amber-400 hover:text-amber-300 font-medium underline underline-offset-2"
                title={language === 'id' ? 'Klik untuk sinkronkan ulang ke Cloud' : 'Click to retry Cloud sync'}
              >
                {language === 'id' ? 'Perlu Sync' : 'Pending Sync'}
              </button>
            ) : (
              <span
                className={
                  dbState !== 'connected_live'
                    ? 'text-amber-400 font-medium'
                    : cloudSyncStatus === 'syncing'
                      ? 'text-sky-400 font-medium'
                      : 'text-emerald-400 font-medium'
                }
              >
                {dbState !== 'connected_live'
                  ? t(language, 'demoSandboxLabel')
                  : cloudSyncStatus === 'syncing'
                    ? language === 'id'
                      ? 'Menyinkronkan...'
                      : 'Syncing...'
                    : t(language, 'liveCloudLabel')}
              </span>
            )}
          </div>
          {firebaseUser?.email && (
            <div className="text-[10px] text-slate-500 truncate" title={firebaseUser.email}>
              {firebaseUser.email}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] text-slate-500 tabular-nums truncate" data-testid="desktop-build-version">
              Build: {buildLabel}
            </div>
            <button
              type="button"
              data-testid="desktop-force-refresh-btn"
              onClick={() => void forceRefreshAppBuild()}
              title={language === 'id' ? 'Muat Ulang Versi Terbaru' : 'Refresh Latest Version'}
              aria-label={language === 'id' ? 'Muat Ulang Versi Terbaru' : 'Refresh Latest Version'}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-[60] lg:hidden flex">
          <div data-testid="mobile-nav-panel" className="w-72 bg-slate-950 text-slate-100 h-full flex flex-col p-4 overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-md overflow-hidden border border-slate-700 bg-slate-900 shrink-0">
                  <img
                    src="/assets/aistudio/image_539bf38f.png"
                    alt="Roosseno & Ucup Logo"
                    data-testid="mobile-brand-logo-nx"
                    className="w-full h-full object-cover object-center select-none"
                  />
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm tracking-tight text-white truncate">WH SPACE 360</div>
                  <div className="text-[11px] font-medium tracking-tight text-slate-400 truncate">By Roosseno &amp; Ucup</div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              {visibleGroups.map((group) => (
                <div key={group.labelKey}>
                  <div className="text-[11px] font-medium text-slate-400 mb-1">{t(language, group.labelKey)}</div>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = MODULE_ICONS[item.key] || LayoutDashboard;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          data-testid={`mobile-nav-${item.key}`}
                          onClick={() => {
                            setActiveModule(item.key);
                            setMobileNavOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-medium text-left ${
                            canonicalActive === item.key ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-slate-900'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{t(language, item.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-auto pt-4 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{t(language, 'databaseLabel')}</span>
                {dbState === 'connected_live' && (cloudSyncStatus === 'error' || unsyncedSimulationIds.length > 0) ? (
                  <button
                    type="button"
                    onClick={() => void retrySimulationSync().catch(() => {})}
                    className="text-amber-400 hover:text-amber-300 font-medium underline underline-offset-2"
                  >
                    {language === 'id' ? 'Perlu Sync' : 'Pending Sync'}
                  </button>
                ) : (
                  <span
                    className={
                      dbState !== 'connected_live'
                        ? 'text-amber-400 font-medium'
                        : cloudSyncStatus === 'syncing'
                          ? 'text-sky-400 font-medium'
                          : 'text-emerald-400 font-medium'
                    }
                  >
                    {dbState !== 'connected_live'
                      ? t(language, 'demoSandboxLabel')
                      : cloudSyncStatus === 'syncing'
                        ? language === 'id'
                          ? 'Menyinkronkan...'
                          : 'Syncing...'
                        : t(language, 'liveCloudLabel')}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums" data-testid="mobile-build-version">
                Build: {buildLabel}
              </div>
              <button
                type="button"
                data-testid="mobile-force-refresh-btn"
                onClick={() => void forceRefreshAppBuild()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-700 bg-slate-900 text-xs font-medium text-slate-100 hover:bg-slate-800 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'id' ? 'Muat Ulang Versi Terbaru' : 'Refresh Latest Version'}</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Context-Aware Single-Source Top Bar */}
        <header className="no-print bg-white border-b border-slate-200 px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
          {/* Zone 1: Menu + Active Facility Scope */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-4 h-4" />
            </button>

            {permissions.isCustomerViewerOnly ? (
              <div className="text-xs font-medium text-slate-700">
                {t(language, 'clientPortalBanner')}
              </div>
            ) : headerScopeMode === 'floor' ? (
              <div data-testid="header-floor-scope" className="flex flex-wrap items-center gap-2 text-xs">
                <label className="sr-only" htmlFor="ctx-site-select">Active Site</label>
                <select
                  id="ctx-site-select"
                  data-testid="ctx-site-select"
                  value={selectedSiteId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedSiteId(nextId);
                    if (portfolioSiteFilter !== 'ALL') {
                      setPortfolioSiteFilter(nextId);
                    }
                  }}
                  className="border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 font-medium text-slate-800 max-w-[220px]"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>

                <span className="hidden sm:inline text-slate-400">/</span>

                <label className="sr-only" htmlFor="ctx-wh-select">Active Warehouse</label>
                <select
                  id="ctx-wh-select"
                  value={selectedWarehouseId}
                  onChange={(e) => setSelectedWarehouseId(e.target.value)}
                  className="border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 font-medium text-slate-800 max-w-[240px]"
                >
                  {visibleWarehouses.length === 0 ? (
                    <option value="">{t(language, 'noWarehouse')}</option>
                  ) : (
                    visibleWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))
                  )}
                </select>

                <span className="hidden sm:inline text-slate-400">/</span>

                <label className="sr-only" htmlFor="ctx-floor-select">Active Floor</label>
                <select
                  id="ctx-floor-select"
                  value={selectedFloorId}
                  onChange={(e) => setSelectedFloorId(e.target.value)}
                  className="border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 font-medium text-slate-800 max-w-[220px]"
                >
                  {visibleFloors.length === 0 ? (
                    <option value="">{t(language, 'noFloor')}</option>
                  ) : (
                    visibleFloors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.elevation}m)
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : headerScopeMode === 'site_portfolio' ? (
              <div data-testid="header-portfolio-scope" className="flex items-center gap-2 text-xs">
                <label htmlFor="global-site-scope-select" className="text-slate-500 font-medium whitespace-nowrap">
                  {t(language, 'scopeSiteLabel')}
                </label>
                <select
                  id="global-site-scope-select"
                  data-testid="global-site-scope-select"
                  value={portfolioSiteFilter}
                  onChange={(e) => setPortfolioSiteFilter(e.target.value)}
                  className="border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 font-medium text-slate-800 max-w-[280px]"
                >
                  <option value="ALL">
                    {t(language, 'allSitesFilter')} ({sites.length})
                  </option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span className="font-medium text-slate-800">{t(language, 'globalWorkspaceLabel')}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {sites.length} {language === 'id' ? 'Site' : 'Sites'}
                </span>
              </div>
            )}
          </div>

          {/* Zone 2: Role, Language & Auth Action */}
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <label className="sr-only" htmlFor="role-switcher">Active Role</label>
            <select
              id="role-switcher"
              value={activeRole}
              onChange={(e) => {
                const nextRole = e.target.value as UserRole;
                setActiveRole(nextRole);
                if (nextRole === 'customer_viewer') {
                  setActiveModule('presentation');
                }
              }}
              className="border border-slate-200 rounded-md px-2.5 py-1.5 text-xs font-medium bg-white text-slate-700"
              title="Role-Based Access Control View"
            >
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  {t(language, 'rolePrefix')}: {ROLE_LABELS[r]}
                </option>
              ))}
            </select>

            <PWAInstallButton language={language} compact />

            <button
              type="button"
              data-testid="btn-toggle-language"
              onClick={() => setLanguage(language === 'en' ? 'id' : 'en')}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white hover:bg-slate-50 text-slate-700 whitespace-nowrap"
            >
              {language.toUpperCase()}
            </button>

            {firebaseUser ? (
              <button
                type="button"
                onClick={logout}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
              >
                {t(language, 'signOut')}
              </button>
            ) : (
              <button
                type="button"
                disabled={authInProgress}
                onClick={() => {
                  void loginWithGoogle();
                }}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {authInProgress ? t(language, 'signingIn') : t(language, 'signInGoogle')}
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 min-w-0 overflow-x-hidden">{children}</main>
      </div>

      {/* Auto-Dismissing Floating Pop-up Notifications */}
      <WorkspaceToastStack
        items={activeNotifications}
        dismissLabel={t(language, 'dismiss')}
        onDismiss={handleDismissNotification}
        onAction={handleToastAction}
      />

      {/* Offline Network Status Indicator */}
      <OfflineIndicator language={language} />
    </div>
  );
};

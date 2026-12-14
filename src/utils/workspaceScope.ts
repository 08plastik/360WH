import type { ModuleKey } from '../context/AppContext';
import type { RolePermissions } from '../engine/rbac';

export type HeaderScopeMode = 'floor' | 'site_portfolio' | 'global';

/**
 * Determines which single context selector should appear in the global Top Bar
 * so there are never duplicate Site dropdowns between the header and page body.
 *
 * - 'floor': Engineering & floor-level modules need Site / Warehouse / Floor.
 * - 'site_portfolio': Multi-site analytics, availability, commercial, sales,
 *   presentations, and facility management need one unified "All Sites / Site" selector.
 * - 'global': Global bulk import/export operates across the whole workspace.
 */
export function getModuleHeaderScopeMode(mod: ModuleKey): HeaderScopeMode {
  switch (mod) {
    case 'layout_editor':
    case 'viewer_2d':
    case 'viewer_3d':
    case 'storage_config':
    case 'mezzanine':
    case 'area_report':
    case 'capacity_report':
    case 'operations':
    case 'governance':
    case 'users_settings':
      return 'floor';
    case 'dashboard':
    case 'availability':
    case 'customers':
    case 'billing':
    case 'sales':
    case 'layout_simulator':
    case 'presentation':
    case 'facilities':
      return 'site_portfolio';
    case 'import_export':
      return 'global';
    default:
      return 'site_portfolio';
  }
}

export interface SidebarNavItemSpec {
  key: ModuleKey;
  labelKey: string;
}

export interface SidebarNavGroupSpec {
  labelKey: string;
  items: SidebarNavItemSpec[];
}

/**
 * Canonical streamlined sidebar structure (14 unique, non-overlapping modules).
 * Eliminates exact-duplicate routes that previously opened the same view:
 * - Area + Capacity Report -> unified 'area_report'
 * - Mezzanines + Storage Config -> unified 'storage_config'
 * - Customers/Allocations + Billing -> unified 'customers'
 * - Versions/Audit + Users/Settings -> unified 'governance'
 */
export const CANONICAL_SIDEBAR_GROUPS: SidebarNavGroupSpec[] = [
  {
    labelKey: 'navOverview',
    items: [
      { key: 'dashboard', labelKey: 'modDashboard' },
      { key: 'area_report', labelKey: 'modAreaReport' },
    ],
  },
  {
    labelKey: 'navEngineering',
    items: [
      { key: 'layout_editor', labelKey: 'modLayoutEditor' },
      { key: 'viewer_2d', labelKey: 'modViewer2D' },
      { key: 'viewer_3d', labelKey: 'modViewer3D' },
      { key: 'storage_config', labelKey: 'modStorageConfig' },
    ],
  },
  {
    labelKey: 'navMaster',
    items: [{ key: 'facilities', labelKey: 'modFacilities' }],
  },
  {
    labelKey: 'navCommercial',
    items: [
      { key: 'availability', labelKey: 'modAvailability' },
      { key: 'customers', labelKey: 'modCustomers' },
      { key: 'sales', labelKey: 'modSales' },
      { key: 'layout_simulator', labelKey: 'modLayoutSimulator' },
      { key: 'operations', labelKey: 'modOperations' },
      { key: 'presentation', labelKey: 'modPresentation' },
    ],
  },
  {
    labelKey: 'navGovernance',
    items: [
      { key: 'import_export', labelKey: 'modImportExport' },
      { key: 'governance', labelKey: 'modGovernance' },
    ],
  },
];

/**
 * Normalizes legacy aliased module keys to their canonical sidebar item key
 * so active-state highlighting stays accurate even if routed programmatically.
 */
export function resolveCanonicalModuleKey(mod: ModuleKey): ModuleKey {
  switch (mod) {
    case 'capacity_report':
      return 'area_report';
    case 'mezzanine':
      return 'storage_config';
    case 'billing':
      return 'customers';
    case 'users_settings':
      return 'governance';
    default:
      return mod;
  }
}

export function filterSidebarGroupsByRole(
  permissions: RolePermissions,
  groups: SidebarNavGroupSpec[] = CANONICAL_SIDEBAR_GROUPS
): SidebarNavGroupSpec[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => {
        if (permissions.isCustomerViewerOnly) {
          return item.key === 'presentation';
        }
        return true;
      }),
    }))
    .filter((g) => g.items.length > 0);
}

/**
 * Filters any site-scoped collection by the unified top-bar portfolioSiteFilter.
 * When portfolioSiteFilter is 'ALL' (or empty), returns all items untouched.
 */
export function filterByPortfolioSite<T extends { siteId: string }>(
  items: T[],
  portfolioSiteFilter: string
): T[] {
  if (!portfolioSiteFilter || portfolioSiteFilter === 'ALL') return items;
  return items.filter((item) => item.siteId === portfolioSiteFilter);
}

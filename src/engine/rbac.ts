import { UserRole } from '../types/warehouse';

export interface RolePermissions {
  canManageAllSites: boolean;
  canManageAssignedSites: boolean;
  canEditLayout: boolean;
  canPublishLayout: boolean;
  canManageSimulations: boolean;
  canPromoteSimulationToLive: boolean;
  canUpdateCapacityAndOps: boolean;
  canManageCustomersAndAllocations: boolean;
  canViewInternalRatesAndRevenue: boolean;
  canManageSales: boolean;
  canManageUsersAndSettings: boolean;
  canViewAuditLog: boolean;
  isCustomerViewerOnly: boolean;
}

export function getRolePermissions(role: UserRole): RolePermissions {
  switch (role) {
    case 'super_admin':
      return {
        canManageAllSites: true,
        canManageAssignedSites: true,
        canEditLayout: true,
        canPublishLayout: true,
        canManageSimulations: true,
        canPromoteSimulationToLive: true,
        canUpdateCapacityAndOps: true,
        canManageCustomersAndAllocations: true,
        canViewInternalRatesAndRevenue: true,
        canManageSales: true,
        canManageUsersAndSettings: true,
        canViewAuditLog: true,
        isCustomerViewerOnly: false,
      };
    case 'site_admin':
      return {
        canManageAllSites: false,
        canManageAssignedSites: true,
        canEditLayout: true,
        canPublishLayout: true,
        canManageSimulations: true,
        canPromoteSimulationToLive: true,
        canUpdateCapacityAndOps: true,
        canManageCustomersAndAllocations: true,
        canViewInternalRatesAndRevenue: true,
        canManageSales: true,
        canManageUsersAndSettings: true,
        canViewAuditLog: true,
        isCustomerViewerOnly: false,
      };
    case 'warehouse_pic':
      return {
        canManageAllSites: false,
        canManageAssignedSites: false,
        canEditLayout: true,
        canPublishLayout: false,
        canManageSimulations: true,
        canPromoteSimulationToLive: true,
        canUpdateCapacityAndOps: true,
        canManageCustomersAndAllocations: true,
        canViewInternalRatesAndRevenue: false,
        canManageSales: false,
        canManageUsersAndSettings: false,
        canViewAuditLog: true,
        isCustomerViewerOnly: false,
      };
    case 'operational_user':
      return {
        canManageAllSites: false,
        canManageAssignedSites: false,
        canEditLayout: false,
        canPublishLayout: false,
        canManageSimulations: false,
        canPromoteSimulationToLive: false,
        canUpdateCapacityAndOps: true,
        canManageCustomersAndAllocations: true,
        canViewInternalRatesAndRevenue: false,
        canManageSales: false,
        canManageUsersAndSettings: false,
        canViewAuditLog: false,
        isCustomerViewerOnly: false,
      };
    case 'sales_user':
      return {
        canManageAllSites: false,
        canManageAssignedSites: false,
        canEditLayout: false,
        canPublishLayout: false,
        canManageSimulations: true,
        canPromoteSimulationToLive: false,
        canUpdateCapacityAndOps: false,
        canManageCustomersAndAllocations: true,
        canViewInternalRatesAndRevenue: true,
        canManageSales: true,
        canManageUsersAndSettings: false,
        canViewAuditLog: false,
        isCustomerViewerOnly: false,
      };
    case 'management':
      return {
        canManageAllSites: false,
        canManageAssignedSites: false,
        canEditLayout: false,
        canPublishLayout: false,
        canManageSimulations: false,
        canPromoteSimulationToLive: false,
        canUpdateCapacityAndOps: false,
        canManageCustomersAndAllocations: false,
        canViewInternalRatesAndRevenue: true,
        canManageSales: false,
        canManageUsersAndSettings: false,
        canViewAuditLog: true,
        isCustomerViewerOnly: false,
      };
    case 'customer_viewer':
      return {
        canManageAllSites: false,
        canManageAssignedSites: false,
        canEditLayout: false,
        canPublishLayout: false,
        canManageSimulations: false,
        canPromoteSimulationToLive: false,
        canUpdateCapacityAndOps: false,
        canManageCustomersAndAllocations: false,
        canViewInternalRatesAndRevenue: false,
        canManageSales: false,
        canManageUsersAndSettings: false,
        canViewAuditLog: false,
        isCustomerViewerOnly: true,
      };
  }
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  site_admin: 'Site Admin',
  warehouse_pic: 'Warehouse PIC',
  operational_user: 'Operational User',
  sales_user: 'Sales User',
  management: 'Management',
  customer_viewer: 'Customer Viewer',
};

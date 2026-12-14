/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { LayoutEditor2D } from './components/editor/LayoutEditor2D';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { CustomerAllocationView } from './components/modules/CustomerAllocationView';
import { CustomerPresentationView } from './components/modules/CustomerPresentationView';
import { ExecutiveDashboard } from './components/modules/ExecutiveDashboard';
import { FacilityManagement } from './components/modules/FacilityManagement';
import { GovernanceView } from './components/modules/GovernanceView';
import { ImportExportView } from './components/modules/ImportExportView';
import { LayoutSimulatorView } from './components/modules/LayoutSimulatorView';
import { OperationsKaizenView } from './components/modules/OperationsKaizenView';
import { ReportsView } from './components/modules/ReportsView';
import { SalesOpportunityView } from './components/modules/SalesOpportunityView';
import { SpaceAvailabilityView } from './components/modules/SpaceAvailabilityView';
import { StorageAndRacksView } from './components/modules/StorageAndRacksView';
import { WarehouseViewer2D } from './components/viewer2d/WarehouseViewer2D';
import { WarehouseViewer3D } from './components/viewer3d/WarehouseViewer3D';
import { AppProvider, useApp } from './context/AppContext';

const ActiveWorkspaceModule: React.FC = () => {
  const { activeModule, permissions } = useApp();

  // Enforce Customer Viewer isolation at routing level as well
  if (permissions.isCustomerViewerOnly && activeModule !== 'presentation') {
    return <CustomerPresentationView />;
  }

  switch (activeModule) {
    case 'dashboard':
      return <ExecutiveDashboard />;
    case 'layout_editor':
      return <LayoutEditor2D />;
    case 'viewer_2d':
      return <WarehouseViewer2D />;
    case 'viewer_3d':
      return <WarehouseViewer3D />;
    case 'facilities':
      return <FacilityManagement />;
    case 'mezzanine':
      return <StorageAndRacksView key="tab-mezz" initialTab="mezzanine" />;
    case 'storage_config':
      return <StorageAndRacksView key="tab-spr" initialTab="spr" />;
    case 'availability':
      return <SpaceAvailabilityView />;
    case 'customers':
      return <CustomerAllocationView key="tab-alloc" initialTab="allocations" />;
    case 'billing':
      return <CustomerAllocationView key="tab-bill" initialTab="billing" />;
    case 'sales':
      return <SalesOpportunityView />;
    case 'layout_simulator':
      return <LayoutSimulatorView />;
    case 'operations':
      return <OperationsKaizenView />;
    case 'area_report':
      return <ReportsView mode="area" />;
    case 'capacity_report':
      return <ReportsView mode="capacity" />;
    case 'presentation':
      return <CustomerPresentationView />;
    case 'import_export':
      return <ImportExportView />;
    case 'governance':
      return <GovernanceView key="gov-ver" initialTab="versions" />;
    case 'users_settings':
      return <GovernanceView key="gov-usr" initialTab="users" />;
    default:
      return <ExecutiveDashboard />;
  }
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <WorkspaceShell>
          <ActiveWorkspaceModule />
        </WorkspaceShell>
      </AppProvider>
    </ErrorBoundary>
  );
}

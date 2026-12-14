import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Layers,
  Lock,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { calculateAllocationBilling } from '../../engine/capacity';
import { polygonArea } from '../../engine/geometry';
import { t } from '../../i18n/translations';
import {
  BillingMethod,
  BillingPeriod,
  Customer,
  CustomerAllocation,
  Point2D,
  StorageType,
} from '../../types/warehouse';
import {
  LayoutZoneSyncCandidate,
  buildAllocationFromLayoutObject,
  collectCustomerCascadeDeleteIds,
  findLayoutZonesForSync,
  summarizeCustomerZoneVisualLayout,
} from '../../utils/commercialSync';

function buildCodeFromZoneName(name: string, existingCodes: Set<string>): string {
  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  const base = clean || 'CUST';
  if (!existingCodes.has(base)) return base;
  let suffix = 2;
  while (existingCodes.has(`${base}${suffix}`)) {
    suffix += 1;
  }
  return `${base}${suffix}`;
}

export const CustomerAllocationView: React.FC<{ initialTab?: 'customers' | 'allocations' | 'billing' }> = ({
  initialTab = 'allocations',
}) => {
  const {
    language,
    customers,
    allocations,
    presentations,
    salesOpportunities,
    sites,
    warehouses,
    floors,
    layoutObjects,
    permissions,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    upsertAllocation,
    deleteAllocation,
    upsertLayoutObject,
    setSelectedSiteId,
    setSelectedWarehouseId,
    setSelectedBuildingId,
    setSelectedFloorId,
    portfolioSiteFilter,
    setPortfolioSiteFilter,
    setActiveModule,
  } = useApp();

  const [tab, setTab] = useState<'customers' | 'allocations' | 'billing'>(initialTab);
  const siteFilter = portfolioSiteFilter;
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [syncAllBusy, setSyncAllBusy] = useState(false);
  const [deletingAllocTarget, setDeletingAllocTarget] = useState<CustomerAllocation | null>(null);
  const [deleteAllocBusy, setDeleteAllocBusy] = useState(false);

  // New / Edit / Delete Customer State
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cBiz, setCBiz] = useState('');
  const [cContact, setCContact] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPic, setCPic] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deletingCustomerTarget, setDeletingCustomerTarget] = useState<Customer | null>(null);
  const [deleteCustomerBusy, setDeleteCustomerBusy] = useState(false);
  const [custSavedMsg, setCustSavedMsg] = useState<string | null>(null);

  // New / Edit Allocation State (supports 2D Layout Zone pick, irregular polygon coordinates, PP / m2 / m3 / fixed & fixedBilling)
  const [alCustId, setAlCustId] = useState(customers[0]?.id || '');
  const [alProj, setAlProj] = useState('');
  const [alZoneName, setAlZoneName] = useState('');
  const [alFloorId, setAlFloorId] = useState(floors[0]?.id || '');
  const [alSourceObjId, setAlSourceObjId] = useState<string>('');
  const [alStorageType, setAlStorageType] = useState<StorageType>('Floor Stacking');
  const [alBillingMethod, setAlBillingMethod] = useState<BillingMethod>('m2');
  const [alBillingPeriod, setAlBillingPeriod] = useState<BillingPeriod>('monthly');
  const [alRate, setAlRate] = useState(135000);
  const [alContracted, setAlContracted] = useState(500);
  const [alActual, setAlActual] = useState(400);
  const [alHeight, setAlHeight] = useState(6.0);
  const [alFixedBilling, setAlFixedBilling] = useState<boolean>(true);
  const [alPolyText, setAlPolyText] = useState('5,20; 30,20; 30,40; 5,40');
  const [alStatus, setAlStatus] = useState<CustomerAllocation['status']>('active');
  const [editingAlloc, setEditingAlloc] = useState<CustomerAllocation | null>(null);
  const [editingAllocPolyText, setEditingAllocPolyText] = useState('');
  const [allocSavedMsg, setAllocSavedMsg] = useState<string | null>(null);

  const syncCandidates = useMemo(
    () =>
      findLayoutZonesForSync({
        layoutObjects,
        allocations,
        customers,
        floors,
        warehouses,
        sites,
        siteFilter,
      }),
    [layoutObjects, allocations, customers, floors, warehouses, sites, siteFilter]
  );

  const pendingSyncCandidates = useMemo(
    () => syncCandidates.filter((c) => c.syncState !== 'synced'),
    [syncCandidates]
  );

  const filteredAllocations = useMemo(
    () => (siteFilter === 'ALL' ? allocations : allocations.filter((a) => a.siteId === siteFilter)),
    [allocations, siteFilter]
  );

  const scopedFloors = useMemo(() => {
    if (siteFilter === 'ALL') return floors;
    const matched = floors.filter((f) => f.siteId === siteFilter);
    return matched.length > 0 ? matched : floors;
  }, [floors, siteFilter]);

  const effectiveAlFloorId = useMemo(
    () => (scopedFloors.some((f) => f.id === alFloorId) ? alFloorId : scopedFloors[0]?.id || ''),
    [scopedFloors, alFloorId]
  );

  const floorObjectsByFloor = useMemo(() => {
    const map = new Map<string, typeof layoutObjects>();
    for (const o of layoutObjects) {
      let arr = map.get(o.floorId);
      if (!arr) {
        arr = [];
        map.set(o.floorId, arr);
      }
      arr.push(o);
    }
    return map;
  }, [layoutObjects]);

  const objectById = useMemo(
    () => new Map(layoutObjects.map((o) => [o.id, o])),
    [layoutObjects]
  );

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cCode.trim() || !cName.trim()) return;
    try {
      await addCustomer({
        code: cCode.trim().toUpperCase(),
        name: cName.trim(),
        businessType: cBiz.trim() || 'Logistics',
        contactName: cContact.trim() || '-',
        contactEmail: cEmail.trim() || 'contact@example.com',
        contactPhone: '-',
        picName: cPic.trim() || 'PIC',
        status: 'active',
        notes: '',
      });
      setCustSavedMsg(`Customer ${cCode.trim().toUpperCase()} created.`);
      setCCode('');
      setCName('');
      setCBiz('');
      setCContact('');
      setCEmail('');
      setCPic('');
    } catch {
      setCustSavedMsg(
        language === 'id'
          ? `Pelanggan ${cCode.trim().toUpperCase()} tersimpan lokal dan menunggu sync.`
          : `Customer ${cCode.trim().toUpperCase()} saved locally pending Cloud sync.`
      );
    }
  };

  const handleSaveEditCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer || !editingCustomer.name.trim()) return;
    try {
      await updateCustomer({
        ...editingCustomer,
        code: editingCustomer.code.trim().toUpperCase(),
        name: editingCustomer.name.trim(),
        businessType: editingCustomer.businessType.trim() || 'Logistics',
        contactName: editingCustomer.contactName.trim() || '-',
        contactEmail: editingCustomer.contactEmail.trim() || 'contact@example.com',
        picName: editingCustomer.picName.trim() || 'PIC',
      });
      setCustSavedMsg(
        language === 'id'
          ? `Pelanggan ${editingCustomer.code} — ${editingCustomer.name} diperbarui.`
          : `Updated customer ${editingCustomer.code} — ${editingCustomer.name}.`
      );
    } catch {
      setCustSavedMsg(
        language === 'id'
          ? `Perubahan pelanggan ${editingCustomer.code} tersimpan lokal menunggu sync.`
          : `Customer ${editingCustomer.code} updates saved locally pending sync.`
      );
    } finally {
      setEditingCustomer(null);
    }
  };

  const deletingCustomerCascade = useMemo(() => {
    if (!deletingCustomerTarget) return null;
    return collectCustomerCascadeDeleteIds(deletingCustomerTarget.id, {
      allocations,
      presentations,
      layoutObjects,
      salesOpportunities,
    });
  }, [deletingCustomerTarget, allocations, presentations, layoutObjects, salesOpportunities]);

  const handleConfirmDeleteCustomer = async () => {
    if (!deletingCustomerTarget) return;
    setDeleteCustomerBusy(true);
    try {
      const target = deletingCustomerTarget;
      await deleteCustomer(target.id);
      if (editingCustomer?.id === target.id) {
        setEditingCustomer(null);
      }
      if (alCustId === target.id) {
        const nextCust = customers.find((c) => c.id !== target.id);
        setAlCustId(nextCust?.id || '');
      }
      setDeletingCustomerTarget(null);
      setCustSavedMsg(
        language === 'id'
          ? `Master pelanggan ${target.code} (${target.name}) beserta alokasi terkait telah dihapus.`
          : `Customer master ${target.code} (${target.name}) and linked allocations deleted.`
      );
    } finally {
      setDeleteCustomerBusy(false);
    }
  };

  const parsePolygon = (raw: string): Point2D[] => {
    return raw
      .split(';')
      .map((pair) => pair.trim().split(',').map((n) => Number(n.trim())))
      .filter((arr) => arr.length === 2 && !Number.isNaN(arr[0]) && !Number.isNaN(arr[1]))
      .map((arr) => [arr[0], arr[1]] as Point2D);
  };

  const formatPolygon = (pts: Point2D[]): string => pts.map(([x, y]) => `${x},${y}`).join('; ');

  const syncSingleCandidate = async (
    cand: LayoutZoneSyncCandidate,
    knownCustomers: Customer[]
  ): Promise<Customer | null> => {
    const flr = floors.find((f) => f.id === cand.floorId);
    if (!flr) return null;

    let targetCustomer =
      cand.customer ||
      knownCustomers.find(
        (c) =>
          c.id === cand.obj.customerId ||
          c.code.toLowerCase() === cand.obj.name.trim().toLowerCase() ||
          c.name.toLowerCase() === cand.obj.name.trim().toLowerCase()
      );

    let createdCust: Customer | null = null;
    if (!targetCustomer) {
      const codeSet = new Set(knownCustomers.map((c) => c.code.toUpperCase()));
      const newCode = buildCodeFromZoneName(cand.obj.name, codeSet);
      createdCust = await addCustomer({
        code: newCode,
        name: cand.obj.name.trim() || newCode,
        businessType: 'Warehouse Tenant',
        contactName: '-',
        contactEmail: 'contact@whspace360.example',
        contactPhone: '-',
        picName: 'Commercial PIC',
        status: 'active',
        notes: `Auto-created from 2D Layout Zone (${cand.siteCode} · ${cand.warehouseCode})`,
      });
      targetCustomer = createdCust;
    }

    if (cand.obj.customerId !== targetCustomer.id) {
      await upsertLayoutObject({ ...cand.obj, customerId: targetCustomer.id }, false);
    }

    if (cand.linkedAllocation && cand.linkedAllocation.customerId !== targetCustomer.id) {
      await deleteAllocation(cand.linkedAllocation.id);
    }

    const floorObjs = floorObjectsByFloor.get(cand.floorId) || [];
    const sameCustomerAlloc =
      cand.linkedAllocation?.customerId === targetCustomer.id ? cand.linkedAllocation : undefined;
    const nextAlloc = buildAllocationFromLayoutObject({
      obj: { ...cand.obj, customerId: targetCustomer.id },
      floor: flr,
      customerId: targetCustomer.id,
      existingAllocation: sameCustomerAlloc,
      billingMethod: sameCustomerAlloc?.billingMethod || 'm2',
      billingPeriod: sameCustomerAlloc?.billingPeriod || 'monthly',
      contractedCapacity: sameCustomerAlloc?.contractedCapacity || cand.areaSqm,
      fixedBilling: sameCustomerAlloc?.fixedBilling ?? true,
      floorObjects: floorObjs,
    });
    await upsertAllocation(nextAlloc);
    return createdCust;
  };

  const handleSyncOneCandidate = async (cand: LayoutZoneSyncCandidate) => {
    setSyncingIds((prev) => ({ ...prev, [cand.obj.id]: true }));
    try {
      await syncSingleCandidate(cand, customers);
      setAllocSavedMsg(
        language === 'id'
          ? `Zona "${cand.obj.name}" (${cand.areaSqm} m²) berhasil disinkronkan ke Pelanggan & Alokasi.`
          : `Zone "${cand.obj.name}" (${cand.areaSqm} m²) synced to Customers & Allocations.`
      );
    } finally {
      setSyncingIds((prev) => ({ ...prev, [cand.obj.id]: false }));
    }
  };

  const handleSyncAllPending = async () => {
    if (pendingSyncCandidates.length === 0) return;
    setSyncAllBusy(true);
    try {
      const workingCustomers = [...customers];
      let syncedCount = 0;
      for (const cand of pendingSyncCandidates) {
        const created = await syncSingleCandidate(cand, workingCustomers);
        if (created) workingCustomers.push(created);
        syncedCount += 1;
      }
      setAllocSavedMsg(
        language === 'id'
          ? `${syncedCount} zona dari Editor 2D berhasil disinkronkan ke Alokasi & Penagihan.`
          : `Synced ${syncedCount} drawn zones from 2D Layout Editor into Allocations & Billing.`
      );
    } finally {
      setSyncAllBusy(false);
    }
  };

  const handlePick2DZoneForNewForm = (objId: string) => {
    setAlSourceObjId(objId);
    if (!objId) return;
    const cand = syncCandidates.find((c) => c.obj.id === objId);
    if (!cand) return;
    if (cand.customer) setAlCustId(cand.customer.id);
    setAlFloorId(cand.floorId);
    setAlProj(`${cand.obj.name} Lease`);
    setAlZoneName(cand.obj.name);
    setAlStorageType(cand.inferredStorageType);
    setAlBillingMethod('m2');
    setAlContracted(Math.round(cand.areaSqm * 100) / 100);
    setAlActual(Math.round(cand.areaSqm * 100) / 100);
    setAlHeight(Math.max(1, cand.obj.height || 6));
    setAlFixedBilling(true);
    setAlPolyText(formatPolygon(cand.polygonPoints));
    setAlStatus(cand.obj.status === 'reserved' ? 'reserved' : 'active');
  };

  const handleCreateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCustId = alCustId || customers[0]?.id || '';
    const flr = scopedFloors.find((f) => f.id === effectiveAlFloorId) || floors[0];
    if (!flr || !targetCustId || !alProj.trim()) return;
    const pts = parsePolygon(alPolyText);
    const polyArea = polygonArea(pts);
    let computedContracted = alContracted;
    if (alBillingMethod === 'm2' && polyArea > 0 && alContracted === 0) {
      computedContracted = Math.round(polyArea);
    } else if (alBillingMethod === 'm3' && polyArea > 0 && alContracted === 0) {
      computedContracted = Math.round(polyArea * alHeight);
    }

    const newAlloc: CustomerAllocation = {
      id: `alloc-${Date.now().toString(36)}`,
      customerId: targetCustId,
      projectName: alProj.trim(),
      siteId: flr.siteId,
      warehouseId: flr.warehouseId,
      buildingId: flr.buildingId,
      floorId: flr.id,
      zoneName: alZoneName.trim() || `Zone ${alStorageType}`,
      storageType: alStorageType,
      handlingMethod: 'Reach Truck',
      billingMethod: alBillingMethod,
      billingPeriod: alBillingPeriod,
      contractRate: alRate,
      contractedCapacity: computedContracted,
      actualCapacity: alActual,
      reservedCapacity: computedContracted,
      effectiveHeight: alHeight,
      polygonPoints: pts.length >= 3 ? pts : [[2, 2], [12, 2], [12, 12], [2, 12]],
      status: alStatus,
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '2027-12-31',
      picName: 'Assigned PIC',
      ...(alSourceObjId ? { sourceObjectId: alSourceObjId } : {}),
      fixedBilling: alFixedBilling,
    };
    try {
      await upsertAllocation(newAlloc);
      if (alSourceObjId) {
        const linkedObj = objectById.get(alSourceObjId);
        if (linkedObj && linkedObj.customerId !== targetCustId) {
          await upsertLayoutObject({ ...linkedObj, customerId: targetCustId }, false);
        }
      }
      setAllocSavedMsg(`Allocation "${newAlloc.projectName}" saved.`);
    } catch {
      setAllocSavedMsg(
        language === 'id'
          ? `Alokasi "${newAlloc.projectName}" tersimpan lokal menunggu sync.`
          : `Allocation "${newAlloc.projectName}" saved locally pending Cloud sync.`
      );
    }
    setAlProj('');
    setAlZoneName('');
    setAlSourceObjId('');
  };

  const handleSaveEditAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAlloc || !editingAlloc.projectName.trim()) return;
    const pts = parsePolygon(editingAllocPolyText);
    try {
      await upsertAllocation({
        ...editingAlloc,
        projectName: editingAlloc.projectName.trim(),
        zoneName: editingAlloc.zoneName.trim() || `Zone ${editingAlloc.storageType}`,
        polygonPoints: pts.length >= 3 ? pts : editingAlloc.polygonPoints,
      });
      setAllocSavedMsg(`Updated allocation "${editingAlloc.projectName}".`);
    } catch {
      setAllocSavedMsg(
        language === 'id'
          ? `Perubahan alokasi "${editingAlloc.projectName}" tersimpan lokal menunggu sync.`
          : `Allocation "${editingAlloc.projectName}" updates saved locally pending sync.`
      );
    } finally {
      setEditingAlloc(null);
    }
  };

  const openAllocationIn2DEditor = (alloc: CustomerAllocation) => {
    setPortfolioSiteFilter(alloc.siteId);
    setSelectedSiteId(alloc.siteId);
    setSelectedWarehouseId(alloc.warehouseId);
    setSelectedBuildingId(alloc.buildingId);
    setSelectedFloorId(alloc.floorId);
    setActiveModule('layout_editor');
  };

  const handleConfirmDeleteAllocation = async () => {
    if (!deletingAllocTarget) return;
    setDeleteAllocBusy(true);
    try {
      const target = deletingAllocTarget;
      await deleteAllocation(target.id);
      if (editingAlloc?.id === target.id) {
        setEditingAlloc(null);
      }
      setDeletingAllocTarget(null);
      setAllocSavedMsg(
        language === 'id'
          ? `Alokasi "${target.projectName}" berhasil dihapus.`
          : `Deleted allocation "${target.projectName}".`
      );
    } finally {
      setDeleteAllocBusy(false);
    }
  };

  const getVisualSummaryForAllocation = (alloc: CustomerAllocation) => {
    const floorObjs = floorObjectsByFloor.get(alloc.floorId) || [];
    const linkedObj =
      (alloc.sourceObjectId ? objectById.get(alloc.sourceObjectId) : undefined) ||
      floorObjs.find(
        (o) =>
          o.objectType === 'customer_area' &&
          o.name.trim().toLowerCase() === alloc.zoneName.trim().toLowerCase()
      );
    if (!linkedObj || linkedObj.objectType !== 'customer_area') return null;
    const summary = summarizeCustomerZoneVisualLayout(linkedObj, floorObjs);
    return summary.childCount > 0 ? summary : null;
  };

  const totalMonthlyBilling = filteredAllocations
    .filter((a) => a.status !== 'completed')
    .reduce((sum, a) => sum + calculateAllocationBilling(a).monthlyEquivalent, 0);

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {language === 'id'
              ? 'Master Pelanggan, Alokasi Ruang & Penagihan Komersial'
              : 'Customer Master, Space Allocations & Commercial Billing'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {language === 'id'
              ? 'Sinkronisasi langsung dari Editor Tata Letak 2D, mendukung penagihan luas tetap (Fixed m²) dengan tata letak visual internal fleksibel.'
              : 'Direct sync from 2D Layout Editor, supporting multi-customer polygons and fixed-area billing with flexible internal visual sub-layouts.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
            <button
              type="button"
              data-testid="tab-commercial-allocations"
              onClick={() => setTab('allocations')}
              className={`px-3 py-1.5 rounded-md ${tab === 'allocations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              {language === 'id' ? 'Alokasi' : 'Allocations'} ({filteredAllocations.length})
            </button>
            <button
              type="button"
              data-testid="tab-commercial-customers"
              onClick={() => setTab('customers')}
              className={`px-3 py-1.5 rounded-md ${tab === 'customers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              {language === 'id' ? 'Pelanggan' : 'Customers'} ({customers.length})
            </button>
            <button
              type="button"
              data-testid="tab-commercial-billing"
              onClick={() => setTab('billing')}
              className={`px-3 py-1.5 rounded-md ${tab === 'billing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              {language === 'id' ? 'Penagihan' : 'Billing Summary'}
            </button>
          </div>
        </div>
      </div>

      {/* ALLOCATIONS TAB */}
      {tab === 'allocations' && (
        <div className="space-y-6">
          {/* 1-Click Sync Panel: Drawn Zones from 2D Layout Editor */}
          {syncCandidates.length > 0 && (
            <div
              data-testid="sync-2d-zones-panel"
              className="bg-white border border-slate-200 rounded-lg overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <RefreshCw className="w-4 h-4 text-emerald-700" />
                    <span>{t(language, 'syncFrom2DTitle')}</span>
                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700">
                      {syncCandidates.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">{t(language, 'syncFrom2DSubtitle')}</p>
                </div>
                {permissions.canManageCustomersAndAllocations && pendingSyncCandidates.length > 0 && (
                  <button
                    type="button"
                    data-testid="btn-sync-all-2d-zones"
                    disabled={syncAllBusy}
                    onClick={() => void handleSyncAllPending()}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncAllBusy ? 'animate-spin' : ''}`} />
                    <span>
                      {t(language, 'syncAllPendingBtn')} ({pendingSyncCandidates.length})
                    </span>
                  </button>
                )}
              </div>
              <div className="overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                    <tr>
                      <th className="py-2 px-4">{language === 'id' ? 'Zona 2D' : '2D Drawn Zone'}</th>
                      <th className="py-2 px-4">{language === 'id' ? 'Lokasi' : 'Location'}</th>
                      <th className="py-2 px-4">{language === 'id' ? 'Pelanggan' : 'Customer'}</th>
                      <th className="py-2 px-4 text-right">{language === 'id' ? 'Luas (m²)' : 'Area (m²)'}</th>
                      <th className="py-2 px-4 text-right">PP</th>
                      <th className="py-2 px-4">Status</th>
                      <th className="py-2 px-4 text-right">{language === 'id' ? 'Aksi' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {syncCandidates.map((cand) => (
                      <tr key={cand.obj.id} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-medium text-slate-900">
                          <div>{cand.obj.name}</div>
                          {cand.visualSummary && cand.visualSummary.childCount > 0 && (
                            <div className="text-[10px] text-blue-700 font-mono">
                              {cand.visualSummary.maxStackLayers || 1}L · {cand.visualSummary.totalPP} PP (
                              {cand.visualSummary.storageSqm}m² / {cand.visualSummary.aisleSqm}m² / {cand.visualSummary.stagingSqm}m²)
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-4 text-slate-600">
                          {cand.siteCode} · {cand.warehouseCode} · {cand.floorName}
                        </td>
                        <td className="py-2 px-4">
                          {cand.customer ? (
                            <span className="text-slate-800 font-medium">
                              {cand.customer.code} · {cand.customer.name}
                            </span>
                          ) : (
                            <span className="text-amber-700 text-[11px]">
                              {language === 'id'
                                ? `Auto-buat: ${cand.obj.name}`
                                : `Auto-create: ${cand.obj.name}`}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-right font-mono font-semibold tabular-nums">
                          {cand.areaSqm.toLocaleString()}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                          {cand.totalPP > 0 ? cand.totalPP.toLocaleString() : '—'}
                        </td>
                        <td className="py-2 px-4">
                          {cand.syncState === 'synced' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" /> {t(language, 'syncedBadge')}
                            </span>
                          ) : cand.syncState === 'out_of_sync' ? (
                            <span className="text-[11px] font-medium text-amber-700">
                              {t(language, 'outOfSyncBadge')}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-blue-700">
                              {t(language, 'notSyncedBadge')}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-right whitespace-nowrap">
                          {permissions.canManageCustomersAndAllocations && (
                            <button
                              type="button"
                              data-testid={`btn-sync-2d-zone-${cand.obj.id}`}
                              disabled={Boolean(syncingIds[cand.obj.id]) || syncAllBusy}
                              onClick={() => void handleSyncOneCandidate(cand)}
                              className={`px-2.5 py-1 rounded text-[11px] font-medium disabled:opacity-40 ${
                                cand.syncState === 'synced'
                                  ? 'border border-slate-200 text-slate-600 hover:bg-slate-100'
                                  : 'bg-slate-900 text-white hover:bg-slate-800'
                              }`}
                            >
                              {cand.syncState === 'new'
                                ? t(language, 'syncOneBtn')
                                : t(language, 'resyncOneBtn')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">{language === 'id' ? 'Pelanggan / Proyek' : 'Customer / Project'}</th>
                      <th className="py-2.5 px-2.5">{language === 'id' ? 'Lokasi' : 'Location'}</th>
                      <th className="py-2.5 px-2.5">{language === 'id' ? 'Tipe & Visual' : 'Storage & Visual'}</th>
                      <th className="py-2.5 px-2.5 text-right">{language === 'id' ? 'Kontrak / Aktual' : 'Contract / Actual'}</th>
                      <th className="py-2.5 px-2.5 text-right">{language === 'id' ? 'Luas m²' : 'Area m²'}</th>
                      <th className="py-2.5 px-2.5">Status</th>
                      <th className="py-2.5 px-3 text-right">{language === 'id' ? 'Aksi' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAllocations.map((a) => {
                      const cust = customers.find((c) => c.id === a.customerId);
                      const site = sites.find((s) => s.id === a.siteId);
                      const wh = warehouses.find((w) => w.id === a.warehouseId);
                      const flr = floors.find((f) => f.id === a.floorId);
                      const polyM2 = polygonArea(a.polygonPoints || []);
                      const visualSummary = getVisualSummaryForAllocation(a);
                      return (
                        <tr key={a.id} data-testid={`alloc-row-${a.id}`} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{cust?.name || a.customerId}</div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                              <span>{a.projectName}</span>
                              {a.fixedBilling && (
                                <span
                                  data-testid={`fixed-billing-badge-${a.id}`}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-medium"
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  {t(language, 'fixedAreaBadge')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-slate-600">
                            <div className="whitespace-nowrap">
                              {site?.code} · {wh?.code}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {flr ? `${flr.name} · ` : ''}
                              {a.zoneName}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="font-medium text-slate-800">{a.storageType}</div>
                            {visualSummary && (
                              <div
                                data-testid={`alloc-visual-summary-${a.id}`}
                                className="text-[10px] font-mono text-slate-500 mt-0.5 flex items-center gap-1"
                              >
                                <Layers className="w-3 h-3 text-blue-600 shrink-0" />
                                <span>
                                  {visualSummary.maxStackLayers || 1}L · {visualSummary.totalPP} PP ({visualSummary.storageSqm}/{visualSummary.aisleSqm}/{visualSummary.stagingSqm}m²)
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {a.contractedCapacity} <span className="text-[10px] text-slate-500">{a.billingMethod}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {language === 'id' ? 'Akt' : 'Act'}: {a.actualCapacity} · Rp {a.contractRate.toLocaleString()}
                              {a.billingPeriod === 'daily'
                                ? t(language, 'perDayShort')
                                : a.billingPeriod === 'weekly'
                                  ? t(language, 'perWeekShort')
                                  : t(language, 'perMonthShort')}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">{polyM2.toFixed(1)}</td>
                          <td className="py-2.5 px-2.5 capitalize whitespace-nowrap">{a.status}</td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title={t(language, 'open2DEditor')}
                                onClick={() => openAllocationIn2DEditor(a)}
                                className="p-1 text-slate-600 hover:bg-slate-100 rounded"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                              {permissions.canManageCustomersAndAllocations && (
                                <>
                                  <button
                                    type="button"
                                    aria-label={`Edit allocation ${a.projectName}`}
                                    onClick={() => {
                                      setAllocSavedMsg(null);
                                      setEditingAlloc({ ...a });
                                      setEditingAllocPolyText(formatPolygon(a.polygonPoints || []));
                                    }}
                                    className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`btn-delete-alloc-${a.id}`}
                                    aria-label={`Delete allocation ${a.projectName}`}
                                    onClick={() => {
                                      setAllocSavedMsg(null);
                                      setDeletingAllocTarget(a);
                                    }}
                                    className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredAllocations.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 px-4 text-center text-xs text-slate-500">
                          {language === 'id'
                            ? 'Belum ada alokasi pelanggan untuk cakupan site ini. Sinkronkan zona dari Editor 2D di atas atau buat alokasi baru di sebelah kanan.'
                            : 'No customer allocations found for this site scope. Sync zones from the 2D Editor above or create a new allocation on the right.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {allocSavedMsg && (
                <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                  {allocSavedMsg}
                </div>
              )}
            </div>

            {editingAlloc && permissions.canManageCustomersAndAllocations ? (
              <form onSubmit={handleSaveEditAllocation} className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Pencil className="w-4 h-4 text-blue-600" /> {language === 'id' ? 'Edit Alokasi' : 'Edit Allocation'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingAlloc(null)}
                    className="p-1 rounded hover:bg-slate-100 text-slate-500"
                    aria-label="Cancel edit allocation"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-proj">
                    {language === 'id' ? 'Nama Proyek' : 'Project Name'}
                  </label>
                  <input
                    id="edit-alloc-proj"
                    required
                    value={editingAlloc.projectName}
                    onChange={(e) => setEditingAlloc({ ...editingAlloc, projectName: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-storage">
                      {language === 'id' ? 'Tipe Penyimpanan' : 'Storage Type'}
                    </label>
                    <select
                      id="edit-alloc-storage"
                      value={editingAlloc.storageType}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, storageType: e.target.value as StorageType })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5"
                    >
                      <option value="SPR">SPR</option>
                      <option value="Floor Stacking">Floor Stacking</option>
                      <option value="Nestainer">Nestainer</option>
                      <option value="Steel Shelving">Steel Shelving</option>
                      <option value="AC Room">AC Room</option>
                      <option value="Mezzanine">Mezzanine</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-billing">
                      {language === 'id' ? 'Metode Tagihan' : 'Billing Method'}
                    </label>
                    <select
                      id="edit-alloc-billing"
                      value={editingAlloc.billingMethod}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, billingMethod: e.target.value as BillingMethod })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5"
                    >
                      <option value="PP">PP (Pallet Position)</option>
                      <option value="m2">m² (Area)</option>
                      <option value="m3">m³ (Volume)</option>
                      <option value="fixed">Fixed Monthly</option>
                      <option value="combination">Combination</option>
                      <option value="tiered">Tiered</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-contracted">
                      {language === 'id' ? 'Kontrak' : 'Contracted'}
                    </label>
                    <input
                      id="edit-alloc-contracted"
                      type="number"
                      value={editingAlloc.contractedCapacity}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, contractedCapacity: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-actual">
                      {language === 'id' ? 'Aktual' : 'Actual'}
                    </label>
                    <input
                      id="edit-alloc-actual"
                      type="number"
                      value={editingAlloc.actualCapacity}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, actualCapacity: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-height">Eff H (m)</label>
                    <input
                      id="edit-alloc-height"
                      type="number"
                      step="0.5"
                      value={editingAlloc.effectiveHeight}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, effectiveHeight: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-period">
                      {t(language, 'billingPeriodLabel')}
                    </label>
                    <select
                      id="edit-alloc-period"
                      data-testid="edit-alloc-period"
                      value={editingAlloc.billingPeriod || 'monthly'}
                      onChange={(e) =>
                        setEditingAlloc({ ...editingAlloc, billingPeriod: e.target.value as BillingPeriod })
                      }
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                    >
                      <option value="monthly">{t(language, 'periodMonthly')}</option>
                      <option value="daily">{t(language, 'periodDaily')}</option>
                      <option value="weekly">{t(language, 'periodWeekly')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-rate">
                      {t(language, 'rateIdrLabel')}
                    </label>
                    <input
                      id="edit-alloc-rate"
                      data-testid="edit-alloc-rate"
                      type="number"
                      value={editingAlloc.contractRate}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, contractRate: Number(e.target.value) })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-status">Status</label>
                    <select
                      id="edit-alloc-status"
                      value={editingAlloc.status}
                      onChange={(e) => setEditingAlloc({ ...editingAlloc, status: e.target.value as CustomerAllocation['status'] })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                    >
                      <option value="proposed">Proposed</option>
                      <option value="reserved">Reserved</option>
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </div>
                {(() => {
                  const preview = calculateAllocationBilling(editingAlloc);
                  const pUnit =
                    editingAlloc.billingPeriod === 'daily'
                      ? t(language, 'perDayShort')
                      : editingAlloc.billingPeriod === 'weekly'
                        ? t(language, 'perWeekShort')
                        : t(language, 'perMonthShort');
                  return (
                    <div className="bg-slate-50 border border-slate-200 rounded px-2.5 py-2 font-mono text-[11px] space-y-0.5">
                      {editingAlloc.billingPeriod !== 'monthly' && (
                        <div className="flex items-center justify-between text-emerald-700 font-semibold">
                          <span>{editingAlloc.billingPeriod === 'daily' ? (language === 'id' ? 'Per Hari' : 'Per Day') : (language === 'id' ? 'Per Minggu' : 'Per Week')}</span>
                          <span>IDR {preview.periodAmount.toLocaleString()}{pUnit}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-slate-800 font-semibold">
                        <span className="text-slate-500 font-normal">
                          {editingAlloc.billingPeriod === 'daily'
                            ? t(language, 'estMonthly30d')
                            : language === 'id'
                              ? 'Tagihan Bulanan'
                              : 'Monthly Billing'}
                        </span>
                        <span>IDR {preview.monthlyEquivalent.toLocaleString()}{t(language, 'perMonthShort')}</span>
                      </div>
                    </div>
                  );
                })()}
                <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingAlloc.fixedBilling)}
                    onChange={(e) => setEditingAlloc({ ...editingAlloc, fixedBilling: e.target.checked })}
                    className="mt-0.5"
                  />
                  <span className="leading-snug">{t(language, 'fixedBillingHint')}</span>
                </label>
                <div>
                  <label className="block text-slate-600 mb-1" htmlFor="edit-alloc-poly">Polygon Boundary (x,y; ... m)</label>
                  <input
                    id="edit-alloc-poly"
                    value={editingAllocPolyText}
                    onChange={(e) => setEditingAllocPolyText(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingAlloc(null)}
                    className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50"
                  >
                    {t(language, 'btnCancel')}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700"
                  >
                    {language === 'id' ? 'Perbarui Alokasi' : 'Update Allocation'}
                  </button>
                </div>
              </form>
            ) : permissions.canManageCustomersAndAllocations ? (
              <form onSubmit={handleCreateAllocation} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-4 h-4" /> {language === 'id' ? 'Buat Alokasi Pelanggan' : 'Create Customer Allocation'}
                </h2>
                <div>
                  <label className="block text-slate-600 mb-1" htmlFor="select-pick-2d-zone">
                    {t(language, 'pickFrom2DLabel')}
                  </label>
                  <select
                    id="select-pick-2d-zone"
                    data-testid="select-pick-2d-zone"
                    value={alSourceObjId}
                    onChange={(e) => handlePick2DZoneForNewForm(e.target.value)}
                    className="w-full border border-emerald-300 bg-emerald-50/40 rounded px-2.5 py-1.5"
                  >
                    <option value="">{t(language, 'pickFrom2DNone')}</option>
                    {syncCandidates.map((cand) => (
                      <option key={cand.obj.id} value={cand.obj.id}>
                        {cand.siteCode} · {cand.obj.name} ({cand.areaSqm} m²)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">{language === 'id' ? 'Pelanggan' : 'Customer'}</label>
                  <select value={alCustId || customers[0]?.id || ''} onChange={(e) => setAlCustId(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5">
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">{language === 'id' ? 'Nama Proyek' : 'Project Name'}</label>
                  <input required value={alProj} onChange={(e) => setAlProj(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5" placeholder="Marubeni Fixed 500m² Lease" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">{language === 'id' ? 'Lantai' : 'Floor'}</label>
                  <select value={effectiveAlFloorId} onChange={(e) => setAlFloorId(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5">
                    {scopedFloors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {sites.find((s) => s.id === f.siteId)?.code} · {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1">{language === 'id' ? 'Tipe Penyimpanan' : 'Storage Type'}</label>
                    <select value={alStorageType} onChange={(e) => setAlStorageType(e.target.value as StorageType)} className="w-full border border-slate-300 rounded px-2 py-1.5">
                      <option value="SPR">SPR</option>
                      <option value="Floor Stacking">Floor Stacking</option>
                      <option value="Nestainer">Nestainer</option>
                      <option value="Steel Shelving">Steel Shelving</option>
                      <option value="AC Room">AC Room</option>
                      <option value="Mezzanine">Mezzanine</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">{language === 'id' ? 'Metode Tagihan' : 'Billing Method'}</label>
                    <select value={alBillingMethod} onChange={(e) => setAlBillingMethod(e.target.value as BillingMethod)} className="w-full border border-slate-300 rounded px-2 py-1.5">
                      <option value="m2">m² (Area)</option>
                      <option value="PP">PP (Pallet Position)</option>
                      <option value="m3">m³ (Volume)</option>
                      <option value="fixed">Fixed Monthly</option>
                      <option value="combination">Combination</option>
                      <option value="tiered">Tiered</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1">{language === 'id' ? 'Kontrak' : 'Contracted'}</label>
                    <input type="number" value={alContracted} onChange={(e) => setAlContracted(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">{language === 'id' ? 'Aktual' : 'Actual'}</label>
                    <input type="number" value={alActual} onChange={(e) => setAlActual(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Eff H (m)</label>
                    <input type="number" step="0.5" value={alHeight} onChange={(e) => setAlHeight(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1" htmlFor="new-alloc-period">
                      {t(language, 'billingPeriodLabel')}
                    </label>
                    <select
                      id="new-alloc-period"
                      data-testid="new-alloc-period"
                      value={alBillingPeriod}
                      onChange={(e) => setAlBillingPeriod(e.target.value as BillingPeriod)}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                    >
                      <option value="monthly">{t(language, 'periodMonthly')}</option>
                      <option value="daily">{t(language, 'periodDaily')}</option>
                      <option value="weekly">{t(language, 'periodWeekly')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">{t(language, 'rateIdrLabel')}</label>
                    <input type="number" value={alRate} onChange={(e) => setAlRate(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Status</label>
                    <select value={alStatus} onChange={(e) => setAlStatus(e.target.value as CustomerAllocation['status'])} className="w-full border border-slate-300 rounded px-2 py-1.5">
                      <option value="proposed">Proposed</option>
                      <option value="reserved">Reserved</option>
                      <option value="active">Active</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="checkbox-fixed-billing"
                    checked={alFixedBilling}
                    onChange={(e) => setAlFixedBilling(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="leading-snug">{t(language, 'fixedBillingHint')}</span>
                </label>
                <div>
                  <label className="block text-slate-600 mb-1">Polygon Boundary (x,y; ... m)</label>
                  <input
                    value={alPolyText}
                    onChange={(e) => setAlPolyText(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                  />
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    {language === 'id' ? 'Luas Poligon Terhitung' : 'Calculated Polygon Area'}:{' '}
                    {polygonArea(parsePolygon(alPolyText)).toFixed(2)} m²
                  </div>
                </div>
                <button type="submit" className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800">
                  {language === 'id' ? 'Simpan Alokasi' : 'Save Allocation'}
                </button>
              </form>
            ) : null}
          </div>
        </div>
      )}

      {/* CUSTOMERS TAB */}
      {tab === 'customers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm flex items-center gap-2">
              <Users className="w-4 h-4" /> {language === 'id' ? 'Master Pelanggan' : 'Customer Master'} ({customers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">{t(language, 'colCode')}</th>
                    <th className="py-2.5 px-4">{t(language, 'custNameLabel')}</th>
                    <th className="py-2.5 px-4">{t(language, 'custBusinessTypeLabel')}</th>
                    <th className="py-2.5 px-4">PIC</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">{t(language, 'colAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((c) => (
                    <tr key={c.id} data-testid={`customer-row-${c.id}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold">{c.code}</td>
                      <td className="py-2.5 px-4 font-medium">{c.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{c.businessType}</td>
                      <td className="py-2.5 px-4 text-slate-600">{c.picName}</td>
                      <td className="py-2.5 px-4 capitalize text-emerald-700">{c.status}</td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {permissions.canManageCustomersAndAllocations && (
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              aria-label={`Edit customer ${c.name}`}
                              onClick={() => {
                                setCustSavedMsg(null);
                                setEditingCustomer({ ...c });
                              }}
                              className="text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 font-medium"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              data-testid={`btn-delete-customer-${c.id}`}
                              aria-label={`Delete customer ${c.name}`}
                              onClick={() => {
                                setCustSavedMsg(null);
                                setDeletingCustomerTarget(c);
                              }}
                              className="text-red-600 hover:text-red-800 inline-flex items-center gap-1 font-medium"
                            >
                              <Trash2 className="w-3 h-3" />
                              {t(language, 'btnDeleteCustomer')}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {custSavedMsg && (
              <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                {custSavedMsg}
              </div>
            )}
          </div>

          {editingCustomer && permissions.canManageCustomersAndAllocations ? (
            <form onSubmit={handleSaveEditCustomer} className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Pencil className="w-4 h-4 text-blue-600" /> Edit Customer: {editingCustomer.code}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                  aria-label="Cancel edit customer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-name">Company Name</label>
                <input id="edit-cust-name" required value={editingCustomer.name} onChange={(e) => setEditingCustomer({ ...editingCustomer, name: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-biz">Business Type</label>
                <input id="edit-cust-biz" value={editingCustomer.businessType} onChange={(e) => setEditingCustomer({ ...editingCustomer, businessType: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-contact">Contact Person</label>
                <input id="edit-cust-contact" value={editingCustomer.contactName} onChange={(e) => setEditingCustomer({ ...editingCustomer, contactName: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-email">Contact Email</label>
                <input id="edit-cust-email" type="email" value={editingCustomer.contactEmail} onChange={(e) => setEditingCustomer({ ...editingCustomer, contactEmail: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-pic">Assigned PIC</label>
                <input id="edit-cust-pic" value={editingCustomer.picName} onChange={(e) => setEditingCustomer({ ...editingCustomer, picName: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-cust-status">Status</label>
                <select id="edit-cust-status" value={editingCustomer.status} onChange={(e) => setEditingCustomer({ ...editingCustomer, status: e.target.value as Customer['status'] })} className="w-full border border-slate-300 rounded px-3 py-1.5 bg-white">
                  <option value="active">Active</option>
                  <option value="prospect">Prospect</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setEditingCustomer(null)} className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50">
                  {t(language, 'btnCancel')}
                </button>
                <button type="submit" className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700">
                  Save Customer
                </button>
              </div>
            </form>
          ) : permissions.canManageCustomersAndAllocations ? (
            <form onSubmit={handleCreateCustomer} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                {language === 'id' ? 'Tambah Pelanggan' : 'Add Customer'}
              </h2>
              <input required value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="Customer Code (e.g. MRB)" className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono" />
              <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Company Name" className="w-full border border-slate-300 rounded px-3 py-1.5" />
              <input value={cBiz} onChange={(e) => setCBiz(e.target.value)} placeholder="Business Type" className="w-full border border-slate-300 rounded px-3 py-1.5" />
              <input value={cContact} onChange={(e) => setCContact(e.target.value)} placeholder="Contact Person" className="w-full border border-slate-300 rounded px-3 py-1.5" />
              <input type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="Contact Email" className="w-full border border-slate-300 rounded px-3 py-1.5" />
              <input value={cPic} onChange={(e) => setCPic(e.target.value)} placeholder="Assigned PIC" className="w-full border border-slate-300 rounded px-3 py-1.5" />
              <button type="submit" className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800">
                {language === 'id' ? 'Buat Pelanggan' : 'Create Customer'}
              </button>
            </form>
          ) : null}
        </div>
      )}

      {/* COMMERCIAL BILLING TAB */}
      {tab === 'billing' && (
        <div className="space-y-4">
          {!permissions.canViewInternalRatesAndRevenue ? (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 text-xs text-amber-900">
              Internal commercial rates and revenue breakdowns are restricted for your active role.
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500">
                    {language === 'id' ? 'Total Tagihan Kontrak Bulanan' : 'Total Contracted Monthly Billing'}
                  </div>
                  <div
                    data-testid="billing-total-monthly"
                    className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1"
                  >
                    IDR {totalMonthlyBilling.toLocaleString()}
                  </div>
                </div>
                <Receipt className="w-6 h-6 text-slate-400" />
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4">{language === 'id' ? 'Pelanggan / Proyek' : 'Customer / Project'}</th>
                        <th className="py-2.5 px-4">{t(language, 'visualSubLayoutCol')}</th>
                        <th className="py-2.5 px-4">{language === 'id' ? 'Metode' : 'Method'}</th>
                        <th className="py-2.5 px-4">{language === 'id' ? 'Periode' : 'Period'}</th>
                        <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Kontrak' : 'Contracted'}</th>
                        <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Aktual' : 'Actual Occ'}</th>
                        <th className="py-2.5 px-4 text-right">{t(language, 'rateIdrLabel')}</th>
                        <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Tagihan Bulanan (IDR)' : 'Monthly Billing (IDR)'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAllocations.map((a) => {
                        const cust = customers.find((c) => c.id === a.customerId);
                        const bill = calculateAllocationBilling(a);
                        const visualSummary = getVisualSummaryForAllocation(a);
                        return (
                          <tr key={a.id} data-testid={`billing-row-${a.id}`}>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-slate-900">
                                {cust?.name} — {a.projectName}
                              </div>
                              {a.fixedBilling && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 mt-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-medium">
                                  <Lock className="w-2.5 h-2.5" />
                                  {t(language, 'fixedAreaBadge')}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-[11px] font-mono text-slate-600">
                              {visualSummary ? (
                                <span>
                                  {visualSummary.maxStackLayers || 1}L · {visualSummary.totalPP} PP ({visualSummary.storageSqm}m² / {visualSummary.aisleSqm}m² / {visualSummary.stagingSqm}m²)
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono">{a.billingMethod}</td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  a.billingPeriod === 'daily'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : a.billingPeriod === 'weekly'
                                      ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {a.billingPeriod === 'daily'
                                  ? t(language, 'periodDaily')
                                  : a.billingPeriod === 'weekly'
                                    ? t(language, 'periodWeekly')
                                    : t(language, 'periodMonthly')}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold">{a.contractedCapacity}</td>
                            <td className="py-2.5 px-4 text-right font-mono text-slate-500">{a.actualCapacity}</td>
                            <td className="py-2.5 px-4 text-right font-mono whitespace-nowrap">
                              {a.contractRate.toLocaleString()}
                              <span className="text-[10px] text-slate-500">
                                {a.billingPeriod === 'daily'
                                  ? t(language, 'perDayShort')
                                  : a.billingPeriod === 'weekly'
                                    ? t(language, 'perWeekShort')
                                    : t(language, 'perMonthShort')}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                              <div>{bill.monthlyEquivalent.toLocaleString()}</div>
                              {a.billingPeriod !== 'monthly' && (
                                <div className="text-[10px] font-normal text-emerald-700">
                                  {bill.periodAmount.toLocaleString()}
                                  {a.billingPeriod === 'daily'
                                    ? `${t(language, 'perDayShort')} × 30`
                                    : `${t(language, 'perWeekShort')} × 4.33`}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Delete Customer Master Confirmation Modal */}
      {deletingCustomerTarget && deletingCustomerCascade && (
        <div
          data-testid="delete-customer-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t(language, 'deleteCustomerModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={deleteCustomerBusy}
                onClick={() => setDeletingCustomerTarget(null)}
                aria-label="Close delete customer dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-red-50 border border-red-200 rounded p-3 space-y-1">
              <div className="font-semibold text-red-900">
                {deletingCustomerTarget.code} — {deletingCustomerTarget.name}
              </div>
              <p className="text-[11px] text-red-800 leading-relaxed">
                {t(language, 'deleteCustomerWarning')}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-slate-50 border border-slate-200 rounded p-2">
                <div className="font-mono font-bold text-sm text-slate-900">
                  {deletingCustomerCascade.allocationIds.length}
                </div>
                <div className="text-[10px] text-slate-500">
                  {language === 'id' ? 'Alokasi Dihapus' : 'Allocations'}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded p-2">
                <div className="font-mono font-bold text-sm text-slate-900">
                  {deletingCustomerCascade.affectedLayoutObjectIds.length}
                </div>
                <div className="text-[10px] text-slate-500">
                  {language === 'id' ? 'Zona 2D Dilepas' : '2D Zones Unassigned'}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded p-2">
                <div className="font-mono font-bold text-sm text-slate-900">
                  {deletingCustomerCascade.presentationIds.length}
                </div>
                <div className="text-[10px] text-slate-500">
                  {language === 'id' ? 'Presentasi' : 'Presentations'}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteCustomerBusy}
                onClick={() => setDeletingCustomerTarget(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-customer-btn"
                disabled={deleteCustomerBusy}
                onClick={() => void handleConfirmDeleteCustomer()}
                className="px-3 py-1.5 bg-red-600 text-white rounded hover:bg-red-700 font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deleteCustomerBusy
                    ? t(language, 'deletingCustomer')
                    : t(language, 'confirmDeleteCustomerBtn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Allocation Confirmation Modal */}
      {deletingAllocTarget && (
        <div
          data-testid="delete-allocation-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t(language, 'allocDeleteModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={deleteAllocBusy}
                onClick={() => setDeletingAllocTarget(null)}
                aria-label="Close delete allocation dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-red-50 border border-red-200 rounded p-3 space-y-1">
              <div className="font-semibold text-red-900">
                {deletingAllocTarget.projectName} ({deletingAllocTarget.zoneName})
              </div>
              <p className="text-[11px] text-red-800 leading-relaxed">
                {t(language, 'allocDeleteWarning')}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteAllocBusy}
                onClick={() => setDeletingAllocTarget(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-allocation-btn"
                disabled={deleteAllocBusy}
                onClick={() => void handleConfirmDeleteAllocation()}
                className="px-3 py-1.5 bg-red-600 text-white rounded hover:bg-red-700 font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t(language, 'confirmDeleteAllocBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

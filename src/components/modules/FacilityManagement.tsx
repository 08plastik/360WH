import React, { useMemo, useState } from 'react';
import { AlertTriangle, Building2, Layers, Pencil, Plus, Trash2, Warehouse as WhIcon, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/translations';
import { Building, Floor, Point2D, Site, Warehouse } from '../../types/warehouse';
import { collectSiteCascadeDeleteIds } from '../../utils/commercialSync';
import {
  collectBuildingCascadeDeleteIds,
  collectFloorCascadeDeleteIds,
  collectWarehouseCascadeDeleteIds,
} from '../../utils/floorHistory';

function formatFacilityError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Operation failed.');
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw;
}

export const FacilityManagement: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    buildings,
    floors,
    layoutObjects,
    layoutVersions,
    allocations,
    salesOpportunities,
    kaizenProjects,
    presentations,
    floorBreakdowns,
    permissions,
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
    setSelectedSiteId,
    setSelectedWarehouseId,
    setSelectedBuildingId,
    setSelectedFloorId,
    portfolioSiteFilter,
    setActiveModule,
  } = useApp();

  const visibleSites = useMemo(
    () => (portfolioSiteFilter === 'ALL' ? sites : sites.filter((s) => s.id === portfolioSiteFilter)),
    [sites, portfolioSiteFilter]
  );
  const visibleWarehouses = useMemo(
    () =>
      portfolioSiteFilter === 'ALL'
        ? warehouses
        : warehouses.filter((w) => w.siteId === portfolioSiteFilter),
    [warehouses, portfolioSiteFilter]
  );
  const visibleBuildings = useMemo(
    () =>
      portfolioSiteFilter === 'ALL'
        ? buildings
        : buildings.filter((b) => b.siteId === portfolioSiteFilter),
    [buildings, portfolioSiteFilter]
  );
  const visibleFloors = useMemo(
    () => (portfolioSiteFilter === 'ALL' ? floors : floors.filter((f) => f.siteId === portfolioSiteFilter)),
    [floors, portfolioSiteFilter]
  );

  const [tab, setTab] = useState<'sites' | 'warehouses' | 'buildings' | 'floors'>('sites');
  const [deletingSite, setDeletingSite] = useState<Site | null>(null);
  const [isDeletingSite, setIsDeletingSite] = useState(false);
  const [deletingWarehouse, setDeletingWarehouse] = useState<Warehouse | null>(null);
  const [isDeletingWarehouse, setIsDeletingWarehouse] = useState(false);
  const [deletingBuilding, setDeletingBuilding] = useState<Building | null>(null);
  const [isDeletingBuilding, setIsDeletingBuilding] = useState(false);
  const [deletingFloor, setDeletingFloor] = useState<Floor | null>(null);
  const [isDeletingFloor, setIsDeletingFloor] = useState(false);

  const [submittingSite, setSubmittingSite] = useState(false);
  const [submittingWh, setSubmittingWh] = useState(false);
  const [submittingBld, setSubmittingBld] = useState(false);
  const [submittingFlr, setSubmittingFlr] = useState(false);

  const deleteCascadePreview = useMemo(() => {
    if (!deletingSite) return null;
    return collectSiteCascadeDeleteIds(deletingSite.id, {
      warehouses,
      buildings,
      floors,
      layoutObjects,
      layoutVersions,
      allocations,
      salesOpportunities,
      kaizenProjects,
      presentations,
    });
  }, [
    deletingSite,
    warehouses,
    buildings,
    floors,
    layoutObjects,
    layoutVersions,
    allocations,
    salesOpportunities,
    kaizenProjects,
    presentations,
  ]);

  const deleteFloorCascadePreview = useMemo(() => {
    if (!deletingFloor) return null;
    return collectFloorCascadeDeleteIds(deletingFloor.id, {
      layoutObjects,
      layoutVersions,
      allocations,
      presentations,
    });
  }, [deletingFloor, layoutObjects, layoutVersions, allocations, presentations]);

  const deleteBuildingCascadePreview = useMemo(() => {
    if (!deletingBuilding) return null;
    return collectBuildingCascadeDeleteIds(deletingBuilding.id, {
      floors,
      layoutObjects,
      layoutVersions,
      allocations,
      presentations,
    });
  }, [deletingBuilding, floors, layoutObjects, layoutVersions, allocations, presentations]);

  const deleteWarehouseCascadePreview = useMemo(() => {
    if (!deletingWarehouse) return null;
    return collectWarehouseCascadeDeleteIds(deletingWarehouse.id, {
      buildings,
      floors,
      layoutObjects,
      layoutVersions,
      allocations,
      presentations,
      salesOpportunities,
      kaizenProjects,
    });
  }, [
    deletingWarehouse,
    buildings,
    floors,
    layoutObjects,
    layoutVersions,
    allocations,
    presentations,
    salesOpportunities,
    kaizenProjects,
  ]);

  const handleConfirmDeleteFloor = async () => {
    if (!deletingFloor || isDeletingFloor) return;
    setIsDeletingFloor(true);
    setFlrError(null);
    setFlrSavedMsg(null);
    try {
      const name = deletingFloor.name;
      await deleteFloor(deletingFloor.id);
      setFlrSavedMsg(
        language === 'id'
          ? `Lantai "${name}" dan seluruh data terkait berhasil dihapus.`
          : `Floor "${name}" and all related records deleted.`
      );
      setDeletingFloor(null);
    } catch (err) {
      setFlrError(formatFacilityError(err));
    } finally {
      setIsDeletingFloor(false);
    }
  };

  const handleConfirmDeleteBuilding = async () => {
    if (!deletingBuilding || isDeletingBuilding) return;
    setIsDeletingBuilding(true);
    setBldError(null);
    setBldSavedMsg(null);
    try {
      const target = deletingBuilding;
      await deleteBuilding(target.id);
      if (editingBuilding?.id === target.id) {
        setEditingBuilding(null);
      }
      setBldSavedMsg(
        language === 'id'
          ? `Gedung ${target.code} (${target.name}) dan seluruh lantai terkait berhasil dihapus.`
          : `Building ${target.code} (${target.name}) and all dependent floors deleted.`
      );
      setDeletingBuilding(null);
    } catch (err) {
      setBldError(formatFacilityError(err));
    } finally {
      setIsDeletingBuilding(false);
    }
  };

  const handleConfirmDeleteWarehouse = async () => {
    if (!deletingWarehouse || isDeletingWarehouse) return;
    setIsDeletingWarehouse(true);
    setWhError(null);
    setWhSavedMsg(null);
    try {
      const target = deletingWarehouse;
      await deleteWarehouse(target.id);
      if (editingWarehouse?.id === target.id) {
        setEditingWarehouse(null);
      }
      setWhSavedMsg(
        language === 'id'
          ? `Warehouse ${target.code} (${target.name}) dan seluruh data terkait berhasil dihapus.`
          : `Warehouse ${target.code} (${target.name}) and all dependent records deleted.`
      );
      setDeletingWarehouse(null);
    } catch (err) {
      setWhError(formatFacilityError(err));
    } finally {
      setIsDeletingWarehouse(false);
    }
  };

  // New Site form
  const [siteCode, setSiteCode] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteRegion, setSiteRegion] = useState('');
  const [sitePic, setSitePic] = useState('');
  const [sitePicEmail, setSitePicEmail] = useState('');
  const [siteAddress, setSiteAddress] = useState('');

  // Edit states
  const [editingSite, setEditingSite] = useState<Site | null>(null);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [editingBuilding, setEditingBuilding] = useState<Building | null>(null);
  const [siteSavedMsg, setSiteSavedMsg] = useState<string | null>(null);
  const [whSavedMsg, setWhSavedMsg] = useState<string | null>(null);
  const [bldSavedMsg, setBldSavedMsg] = useState<string | null>(null);
  const [flrSavedMsg, setFlrSavedMsg] = useState<string | null>(null);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [whError, setWhError] = useState<string | null>(null);
  const [bldError, setBldError] = useState<string | null>(null);
  const [flrError, setFlrError] = useState<string | null>(null);

  // New Warehouse form
  const [whSiteId, setWhSiteId] = useState(sites[0]?.id || '');
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whPic, setWhPic] = useState('');

  // New Building form
  const [bldWhId, setBldWhId] = useState(warehouses[0]?.id || '');
  const [bldCode, setBldCode] = useState('');
  const [bldName, setBldName] = useState('');
  const [bldRoof, setBldRoof] = useState(12);

  // New Floor form
  const [flrBldId, setFlrBldId] = useState(buildings[0]?.id || '');
  const [flrName, setFlrName] = useState('');
  const [flrLevel, setFlrLevel] = useState(0);
  const [flrElev, setFlrElev] = useState(0);
  const [flrHeight, setFlrHeight] = useState(10);
  const [flrType, setFlrType] = useState<Floor['floorType']>('ground');
  const [flrShape, setFlrShape] = useState<'rect' | 'l_shape' | 'u_shape'>('rect');
  const [flrLength, setFlrLength] = useState(60);
  const [flrWidth, setFlrWidth] = useState(40);

  const activeWhSiteId =
    portfolioSiteFilter !== 'ALL' && sites.some((s) => s.id === portfolioSiteFilter)
      ? portfolioSiteFilter
      : sites.some((s) => s.id === whSiteId)
        ? whSiteId
        : sites[0]?.id || '';
  const activeBldWhId = visibleWarehouses.some((w) => w.id === bldWhId)
    ? bldWhId
    : visibleWarehouses[0]?.id || warehouses[0]?.id || '';
  const activeFlrBldId = visibleBuildings.some((b) => b.id === flrBldId)
    ? flrBldId
    : visibleBuildings[0]?.id || buildings[0]?.id || '';

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingSite || !siteCode.trim() || !siteName.trim()) return;
    setSubmittingSite(true);
    setSiteError(null);
    setSiteSavedMsg(null);
    try {
      const code = siteCode.trim().toUpperCase();
      await addSite({
        code,
        name: siteName.trim(),
        region: siteRegion.trim() || 'Indonesia',
        address: siteAddress.trim() || '-',
        picName: sitePic.trim() || 'Unassigned',
        picEmail: sitePicEmail.trim() || 'pic@whspace360.example',
        status: 'active',
      });
      setSiteCode('');
      setSiteName('');
      setSiteRegion('');
      setSitePic('');
      setSitePicEmail('');
      setSiteAddress('');
      setSiteSavedMsg(`Site ${code} added.`);
    } catch (err) {
      setSiteError(formatFacilityError(err));
    } finally {
      setSubmittingSite(false);
    }
  };

  const handleSaveEditSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSite || !editingSite.code.trim() || !editingSite.name.trim()) return;
    setSiteError(null);
    setSiteSavedMsg(null);
    try {
      const code = editingSite.code.trim().toUpperCase();
      const name = editingSite.name.trim();
      await updateSite({
        ...editingSite,
        code,
        name,
        region: editingSite.region.trim() || 'Indonesia',
        address: editingSite.address.trim() || '-',
        picName: editingSite.picName.trim() || 'Unassigned',
        picEmail: editingSite.picEmail.trim() || 'pic@whspace360.example',
      });
      setSiteSavedMsg(`Updated ${code} — ${name}.`);
      setEditingSite(null);
    } catch (err) {
      setSiteError(formatFacilityError(err));
    }
  };

  const handleToggleSiteStatus = async (s: Site) => {
    setSiteError(null);
    setSiteSavedMsg(null);
    try {
      const nextStatus = s.status === 'active' ? 'inactive' : 'active';
      await updateSite({ ...s, status: nextStatus });
      setSiteSavedMsg(`Site ${s.code} marked ${nextStatus}.`);
    } catch (err) {
      setSiteError(formatFacilityError(err));
    }
  };

  const handleConfirmDeleteSite = async () => {
    if (!deletingSite) return;
    setSiteError(null);
    setSiteSavedMsg(null);
    setIsDeletingSite(true);
    try {
      const target = deletingSite;
      await deleteSite(target.id);
      if (editingSite?.id === target.id) {
        setEditingSite(null);
      }
      setDeletingSite(null);
      setSiteSavedMsg(
        language === 'id'
          ? `Site ${target.code} (${target.name}) dan seluruh data turunannya berhasil dihapus.`
          : `Site ${target.code} (${target.name}) and all dependent records permanently deleted.`
      );
    } catch (err) {
      setSiteError(formatFacilityError(err));
      setDeletingSite(null);
    } finally {
      setIsDeletingSite(false);
    }
  };

  const handleAddWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingWh || !whCode.trim() || !whName.trim() || !activeWhSiteId) return;
    setSubmittingWh(true);
    setWhError(null);
    setWhSavedMsg(null);
    try {
      const code = whCode.trim().toUpperCase();
      await addWarehouse({
        siteId: activeWhSiteId,
        code,
        name: whName.trim(),
        picName: whPic.trim() || 'Unassigned',
        status: 'active',
      });
      setWhSavedMsg(`Warehouse ${code} added.`);
      setWhCode('');
      setWhName('');
      setWhPic('');
    } catch (err) {
      setWhError(formatFacilityError(err));
    } finally {
      setSubmittingWh(false);
    }
  };

  const handleSaveEditWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWarehouse || !editingWarehouse.name.trim()) return;
    setWhError(null);
    setWhSavedMsg(null);
    try {
      const code = editingWarehouse.code.trim().toUpperCase();
      const name = editingWarehouse.name.trim();
      await updateWarehouse({
        ...editingWarehouse,
        code,
        name,
        picName: editingWarehouse.picName.trim() || 'Unassigned',
      });
      setWhSavedMsg(`Updated ${code} — ${name}.`);
      setEditingWarehouse(null);
    } catch (err) {
      setWhError(formatFacilityError(err));
    }
  };

  const handleAddBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    const wh = warehouses.find((w) => w.id === activeBldWhId);
    if (submittingBld || !wh || !bldCode.trim() || !bldName.trim()) return;
    setSubmittingBld(true);
    setBldError(null);
    setBldSavedMsg(null);
    try {
      const code = bldCode.trim().toUpperCase();
      await addBuilding({
        siteId: wh.siteId,
        warehouseId: wh.id,
        code,
        name: bldName.trim(),
        roofHeight: bldRoof,
        wallThickness: 0.3,
        status: 'active',
      });
      setBldSavedMsg(`Building ${code} added.`);
      setBldCode('');
      setBldName('');
    } catch (err) {
      setBldError(formatFacilityError(err));
    } finally {
      setSubmittingBld(false);
    }
  };

  const handleSaveEditBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBuilding || !editingBuilding.name.trim()) return;
    setBldError(null);
    setBldSavedMsg(null);
    try {
      const code = editingBuilding.code.trim().toUpperCase();
      const name = editingBuilding.name.trim();
      await updateBuilding({
        ...editingBuilding,
        code,
        name,
        roofHeight: Math.max(2, Number(editingBuilding.roofHeight) || 12),
      });
      setBldSavedMsg(`Updated ${code} — ${name}.`);
      setEditingBuilding(null);
    } catch (err) {
      setBldError(formatFacilityError(err));
    }
  };

  const handleAddFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    const bld = buildings.find((b) => b.id === activeFlrBldId);
    if (submittingFlr || !bld || !flrName.trim()) return;
    setSubmittingFlr(true);
    setFlrError(null);
    setFlrSavedMsg(null);
    const L = Math.max(10, flrLength);
    const W = Math.max(10, flrWidth);
    let boundary: Point2D[] = [
      [0, 0],
      [L, 0],
      [L, W],
      [0, W],
    ];
    if (flrShape === 'l_shape') {
      boundary = [
        [0, 0],
        [L, 0],
        [L, W * 0.6],
        [L * 0.65, W * 0.6],
        [L * 0.65, W],
        [0, W],
      ];
    } else if (flrShape === 'u_shape') {
      boundary = [
        [0, 0],
        [L, 0],
        [L, W],
        [L * 0.7, W],
        [L * 0.7, W * 0.4],
        [L * 0.3, W * 0.4],
        [L * 0.3, W],
        [0, W],
      ];
    }
    try {
      const name = flrName.trim();
      await addFloor({
        siteId: bld.siteId,
        warehouseId: bld.warehouseId,
        buildingId: bld.id,
        name,
        level: flrLevel,
        elevation: flrElev,
        height: flrHeight,
        floorType: flrType,
        boundary,
      });
      setFlrSavedMsg(`Floor ${name} created.`);
      setFlrName('');
    } catch (err) {
      setFlrError(formatFacilityError(err));
    } finally {
      setSubmittingFlr(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {language === 'id'
              ? 'Hierarki Fasilitas & Manajemen Multi-Site'
              : 'Facility Hierarchy & Multi-Site Management'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {language === 'id'
              ? 'Perusahaan > Site > Warehouse > Gedung > Lantai — Tambah, edit, atau hapus fasilitas secara dinamis.'
              : 'Company > Site > Warehouse > Building > Floor — Dynamically add or configure facilities without code changes.'}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          {(
            [
              { key: 'sites', label: language === 'id' ? `Site (${visibleSites.length})` : `Sites (${visibleSites.length})` },
              { key: 'warehouses', label: language === 'id' ? `Warehouse (${visibleWarehouses.length})` : `Warehouses (${visibleWarehouses.length})` },
              { key: 'buildings', label: language === 'id' ? `Gedung (${visibleBuildings.length})` : `Buildings (${visibleBuildings.length})` },
              { key: 'floors', label: language === 'id' ? `Lantai (${visibleFloors.length})` : `Floors (${visibleFloors.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              data-testid={`tab-facilities-${item.key}`}
              onClick={() => setTab(item.key)}
              className={`px-3 py-1.5 rounded-md ${tab === item.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* SITES TAB */}
      {tab === 'sites' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">
              {language === 'id'
                ? `Daftar Site Terdaftar (${visibleSites.length})`
                : `Active & Configured Sites (${visibleSites.length})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Kode' : 'Code'}</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Nama Site' : 'Site Name'}</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Wilayah' : 'Region'}</th>
                    <th className="py-2.5 px-4">Site PIC</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Aksi' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleSites.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{s.code}</td>
                      <td className="py-2.5 px-4 text-slate-800">{s.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{s.region}</td>
                      <td className="py-2.5 px-4 text-slate-600">{s.picName}</td>
                      <td className="py-2.5 px-4">
                        <span className={s.status === 'active' ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {s.status}
                        </span>
                      </td>
                        <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSiteId(s.id);
                              setActiveModule('layout_editor');
                            }}
                            className="text-slate-700 underline hover:text-slate-900"
                          >
                            Open
                          </button>
                          {(permissions.canManageAllSites || permissions.canManageAssignedSites) && (
                            <button
                              type="button"
                              onClick={() => {
                                setSiteSavedMsg(null);
                                setSiteError(null);
                                setEditingSite({ ...s });
                              }}
                              className="text-blue-700 underline hover:text-blue-900 inline-flex items-center gap-0.5"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {permissions.canManageAllSites && (
                            <button
                              type="button"
                              onClick={() => handleToggleSiteStatus(s)}
                              className="text-amber-700 underline hover:text-amber-900"
                            >
                              {s.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                          {permissions.canManageAllSites && (
                            <button
                              type="button"
                              data-testid={`btn-delete-site-${s.id}`}
                              onClick={() => {
                                setSiteSavedMsg(null);
                                setSiteError(null);
                                setDeletingSite(s);
                              }}
                              className="text-red-600 underline hover:text-red-800 inline-flex items-center gap-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                              {t(language, 'btnDeleteSite')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {siteSavedMsg && (
                <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                  {siteSavedMsg}
                </div>
              )}
              {siteError && (
                <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
                  {siteError}
                </div>
              )}
            </div>

          {editingSite && (permissions.canManageAllSites || permissions.canManageAssignedSites) ? (
            <form onSubmit={handleSaveEditSite} className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Pencil className="w-4 h-4 text-blue-600" /> Edit Site: {editingSite.code}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingSite(null)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                  aria-label="Cancel edit site"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-code">Site Code</label>
                <input
                  id="edit-site-code"
                  required
                  value={editingSite.code}
                  onChange={(e) => setEditingSite({ ...editingSite, code: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-name">Site Name</label>
                <input
                  id="edit-site-name"
                  required
                  value={editingSite.name}
                  onChange={(e) => setEditingSite({ ...editingSite, name: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-region">Region</label>
                <input
                  id="edit-site-region"
                  value={editingSite.region}
                  onChange={(e) => setEditingSite({ ...editingSite, region: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-pic">Site PIC</label>
                <input
                  id="edit-site-pic"
                  value={editingSite.picName}
                  onChange={(e) => setEditingSite({ ...editingSite, picName: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-email">PIC Email</label>
                <input
                  id="edit-site-email"
                  type="email"
                  value={editingSite.picEmail}
                  onChange={(e) => setEditingSite({ ...editingSite, picEmail: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-addr">Address</label>
                <input
                  id="edit-site-addr"
                  value={editingSite.address}
                  onChange={(e) => setEditingSite({ ...editingSite, address: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-site-status">Status</label>
                <select
                  id="edit-site-status"
                  value={editingSite.status}
                  onChange={(e) => setEditingSite({ ...editingSite, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingSite(null)}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700"
                >
                  Save Changes
                </button>
              </div>
            </form>
          ) : permissions.canManageAllSites ? (
            <form onSubmit={handleAddSite} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> Add New Site
              </h2>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-code">Site Code (e.g. JLC)</label>
                <input id="new-site-code" required value={siteCode} onChange={(e) => setSiteCode(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono" placeholder="JLC" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-name">Site Name</label>
                <input id="new-site-name" required value={siteName} onChange={(e) => setSiteName(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="Jakarta Logistics Center" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-region">Region</label>
                <input id="new-site-region" value={siteRegion} onChange={(e) => setSiteRegion(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="DKI Jakarta" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-pic">Assign Site PIC</label>
                <input id="new-site-pic" value={sitePic} onChange={(e) => setSitePic(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="PIC Full Name" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-email">PIC Email</label>
                <input id="new-site-email" type="email" value={sitePicEmail} onChange={(e) => setSitePicEmail(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="pic@whspace360.example" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="new-site-addr">Address</label>
                <input id="new-site-addr" value={siteAddress} onChange={(e) => setSiteAddress(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <button
                type="submit"
                disabled={submittingSite}
                className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {submittingSite ? (language === 'id' ? 'Menyimpan...' : 'Creating...') : 'Create Site'}
              </button>
            </form>
          ) : null}
        </div>
      )}

      {/* WAREHOUSES TAB */}
      {tab === 'warehouses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900 flex items-center gap-2">
              <WhIcon className="w-4 h-4" /> Warehouses ({visibleWarehouses.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Kode' : 'Code'}</th>
                    <th className="py-2.5 px-4">Site</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Nama Warehouse' : 'Warehouse Name'}</th>
                    <th className="py-2.5 px-4">Warehouse PIC</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Aksi' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleWarehouses.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold">{w.code}</td>
                      <td className="py-2.5 px-4">{sites.find((s) => s.id === w.siteId)?.code || w.siteId}</td>
                      <td className="py-2.5 px-4">{w.name}</td>
                      <td className="py-2.5 px-4">{w.picName}</td>
                      <td className="py-2.5 px-4">
                        <span className={w.status === 'active' ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {w.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSiteId(w.siteId);
                            setSelectedWarehouseId(w.id);
                            setActiveModule('layout_editor');
                          }}
                          className="underline text-slate-700 hover:text-slate-900"
                        >
                          Layout
                        </button>
                        {(permissions.canManageAllSites || permissions.canManageAssignedSites) && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setWhSavedMsg(null);
                                setWhError(null);
                                setEditingWarehouse({ ...w });
                              }}
                              className="text-blue-700 underline hover:text-blue-900 inline-flex items-center gap-0.5"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              data-testid={`btn-delete-warehouse-${w.id}`}
                              aria-label={`Delete warehouse ${w.code}`}
                              onClick={() => {
                                setWhSavedMsg(null);
                                setWhError(null);
                                setDeletingWarehouse(w);
                              }}
                              className="text-red-600 underline hover:text-red-800 inline-flex items-center gap-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{language === 'id' ? 'Hapus' : 'Delete'}</span>
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {whSavedMsg && (
              <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                {whSavedMsg}
              </div>
            )}
            {whError && (
              <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
                {whError}
              </div>
            )}
          </div>

          {editingWarehouse && (permissions.canManageAllSites || permissions.canManageAssignedSites) ? (
            <form onSubmit={handleSaveEditWarehouse} className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Pencil className="w-4 h-4 text-blue-600" /> Edit Warehouse: {editingWarehouse.code}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingWarehouse(null)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                  aria-label="Cancel edit warehouse"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-wh-name">Warehouse Name</label>
                <input
                  id="edit-wh-name"
                  required
                  value={editingWarehouse.name}
                  onChange={(e) => setEditingWarehouse({ ...editingWarehouse, name: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-wh-pic">Warehouse PIC</label>
                <input
                  id="edit-wh-pic"
                  value={editingWarehouse.picName}
                  onChange={(e) => setEditingWarehouse({ ...editingWarehouse, picName: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-wh-status">Status</label>
                <select
                  id="edit-wh-status"
                  value={editingWarehouse.status}
                  onChange={(e) => setEditingWarehouse({ ...editingWarehouse, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingWarehouse(null)}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700"
                >
                  Save Warehouse
                </button>
              </div>
            </form>
          ) : permissions.canManageAssignedSites ? (
            <form onSubmit={handleAddWarehouse} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Add Warehouse</h2>
              <div>
                <label className="block text-slate-600 mb-1">Parent Site</label>
                <select value={activeWhSiteId} onChange={(e) => setWhSiteId(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5">
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.code} · {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Warehouse Code</label>
                <input required value={whCode} onChange={(e) => setWhCode(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono" placeholder="BLC-WH3" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Warehouse Name</label>
                <input required value={whName} onChange={(e) => setWhName(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="BLC E-Commerce Hub" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Warehouse PIC</label>
                <input value={whPic} onChange={(e) => setWhPic(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <button
                type="submit"
                disabled={submittingWh}
                className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {submittingWh ? (language === 'id' ? 'Menyimpan...' : 'Creating...') : 'Create Warehouse'}
              </button>
            </form>
          ) : null}
        </div>
      )}

      {/* BUILDINGS TAB */}
      {tab === 'buildings' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4" /> {language === 'id' ? 'Gedung' : 'Buildings'} ({visibleBuildings.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Kode' : 'Code'}</th>
                    <th className="py-2.5 px-4">Warehouse</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Nama Gedung' : 'Building Name'}</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Tinggi Atap (m)' : 'Roof Height (m)'}</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Aksi' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleBuildings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold">{b.code}</td>
                      <td className="py-2.5 px-4">{warehouses.find((w) => w.id === b.warehouseId)?.code}</td>
                      <td className="py-2.5 px-4">{b.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b.roofHeight} m</td>
                      <td className="py-2.5 px-4">
                        <span className={b.status === 'active' ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {b.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-2.5 whitespace-nowrap">
                        {(permissions.canManageAllSites || permissions.canManageAssignedSites) && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setBldSavedMsg(null);
                                setBldError(null);
                                setEditingBuilding({ ...b });
                              }}
                              className="text-blue-700 underline hover:text-blue-900 inline-flex items-center gap-0.5"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              data-testid={`btn-delete-building-${b.id}`}
                              aria-label={`Delete building ${b.code}`}
                              onClick={() => {
                                setBldSavedMsg(null);
                                setBldError(null);
                                setDeletingBuilding(b);
                              }}
                              className="text-red-600 underline hover:text-red-800 inline-flex items-center gap-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{language === 'id' ? 'Hapus' : 'Delete'}</span>
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {bldSavedMsg && (
              <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                {bldSavedMsg}
              </div>
            )}
            {bldError && (
              <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
                {bldError}
              </div>
            )}
          </div>

          {editingBuilding && (permissions.canManageAllSites || permissions.canManageAssignedSites) ? (
            <form onSubmit={handleSaveEditBuilding} className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Pencil className="w-4 h-4 text-blue-600" /> Edit Building: {editingBuilding.code}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingBuilding(null)}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                  aria-label="Cancel edit building"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-bld-name">Building Name</label>
                <input
                  id="edit-bld-name"
                  required
                  value={editingBuilding.name}
                  onChange={(e) => setEditingBuilding({ ...editingBuilding, name: e.target.value })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-bld-roof">Roof Height (m)</label>
                <input
                  id="edit-bld-roof"
                  type="number"
                  step="0.5"
                  value={editingBuilding.roofHeight}
                  onChange={(e) => setEditingBuilding({ ...editingBuilding, roofHeight: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1" htmlFor="edit-bld-status">Status</label>
                <select
                  id="edit-bld-status"
                  value={editingBuilding.status}
                  onChange={(e) => setEditingBuilding({ ...editingBuilding, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full border border-slate-300 rounded px-3 py-1.5 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingBuilding(null)}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700"
                >
                  Save Building
                </button>
              </div>
            </form>
          ) : permissions.canManageAssignedSites ? (
            <form onSubmit={handleAddBuilding} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Add Building</h2>
              <div>
                <label className="block text-slate-600 mb-1">Warehouse</label>
                <select value={activeBldWhId} onChange={(e) => setBldWhId(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5">
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Building Code</label>
                <input required value={bldCode} onChange={(e) => setBldCode(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono" placeholder="BLD-C" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Building Name</label>
                <input required value={bldName} onChange={(e) => setBldName(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Roof Height (m)</label>
                <input type="number" step="0.5" value={bldRoof} onChange={(e) => setBldRoof(Number(e.target.value))} className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono" />
              </div>
              <button
                type="submit"
                disabled={submittingBld}
                className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {submittingBld ? (language === 'id' ? 'Menyimpan...' : 'Creating...') : 'Create Building'}
              </button>
            </form>
          ) : null}
        </div>
      )}

      {/* FLOORS TAB */}
      {tab === 'floors' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4" />{' '}
              {language === 'id' ? 'Level Lantai & Batas' : 'Floor Levels & Boundaries'} ({visibleFloors.length})
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">{language === 'id' ? 'Site / Gudang' : 'Site / Warehouse'}</th>
                  <th className="py-2.5 px-4">{language === 'id' ? 'Nama Lantai' : 'Floor Name'}</th>
                  <th className="py-2.5 px-4">{language === 'id' ? 'Tipe' : 'Type'}</th>
                  <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Elevasi' : 'Elevation'}</th>
                  <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Luas Kotor' : 'Gross Area'}</th>
                  <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Titik Sudut' : 'Vertices'}</th>
                  <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Aksi' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleFloors.map((f) => {
                  const b = floorBreakdowns[f.id];
                  const flrSite = sites.find((s) => s.id === f.siteId);
                  const flrWh = warehouses.find((w) => w.id === f.warehouseId);
                  return (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {flrSite?.code || '-'} · {flrWh?.code || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{f.name}</td>
                      <td className="py-2.5 px-4 capitalize text-slate-600">{f.floorType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{f.elevation}m</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b?.grossFloorArea.toLocaleString()} m²</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{f.boundary.length}</td>
                      <td className="py-2.5 px-4 text-right space-x-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFloorId(f.id);
                            setActiveModule('layout_editor');
                          }}
                          className="underline text-slate-700 hover:text-slate-900"
                        >
                          {language === 'id' ? 'Edit Geometri' : 'Edit Geometry'}
                        </button>
                        {(permissions.canEditLayout || permissions.canManageAllSites || permissions.canManageAssignedSites) && (
                          <button
                            type="button"
                            data-testid={`btn-delete-floor-${f.id}`}
                            aria-label={`Delete floor ${f.name}`}
                            onClick={() => {
                              setFlrSavedMsg(null);
                              setFlrError(null);
                              setDeletingFloor(f);
                            }}
                            className="text-red-600 underline hover:text-red-800 inline-flex items-center gap-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{language === 'id' ? 'Hapus' : 'Delete'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            {flrSavedMsg && (
              <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
                {flrSavedMsg}
              </div>
            )}
            {flrError && (
              <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
                {flrError}
              </div>
            )}
          </div>

          {permissions.canEditLayout && (
            <form onSubmit={handleAddFloor} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Add Floor Level</h2>
              <div>
                <label className="block text-slate-600 mb-1">Building</label>
                <select value={activeFlrBldId} onChange={(e) => setFlrBldId(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5">
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Floor Name</label>
                <input required value={flrName} onChange={(e) => setFlrName(e.target.value)} className="w-full border border-slate-300 rounded px-3 py-1.5" placeholder="Upper Storage Level 2" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">Level #</label>
                  <input type="number" value={flrLevel} onChange={(e) => setFlrLevel(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Elev (m)</label>
                  <input type="number" step="0.5" value={flrElev} onChange={(e) => setFlrElev(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Clear H (m)</label>
                  <input type="number" step="0.5" value={flrHeight} onChange={(e) => setFlrHeight(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">Floor Type</label>
                  <select value={flrType} onChange={(e) => setFlrType(e.target.value as Floor['floorType'])} className="w-full border border-slate-300 rounded px-2 py-1.5">
                    <option value="ground">Ground</option>
                    <option value="mezzanine">Mezzanine</option>
                    <option value="upper">Upper</option>
                    <option value="basement">Basement</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Shape Template</label>
                  <select value={flrShape} onChange={(e) => setFlrShape(e.target.value as 'rect' | 'l_shape' | 'u_shape')} className="w-full border border-slate-300 rounded px-2 py-1.5">
                    <option value="rect">Rectangle</option>
                    <option value="l_shape">L-Shape</option>
                    <option value="u_shape">U-Shape</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">Length (m)</label>
                  <input type="number" value={flrLength} onChange={(e) => setFlrLength(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Width (m)</label>
                  <input type="number" value={flrWidth} onChange={(e) => setFlrWidth(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
              </div>
              <button
                type="submit"
                disabled={submittingFlr}
                className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {submittingFlr ? (language === 'id' ? 'Menyimpan...' : 'Creating...') : 'Create Floor'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Delete Site Cascade Confirmation Modal */}
      {deletingSite && deleteCascadePreview && (
        <div
          data-testid="delete-site-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900">
                  {t(language, 'deleteSiteModalTitle')}: {deletingSite.code}
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingSite}
                onClick={() => setDeletingSite(null)}
                aria-label="Close delete site modal"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-700 space-y-2">
              <div className="font-medium text-slate-900">
                {deletingSite.code} · {deletingSite.name}
              </div>
              <p className="text-slate-600 leading-relaxed">{t(language, 'deleteSiteWarning')}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-red-50/70 border border-red-200 rounded-md p-3 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">Warehouses:</span>
                <span className="font-semibold text-slate-900">{deleteCascadePreview.warehouseIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Buildings:</span>
                <span className="font-semibold text-slate-900">{deleteCascadePreview.buildingIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Floors:</span>
                <span className="font-semibold text-slate-900">{deleteCascadePreview.floorIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Layout Objects:</span>
                <span className="font-semibold text-slate-900">{deleteCascadePreview.layoutObjectIds.length}</span>
              </div>
              <div className="flex justify-between col-span-2 pt-1 border-t border-red-200/80">
                <span className="text-slate-600">Customer Allocations:</span>
                <span className="font-semibold text-red-700">{deleteCascadePreview.allocationIds.length}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingSite}
                onClick={() => setDeletingSite(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-site"
                disabled={isDeletingSite}
                onClick={() => void handleConfirmDeleteSite()}
                className="px-4 py-1.5 text-xs font-medium bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingSite ? t(language, 'deletingSite') : t(language, 'confirmDeleteSiteBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Floor Cascade Confirmation Modal */}
      {deletingFloor && deleteFloorCascadePreview && (
        <div
          data-testid="delete-floor-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900">
                  {language === 'id' ? 'Hapus Lantai Permanen' : 'Delete Floor Level'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingFloor}
                onClick={() => setDeletingFloor(null)}
                aria-label="Close delete floor modal"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-700 space-y-2">
              <div className="font-medium text-slate-900">
                {sites.find((s) => s.id === deletingFloor.siteId)?.code || ''} ·{' '}
                {warehouses.find((w) => w.id === deletingFloor.warehouseId)?.code || ''} — {deletingFloor.name} (
                {deletingFloor.elevation}m)
              </div>
              <p className="text-slate-600 leading-relaxed">
                {language === 'id'
                  ? 'Tindakan ini akan menghapus lantai beserta seluruh objek layout, versi tersimpan, dan alokasi pelanggan di lantai ini secara permanen dari aplikasi dan Cloud Firestore.'
                  : 'This will permanently delete this floor along with all layout objects, saved layout versions, and customer allocations on this floor from the app and Cloud Firestore.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-red-50/70 border border-red-200 rounded-md p-3 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Objek Layout:' : 'Layout Objects:'}</span>
                <span className="font-semibold text-slate-900">{deleteFloorCascadePreview.layoutObjectIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Versi Layout:' : 'Layout Versions:'}</span>
                <span className="font-semibold text-slate-900">{deleteFloorCascadePreview.layoutVersionIds.length}</span>
              </div>
              <div className="flex justify-between col-span-2 pt-1 border-t border-red-200/80">
                <span className="text-slate-600">{language === 'id' ? 'Alokasi Pelanggan:' : 'Customer Allocations:'}</span>
                <span className="font-semibold text-red-700">{deleteFloorCascadePreview.allocationIds.length}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingFloor}
                onClick={() => setDeletingFloor(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-floor"
                disabled={isDeletingFloor}
                onClick={() => void handleConfirmDeleteFloor()}
                className="px-4 py-1.5 text-xs font-medium bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isDeletingFloor
                    ? language === 'id'
                      ? 'Menghapus...'
                      : 'Deleting...'
                    : language === 'id'
                      ? 'Hapus Lantai Permanen'
                      : 'Delete Floor Permanently'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Building Cascade Confirmation Modal */}
      {deletingBuilding && deleteBuildingCascadePreview && (
        <div
          data-testid="delete-building-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900">
                  {language === 'id' ? 'Hapus Gedung Permanen' : 'Delete Building'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingBuilding}
                onClick={() => setDeletingBuilding(null)}
                aria-label="Close delete building modal"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-700 space-y-2">
              <div className="font-medium text-slate-900">
                {deletingBuilding.code} · {deletingBuilding.name} (
                {warehouses.find((w) => w.id === deletingBuilding.warehouseId)?.code || '-'})
              </div>
              <p className="text-slate-600 leading-relaxed">
                {language === 'id'
                  ? 'Tindakan ini akan menghapus gedung beserta seluruh lantai, objek layout, dan alokasi di dalamnya secara permanen dari aplikasi dan Cloud Firestore.'
                  : 'This will permanently delete this building along with all floors, layout objects, and customer allocations inside it from the app and Cloud Firestore.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-red-50/70 border border-red-200 rounded-md p-3 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Lantai:' : 'Floors:'}</span>
                <span className="font-semibold text-slate-900">{deleteBuildingCascadePreview.floorIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Objek Layout:' : 'Layout Objects:'}</span>
                <span className="font-semibold text-slate-900">{deleteBuildingCascadePreview.layoutObjectIds.length}</span>
              </div>
              <div className="flex justify-between col-span-2 pt-1 border-t border-red-200/80">
                <span className="text-slate-600">{language === 'id' ? 'Alokasi Pelanggan:' : 'Customer Allocations:'}</span>
                <span className="font-semibold text-red-700">{deleteBuildingCascadePreview.allocationIds.length}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingBuilding}
                onClick={() => setDeletingBuilding(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-building"
                disabled={isDeletingBuilding}
                onClick={() => void handleConfirmDeleteBuilding()}
                className="px-4 py-1.5 text-xs font-medium bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isDeletingBuilding
                    ? language === 'id'
                      ? 'Menghapus...'
                      : 'Deleting...'
                    : language === 'id'
                      ? 'Hapus Gedung Permanen'
                      : 'Delete Building Permanently'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Warehouse Cascade Confirmation Modal */}
      {deletingWarehouse && deleteWarehouseCascadePreview && (
        <div
          data-testid="delete-warehouse-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900">
                  {language === 'id' ? 'Hapus Warehouse Permanen' : 'Delete Warehouse'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingWarehouse}
                onClick={() => setDeletingWarehouse(null)}
                aria-label="Close delete warehouse modal"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-700 space-y-2">
              <div className="font-medium text-slate-900">
                {deletingWarehouse.code} · {deletingWarehouse.name}
              </div>
              <p className="text-slate-600 leading-relaxed">
                {language === 'id'
                  ? 'Tindakan ini akan menghapus warehouse beserta seluruh gedung, lantai, objek layout, dan alokasi di dalamnya secara permanen dari aplikasi dan Cloud Firestore.'
                  : 'This will permanently delete this warehouse along with all buildings, floors, layout objects, and allocations inside it from the app and Cloud Firestore.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-red-50/70 border border-red-200 rounded-md p-3 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Gedung:' : 'Buildings:'}</span>
                <span className="font-semibold text-slate-900">{deleteWarehouseCascadePreview.buildingIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Lantai:' : 'Floors:'}</span>
                <span className="font-semibold text-slate-900">{deleteWarehouseCascadePreview.floorIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Objek Layout:' : 'Layout Objects:'}</span>
                <span className="font-semibold text-slate-900">{deleteWarehouseCascadePreview.layoutObjectIds.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{language === 'id' ? 'Alokasi:' : 'Allocations:'}</span>
                <span className="font-semibold text-red-700">{deleteWarehouseCascadePreview.allocationIds.length}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingWarehouse}
                onClick={() => setDeletingWarehouse(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-warehouse"
                disabled={isDeletingWarehouse}
                onClick={() => void handleConfirmDeleteWarehouse()}
                className="px-4 py-1.5 text-xs font-medium bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isDeletingWarehouse
                    ? language === 'id'
                      ? 'Menghapus...'
                      : 'Deleting...'
                    : language === 'id'
                      ? 'Hapus Warehouse Permanen'
                      : 'Delete Warehouse Permanently'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

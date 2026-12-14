import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FileText,
  Layers,
  List,
  Search,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { resolveScopedFloor } from '../../utils/siteSelection';
import { exportAreaCapacityPdf, exportCsvRows } from '../../utils/exports';
import {
  TraceabilityGroupMode,
  computeTraceabilityTotals,
  filterObjectCalculations,
  getClassificationLabel,
  getObjectTypeLabel,
  groupObjectCalculations,
} from '../../utils/reportGrouping';

export const ReportsView: React.FC<{ mode: 'area' | 'capacity' }> = ({ mode }) => {
  const { language, floors, selectedSiteId, selectedWarehouseId, selectedFloorId, floorBreakdowns, sites, warehouses } = useApp();
  const floor = useMemo(
    () => resolveScopedFloor(floors, selectedSiteId, selectedWarehouseId, selectedFloorId),
    [floors, selectedSiteId, selectedWarehouseId, selectedFloorId]
  );
  const breakdown = floor ? floorBreakdowns[floor.id] : undefined;
  const site = sites.find((s) => s.id === floor?.siteId);
  const wh = warehouses.find((w) => w.id === floor?.warehouseId);

  const [sectionCollapsed, setSectionCollapsed] = useState(false);
  const [groupMode, setGroupMode] = useState<TraceabilityGroupMode>('classification');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');

  // Reset expanded groups cleanly when switching floors or group mode
  useEffect(() => {
    setExpandedGroups({});
  }, [floor?.id, groupMode]);

  const rawRows = breakdown?.objectCalculations ?? [];

  const filteredRows = useMemo(
    () => filterObjectCalculations(rawRows, searchQuery, language),
    [rawRows, searchQuery, language]
  );

  const groupedRows = useMemo(() => {
    if (groupMode === 'flat') return [];
    return groupObjectCalculations(filteredRows, groupMode, language);
  }, [filteredRows, groupMode, language]);

  const flatSortedRows = useMemo(
    () =>
      [...filteredRows].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      ),
    [filteredRows]
  );

  const grandTotals = useMemo(() => computeTraceabilityTotals(filteredRows), [filteredRows]);

  if (!floor || !breakdown) {
    return (
      <div className="p-8 text-sm text-slate-500">
        {language === 'id' ? 'Belum ada kalkulasi lantai.' : 'No floor calculation available.'}
      </div>
    );
  }

  const isId = language === 'id';
  const reportTitle = isId
    ? 'Laporan Kalkulasi Luas & Kapasitas'
    : 'Area & Storage Capacity Report';

  const isSearching = searchQuery.trim().length > 0;
  const allGroupsExpanded =
    groupedRows.length > 0 && groupedRows.every((g) => expandedGroups[g.key]);

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllGroups = () => {
    if (allGroupsExpanded) {
      setExpandedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groupedRows) next[g.key] = true;
      setExpandedGroups(next);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">{reportTitle}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {site?.code} · {wh?.code} · {floor.name} (
            {isId ? 'Elevasi' : 'Elevation'} {floor.elevation}m,{' '}
            {isId ? 'Tinggi Bersih' : 'Clear Height'} {floor.height}m)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportCsvRows(
                `WH360_${mode}_${floor.name.replace(/\s+/g, '_')}.csv`,
                breakdown.objectCalculations
              )
            }
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-md hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isId ? 'Ekspor CSV' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportAreaCapacityPdf({
                title: reportTitle,
                subtitle: `${site?.name} / ${wh?.name} / ${floor.name}`,
                floor,
                breakdown,
              })
            }
            className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isId ? 'Ekspor PDF' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Traceable Breakdown Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">
            {isId
              ? 'Rincian Luas Geometris (Terverifikasi Polygon Union)'
              : 'Geometric Area Breakdown (Polygon Union Verified)'}
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {[
              [
                isId ? 'Luas Lantai Kotor (Batas Bangunan)' : 'Gross Floor Area (Building Boundary)',
                `${breakdown.grossFloorArea.toLocaleString()} m²`,
                'font-semibold text-slate-900',
              ],
              [
                isId
                  ? 'Dikurangi Struktur Bangunan (Kolom, Dinding, Void)'
                  : 'Minus Structural Exclusions (Columns, Walls, Voids)',
                `-${breakdown.structuralExclusionArea.toLocaleString()} m²`,
                'text-red-600',
              ],
              [
                isId
                  ? 'Dikurangi Clearance Kolom & Non-Usable Permanen'
                  : 'Minus Column Clearances & Permanent Non-Usable',
                `-${breakdown.permanentNonUsableArea.toLocaleString()} m²`,
                'text-red-600',
              ],
              [
                isId ? 'Luas Lantai Bersih Siap Pakai (Net Usable)' : 'Equals Net Usable Floor Area',
                `${breakdown.netUsableFloorArea.toLocaleString()} m²`,
                'font-semibold bg-slate-50 text-slate-900',
              ],
              [
                isId
                  ? 'Area Operasional (Kantor, Inbound, Outbound, Staging)'
                  : 'Operational Areas (Office, Inbound, Outbound, Staging)',
                `${breakdown.operationalArea.toLocaleString()} m²`,
                'text-blue-700',
              ],
              [
                isId ? 'Area Lorong & Jalur MHE' : 'Aisle & MHE Route Areas',
                `${breakdown.aisleArea.toLocaleString()} m²`,
                'text-blue-700',
              ],
              [
                isId
                  ? 'Luas Tapak Penyimpanan (SPR, Floor Stack, Nestainer, Shelving, AC)'
                  : 'Storage Footprint (SPR, Floor Stack, Nestainer, Shelving, AC)',
                `${breakdown.storageFootprintArea.toLocaleString()} m²`,
                'text-slate-900',
              ],
              [
                isId ? 'Luas Teralokasi ke Pelanggan' : 'Customer Allocated Area',
                `${breakdown.customerAllocatedArea.toLocaleString()} m²`,
                'text-amber-700',
              ],
              [
                isId ? 'Luas Tersedia Komersial' : 'Commercially Available Area',
                `${breakdown.commerciallyAvailableArea.toLocaleString()} m²`,
                'font-semibold text-emerald-700',
              ],
              [
                isId
                  ? 'Luas Lantai Atas Mezzanine (Level Independen)'
                  : 'Mezzanine Upper Floor Area (Independent Level)',
                `${breakdown.mezzanineUpperArea.toLocaleString()} m²`,
                'text-indigo-700',
              ],
              [
                isId
                  ? 'Total Luas Lantai Gabungan (Ground + Mezzanine)'
                  : 'Combined Total Floor Area (Ground + Mezzanine)',
                `${breakdown.combinedFloorArea.toLocaleString()} m²`,
                'font-semibold text-slate-900',
              ],
            ].map(([label, val, cls]) => (
              <div key={label} className={`flex items-center justify-between px-4 py-2.5 ${cls}`}>
                <span>{label}</span>
                <span className="font-mono tabular-nums">{val}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">
            {isId ? 'Ringkasan Kapasitas & Volume Penyimpanan' : 'Storage Capacity & Volume Summary'}
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {[
              [
                isId ? 'Total Posisi Palet (Semua Sistem)' : 'Total Pallet Positions (All Systems)',
                `${breakdown.totalPP.toLocaleString()} PP`,
              ],
              [isId ? 'Kapasitas Rak SPR' : 'SPR Rack Capacity', `${breakdown.sprPP.toLocaleString()} PP`],
              [
                isId ? 'Kapasitas Floor Stacking' : 'Floor Stacking Capacity',
                `${breakdown.floorStackingPP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Kapasitas Nestainer' : 'Nestainer Capacity',
                `${breakdown.nestainerPP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Kapasitas Mezzanine (Atas & Bawah)' : 'Mezzanine Upper & Under Capacity',
                `${breakdown.mezzaninePP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Posisi Palet Terisi (Occupied)' : 'Occupied Pallet Positions',
                `${breakdown.occupiedPP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Posisi Palet Direservasi (Reserved)' : 'Reserved Pallet Positions',
                `${breakdown.reservedPP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Posisi Palet Diblokir (Blocked)' : 'Blocked Pallet Positions',
                `${breakdown.blockedPP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Posisi Palet Tersedia (Available)' : 'Available Pallet Positions',
                `${breakdown.availablePP.toLocaleString()} PP`,
              ],
              [
                isId ? 'Total Volume Penyimpanan' : 'Total Storage Volume',
                `${breakdown.storageVolumeCbm.toLocaleString()} m³`,
              ],
              [
                isId ? 'Volume Penyimpanan Tersedia' : 'Available Storage Volume',
                `${breakdown.availableVolumeCbm.toLocaleString()} m³`,
              ],
            ].map(([label, val]) => (
              <div key={label} className="flex items-center justify-between px-4 py-2.5">
                <span className="text-slate-700">{label}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Per-Object Traceability Table (Grouped & Collapsible) */}
      <div
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
        data-testid="object-traceability-card"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSectionCollapsed((v) => !v)}
            data-testid="toggle-traceability-section"
            className="flex items-center gap-2 text-left group"
          >
            {sectionCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-900" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 group-hover:text-slate-900" />
            )}
            <div>
              <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                <span>
                  {isId
                    ? 'Rincian Geometri & Kapasitas per Objek'
                    : 'Object-Level Geometry & Capacity Traceability'}
                </span>
                <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded">
                  {rawRows.length} {isId ? 'Objek' : 'Objects'}
                </span>
                {groupMode !== 'flat' && !sectionCollapsed && (
                  <span className="px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                    {groupedRows.length} {isId ? 'Grup' : 'Groups'}
                  </span>
                )}
              </div>
              {sectionCollapsed && (
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {isId ? 'Diminimize · Klik untuk membuka' : 'Minimized · Click to expand'} ·{' '}
                  {grandTotals.footprintArea.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  m² · {grandTotals.totalPP.toLocaleString()} PP ({grandTotals.availablePP.toLocaleString()}{' '}
                  {isId ? 'tersedia' : 'avail'})
                </p>
              )}
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!sectionCollapsed && (
              <>
                {/* Search Box */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isId ? 'Cari nama / tipe objek...' : 'Search name / type...'}
                    data-testid="traceability-search"
                    className="pl-7 pr-6 py-1 text-xs border border-slate-200 rounded-md w-44 sm:w-52 focus:outline-none focus:border-slate-400 bg-slate-50 focus:bg-white"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Group Mode Segmented Switcher */}
                <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setGroupMode('classification')}
                    data-testid="traceability-mode-classification"
                    className={`px-2 py-1 rounded flex items-center gap-1 font-medium transition-colors ${
                      groupMode === 'classification'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>{isId ? 'Grup Kategori' : 'By Category'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupMode('type')}
                    data-testid="traceability-mode-type"
                    className={`px-2 py-1 rounded font-medium transition-colors ${
                      groupMode === 'type'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isId ? 'Grup Tipe' : 'By Type'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupMode('flat')}
                    data-testid="traceability-mode-flat"
                    className={`px-2 py-1 rounded flex items-center gap-1 font-medium transition-colors ${
                      groupMode === 'flat'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-3 h-3" />
                    <span>{isId ? 'Semua' : 'Flat'}</span>
                  </button>
                </div>

                {/* Expand All / Collapse All Groups */}
                {groupMode !== 'flat' && groupedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAllGroups}
                    data-testid="traceability-toggle-all-groups"
                    className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md flex items-center gap-1"
                  >
                    {allGroupsExpanded ? (
                      <>
                        <ChevronsDownUp className="w-3.5 h-3.5" />
                        <span>{isId ? 'Tutup Semua' : 'Collapse All'}</span>
                      </>
                    ) : (
                      <>
                        <ChevronsUpDown className="w-3.5 h-3.5" />
                        <span>{isId ? 'Buka Semua' : 'Expand All'}</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}

            {/* Minimize / Expand Card Button */}
            <button
              type="button"
              onClick={() => setSectionCollapsed((v) => !v)}
              data-testid="btn-minimize-traceability"
              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-md"
            >
              {sectionCollapsed
                ? isId
                  ? 'Tampilkan'
                  : 'Expand'
                : isId
                  ? 'Minimize'
                  : 'Minimize'}
            </button>
          </div>
        </div>

        {!sectionCollapsed && (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4">
                    {groupMode === 'flat'
                      ? isId
                        ? 'Nama Objek'
                        : 'Object Name'
                      : isId
                        ? 'Grup / Nama Objek'
                        : 'Group / Object Name'}
                  </th>
                  <th className="py-2.5 px-4">{isId ? 'Tipe' : 'Type'}</th>
                  <th className="py-2.5 px-4">{isId ? 'Klasifikasi' : 'Classification'}</th>
                  <th className="py-2.5 px-4 text-right">{isId ? 'Luas Tapak (m²)' : 'Footprint (m²)'}</th>
                  <th className="py-2.5 px-4 text-right">{isId ? 'Volume (m³)' : 'Volume (m³)'}</th>
                  <th className="py-2.5 px-4 text-right">{isId ? 'Total PP' : 'Total PP'}</th>
                  <th className="py-2.5 px-4 text-right">{isId ? 'PP Tersedia' : 'Available PP'}</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-slate-400">
                      {isId
                        ? 'Tidak ada objek yang cocok dengan pencarian.'
                        : 'No objects match your search filter.'}
                    </td>
                  </tr>
                ) : groupMode === 'flat' ? (
                  flatSortedRows.map((o) => (
                    <tr key={o.objectId} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-medium text-slate-900">{o.name}</td>
                      <td className="py-2 px-4 text-slate-600">
                        <span className="font-medium text-slate-700">
                          {getObjectTypeLabel(o.objectType, language)}
                        </span>
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                          {o.objectType}
                        </span>
                      </td>
                      <td className="py-2 px-4 text-slate-600">
                        {getClassificationLabel(o.classification, language)}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">
                        {o.footprintArea.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">
                        {o.volumeCbm.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">
                        {o.totalPP.toLocaleString()}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {o.availablePP.toLocaleString()}
                      </td>
                    </tr>
                  ))
                ) : (
                  groupedRows.map((group) => {
                    const isOpen = isSearching || !!expandedGroups[group.key];
                    return (
                      <React.Fragment key={group.key}>
                        <tr
                          onClick={() => toggleGroup(group.key)}
                          data-testid={`traceability-group-${group.key}`}
                          className="bg-slate-50/80 hover:bg-slate-100/90 cursor-pointer select-none transition-colors"
                        >
                          <td className="py-2.5 px-4 font-semibold text-slate-900" colSpan={2}>
                            <div className="flex items-center gap-2">
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              )}
                              <span>{group.label}</span>
                              <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-white border border-slate-200 text-slate-700 rounded">
                                {group.count} {isId ? 'objek' : group.count === 1 ? 'obj' : 'objs'}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-[11px] text-slate-500 truncate max-w-[260px]">
                            {group.subSummary}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {group.footprintArea.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {group.volumeCbm.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {group.totalPP.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {group.availablePP.toLocaleString()}
                          </td>
                        </tr>

                        {isOpen &&
                          group.items.map((o) => (
                            <tr
                              key={o.objectId}
                              data-testid={`traceability-item-${o.objectId}`}
                              className="bg-white hover:bg-slate-50/60"
                            >
                              <td className="py-1.5 pl-10 pr-4 font-medium text-slate-800 border-l-2 border-slate-200">
                                {o.name}
                              </td>
                              <td className="py-1.5 px-4 text-slate-600">
                                <span>{getObjectTypeLabel(o.objectType, language)}</span>
                                <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                  {o.objectType}
                                </span>
                              </td>
                              <td className="py-1.5 px-4 text-slate-500">
                                {getClassificationLabel(o.classification, language)}
                              </td>
                              <td className="py-1.5 px-4 text-right font-mono tabular-nums text-slate-700">
                                {o.footprintArea.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="py-1.5 px-4 text-right font-mono tabular-nums text-slate-700">
                                {o.volumeCbm.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </td>
                              <td className="py-1.5 px-4 text-right font-mono tabular-nums text-slate-700">
                                {o.totalPP.toLocaleString()}
                              </td>
                              <td className="py-1.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                {o.availablePP.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>

              {filteredRows.length > 0 && (
                <tfoot className="bg-slate-100/80 border-t border-slate-200 font-semibold text-slate-900 sticky bottom-0">
                  <tr>
                    <td className="py-2.5 px-4" colSpan={3}>
                      {isId
                        ? `Total (${grandTotals.count} Objek)`
                        : `Total (${grandTotals.count} Objects)`}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {grandTotals.footprintArea.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {grandTotals.volumeCbm.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {grandTotals.totalPP.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {grandTotals.availablePP.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  );
};


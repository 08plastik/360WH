import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { filterByPortfolioSite } from '../../utils/workspaceScope';

export const SpaceAvailabilityView: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    floors,
    floorBreakdowns,
    portfolioSiteFilter,
    setSelectedSiteId,
    setSelectedFloorId,
    setPortfolioSiteFilter,
    setActiveModule,
  } = useApp();

  const rows = useMemo(() => {
    return filterByPortfolioSite(floors, portfolioSiteFilter).map((f) => {
      const s = sites.find((x) => x.id === f.siteId);
      const w = warehouses.find((x) => x.id === f.warehouseId);
      const b = floorBreakdowns[f.id];
      return { floor: f, site: s, warehouse: w, breakdown: b };
    });
  }, [floors, sites, warehouses, floorBreakdowns, portfolioSiteFilter]);

  const totals = rows.reduce(
    (acc, r) => {
      if (!r.breakdown) return acc;
      acc.availArea += r.breakdown.commerciallyAvailableArea;
      acc.availPP += r.breakdown.availablePP;
      acc.availCbm += r.breakdown.availableVolumeCbm;
      acc.nonEligible +=
        r.breakdown.structuralExclusionArea +
        r.breakdown.operationalArea +
        r.breakdown.aisleArea +
        r.breakdown.restrictedArea +
        r.breakdown.blockedArea;
      return acc;
    },
    { availArea: 0, availPP: 0, availCbm: 0, nonEligible: 0 }
  );

  const isId = language === 'id';

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {isId ? 'Ketersediaan Ruang Komersial' : 'Commercial Space Availability Engine'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isId
              ? 'Otomatis mengecualikan kolom struktural, area staging operasional, lorong (aisle), zona terlarang, blok terkunci, dan alokasi pelanggan aktif.'
              : 'Automatically excludes structural columns, operational staging, aisles, restricted zones, blocked blocks, and active customer allocations.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {isId ? 'Luas Tersedia Komersial' : 'Commercially Available Area'}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-emerald-700 tabular-nums">
            {Math.round(totals.availArea).toLocaleString()} m²
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {isId ? 'Posisi Palet Tersedia' : 'Available Pallet Positions'}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-emerald-700 tabular-nums">
            {totals.availPP.toLocaleString()} PP
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {isId ? 'Volume Penyimpanan Tersedia' : 'Available Storage Volume'}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {Math.round(totals.availCbm).toLocaleString()} m³
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {isId ? 'Area Non-Komersial (Ops / Aisle / Struktur)' : 'Excluded (Ops / Aisles / Structural)'}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-600 tabular-nums">
            {Math.round(totals.nonEligible).toLocaleString()} m²
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">{isId ? 'Site / Gudang' : 'Site / Warehouse'}</th>
                <th className="py-2.5 px-4">{isId ? 'Lantai' : 'Floor'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Luas Bersih (m²)' : 'Net Usable (m²)'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Ops & Aisle (m²)' : 'Ops & Aisles (m²)'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Teralokasi (m²)' : 'Allocated (m²)'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Tersedia (m²)' : 'Avail (m²)'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'PP Tersedia' : 'Avail PP'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Volume (m³)' : 'Avail (m³)'}</th>
                <th className="py-2.5 px-4 text-right">{isId ? 'Aksi' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ floor, site, warehouse, breakdown }) => (
                <tr key={floor.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-medium text-slate-900">
                    {site?.code} · {warehouse?.code}
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{floor.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {breakdown?.netUsableFloorArea.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700">
                    {((breakdown?.operationalArea || 0) + (breakdown?.aisleArea || 0)).toFixed(1)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                    {breakdown?.customerAllocatedArea.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                    {breakdown?.commerciallyAvailableArea.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                    {breakdown?.availablePP.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {breakdown?.availableVolumeCbm.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSiteId(floor.siteId);
                        setPortfolioSiteFilter(floor.siteId);
                        setSelectedFloorId(floor.id);
                        setActiveModule('sales');
                      }}
                      className="text-emerald-700 underline hover:text-emerald-900"
                    >
                      {isId ? 'Buat Prospek' : 'Create Opportunity'}
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    {isId ? 'Tidak ada data lantai pada site yang dipilih.' : 'No floors available for the selected site.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

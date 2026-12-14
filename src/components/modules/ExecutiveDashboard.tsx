import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Box, PencilRuler, RotateCcw, TrendingUp } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/translations';
import { computeExecutiveDashboardMetrics } from '../../utils/executiveDashboardMetrics';

const CHART_COLORS = ['#0f172a', '#16a34a', '#2563eb', '#eab308', '#dc2626', '#64748b'];

export const ExecutiveDashboard: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    buildings,
    floors,
    layoutObjects,
    customers,
    allocations,
    salesOpportunities,
    floorBreakdowns,
    permissions,
    portfolioSiteFilter,
    setActiveModule,
    setSelectedSiteId,
    setPortfolioSiteFilter,
  } = useApp();

  const [filterStorageType, setFilterStorageType] = useState<string>('all');
  const [filterCustomer, setFilterCustomer] = useState<string>('all');
  const isSingleSite = portfolioSiteFilter !== 'ALL';

  const kpis = useMemo(
    () =>
      computeExecutiveDashboardMetrics({
        sites,
        warehouses,
        buildings,
        floors,
        objects: layoutObjects,
        floorBreakdowns,
        allocations,
        salesOpportunities,
        customersCountTotal: customers.filter((c) => c.status === 'active').length,
        portfolioSiteFilter,
        filterStorageType,
        filterCustomer,
      }),
    [
      sites,
      warehouses,
      buildings,
      floors,
      layoutObjects,
      floorBreakdowns,
      allocations,
      salesOpportunities,
      customers,
      portfolioSiteFilter,
      filterStorageType,
      filterCustomer,
    ]
  );

  const visibleSites = useMemo(
    () => (isSingleSite ? sites.filter((s) => s.id === portfolioSiteFilter) : sites),
    [sites, isSingleSite, portfolioSiteFilter]
  );

  const siteComparisonData = kpis.siteRows;

  const storageTypeData = [
    { name: 'SPR Rack', value: kpis.sprPP },
    { name: 'Floor Stacking', value: kpis.fsPP },
    { name: 'Nestainer', value: kpis.nestPP },
    { name: 'Mezzanine', value: kpis.mezzPP },
  ].filter((d) => d.value > 0);

  const areaCompositionData = kpis.isFiltered
    ? [
        {
          name: language === 'id' ? 'Jejak Sistem' : 'System Footprint',
          value: Math.round(kpis.filteredFootprintArea),
        },
        {
          name: language === 'id' ? 'Tersedia' : 'Available',
          value: Math.round(kpis.availableArea),
        },
        {
          name: language === 'id' ? 'Terisi' : 'Occupied',
          value: Math.round(kpis.occupiedArea),
        },
        {
          name: language === 'id' ? 'Bersih Gedung' : 'Building Net',
          value: Math.round(kpis.netUsable),
        },
      ]
    : [
        { name: language === 'id' ? 'Penyimpanan' : 'Storage', value: Math.round(kpis.storage) },
        { name: language === 'id' ? 'Operasional' : 'Operational', value: Math.round(kpis.operational) },
        { name: language === 'id' ? 'Lorong' : 'Aisles', value: Math.round(kpis.aisle) },
        { name: language === 'id' ? 'Tersedia' : 'Available', value: Math.round(kpis.availableArea) },
      ].filter((d) => d.value > 0);

  const availableCardLabel = !kpis.isFiltered
    ? t(language, 'commerciallyAvailable')
    : kpis.isCustomerFiltered && !kpis.isStorageFiltered
      ? t(language, 'allocatedSpaceLabel')
      : `${t(language, 'availSpaceFilterLabel')} (${filterStorageType})`;

  const availableCardValue =
    kpis.isFiltered && kpis.isCustomerFiltered && !kpis.isStorageFiltered
      ? Math.round(kpis.filteredFootprintArea)
      : Math.round(kpis.availableArea);

  const selectedCustomerName = useMemo(
    () => (filterCustomer !== 'all' ? customers.find((c) => c.id === filterCustomer)?.name || null : null),
    [customers, filterCustomer]
  );

  const activeFilterSummary = [
    filterStorageType !== 'all' ? filterStorageType : null,
    selectedCustomerName,
  ]
    .filter(Boolean)
    .join(' · ');

  const totalPPCardLabel = kpis.isStorageFiltered
    ? `Total PP (${filterStorageType})`
    : t(language, 'totalPP');

  const utilizationCardLabel = kpis.isStorageFiltered
    ? `${t(language, 'utilization')} (${filterStorageType})`
    : t(language, 'utilization');

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      {/* Header & Quick Workspace Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">{t(language, 'modDashboard')}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t(language, 'tagline')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by Storage Type"
            data-testid="filter-storage-type"
            value={filterStorageType}
            onChange={(e) => setFilterStorageType(e.target.value)}
            className="border border-slate-200 bg-white rounded-md px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">{t(language, 'allStorageTypes')}</option>
            <option value="SPR">SPR</option>
            <option value="Floor Stacking">Floor Stacking</option>
            <option value="Nestainer">Nestainer</option>
            <option value="Steel Shelving">Steel Shelving</option>
            <option value="Mezzanine">Mezzanine</option>
            <option value="AC Room">AC Room</option>
          </select>

          <select
            aria-label="Filter by Customer"
            data-testid="filter-customer"
            value={filterCustomer}
            onChange={(e) => setFilterCustomer(e.target.value)}
            className="border border-slate-200 bg-white rounded-md px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">{t(language, 'allCustomers')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {kpis.isFiltered && (
            <button
              type="button"
              data-testid="btn-reset-dashboard-filters"
              onClick={() => {
                setFilterStorageType('all');
                setFilterCustomer('all');
              }}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-md hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>{t(language, 'resetFilter')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveModule('layout_editor')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <PencilRuler className="w-3.5 h-3.5 shrink-0" />
            <span>{t(language, 'open2DEditor')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('viewer_2d')}
            className="px-3 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>{t(language, 'open2DViewer')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('viewer_3d')}
            className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-md hover:bg-emerald-700 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5 shrink-0" />
            <span>{t(language, 'open3DViewer')}</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div data-testid="kpi-sites" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 truncate">{t(language, 'sitesWarehouses')}</div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {kpis.isFiltered
              ? `${kpis.matchedSitesCount} / ${kpis.matchedWarehousesCount}`
              : `${kpis.totalSitesInScope} / ${kpis.totalWarehousesInScope}`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpis.isFiltered
              ? language === 'id'
                ? `Dari ${kpis.totalSitesInScope} site · ${kpis.floorCount} lantai`
                : `Of ${kpis.totalSitesInScope} sites · ${kpis.floorCount} floors`
              : `${kpis.buildingCount} ${language === 'id' ? 'gedung' : 'buildings'} · ${kpis.floorCount} ${language === 'id' ? 'lantai' : 'floors'}`}
          </div>
        </div>

        <div data-testid="kpi-gross" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 truncate">{t(language, 'grossFloorArea')}</div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {Math.round(kpis.gross).toLocaleString()} <span className="text-sm font-normal text-slate-500">m²</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpis.isFiltered
              ? `${t(language, 'filteredFootprintLabel')}: ${Math.round(kpis.filteredFootprintArea).toLocaleString()} m²`
              : `Net Usable: ${Math.round(kpis.netUsable).toLocaleString()} m²`}
          </div>
        </div>

        <div data-testid="kpi-available" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 truncate" title={availableCardLabel}>
            {availableCardLabel}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-emerald-700 tabular-nums">
            {availableCardValue.toLocaleString()} <span className="text-sm font-normal">m²</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpis.isFiltered
              ? `Footprint: ${Math.round(kpis.filteredFootprintArea).toLocaleString()} m² · Vol: ${Math.round(kpis.availCbm).toLocaleString()} m³`
              : `Avail Vol: ${Math.round(kpis.availCbm).toLocaleString()} m³`}
          </div>
        </div>

        <div data-testid="kpi-total-pp" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 truncate" title={totalPPCardLabel}>
            {totalPPCardLabel}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {kpis.totalPP.toLocaleString()} <span className="text-sm font-normal text-slate-500">PP</span>
          </div>
          <div className="mt-1 text-[11px] text-emerald-700 tabular-nums">
            {kpis.isFiltered && kpis.totalPP === 0 && kpis.filteredFootprintArea > 0
              ? `Vol: ${Math.round(kpis.totalCbm).toLocaleString()} m³`
              : `Available: ${kpis.availablePP.toLocaleString()} PP`}
          </div>
        </div>

        <div data-testid="kpi-utilization" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 truncate" title={utilizationCardLabel}>
            {utilizationCardLabel}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {kpis.utilizationPct.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpis.isFiltered && kpis.totalPP === 0 && kpis.filteredFootprintArea > 0
              ? `Occupied: ${Math.round(kpis.occupiedArea).toLocaleString()} m²`
              : `Occupied: ${kpis.occupiedPP.toLocaleString()} PP`}
          </div>
        </div>

        <div data-testid="kpi-revenue" className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 whitespace-nowrap truncate">
            {permissions.canViewInternalRatesAndRevenue ? t(language, 'revenuePipeline') : t(language, 'allCustomers')}
          </div>
          <div className="mt-1 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {permissions.canViewInternalRatesAndRevenue
              ? `IDR ${((kpis.contractedMonthlyRevenue + kpis.pipelinePotential) / 1_000_000).toFixed(1)}M`
              : `${kpis.customerCount} Customers`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {permissions.canViewInternalRatesAndRevenue
              ? `${t(language, 'contractedLabel')}: IDR ${(kpis.contractedMonthlyRevenue / 1_000_000).toFixed(1)}M · Pipeline: IDR ${(kpis.pipelinePotential / 1_000_000).toFixed(1)}M`
              : `${kpis.activeAllocationCount} ${language === 'id' ? 'Alokasi Aktif' : 'Active Allocations'}`}
          </div>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Site Comparison Bar Chart */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t(language, 'multiSiteComparison')}</h2>
              <p className="text-xs text-slate-500">
                {kpis.isFiltered
                  ? `${t(language, 'multiSiteComparisonSub')} · ${activeFilterSummary}`
                  : t(language, 'multiSiteComparisonSub')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveModule('area_report')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 flex items-center gap-1"
            >
              <span>{t(language, 'areaReportBtn')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-72 min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={240}>
              <BarChart data={siteComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Gross_m2" name={t(language, 'colGross')} fill="#0f172a" radius={[3, 3, 0, 0]} />
                <Bar
                  dataKey={kpis.isFiltered ? 'Footprint_m2' : 'NetUsable_m2'}
                  name={kpis.isFiltered ? t(language, 'filteredFootprintLabel') : t(language, 'colNetUsable')}
                  fill="#2563eb"
                  radius={[3, 3, 0, 0]}
                />
                <Bar dataKey="Available_m2" name={t(language, 'colAvailSpace')} fill="#16a34a" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Storage Type Capacity Pie */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">{t(language, 'capacityByStorage')}</h2>
            <p className="text-xs text-slate-500">{t(language, 'capacityByStorageSub')}</p>
          </div>
          <div className="h-56 min-w-0 flex items-center justify-center">
            {storageTypeData.length === 0 ? (
              <div className="text-xs text-slate-500 text-center px-4">
                {t(language, 'noPalletPositionsForFilter')}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                <PieChart>
                  <Pie data={storageTypeData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78} innerRadius={44}>
                    {storageTypeData.map((_, idx) => (
                      <Cell key={`cell-${idx}`} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
            {areaCompositionData.map((item) => (
              <div key={item.name} className="flex justify-between gap-2">
                <span className="text-slate-500 truncate">{item.name}</span>
                <span className="font-mono tabular-nums font-medium shrink-0">{item.value.toLocaleString()} m²</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Site Matrix Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">{t(language, 'sitePortfolioMatrix')}</h2>
          <button
            type="button"
            onClick={() => setActiveModule('facilities')}
            className="text-xs font-medium text-emerald-700 hover:text-emerald-800 flex items-center gap-1"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{t(language, 'manageSitesPics')}</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-medium">{t(language, 'colCode')}</th>
                <th className="py-2.5 px-4 font-medium">{t(language, 'colSiteName')}</th>
                <th className="py-2.5 px-4 font-medium">{t(language, 'colSitePic')}</th>
                <th className="py-2.5 px-4 font-medium text-right">{t(language, 'colGross')}</th>
                <th className="py-2.5 px-4 font-medium text-right">
                  {kpis.isFiltered ? t(language, 'filteredFootprintLabel') : t(language, 'colNetUsable')}
                </th>
                <th className="py-2.5 px-4 font-medium text-right">{t(language, 'colAvailSpace')}</th>
                <th className="py-2.5 px-4 font-medium text-right">{t(language, 'colTotalPP')}</th>
                <th className="py-2.5 px-4 font-medium text-right">{t(language, 'colAvailPP')}</th>
                <th className="py-2.5 px-4 font-medium text-right">{t(language, 'colAction')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSites.map((s) => {
                const row = siteComparisonData.find((d) => d.siteId === s.id);
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{s.code}</td>
                    <td className="py-2.5 px-4 text-slate-800">{s.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.picName}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row?.Gross_m2.toLocaleString() || 0}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {kpis.isFiltered
                        ? row?.Footprint_m2.toLocaleString() || 0
                        : row?.NetUsable_m2.toLocaleString() || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {row?.Available_m2.toLocaleString() || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row?.TotalPP.toLocaleString() || 0}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {row?.AvailablePP.toLocaleString() || 0}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSiteId(s.id);
                          setPortfolioSiteFilter(s.id);
                          setActiveModule('layout_editor');
                        }}
                        className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                      >
                        {t(language, 'inspectLayout')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

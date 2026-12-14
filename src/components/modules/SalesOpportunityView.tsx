import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, FlaskConical, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/translations';
import { BillingMethod, OpportunityStage, SalesOpportunity, StorageType } from '../../types/warehouse';
import { filterByPortfolioSite } from '../../utils/workspaceScope';

const STAGES: OpportunityStage[] = ['lead', 'prospecting', 'proposal', 'negotiation', 'reserved', 'won', 'lost'];

export const SalesOpportunityView: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    floors,
    salesOpportunities,
    portfolioSiteFilter,
    permissions,
    upsertSalesOpportunity,
    deleteSalesOpportunity,
    createSimulationFromLiveFloor,
    setSelectedSimulationId,
    setActiveModule,
  } = useApp();

  // New Opportunity form state
  const [prospectName, setProspectName] = useState('');
  const [siteId, setSiteId] = useState(
    portfolioSiteFilter !== 'ALL' ? portfolioSiteFilter : sites[0]?.id || ''
  );
  const [storageType, setStorageType] = useState<StorageType>('SPR');
  const [proposedCapacity, setProposedCapacity] = useState(120);

  useEffect(() => {
    if (portfolioSiteFilter !== 'ALL') {
      setSiteId(portfolioSiteFilter);
    }
  }, [portfolioSiteFilter]);

  const scopedOpportunities = useMemo(
    () => filterByPortfolioSite(salesOpportunities, portfolioSiteFilter),
    [salesOpportunities, portfolioSiteFilter]
  );
  const [billingMethod, setBillingMethod] = useState<BillingMethod>('PP');
  const [estimatedRate, setEstimatedRate] = useState(130000);
  const [stage, setStage] = useState<OpportunityStage>('proposal');
  const [salesPic, setSalesPic] = useState('');
  const [targetStart, setTargetStart] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  // Edit / Delete Opportunity state
  const [editingOpp, setEditingOpp] = useState<SalesOpportunity | null>(null);
  const [deletingOpp, setDeletingOpp] = useState<SalesOpportunity | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const computeEstimatedRevenue = (method: BillingMethod, cap: number, rate: number): number => {
    const safeCap = Math.max(0, Number(cap) || 0);
    const safeRate = Math.max(0, Number(rate) || 0);
    return method === 'fixed' ? safeRate : Math.round(safeCap * safeRate);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prospectName.trim()) return;
    const effectiveSiteId = siteId || sites[0]?.id || '';
    const wh = warehouses.find((w) => w.siteId === effectiveSiteId) || warehouses[0];
    const estRev = computeEstimatedRevenue(billingMethod, proposedCapacity, estimatedRate);
    const opp: SalesOpportunity = {
      id: `opp-${Date.now().toString(36)}`,
      prospectName: prospectName.trim(),
      siteId: effectiveSiteId,
      warehouseId: wh?.id || '',
      storageType,
      proposedCapacity: Math.max(0, Number(proposedCapacity) || 0),
      billingMethod,
      estimatedRate: Math.max(0, Number(estimatedRate) || 0),
      estimatedMonthlyRevenue: estRev,
      stage,
      salesPic: salesPic.trim() || 'Sales Team',
      targetStart: targetStart || new Date().toISOString().slice(0, 10),
      notes: notes.trim() || 'Estimated commercial proposal',
    };
    try {
      await upsertSalesOpportunity(opp);
      setStatusMsg(
        language === 'id'
          ? `Prospek "${opp.prospectName}" berhasil ditambahkan.`
          : `Opportunity "${opp.prospectName}" added.`
      );
      setProspectName('');
      setSalesPic('');
      setNotes('');
    } catch {
      setStatusMsg(
        language === 'id'
          ? `Prospek "${opp.prospectName}" tersimpan lokal dan menunggu sinkronisasi Cloud.`
          : `Opportunity "${opp.prospectName}" saved locally and pending Cloud sync.`
      );
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOpp || !editingOpp.prospectName.trim()) return;
    const wh =
      warehouses.find((w) => w.id === editingOpp.warehouseId && w.siteId === editingOpp.siteId) ||
      warehouses.find((w) => w.siteId === editingOpp.siteId) ||
      warehouses[0];
    const estRev = computeEstimatedRevenue(
      editingOpp.billingMethod,
      editingOpp.proposedCapacity,
      editingOpp.estimatedRate
    );
    const updated: SalesOpportunity = {
      ...editingOpp,
      prospectName: editingOpp.prospectName.trim(),
      warehouseId: wh?.id || editingOpp.warehouseId,
      proposedCapacity: Math.max(0, Number(editingOpp.proposedCapacity) || 0),
      estimatedRate: Math.max(0, Number(editingOpp.estimatedRate) || 0),
      estimatedMonthlyRevenue: estRev,
      salesPic: editingOpp.salesPic.trim() || 'Sales Team',
      targetStart: editingOpp.targetStart || new Date().toISOString().slice(0, 10),
      notes: editingOpp.notes.trim(),
    };
    try {
      await upsertSalesOpportunity(updated);
      setStatusMsg(
        language === 'id'
          ? `Prospek "${updated.prospectName}" berhasil diperbarui.`
          : `Opportunity "${updated.prospectName}" updated.`
      );
    } catch {
      setStatusMsg(
        language === 'id'
          ? `Perubahan "${updated.prospectName}" tersimpan lokal dan menunggu sinkronisasi Cloud.`
          : `Updates to "${updated.prospectName}" kept locally pending Cloud sync.`
      );
    } finally {
      setEditingOpp(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingOpp) return;
    setDeleteBusy(true);
    try {
      const target = deletingOpp;
      await deleteSalesOpportunity(target.id);
      if (editingOpp?.id === target.id) {
        setEditingOpp(null);
      }
      setDeletingOpp(null);
      setStatusMsg(
        language === 'id'
          ? `Prospek "${target.prospectName}" telah dihapus.`
          : `Opportunity "${target.prospectName}" deleted.`
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const stageChart = useMemo(() => {
    return STAGES.map((st) => ({
      stage: st,
      EstimatedRevenueM: Math.round(
        scopedOpportunities
          .filter((o) => o.stage === st)
          .reduce((sum, o) => sum + o.estimatedMonthlyRevenue, 0) / 1_000_000
      ),
    }));
  }, [scopedOpportunities]);

  const totalEstimated = scopedOpportunities
    .filter((o) => o.stage !== 'lost')
    .reduce((sum, o) => sum + o.estimatedMonthlyRevenue, 0);

  const handleSimulateOpportunity = async (opp: SalesOpportunity) => {
    const targetFloor =
      floors.find((f) => f.warehouseId === opp.warehouseId) ||
      floors.find((f) => f.siteId === opp.siteId) ||
      floors[0];
    if (!targetFloor) {
      setStatusMsg(
        language === 'id'
          ? 'Site ini belum memiliki lantai aktif untuk disimulasikan.'
          : 'This site does not have an active floor to simulate yet.'
      );
      return;
    }
    const siteCode = sites.find((s) => s.id === opp.siteId)?.code || 'SITE';
    const sim = await createSimulationFromLiveFloor({
      floorId: targetFloor.id,
      name: `${siteCode} · ${opp.prospectName}`,
      prospectName: opp.prospectName,
      targetPeriod: opp.targetStart ? opp.targetStart.slice(0, 7) : '2027 Q1',
      notes: opp.notes || `${opp.storageType} (${opp.proposedCapacity.toLocaleString()} ${opp.billingMethod})`,
      linkedOpportunityId: opp.id,
    });
    setSelectedSimulationId(sim.id);
    setActiveModule('layout_simulator');
  };

  const showActionCol = permissions.canManageSales || permissions.canManageSimulations;

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">{t(language, 'salesTitle')}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t(language, 'salesSubtitle')}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-4 py-2 text-right">
          <div className="text-[11px] text-slate-500">{t(language, 'salesTotalPipeline')}</div>
          <div
            data-testid="sales-total-pipeline"
            className="text-lg font-display font-bold text-emerald-700 tabular-nums"
          >
            IDR {totalEstimated.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">{t(language, 'salesChartTitle')}</h2>
          <div className="h-56 min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
              <BarChart data={stageChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar
                  dataKey="EstimatedRevenueM"
                  name={language === 'id' ? 'Est. Pendapatan Bulanan (Juta IDR)' : 'Est. Monthly Revenue (IDR M)'}
                  fill="#0f172a"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {permissions.canManageSales && editingOpp ? (
          <form
            data-testid="edit-opportunity-form"
            onSubmit={handleSaveEdit}
            className="bg-white border border-blue-300 rounded-lg p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Pencil className="w-4 h-4 text-blue-600" /> {t(language, 'salesEditTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setEditingOpp(null)}
                aria-label="Cancel edit opportunity"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-name">
                {language === 'id' ? 'Nama Prospek / Perusahaan' : 'Prospect Company Name'}
              </label>
              <input
                id="edit-opp-name"
                data-testid="edit-opp-name"
                required
                value={editingOpp.prospectName}
                onChange={(e) => setEditingOpp({ ...editingOpp, prospectName: e.target.value })}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-site">
                  Site
                </label>
                <select
                  id="edit-opp-site"
                  value={editingOpp.siteId}
                  onChange={(e) => {
                    const nextSiteId = e.target.value;
                    const wh = warehouses.find((w) => w.siteId === nextSiteId) || warehouses[0];
                    setEditingOpp({
                      ...editingOpp,
                      siteId: nextSiteId,
                      warehouseId: wh?.id || editingOpp.warehouseId,
                    });
                  }}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-storage">
                  {language === 'id' ? 'Penyimpanan' : 'Storage'}
                </label>
                <select
                  id="edit-opp-storage"
                  value={editingOpp.storageType}
                  onChange={(e) =>
                    setEditingOpp({ ...editingOpp, storageType: e.target.value as StorageType })
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  <option value="SPR">SPR</option>
                  <option value="Floor Stacking">Floor Stacking</option>
                  <option value="Mezzanine">Mezzanine</option>
                  <option value="Nestainer">Nestainer</option>
                  <option value="Steel Shelving">Steel Shelving</option>
                  <option value="AC Room">AC Room</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-cap">
                  {language === 'id' ? 'Kapasitas' : 'Proposed Cap'}
                </label>
                <input
                  id="edit-opp-cap"
                  data-testid="edit-opp-cap"
                  type="number"
                  min={0}
                  value={editingOpp.proposedCapacity}
                  onChange={(e) =>
                    setEditingOpp({ ...editingOpp, proposedCapacity: Number(e.target.value) })
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-method">
                  {language === 'id' ? 'Metode' : 'Method'}
                </label>
                <select
                  id="edit-opp-method"
                  value={editingOpp.billingMethod}
                  onChange={(e) =>
                    setEditingOpp({ ...editingOpp, billingMethod: e.target.value as BillingMethod })
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  <option value="PP">PP</option>
                  <option value="m2">m²</option>
                  <option value="m3">m³</option>
                  <option value="fixed">Fixed</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-rate">
                  {language === 'id' ? 'Est. Tarif' : 'Est. Rate'}
                </label>
                <input
                  id="edit-opp-rate"
                  data-testid="edit-opp-rate"
                  type="number"
                  min={0}
                  value={editingOpp.estimatedRate}
                  onChange={(e) =>
                    setEditingOpp({ ...editingOpp, estimatedRate: Number(e.target.value) })
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-stage">
                  {language === 'id' ? 'Tahap' : 'Stage'}
                </label>
                <select
                  id="edit-opp-stage"
                  value={editingOpp.stage}
                  onChange={(e) =>
                    setEditingOpp({ ...editingOpp, stage: e.target.value as OpportunityStage })
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1.5 capitalize bg-white"
                >
                  {STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5" htmlFor="edit-opp-pic">
                  Sales PIC
                </label>
                <input
                  id="edit-opp-pic"
                  data-testid="edit-opp-pic"
                  value={editingOpp.salesPic}
                  onChange={(e) => setEditingOpp({ ...editingOpp, salesPic: e.target.value })}
                  className="w-full border border-slate-300 rounded px-2 py-1.5"
                />
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-500">
                {language === 'id' ? 'Est. Bulanan' : 'Est. Monthly'}
              </span>
              <span className="font-semibold text-emerald-700">
                IDR{' '}
                {computeEstimatedRevenue(
                  editingOpp.billingMethod,
                  editingOpp.proposedCapacity,
                  editingOpp.estimatedRate
                ).toLocaleString()}
              </span>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingOpp(null)}
                className="flex-1 py-2 border border-slate-300 text-slate-700 rounded font-medium hover:bg-slate-50"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="submit"
                data-testid="btn-save-edit-opportunity"
                className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700"
              >
                {t(language, 'salesUpdateBtn')}
              </button>
            </div>
          </form>
        ) : permissions.canManageSales ? (
          <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> {t(language, 'salesNewTitle')}
            </h2>
            <input
              required
              value={prospectName}
              onChange={(e) => setProspectName(e.target.value)}
              placeholder={language === 'id' ? 'Nama Perusahaan Prospek' : 'Prospect Company Name'}
              className="w-full border border-slate-300 rounded px-3 py-1.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="border border-slate-300 rounded px-2 py-1.5 bg-white"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
              <select
                value={storageType}
                onChange={(e) => setStorageType(e.target.value as StorageType)}
                className="border border-slate-300 rounded px-2 py-1.5 bg-white"
              >
                <option value="SPR">SPR</option>
                <option value="Floor Stacking">Floor Stacking</option>
                <option value="Mezzanine">Mezzanine</option>
                <option value="Nestainer">Nestainer</option>
                <option value="Steel Shelving">Steel Shelving</option>
                <option value="AC Room">AC Room</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500">
                  {language === 'id' ? 'Kapasitas' : 'Proposed Cap'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={proposedCapacity}
                  onChange={(e) => setProposedCapacity(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500">
                  {language === 'id' ? 'Metode' : 'Method'}
                </label>
                <select
                  value={billingMethod}
                  onChange={(e) => setBillingMethod(e.target.value as BillingMethod)}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  <option value="PP">PP</option>
                  <option value="m2">m²</option>
                  <option value="m3">m³</option>
                  <option value="fixed">Fixed</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-500">
                  {language === 'id' ? 'Est. Tarif' : 'Est. Rate'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={estimatedRate}
                  onChange={(e) => setEstimatedRate(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as OpportunityStage)}
                className="border border-slate-300 rounded px-2 py-1.5 capitalize bg-white"
              >
                {STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                value={salesPic}
                onChange={(e) => setSalesPic(e.target.value)}
                placeholder="Sales PIC"
                className="border border-slate-300 rounded px-2 py-1.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={targetStart}
                onChange={(e) => setTargetStart(e.target.value)}
                className="border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px]"
              />
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={language === 'id' ? 'Catatan (opsional)' : 'Notes (optional)'}
                className="border border-slate-300 rounded px-2 py-1.5"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800"
            >
              {t(language, 'salesAddBtn')}
            </button>
          </form>
        ) : null}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">{language === 'id' ? 'Prospek' : 'Prospect'}</th>
                <th className="py-2.5 px-4">Site</th>
                <th className="py-2.5 px-4">{language === 'id' ? 'Penyimpanan' : 'Storage'}</th>
                <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Kapasitas' : 'Proposed Cap'}</th>
                <th className="py-2.5 px-4 text-right">
                  {language === 'id' ? 'Est. Pendapatan Bulanan' : 'Est. Monthly Revenue (Estimated)'}
                </th>
                <th className="py-2.5 px-4">{language === 'id' ? 'Tahap' : 'Stage'}</th>
                <th className="py-2.5 px-4">Sales PIC</th>
                {showActionCol && (
                  <th className="py-2.5 px-4 text-right">{t(language, 'colAction')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedOpportunities.map((o) => {
                const isEditing = editingOpp?.id === o.id;
                return (
                  <tr
                    key={o.id}
                    data-testid={`opp-row-${o.id}`}
                    className={isEditing ? 'bg-blue-50/50' : 'hover:bg-slate-50'}
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      <div>{o.prospectName}</div>
                      {o.notes && (
                        <div className="text-[10px] text-slate-400 truncate max-w-[220px]">{o.notes}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">{sites.find((s) => s.id === o.siteId)?.code}</td>
                    <td className="py-2.5 px-4">{o.storageType}</td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {o.proposedCapacity.toLocaleString()} {o.billingMethod}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-700">
                      IDR {o.estimatedMonthlyRevenue.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <select
                        disabled={!permissions.canManageSales}
                        aria-label={`Stage for ${o.prospectName}`}
                        value={o.stage}
                        onChange={(e) =>
                          void upsertSalesOpportunity({
                            ...o,
                            stage: e.target.value as OpportunityStage,
                          }).catch(() => {})
                        }
                        className="border border-slate-200 rounded px-2 py-1 capitalize text-xs bg-white"
                      >
                        {STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{o.salesPic}</td>
                    {showActionCol && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {permissions.canManageSimulations && (
                            <button
                              type="button"
                              data-testid={`btn-simulate-opp-${o.id}`}
                              aria-label={`Simulate opportunity ${o.prospectName}`}
                              onClick={() => void handleSimulateOpportunity(o)}
                              className="text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-1 font-medium"
                            >
                              <FlaskConical className="w-3 h-3" />
                              {t(language, 'btnSimulateOpp')}
                            </button>
                          )}
                          {permissions.canManageSales && (
                            <>
                              <button
                                type="button"
                                data-testid={`btn-edit-opp-${o.id}`}
                                aria-label={`Edit opportunity ${o.prospectName}`}
                                onClick={() => {
                                  setStatusMsg(null);
                                  setEditingOpp({ ...o });
                                }}
                                className="text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 font-medium"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                data-testid={`btn-delete-opp-${o.id}`}
                                aria-label={`Delete opportunity ${o.prospectName}`}
                                onClick={() => {
                                  setStatusMsg(null);
                                  setDeletingOpp(o);
                                }}
                                className="text-red-600 hover:text-red-800 inline-flex items-center gap-1 font-medium"
                              >
                                <Trash2 className="w-3 h-3" />
                                {t(language, 'btnDeleteCustomer')}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {scopedOpportunities.length === 0 && (
                <tr>
                  <td
                    colSpan={showActionCol ? 8 : 7}
                    className="py-8 text-center text-slate-400"
                  >
                    {language === 'id'
                      ? 'Belum ada data prospek sales untuk site ini.'
                      : 'No sales opportunities recorded for this site.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {statusMsg && (
          <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Delete Sales Opportunity Confirmation Modal */}
      {deletingOpp && (
        <div
          data-testid="delete-opportunity-modal"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {t(language, 'salesDeleteModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeletingOpp(null)}
                aria-label="Close delete opportunity dialog"
                className="p-1 rounded hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-red-50 border border-red-200 rounded p-3 space-y-1">
              <div className="font-semibold text-red-900">
                {deletingOpp.prospectName} · {sites.find((s) => s.id === deletingOpp.siteId)?.code}
              </div>
              <div className="font-mono text-[11px] text-red-800">
                {deletingOpp.storageType} · {deletingOpp.proposedCapacity.toLocaleString()}{' '}
                {deletingOpp.billingMethod} · IDR {deletingOpp.estimatedMonthlyRevenue.toLocaleString()}/mo
              </div>
              <p className="text-[11px] text-red-800 pt-1 leading-relaxed">
                {t(language, 'salesDeleteWarning')}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeletingOpp(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded hover:bg-slate-50 font-medium"
              >
                {t(language, 'btnCancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-opportunity-btn"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="px-3 py-1.5 bg-red-600 text-white rounded hover:bg-red-700 font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deleteBusy
                    ? t(language, 'deletingCustomer')
                    : t(language, 'confirmDeleteOpportunityBtn')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

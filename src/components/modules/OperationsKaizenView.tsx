import React, { useEffect, useMemo, useState } from 'react';
import { Plus, TrendingUp, Wrench } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { KaizenProject } from '../../types/warehouse';

export const OperationsKaizenView: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    floors,
    selectedSiteId,
    selectedWarehouseId,
    selectedFloorId,
    floorBreakdowns,
    operationalUpdates,
    kaizenProjects,
    permissions,
    addOperationalUpdate,
    upsertKaizenProject,
  } = useApp();

  const [tab, setTab] = useState<'operations' | 'kaizen'>('operations');
  const activeBreakdown = floorBreakdowns[selectedFloorId];
  const activeSite = sites.find((s) => s.id === selectedSiteId);
  const activeFloor = floors.find((f) => f.id === selectedFloorId);

  // Ops form synced to real calculated floor breakdown
  const [occPP, setOccPP] = useState(() => Math.round(activeBreakdown?.occupiedPP ?? 0));
  const [occSqm, setOccSqm] = useState(() =>
    Math.round(activeBreakdown?.customerAllocatedArea ?? activeBreakdown?.storageFootprintArea ?? 0)
  );
  const [occCbm, setOccCbm] = useState(() => Math.round(activeBreakdown?.storageVolumeCbm ?? 0));
  const [inboundPallets, setInboundPallets] = useState(0);
  const [outboundPallets, setOutboundPallets] = useState(0);
  const [opsNotes, setOpsNotes] = useState('');

  useEffect(() => {
    if (!activeBreakdown) return;
    setOccPP(Math.round(activeBreakdown.occupiedPP));
    setOccSqm(
      Math.round(activeBreakdown.customerAllocatedArea || activeBreakdown.storageFootprintArea)
    );
    setOccCbm(Math.round(activeBreakdown.storageVolumeCbm));
  }, [
    selectedFloorId,
    activeBreakdown?.occupiedPP,
    activeBreakdown?.customerAllocatedArea,
    activeBreakdown?.storageFootprintArea,
    activeBreakdown?.storageVolumeCbm,
  ]);

  // Kaizen form
  const [kzTitle, setKzTitle] = useState('');
  const [kzProblem, setKzProblem] = useState('');
  const [kzImprovement, setKzImprovement] = useState('');
  const [kzImpactPP, setKzImpactPP] = useState(80);
  const [kzImpactSqm, setKzImpactSqm] = useState(120);
  const [kzImpactRev, setKzImpactRev] = useState(15000000);

  const siteOpsUpdates = useMemo(
    () => operationalUpdates.filter((op) => !selectedSiteId || op.siteId === selectedSiteId),
    [operationalUpdates, selectedSiteId]
  );

  const siteKaizenProjects = useMemo(
    () => kaizenProjects.filter((kz) => !selectedSiteId || kz.siteId === selectedSiteId),
    [kaizenProjects, selectedSiteId]
  );

  const handleLogOps = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addOperationalUpdate({
        siteId: selectedSiteId,
        warehouseId: selectedWarehouseId,
        floorId: selectedFloorId,
        date: new Date().toISOString().slice(0, 10),
        occupiedPP: occPP,
        occupiedSqm: occSqm,
        occupiedCbm: occCbm,
        inboundPallets,
        outboundPallets,
        updatedBy: 'Warehouse Operations',
        notes:
          opsNotes.trim() ||
          (language === 'id'
            ? 'Log rutin okupansi & throughput harian'
            : 'Routine daily occupancy & throughput log'),
      });
      setOpsNotes('');
    } catch {
      // Cloud sync error surfaced globally in AppContext while keeping local entry
    }
  };

  const handleAddKaizen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kzTitle.trim()) return;
    const kz: KaizenProject = {
      id: `kz-${Date.now().toString(36)}`,
      code: `KZ-${activeSite?.code || 'WH'}-${kaizenProjects.length + 1}`,
      siteId: selectedSiteId,
      warehouseId: selectedWarehouseId,
      title: kzTitle.trim(),
      problem: kzProblem.trim(),
      currentLayoutNote: activeFloor?.name || 'Current floor configuration',
      proposedLayoutNote: kzImprovement.trim(),
      improvement: kzImprovement.trim(),
      capacityImpactPP: kzImpactPP,
      areaImpactSqm: kzImpactSqm,
      revenueImpactMonthly: kzImpactRev,
      picName: 'Warehouse PIC',
      status: 'proposed',
      date: new Date().toISOString().slice(0, 10),
    };
    try {
      await upsertKaizenProject(kz);
      setKzTitle('');
      setKzProblem('');
      setKzImprovement('');
    } catch {
      // Cloud sync error surfaced globally while keeping local Kaizen proposal
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {language === 'id'
              ? 'Monitoring Operasional & Optimasi Kaizen'
              : 'Warehouse Operational Monitoring & Kaizen Optimization'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeSite?.code} · {activeFloor?.name} —{' '}
            {language === 'id'
              ? 'Catat log okupansi aktual sesuai lantai aktif atau ajukan usulan Kaizen konversi area kosong.'
              : 'Log daily occupancy & throughput synced to the active floor or propose layout Kaizen initiatives.'}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('operations')}
            className={`px-3 py-1.5 rounded-md ${tab === 'operations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {language === 'id' ? 'Log Operasional' : 'Operational Updates'} ({siteOpsUpdates.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('kaizen')}
            className={`px-3 py-1.5 rounded-md ${tab === 'kaizen' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {language === 'id' ? 'Usulan Kaizen' : 'Kaizen Proposals'} ({siteKaizenProjects.length})
          </button>
        </div>
      </div>

      {tab === 'operations' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm flex items-center gap-2">
              <Wrench className="w-4 h-4" />{' '}
              {language === 'id'
                ? `Riwayat Log Operasional (${activeSite?.code || 'Site'})`
                : `Operational Log History (${activeSite?.code || 'Site'})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Tanggal' : 'Date'}</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Lantai' : 'Floor'}</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'PP Terisi' : 'Occupied PP'}</th>
                    <th className="py-2.5 px-4 text-right">{language === 'id' ? 'Luas Terisi (m²)' : 'Occupied m²'}</th>
                    <th className="py-2.5 px-4 text-right">In / Out</th>
                    <th className="py-2.5 px-4">{language === 'id' ? 'Catatan' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {siteOpsUpdates.map((op) => (
                    <tr key={op.id}>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">{op.date}</td>
                      <td className="py-2.5 px-4">{floors.find((f) => f.id === op.floorId)?.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{op.occupiedPP}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{op.occupiedSqm}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {op.inboundPallets} / {op.outboundPallets}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{op.notes}</td>
                    </tr>
                  ))}
                  {siteOpsUpdates.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                        {language === 'id'
                          ? 'Belum ada log operasional untuk site ini. Gunakan formulir di kanan untuk mencatat snapshot harian.'
                          : 'No operational updates logged for this site yet. Use the form on the right to record a daily snapshot.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {permissions.canUpdateCapacityAndOps && (
            <form onSubmit={handleLogOps} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs h-fit">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {language === 'id' ? 'Catat Update Operasional' : 'Record Operational Update'}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {language === 'id'
                    ? `Nilai default terisi otomatis dari kalkulasi aktual lantai ${activeFloor?.name || ''}.`
                    : `Auto-filled from live calculated layout metrics for ${activeFloor?.name || 'active floor'}.`}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-500 mb-1">Occ PP</label>
                  <input type="number" value={occPP} onChange={(e) => setOccPP(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Occ m²</label>
                  <input type="number" value={occSqm} onChange={(e) => setOccSqm(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Occ m³</label>
                  <input type="number" value={occCbm} onChange={(e) => setOccCbm(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-500 mb-1">
                    {language === 'id' ? 'Inbound Pallet' : 'Inbound Pallets'}
                  </label>
                  <input type="number" value={inboundPallets} onChange={(e) => setInboundPallets(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">
                    {language === 'id' ? 'Outbound Pallet' : 'Outbound Pallets'}
                  </label>
                  <input type="number" value={outboundPallets} onChange={(e) => setOutboundPallets(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
              </div>
              <textarea
                rows={3}
                value={opsNotes}
                onChange={(e) => setOpsNotes(e.target.value)}
                placeholder={language === 'id' ? 'Catatan shift operasional...' : 'Operational shift notes...'}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
              <button type="submit" className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800">
                {language === 'id' ? 'Simpan Log Operasional' : 'Submit Update'}
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'kaizen' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {siteKaizenProjects.map((kz) => (
              <div key={kz.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{kz.code}: {kz.title}</span>
                  </div>
                  <select
                    disabled={!permissions.canEditLayout}
                    value={kz.status}
                    onChange={(e) =>
                      void upsertKaizenProject({
                        ...kz,
                        status: e.target.value as KaizenProject['status'],
                      }).catch(() => {})
                    }
                    className="border border-slate-200 rounded px-2 py-1 capitalize"
                  >
                    <option value="proposed">Proposed</option>
                    <option value="in_progress">In Progress</option>
                    <option value="implemented">Implemented</option>
                    <option value="verified">Verified</option>
                  </select>
                </div>
                <p className="text-slate-600">
                  <strong>{language === 'id' ? 'Masalah:' : 'Problem:'}</strong> {kz.problem}
                </p>
                <p className="text-slate-600">
                  <strong>{language === 'id' ? 'Perbaikan:' : 'Improvement:'}</strong> {kz.improvement}
                </p>
                <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-6 font-mono text-[11px]">
                  <span className="text-emerald-700 font-semibold">+{kz.capacityImpactPP} PP</span>
                  <span className="text-blue-700 font-semibold">+{kz.areaImpactSqm} m²</span>
                  <span className="text-slate-900 font-semibold">
                    Est. +IDR {kz.revenueImpactMonthly.toLocaleString()}/{language === 'id' ? 'bln' : 'mo'}
                  </span>
                  <span className="text-slate-500">
                    Warehouse: {warehouses.find((w) => w.id === kz.warehouseId)?.code}
                  </span>
                </div>
              </div>
            ))}
            {siteKaizenProjects.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                {language === 'id'
                  ? 'Belum ada usulan Kaizen untuk site ini.'
                  : 'No Kaizen proposals submitted for this site yet.'}
              </div>
            )}
          </div>

          {(permissions.canEditLayout || permissions.canUpdateCapacityAndOps || permissions.canManageSales) && (
            <form onSubmit={handleAddKaizen} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs h-fit">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> {language === 'id' ? 'Usulan Kaizen Baru' : 'New Kaizen Proposal'}
              </h2>
              <input
                required
                value={kzTitle}
                onChange={(e) => setKzTitle(e.target.value)}
                placeholder={language === 'id' ? 'Judul Usulan Kaizen' : 'Proposal Title'}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
              <textarea
                rows={2}
                value={kzProblem}
                onChange={(e) => setKzProblem(e.target.value)}
                placeholder={language === 'id' ? 'Area kosong / kendala tata letak' : 'Dead space / layout bottleneck'}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
              <textarea
                rows={2}
                value={kzImprovement}
                onChange={(e) => setKzImprovement(e.target.value)}
                placeholder={language === 'id' ? 'Usulan konversi rak / mezzanine' : 'Proposed rack/mezzanine conversion'}
                className="w-full border border-slate-300 rounded px-3 py-1.5"
              />
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-500">+PP Impact</label>
                  <input type="number" value={kzImpactPP} onChange={(e) => setKzImpactPP(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500">+m² Impact</label>
                  <input type="number" value={kzImpactSqm} onChange={(e) => setKzImpactSqm(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500">+Rev/{language === 'id' ? 'bln' : 'mo'}</label>
                  <input type="number" value={kzImpactRev} onChange={(e) => setKzImpactRev(Number(e.target.value))} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono" />
                </div>
              </div>
              <button type="submit" className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800">
                {language === 'id' ? 'Kirim Usulan Kaizen' : 'Submit Kaizen'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

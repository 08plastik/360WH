import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Presentation,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isStructuralExclusion } from '../../engine/geometry';
import { exportAreaCapacityPdf, exportSvgAsPng, exportSvgElement } from '../../utils/exports';
import { CustomerPresentation, Point2D } from '../../types/warehouse';

function pointsToSvg(points: Point2D[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(' ');
}

export const CustomerPresentationView: React.FC = () => {
  const {
    language,
    presentations,
    customers,
    allocations,
    sites,
    warehouses,
    floors,
    layoutObjects,
    floorBreakdowns,
    permissions,
    activeRole,
    activeCustomerViewerId,
    setActiveCustomerViewerId,
    selectedSiteId,
    selectedWarehouseId,
    selectedFloorId,
    portfolioSiteFilter,
    upsertPresentation,
  } = useApp();

  const isCustomerViewer = permissions.isCustomerViewerOnly;

  const visiblePresentations = useMemo(() => {
    if (isCustomerViewer) {
      return presentations.filter((p) => p.approved && p.customerId === activeCustomerViewerId);
    }
    if (portfolioSiteFilter !== 'ALL') {
      return presentations.filter((p) => p.siteId === portfolioSiteFilter);
    }
    return presentations;
  }, [presentations, isCustomerViewer, activeCustomerViewerId, portfolioSiteFilter]);

  const [selectedPresId, setSelectedPresId] = useState<string>(visiblePresentations[0]?.id || '');
  const [cleanPresentMode, setCleanPresentMode] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newCustomerId, setNewCustomerId] = useState(customers[0]?.id || '');
  const [newViewerEmail, setNewViewerEmail] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newSelectedAllocIds, setNewSelectedAllocIds] = useState<string[]>([]);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const activePres =
    visiblePresentations.find((p) => p.id === selectedPresId) || visiblePresentations[0] || null;

  const presCustomer = customers.find((c) => c.id === activePres?.customerId);
  const presSite = sites.find((s) => s.id === activePres?.siteId);
  const presWarehouse = warehouses.find((w) => w.id === activePres?.warehouseId);
  const presFloor = floors.find((f) => f.id === activePres?.floorId);
  const presBreakdown = presFloor ? floorBreakdowns[presFloor.id] : undefined;

  // Strict isolation: only allocations belonging to activePres.customerId (and listed in proposedAllocationIds if set)
  const scopedAllocations = useMemo(() => {
    if (!activePres) return [];
    return allocations.filter((a) => {
      if (a.customerId !== activePres.customerId) return false;
      if (activePres.proposedAllocationIds.length > 0) {
        return activePres.proposedAllocationIds.includes(a.id);
      }
      return a.floorId === activePres.floorId;
    });
  }, [allocations, activePres]);

  const floorObjects = useMemo(() => {
    if (!presFloor) return [];
    return layoutObjects.filter((o) => o.floorId === presFloor.id);
  }, [layoutObjects, presFloor]);

  // Bounding box for clean SVG blueprint
  const viewBox = useMemo(() => {
    if (!presFloor || presFloor.boundary.length === 0) return '-5 -5 100 60';
    const xs = presFloor.boundary.map((p) => p[0]);
    const ys = presFloor.boundary.map((p) => p[1]);
    const minX = Math.min(...xs) - 3;
    const minY = Math.min(...ys) - 3;
    const maxX = Math.max(...xs) + 3;
    const maxY = Math.max(...ys) + 3;
    return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
  }, [presFloor]);

  const handleCreatePresentation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newCustomerId) return;
    const pres: CustomerPresentation = {
      id: `pres-${Date.now().toString(36)}`,
      title: newTitle.trim(),
      customerId: newCustomerId,
      viewerEmail: newViewerEmail.trim() || 'client-viewer@customer.example',
      siteId: selectedSiteId,
      warehouseId: selectedWarehouseId,
      floorId: selectedFloorId,
      proposedAllocationIds: newSelectedAllocIds,
      show2D: true,
      show3D: false,
      approved: true,
      approvedBy: activeRole,
      createdAt: new Date().toISOString().slice(0, 10),
      notes: newNotes.trim() || 'Approved space proposal for customer review.',
    };
    try {
      await upsertPresentation(pres);
    } catch {
      // Local state & retryable error preserved in AppContext
    }
    setSelectedPresId(pres.id);
    setNewTitle('');
    setNewNotes('');
    setNewSelectedAllocIds([]);
    setShowCreateForm(false);
  };

  const toggleApproval = async (pres: CustomerPresentation) => {
    try {
      await upsertPresentation({
        ...pres,
        approved: !pres.approved,
        approvedBy: !pres.approved ? activeRole : undefined,
      });
    } catch {
      // Local state & retryable error preserved in AppContext
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1440px] mx-auto">
      {!cleanPresentMode && (
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-display font-bold text-slate-900">
                {language === 'id' ? 'Mode Presentasi Pelanggan' : 'Customer Presentation Mode'}
              </h1>
              {isCustomerViewer && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded">
                  <Lock className="w-3 h-3" />
                  {language === 'id' ? 'Tampilan Pelanggan Terisolasi' : 'Isolated Customer View'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {language === 'id'
                ? 'Proposal tata ruang aman untuk klien. Tarif internal, catatan internal, dan tenant lain disembunyikan secara otomatis.'
                : 'Client-safe spatial proposals. Internal billing rates, internal notes, and other tenants are strictly masked.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCustomerViewer && (
              <select
                value={activeCustomerViewerId}
                onChange={(e) => setActiveCustomerViewerId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800"
                aria-label="Preview as Customer"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    Previewing as: {c.name}
                  </option>
                ))}
              </select>
            )}

            {!isCustomerViewer && permissions.canManageSales && (
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Proposal Deck
              </button>
            )}

            {activePres && (
              <>
                <button
                  type="button"
                  onClick={() => setCleanPresentMode(true)}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Present Clean View
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                {presFloor && presBreakdown && (
                  <button
                    type="button"
                    onClick={() =>
                      exportAreaCapacityPdf({
                        title: activePres.title,
                        subtitle: `Prepared for ${presCustomer?.name || 'Customer'} · ${presSite?.code} ${presWarehouse?.name}`,
                        floor: presFloor,
                        breakdown: presBreakdown,
                        hideInternalDetails: true,
                      })
                    }
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Client PDF
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {cleanPresentMode && (
        <div className="flex items-center justify-between bg-slate-900 text-white px-4 py-2.5 rounded-lg no-print">
          <div className="flex items-center gap-2 text-xs">
            <Presentation className="w-4 h-4 text-blue-400" />
            <span className="font-semibold">{activePres?.title}</span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-300">{presCustomer?.name}</span>
          </div>
          <button
            type="button"
            onClick={() => setCleanPresentMode(false)}
            className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 rounded flex items-center gap-1.5 whitespace-nowrap"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            Exit Presentation Mode
          </button>
        </div>
      )}

      {/* Create Presentation Form */}
      {showCreateForm && !isCustomerViewer && !cleanPresentMode && (
        <form
          onSubmit={handleCreatePresentation}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 no-print"
        >
          <div className="text-sm font-semibold text-slate-900">
            Create Client Space Presentation ({sites.find((s) => s.id === selectedSiteId)?.code} /{' '}
            {floors.find((f) => f.id === selectedFloorId)?.name})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Presentation Title
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., BLC Cold & Ambient Expansion Proposal"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Customer</label>
              <select
                value={newCustomerId}
                onChange={(e) => setNewCustomerId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Authorized Viewer Email
              </label>
              <input
                type="email"
                value={newViewerEmail}
                onChange={(e) => setNewViewerEmail(e.target.value)}
                placeholder="supplychain@customer.com"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Include Proposed Allocations (Customer-Scoped)
            </label>
            <div className="flex flex-wrap gap-2">
              {allocations
                .filter((a) => a.customerId === newCustomerId)
                .map((a) => {
                  const checked = newSelectedAllocIds.includes(a.id);
                  return (
                    <label
                      key={a.id}
                      className={`px-2.5 py-1 text-xs border rounded cursor-pointer flex items-center gap-1.5 ${
                        checked
                          ? 'bg-blue-50 border-blue-400 text-blue-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewSelectedAllocIds((prev) =>
                            prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                          )
                        }
                      />
                      <span>
                        {a.projectName} ({a.contractedCapacity} {a.billingMethod})
                      </span>
                    </label>
                  );
                })}
              {allocations.filter((a) => a.customerId === newCustomerId).length === 0 && (
                <span className="text-xs text-slate-500">
                  No allocations yet for this customer — presentation will display floor layout & available footprint.
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Client Summary Notes (Safe for Customer View)
            </label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Dedicated dock access, 24/7 security, racking spec..."
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              Save & Approve Presentation
            </button>
          </div>
        </form>
      )}

      {/* Presentation Selector Strip */}
      {!cleanPresentMode && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 no-print">
          {visiblePresentations.map((p) => {
            const c = customers.find((cust) => cust.id === p.customerId);
            const s = sites.find((site) => site.id === p.siteId);
            const selected = activePres?.id === p.id;
            return (
              <div
                key={p.id}
                onClick={() => setSelectedPresId(p.id)}
                className={`p-3.5 rounded-lg border cursor-pointer transition-colors ${
                  selected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold">{p.title}</div>
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded shrink-0 ${
                      p.approved
                        ? selected
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {p.approved ? 'Approved' : 'Draft'}
                  </span>
                </div>
                <div className={`text-[11px] mt-1 ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                  {c?.name} · {s?.code}
                </div>
                {!isCustomerViewer && permissions.canManageSales && (
                  <div className="mt-2.5 flex items-center justify-between text-[11px]">
                    <span className={selected ? 'text-slate-400' : 'text-slate-400'}>
                      Viewer: {p.viewerEmail}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleApproval(p);
                      }}
                      className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                        selected
                          ? 'border-slate-600 text-slate-200 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {p.approved ? 'Revoke' : 'Approve'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {visiblePresentations.length === 0 && (
            <div className="md:col-span-3 bg-white border border-slate-200 rounded-lg p-8 text-center">
              <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <div className="text-sm font-semibold text-slate-800">
                No Approved Presentations Assigned
              </div>
              <p className="text-xs text-slate-500 mt-1">
                For security and confidentiality, Customer Viewers can only inspect explicitly approved presentations for their account.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Main Client Presentation Canvas */}
      {activePres && presFloor && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                WH SPACE 360 — Client Space Proposal
              </div>
              <h2 className="text-xl font-display font-bold text-slate-900 mt-0.5">
                {activePres.title}
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Prepared for <span className="font-semibold">{presCustomer?.name}</span> · Facility:{' '}
                {presSite?.name} ({presSite?.code}) / {presWarehouse?.name} / {presFloor.name}
              </p>
            </div>
            <div className="flex items-center gap-2 no-print">
              <button
                type="button"
                onClick={() =>
                  exportSvgElement(svgRef.current, `Proposal_${presCustomer?.code || 'Client'}.svg`)
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded hover:bg-slate-50 flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                SVG
              </button>
              <button
                type="button"
                onClick={() =>
                  exportSvgAsPng(svgRef.current, `Proposal_${presCustomer?.code || 'Client'}.png`)
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded hover:bg-slate-50 flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5" />
                PNG
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {/* Scoped 2D Layout Blueprint */}
            <div className="lg:col-span-8 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="text-xs font-semibold text-slate-800">
                  Approved Facility & Proposed Zone Blueprint (Scale in Meters)
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block shrink-0" />
                    Your Proposed / Allocated Zone
                  </span>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-400 inline-block shrink-0" />
                    Facility Structure & Aisles
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-md bg-slate-50 overflow-hidden">
                <svg
                  ref={svgRef}
                  viewBox={viewBox}
                  className="w-full h-[380px] select-none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  {/* Floor Boundary */}
                  <polygon
                    points={pointsToSvg(presFloor.boundary)}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={0.45}
                  />

                  {/* Facility Shell & Masked Non-Customer Objects */}
                  {floorObjects.map((obj) => {
                    const isOurs = obj.customerId === activePres.customerId;
                    const isShell =
                      isStructuralExclusion(obj) ||
                      obj.objectType.includes('aisle') ||
                      obj.objectType === 'pedestrian_path' ||
                      obj.objectType === 'loading_door' ||
                      obj.objectType === 'door';

                    // Never show other customer names or confidential attributes
                    const fill = isOurs
                      ? '#2563eb'
                      : isShell
                      ? obj.objectType.includes('aisle')
                        ? '#e2e8f0'
                        : '#94a3b8'
                      : '#f1f5f9';
                    const stroke = isOurs ? '#1d4ed8' : '#cbd5e1';

                    return (
                      <g
                        key={obj.id}
                        transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`}
                      >
                        <rect
                          x={-obj.length / 2}
                          y={-obj.width / 2}
                          width={obj.length}
                          height={obj.width}
                          fill={fill}
                          fillOpacity={isOurs ? 0.35 : 0.65}
                          stroke={stroke}
                          strokeWidth={isOurs ? 0.35 : 0.15}
                        />
                        {isOurs && (
                          <text
                            x={0}
                            y={0}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fontSize={Math.min(1.1, Math.max(0.65, obj.length * 0.08))}
                            fontWeight="600"
                            fill="#1e3a8a"
                            stroke="rgba(255,255,255,0.9)"
                            strokeWidth={0.24}
                            paintOrder="stroke"
                          >
                            {obj.name}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Scoped Customer Allocation Polygons */}
                  {scopedAllocations.map((al) =>
                    al.polygonPoints.length >= 3 ? (
                      <g key={al.id}>
                        <polygon
                          points={pointsToSvg(al.polygonPoints)}
                          fill="#2563eb"
                          fillOpacity={0.22}
                          stroke="#1d4ed8"
                          strokeWidth={0.4}
                          strokeDasharray="0.8 0.4"
                        />
                        <text
                          x={
                            al.polygonPoints.reduce((s, p) => s + p[0], 0) /
                            al.polygonPoints.length
                          }
                          y={Math.min(...al.polygonPoints.map((p) => p[1])) - 0.8}
                          textAnchor="middle"
                          fontSize={1.05}
                          fontWeight="bold"
                          fill="#1d4ed8"
                          stroke="rgba(255,255,255,0.95)"
                          strokeWidth={0.3}
                          paintOrder="stroke"
                        >
                          {al.zoneName}
                        </text>
                      </g>
                    ) : null
                  )}
                </svg>
              </div>
            </div>

            {/* Client-Safe Space Summary (Zero Internal Rates / Notes Exposed) */}
            <div className="lg:col-span-4 p-5 space-y-4">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Proposed Allocation Summary
                </div>
                <p className="text-xs text-slate-500 mt-1">{activePres.notes}</p>
              </div>

              <div className="space-y-2.5">
                {scopedAllocations.map((al) => (
                  <div
                    key={al.id}
                    className="p-3 rounded-md border border-blue-200 bg-blue-50/50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">{al.projectName}</span>
                      <span className="text-[11px] font-medium text-blue-700 capitalize">
                        {al.status}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 pt-1">
                      <div>
                        Zone: <span className="font-medium text-slate-800">{al.zoneName}</span>
                      </div>
                      <div>
                        System:{' '}
                        <span className="font-medium text-slate-800">{al.storageType}</span>
                      </div>
                      <div>
                        Capacity:{' '}
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {al.contractedCapacity.toLocaleString()} {al.billingMethod}
                        </span>
                      </div>
                      <div>
                        Handling:{' '}
                        <span className="font-medium text-slate-800">{al.handlingMethod}</span>
                      </div>
                    </div>
                  </div>
                ))}

                {scopedAllocations.length === 0 && (
                  <div className="p-3 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-600">
                    General facility availability view. Clear height {presFloor.height} m · Net usable floor{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {presBreakdown?.netUsableFloorArea.toLocaleString()} m²
                    </span>
                    .
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-2">
                <div className="text-xs font-semibold text-slate-800">Facility Specifications</div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Floor Level / Elevation</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    L{presFloor.level} ({presFloor.elevation} m)
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Clear Ceiling Height</span>
                  <span className="font-mono tabular-nums text-slate-900">{presFloor.height} m</span>
                </div>
                {!isCustomerViewer && (
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Available Facility Capacity</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {presBreakdown?.availablePP.toLocaleString()} PP
                    </span>
                  </div>
                )}
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start gap-2 text-[11px] text-slate-600">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Confidentiality verified: Internal pricing matrices, margins, and multi-tenant allocations are excluded from this view.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

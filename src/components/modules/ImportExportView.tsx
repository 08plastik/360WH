import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  downloadImportTemplate,
  exportCsvRows,
  exportWorkbookXlsx,
  parseImportFile,
} from '../../utils/exports';
import { BillingMethod, CustomerAllocation, LayoutObject } from '../../types/warehouse';

type ImportKind = 'sites' | 'customers' | 'racks' | 'allocations';

interface PreviewRow {
  index: number;
  raw: Record<string, unknown>;
  valid: boolean;
  error?: string;
}

export const ImportExportView: React.FC = () => {
  const {
    language,
    sites,
    warehouses,
    floors,
    layoutObjects,
    customers,
    allocations,
    floorBreakdowns,
    permissions,
    addSite,
    addCustomer,
    upsertLayoutObject,
    upsertAllocation,
  } = useApp();

  const [importKind, setImportKind] = useState<ImportKind>('sites');
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const validateRow = (kind: ImportKind, raw: Record<string, unknown>): string | undefined => {
    if (kind === 'sites') {
      if (!raw.code || !raw.name) return 'Missing required code or name.';
      if (sites.some((s) => s.code.toLowerCase() === String(raw.code).trim().toLowerCase())) {
        return `Site code "${raw.code}" already exists.`;
      }
      return undefined;
    }
    if (kind === 'customers') {
      if (!raw.code || !raw.name) return 'Missing required code or name.';
      return undefined;
    }
    if (kind === 'racks') {
      const flrId = String(raw.floorId || '');
      if (!floors.some((f) => f.id === flrId)) return `Unknown floorId "${flrId}".`;
      if (!raw.name || !raw.length || !raw.width) return 'Missing rack name or dimensions.';
      return undefined;
    }
    if (kind === 'allocations') {
      if (!raw.customerId || !raw.projectName) return 'Missing customerId or projectName.';
      if (!customers.some((c) => c.id === String(raw.customerId))) {
        return `Customer "${raw.customerId}" not found.`;
      }
      return undefined;
    }
    return undefined;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    setImportSuccessMsg(null);
    try {
      const { rows, errors } = await parseImportFile(file);
      if (errors.length > 0) {
        setFileError(errors.join(' '));
        setPreviewRows([]);
        return;
      }
      const validated: PreviewRow[] = rows.map((raw, idx) => {
        const err = validateRow(importKind, raw);
        return { index: idx + 1, raw, valid: !err, error: err };
      });
      setPreviewRows(validated);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to parse workbook.');
      setPreviewRows([]);
    }
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    const validRows = previewRows.filter((r) => r.valid);
    if (validRows.length === 0) return;
    setIsImporting(true);
    let importedCount = 0;

    try {
      for (const row of validRows) {
        const r = row.raw;
        if (importKind === 'sites' && permissions.canManageAllSites) {
          await addSite({
            code: String(r.code).trim().toUpperCase(),
            name: String(r.name).trim(),
            region: String(r.region || 'Indonesia'),
            address: String(r.address || ''),
            picName: String(r.picName || 'Site PIC'),
            picEmail: String(r.picEmail || 'pic@whspace360.example'),
            status: String(r.status) === 'inactive' ? 'inactive' : 'active',
          });
          importedCount++;
        } else if (importKind === 'customers' && permissions.canManageCustomersAndAllocations) {
          await addCustomer({
            code: String(r.code).trim().toUpperCase(),
            name: String(r.name).trim(),
            businessType: String(r.businessType || 'Logistics'),
            contactName: String(r.contactName || ''),
            contactEmail: String(r.contactEmail || ''),
            contactPhone: String(r.contactPhone || ''),
            picName: String(r.picName || 'Account PIC'),
            status: 'active',
            notes: 'Imported via Excel workbook',
          });
          importedCount++;
        } else if (importKind === 'racks' && permissions.canEditLayout) {
          const flr = floors.find((f) => f.id === String(r.floorId));
          if (!flr) continue;
          const bays = Number(r.bays || 4);
          const levels = Number(r.levels || 4);
          const ppPerBayLevel = Number(r.ppPerBayLevel || 2);
          const newRack: LayoutObject = {
            id: `obj-imp-${Date.now().toString(36)}-${importedCount}`,
            siteId: flr.siteId,
            warehouseId: flr.warehouseId,
            buildingId: flr.buildingId,
            floorId: flr.id,
            objectType: 'spr_rack',
            name: String(r.name),
            x: Number(r.x || 20),
            y: Number(r.y || 20),
            z: flr.elevation,
            length: Number(r.length || 10.8),
            width: Number(r.width || 1.2),
            height: Number(r.height || 8.0),
            rotation: Number(r.rotation || 0),
            geometryType: 'rectangle',
            status: 'available',
            properties: {
              storageType: 'SPR',
              spr: {
                bays,
                levels,
                ppPerBayLevel,
                bayWidth: 2.7,
                bayDepth: 1.2,
                beamHeight: 1.8,
                rackType: 'single',
                mheType: 'Reach Truck',
                aisleWidth: 3.0,
                occupiedPP: 0,
                reservedPP: 0,
                blockedPP: 0,
              },
            },
          };
          await upsertLayoutObject(newRack);
          importedCount++;
        } else if (importKind === 'allocations' && permissions.canManageCustomersAndAllocations) {
          const flr = floors.find((f) => f.id === String(r.floorId)) || floors[0];
          const newAlloc: CustomerAllocation = {
            id: `alloc-imp-${Date.now().toString(36)}-${importedCount}`,
            customerId: String(r.customerId),
            projectName: String(r.projectName),
            siteId: String(r.siteId || flr.siteId),
            warehouseId: String(r.warehouseId || flr.warehouseId),
            buildingId: flr.buildingId,
            floorId: flr.id,
            zoneName: String(r.zoneName || 'Zone-Import'),
            storageType: 'SPR',
            handlingMethod: 'Reach Truck',
            billingMethod: (String(r.billingMethod || 'PP') as BillingMethod) || 'PP',
            billingPeriod:
              String(r.billingPeriod || '').toLowerCase() === 'daily'
                ? 'daily'
                : String(r.billingPeriod || '').toLowerCase() === 'weekly'
                  ? 'weekly'
                  : 'monthly',
            contractRate: Number(r.contractRate || 125000),
            contractedCapacity: Number(r.contractedCapacity || 50),
            actualCapacity: Number(r.actualCapacity || 0),
            reservedCapacity: Number(r.reservedCapacity || 0),
            effectiveHeight: 2.0,
            polygonPoints: [],
            status: 'proposed',
            startDate: new Date().toISOString().slice(0, 10),
            endDate: new Date(Date.now() + 31536000000).toISOString().slice(0, 10),
            picName: 'Imported PIC',
          };
          await upsertAllocation(newAlloc);
          importedCount++;
        }
      }
      setImportSuccessMsg(`Successfully imported ${importedCount} validated record(s).`);
      setPreviewRows([]);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div>
        <h1 className="text-2xl font-display font-bold text-slate-900">
          {language === 'id' ? 'Pusat Impor & Ekspor Excel / CSV' : 'Excel / CSV Import & Export Center'}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {language === 'id'
            ? 'Ekspor workbook operasional lengkap multi-sheet atau impor massal data master dengan validasi per baris.'
            : 'Export full multi-sheet operational workbooks or bulk-import master data with row-level validation.'}
        </p>
      </div>

      {/* Export Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Master Workbook (.xlsx)
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Exports Sites, Area & Capacity Breakdown, Layout Objects, and Customer Allocations into a multi-tab Excel file.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportWorkbookXlsx({
                sites,
                warehouses,
                floors,
                objects: layoutObjects,
                customers,
                allocations,
                breakdowns: floorBreakdowns,
              })
            }
            className="w-full py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full XLSX Workbook
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">Floor Capacity & Area CSV</div>
            <p className="text-xs text-slate-500 mt-1">
              Clean tabular export of computed Gross, Structural Exclusion, Net Usable, Operational, Aisle, and PP metrics.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportCsvRows(
                `WH360_Floors_${new Date().toISOString().slice(0, 10)}.csv`,
                floors.map((f) => {
                  const b = floorBreakdowns[f.id];
                  return {
                    SiteID: f.siteId,
                    WarehouseID: f.warehouseId,
                    Floor: f.name,
                    Gross_m2: b?.grossFloorArea ?? 0,
                    NetUsable_m2: b?.netUsableFloorArea ?? 0,
                    Available_m2: b?.commerciallyAvailableArea ?? 0,
                    TotalPP: b?.totalPP ?? 0,
                    AvailablePP: b?.availablePP ?? 0,
                  };
                })
              )
            }
            className="w-full py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Capacity CSV
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">Download Import Templates</div>
            <p className="text-xs text-slate-500 mt-1">
              Pre-formatted Excel sheets with exact column headers for Sites, Customers, Racks, and Allocations.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(['sites', 'customers', 'racks', 'allocations'] as ImportKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => downloadImportTemplate(k)}
                className="px-2 py-1.5 text-[11px] font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded capitalize"
              >
                {k} .xlsx
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bulk Import Section */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Validated Excel / CSV Import
            </h2>
            <p className="text-xs text-slate-500">
              Select target dataset, upload an .xlsx or .csv file, review row validation, then confirm import.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={importKind}
              onChange={(e) => {
                setImportKind(e.target.value as ImportKind);
                setPreviewRows([]);
                setFileError(null);
              }}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="sites">Sites Master</option>
              <option value="customers">Customers Master</option>
              <option value="racks">SPR Racks (2D/3D Objects)</option>
              <option value="allocations">Customer Allocations</option>
            </select>

            <label className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              Select File (.xlsx / .csv)
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {fileError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{fileError}</span>
          </div>
        )}

        {importSuccessMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importSuccessMsg}</span>
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">
                Previewing <span className="font-semibold">{previewRows.length}</span> row(s) —{' '}
                <span className="text-emerald-700 font-semibold">
                  {previewRows.filter((r) => r.valid).length} valid
                </span>
                ,{' '}
                <span className="text-red-600 font-semibold">
                  {previewRows.filter((r) => !r.valid).length} invalid
                </span>
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewRows([])}
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={isImporting || previewRows.every((r) => !r.valid)}
                  onClick={handleConfirmImport}
                  className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isImporting
                    ? 'Importing...'
                    : `Confirm Import (${previewRows.filter((r) => r.valid).length} valid)`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Validation</th>
                    <th className="px-3 py-2">Payload Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.slice(0, 25).map((r) => (
                    <tr key={r.index} className={r.valid ? 'bg-white' : 'bg-red-50/40'}>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-500">{r.index}</td>
                      <td className="px-3 py-2">
                        {r.valid ? (
                          <span className="text-emerald-700 font-medium">Valid</span>
                        ) : (
                          <span className="text-red-600 font-medium">{r.error}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                        {JSON.stringify(r.raw)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

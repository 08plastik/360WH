import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { calculateAllocationBilling } from '../engine/capacity';
import {
  AreaBreakdownResult,
  Customer,
  CustomerAllocation,
  Floor,
  LayoutObject,
  Site,
  Warehouse,
} from '../types/warehouse';

export function exportWorkbookXlsx(data: {
  sites: Site[];
  warehouses: Warehouse[];
  floors: Floor[];
  objects: LayoutObject[];
  customers: Customer[];
  allocations: CustomerAllocation[];
  breakdowns: Record<string, AreaBreakdownResult>;
}) {
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.sites.map((s) => ({
        Code: s.code,
        Name: s.name,
        Region: s.region,
        PIC: s.picName,
        Status: s.status,
      }))
    ),
    'Sites'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.floors.map((f) => {
        const b = data.breakdowns[f.id];
        return {
          FloorID: f.id,
          WarehouseID: f.warehouseId,
          FloorName: f.name,
          Level: f.level,
          Elevation_m: f.elevation,
          GrossArea_m2: b?.grossFloorArea ?? 0,
          StructuralExcl_m2: b?.structuralExclusionArea ?? 0,
          NetUsable_m2: b?.netUsableFloorArea ?? 0,
          Operational_m2: b?.operationalArea ?? 0,
          Aisle_m2: b?.aisleArea ?? 0,
          StorageFootprint_m2: b?.storageFootprintArea ?? 0,
          CommerciallyAvailable_m2: b?.commerciallyAvailableArea ?? 0,
          TotalPP: b?.totalPP ?? 0,
          AvailablePP: b?.availablePP ?? 0,
        };
      })
    ),
    'Area_&_Capacity'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.objects.map((o) => ({
        ID: o.id,
        FloorID: o.floorId,
        Type: o.objectType,
        Name: o.name,
        X_m: o.x,
        Y_m: o.y,
        Z_m: o.z,
        Length_m: o.length,
        Width_m: o.width,
        Height_m: o.height,
        Rotation_deg: o.rotation,
        Status: o.status,
      }))
    ),
    'Layout_Objects'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.allocations.map((a) => {
        const bill = calculateAllocationBilling(a);
        return {
          AllocationID: a.id,
          CustomerID: a.customerId,
          Project: a.projectName,
          StorageType: a.storageType,
          BillingMethod: a.billingMethod,
          BillingPeriod: a.billingPeriod,
          ContractedCap: a.contractedCapacity,
          ActualCap: a.actualCapacity,
          Rate: a.contractRate,
          PeriodAmountIDR: bill.periodAmount,
          MonthlyBillingIDR: bill.monthlyEquivalent,
          Status: a.status,
        };
      })
    ),
    'Allocations'
  );

  XLSX.writeFile(wb, `WH_SPACE_360_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportCsvRows(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadImportTemplate(type: 'sites' | 'customers' | 'racks' | 'allocations') {
  const wb = XLSX.utils.book_new();
  const sampleMap = {
    sites: [{ code: 'JLC', name: 'Jakarta Logistics Center', region: 'DKI Jakarta', address: 'Jl. Cakung Cilincing Km 4', picName: 'Budi Hartono', picEmail: 'budi@whspace360.example', status: 'active' }],
    customers: [{ code: 'CUST-NEW', name: 'PT Global Distribusi', businessType: 'Retail', contactName: 'Sari', contactEmail: 'sari@global.example', picName: 'Arif Pratama', status: 'active' }],
    racks: [{ floorId: 'flr-blc-1a-gf', name: 'SPR-New-01', x: 30, y: 20, length: 13.5, width: 1.2, height: 8.5, bays: 5, levels: 5, ppPerBayLevel: 2, rackType: 'single' }],
    allocations: [{ customerId: 'cust-01', projectName: 'Daily PP Block', siteId: 'site-mlc', warehouseId: 'wh-mlc-01', floorId: 'flr-mlc-1a-gf', storageType: 'SPR', billingMethod: 'PP', billingPeriod: 'daily', contractRate: 10000, contractedCapacity: 16, status: 'active' }],
  };
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleMap[type]), 'Template');
  XLSX.writeFile(wb, `WH360_Template_${type}.xlsx`);
}

export async function parseImportFile(file: File): Promise<{ rows: Record<string, unknown>[]; errors: string[] }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) {
    return { rows: [], errors: ['Workbook contains no sheets.'] };
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]);
  const errors: string[] = [];
  if (rows.length === 0) {
    errors.push('Sheet is empty.');
  }
  return { rows, errors };
}

export function exportAreaCapacityPdf(params: {
  title: string;
  subtitle: string;
  floor: Floor;
  breakdown: AreaBreakdownResult;
  hideInternalDetails?: boolean;
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(16);
  doc.text(`WH SPACE 360 — ${params.title}`, 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(80);
  doc.text(params.subtitle, 14, 22);

  const summaryRows = [
    ['Gross Floor Area', `${params.breakdown.grossFloorArea.toLocaleString()} m²`],
    ['Structural Exclusion (Columns/Walls/Voids)', `-${params.breakdown.structuralExclusionArea.toLocaleString()} m²`],
    ['Permanent Non-Usable & Clearances', `-${params.breakdown.permanentNonUsableArea.toLocaleString()} m²`],
    ['Net Usable Floor Area', `${params.breakdown.netUsableFloorArea.toLocaleString()} m²`],
    ['Operational Area', `${params.breakdown.operationalArea.toLocaleString()} m²`],
    ['Aisle & MHE Route Area', `${params.breakdown.aisleArea.toLocaleString()} m²`],
    ['Storage Footprint Area', `${params.breakdown.storageFootprintArea.toLocaleString()} m²`],
    ['Mezzanine Upper Floor Area', `${params.breakdown.mezzanineUpperArea.toLocaleString()} m²`],
    ['Commercially Available Area', `${params.breakdown.commerciallyAvailableArea.toLocaleString()} m²`],
    ['Total Pallet Positions (PP)', `${params.breakdown.totalPP.toLocaleString()} PP`],
    ['Available Pallet Positions (PP)', `${params.breakdown.availablePP.toLocaleString()} PP`],
  ];

  autoTable(doc, {
    startY: 28,
    head: [['Metric / Classification', 'Calculated Value']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42] },
  });

  if (!params.hideInternalDetails && params.breakdown.objectCalculations.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
    autoTable(doc, {
      startY: finalY + 8,
      head: [['Object Name', 'Type', 'Classification', 'Footprint (m²)', 'Volume (m³)', 'Total PP', 'Available PP']],
      body: params.breakdown.objectCalculations.slice(0, 35).map((o) => [
        o.name,
        o.objectType,
        o.classification,
        o.footprintArea.toFixed(2),
        o.volumeCbm.toFixed(1),
        String(o.totalPP),
        String(o.availablePP),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59] },
      styles: { fontSize: 8 },
    });
  }

  doc.save(`WH360_Report_${params.floor.name.replace(/\s+/g, '_')}.pdf`);
}

export function exportSvgElement(svgEl: SVGSVGElement | null, filename: string) {
  if (!svgEl) return;
  const serializer = new XMLSerializer();
  const str = serializer.serializeToString(svgEl);
  const blob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSvgAsPng(svgEl: SVGSVGElement | null, filename: string) {
  if (!svgEl) return;
  const serializer = new XMLSerializer();
  const str = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = svgEl.clientWidth * 2 || 1600;
    canvas.height = svgEl.clientHeight * 2 || 1000;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = filename;
      a.click();
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

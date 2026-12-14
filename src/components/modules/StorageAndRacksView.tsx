import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  calculateFloorStackingMetrics,
  calculateMezzanineMetrics,
  calculateNestainerMetrics,
  calculateShelvingMetrics,
  calculateSprRackMetrics,
} from '../../engine/capacity';
import { isRackObject } from '../../engine/geometry';
import { updateMezzanineFrameHeight, updateSprRackBayCount } from '../../utils/shapeEditing';

export const StorageAndRacksView: React.FC<{ initialTab?: 'spr' | 'mezzanine' | 'other' | 'aisles' }> = ({
  initialTab = 'spr',
}) => {
  const {
    language,
    selectedFloorId,
    floors,
    layoutObjects,
    mhePresets,
    permissions,
    upsertLayoutObject,
    updateMhePreset,
  } = useApp();

  const [tab, setTab] = useState<'spr' | 'mezzanine' | 'other' | 'aisles'>(initialTab);
  const floor = floors.find((f) => f.id === selectedFloorId);
  const floorObjs = layoutObjects.filter((o) => o.floorId === selectedFloorId);

  const racks = floorObjs.filter((o) => isRackObject(o.objectType));
  const mezzanines = floorObjs.filter(
    (o) => o.objectType === 'mezzanine_type1' || o.objectType === 'mezzanine_type2'
  );
  const otherStorage = floorObjs.filter(
    (o) =>
      o.objectType === 'steel_shelving' ||
      o.objectType === 'nestainer' ||
      o.objectType === 'floor_stacking'
  );

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {language === 'id'
              ? 'Konfigurasi Rak, Mezzanine & Preset Aisle MHE'
              : 'Storage Systems, Mezzanine & MHE Aisle Configuration'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {language === 'id' ? 'Lantai Aktif:' : 'Active Floor:'} {floor?.name} —{' '}
            {language === 'id'
              ? 'Atur jumlah bay, level beam, posisi pallet terisi, fungsi mezzanine, dan standar lebar lorong MHE.'
              : 'Edit bays, beam levels, pallet positions, mezzanine under/upper functions, and MHE aisle presets.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('spr')}
            className={`px-3 py-1.5 rounded-md ${tab === 'spr' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {language === 'id' ? 'Rak SPR' : 'SPR Racks'} ({racks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('mezzanine')}
            className={`px-3 py-1.5 rounded-md ${tab === 'mezzanine' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Mezzanine ({mezzanines.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('other')}
            className={`px-3 py-1.5 rounded-md ${tab === 'other' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {language === 'id' ? 'Shelving / Nestainer / Floor' : 'Shelving / Nestainer / Floor'} ({otherStorage.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('aisles')}
            className={`px-3 py-1.5 rounded-md ${tab === 'aisles' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            {language === 'id' ? 'Preset Aisle MHE' : 'MHE Aisle Presets'}
          </button>
        </div>
      </div>

      {/* SPR RACKS */}
      {tab === 'spr' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Rack Name</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4 text-right">Bays</th>
                  <th className="py-2.5 px-4 text-right">Levels</th>
                  <th className="py-2.5 px-4 text-right">PP/Bay</th>
                  <th className="py-2.5 px-4 text-right">Footprint (m²)</th>
                  <th className="py-2.5 px-4 text-right">Total PP</th>
                  <th className="py-2.5 px-4 text-right">Occupied PP</th>
                  <th className="py-2.5 px-4 text-right">Available PP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {racks.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      No SPR racks placed on this floor yet. Add racks in the 2D Layout Editor.
                    </td>
                  </tr>
                ) : (
                  racks.map((r) => {
                    const m = calculateSprRackMetrics(r);
                    const spr = r.properties.spr!;
                    const depthMult = spr.rackType === 'double' || spr.rackType === 'back_to_back' ? 2 : 1;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{r.name}</td>
                        <td className="py-2.5 px-4 capitalize">{spr.rackType}</td>
                        <td className="py-2.5 px-4 text-right">
                          <input
                            type="number"
                            min="1"
                            disabled={!permissions.canEditLayout}
                            value={spr.bays}
                            onChange={(e) => {
                              const bays = Math.max(1, Math.round(Number(e.target.value) || 1));
                              upsertLayoutObject(updateSprRackBayCount(r, bays, 'start'));
                            }}
                            className="w-16 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <input
                            type="number"
                            min="1"
                            disabled={!permissions.canEditLayout}
                            value={spr.levels}
                            onChange={(e) => {
                              const levels = Math.max(1, Math.round(Number(e.target.value) || 1));
                              const nextTotal = spr.bays * levels * spr.ppPerBayLevel * depthMult;
                              upsertLayoutObject({
                                ...r,
                                height: Number((levels * spr.beamHeight).toFixed(2)),
                                properties: {
                                  ...r.properties,
                                  spr: { ...spr, levels, occupiedPP: Math.min(nextTotal, spr.occupiedPP) },
                                },
                              });
                            }}
                            className="w-16 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <input
                            type="number"
                            min="1"
                            disabled={!permissions.canEditLayout}
                            value={spr.ppPerBayLevel}
                            onChange={(e) => {
                              const ppPerBayLevel = Math.max(1, Math.round(Number(e.target.value) || 1));
                              const nextTotal = spr.bays * spr.levels * ppPerBayLevel * depthMult;
                              upsertLayoutObject({
                                ...r,
                                properties: {
                                  ...r.properties,
                                  spr: { ...spr, ppPerBayLevel, occupiedPP: Math.min(nextTotal, spr.occupiedPP) },
                                },
                              });
                            }}
                            className="w-16 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{m.footprintArea.toFixed(1)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{m.totalPP}</td>
                        <td className="py-2.5 px-4 text-right">
                          <input
                            type="number"
                            min="0"
                            max={m.totalPP}
                            data-testid={`storage-spr-occ-${r.id}`}
                            disabled={!permissions.canUpdateCapacityAndOps}
                            value={m.occupiedPP}
                            onChange={(e) => {
                              const occupiedPP = Math.min(m.totalPP, Math.max(0, Math.round(Number(e.target.value) || 0)));
                              upsertLayoutObject({
                                ...r,
                                properties: { ...r.properties, spr: { ...spr, occupiedPP } },
                              });
                            }}
                            className="w-20 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          {m.availablePP}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MEZZANINE TYPE 1 & TYPE 2 */}
      {tab === 'mezzanine' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {mezzanines.length === 0 ? (
            <div className="col-span-2 bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No Type 1 (Integrated Structural) or Type 2 (Steel Frame) mezzanines placed on this floor.
            </div>
          ) : (
            mezzanines.map((mzObj) => {
              const m = calculateMezzanineMetrics(mzObj);
              const cfg = mzObj.properties.mezzanine!;
              return (
                <div key={mzObj.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{mzObj.name}</div>
                      <div className="text-[11px] text-slate-500">
                        Type {cfg.mezzanineType}: {cfg.mezzanineType === 1 ? 'Integrated Structural Mezzanine' : 'Steel Frame / Rack Mezzanine'}
                      </div>
                    </div>
                    <span className="font-mono text-slate-700">
                      {mzObj.length}m × {mzObj.width}m ({m.footprintArea.toFixed(1)} m²)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 mb-1">Frame / Clear Height (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="30"
                        disabled={!permissions.canEditLayout}
                        value={cfg.frameHeight}
                        onChange={(e) =>
                          upsertLayoutObject(
                            updateMezzanineFrameHeight(mzObj, Number(e.target.value) || 0.5)
                          )
                        }
                        className="w-full border border-slate-200 rounded px-2.5 py-1.5 font-mono disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">Under-Mezzanine Function</label>
                      <select
                        disabled={!permissions.canEditLayout}
                        value={cfg.underFunction}
                        onChange={(e) =>
                          upsertLayoutObject({
                            ...mzObj,
                            properties: {
                              ...mzObj.properties,
                              mezzanine: {
                                ...cfg,
                                underFunction: e.target.value as 'storage' | 'kantin' | 'office' | 'operational' | 'restricted',
                              },
                            },
                          })
                        }
                        className="w-full border border-slate-200 rounded px-2.5 py-1.5 disabled:bg-slate-50"
                      >
                        <option value="storage">Under Storage</option>
                        <option value="office">Office</option>
                        <option value="kantin">Kantin</option>
                        <option value="operational">Operational</option>
                        <option value="restricted">Restricted</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 mb-1">Under Capacity (PP)</label>
                      <input
                        type="number"
                        disabled={!permissions.canEditLayout}
                        value={cfg.underPP}
                        onChange={(e) =>
                          upsertLayoutObject({
                            ...mzObj,
                            properties: { ...mzObj.properties, mezzanine: { ...cfg, underPP: Number(e.target.value) } },
                          })
                        }
                        className="w-full border border-slate-200 rounded px-2.5 py-1.5 font-mono disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">Upper Floor Capacity (PP)</label>
                      <input
                        type="number"
                        disabled={!permissions.canEditLayout}
                        value={cfg.upperPP}
                        onChange={(e) =>
                          upsertLayoutObject({
                            ...mzObj,
                            properties: { ...mzObj.properties, mezzanine: { ...cfg, upperPP: Number(e.target.value) } },
                          })
                        }
                        className="w-full border border-slate-200 rounded px-2.5 py-1.5 font-mono disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded p-3 flex justify-between font-mono">
                    <span>Upper Area: {m.upperFloorArea.toFixed(1)} m²</span>
                    <span>Under Ground Usable: {cfg.underUsableGround ? 'YES' : 'NO'}</span>
                    <span className="text-emerald-700 font-semibold">Avail: {m.availablePP} PP</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* OTHER STORAGE SYSTEMS */}
      {tab === 'other' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Object Name</th>
                <th className="py-2.5 px-4">System</th>
                <th className="py-2.5 px-4 text-right">Footprint (m²)</th>
                <th className="py-2.5 px-4 text-right">Aisle Area (m²)</th>
                <th className="py-2.5 px-4 text-right">Volume (m³)</th>
                <th className="py-2.5 px-4 text-right">Total PP / Shelves</th>
                <th className="py-2.5 px-4 text-right">Occupied PP</th>
                <th className="py-2.5 px-4 text-right">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {otherStorage.map((o) => {
                if (o.objectType === 'floor_stacking') {
                  const m = calculateFloorStackingMetrics(o);
                  const fs = o.properties.floorStacking || {
                    palletLength: 1.2,
                    palletWidth: 1.0,
                    stackLayers: m.stackLayers,
                    maxStackHeight: o.height || 4.5,
                    aisleAccessFactor: 0.85,
                    occupiedPP: m.occupiedPP,
                    mheType: 'Forklift Counterbalance' as const,
                  };
                  return (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium">{o.name}</td>
                      <td className="py-2.5 px-4">
                        Floor Stacking ({m.stackLayers}L · {fs.aisleMode === 'aisle_layout' ? 'Aisle Layout' : `${Math.round(m.effectiveAccessRatio * 100)}%`})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">{m.footprintArea.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-600">{m.aisleAreaSqm.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-right font-mono">{m.storageVolumeCbm.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold">{m.totalPP} PP</td>
                      <td className="py-2.5 px-4 text-right">
                        <input
                          type="number"
                          min="0"
                          max={m.totalPP}
                          disabled={!permissions.canUpdateCapacityAndOps}
                          value={m.occupiedPP}
                          onChange={(e) => {
                            const occupiedPP = Math.min(m.totalPP, Math.max(0, Math.round(Number(e.target.value) || 0)));
                            upsertLayoutObject({
                              ...o,
                              properties: { ...o.properties, floorStacking: { ...fs, occupiedPP } },
                            });
                          }}
                          className="w-20 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-700 font-semibold">{m.availablePP} PP</td>
                    </tr>
                  );
                }
                if (o.objectType === 'nestainer') {
                  const m = calculateNestainerMetrics(o);
                  const ns = o.properties.nestainer || {
                    unitsCount: m.unitsCount,
                    stackHeight: m.stackHeight,
                    capacityPerFrame: m.capacityPerFrame,
                    occupiedPP: m.occupiedPP,
                  };
                  return (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium">{o.name}</td>
                      <td className="py-2.5 px-4">Nestainer ({m.unitsCount} units)</td>
                      <td className="py-2.5 px-4 text-right font-mono">{m.footprintArea.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-400">—</td>
                      <td className="py-2.5 px-4 text-right font-mono">{m.storageVolumeCbm.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold">{m.totalPP} PP</td>
                      <td className="py-2.5 px-4 text-right">
                        <input
                          type="number"
                          min="0"
                          max={m.totalPP}
                          disabled={!permissions.canUpdateCapacityAndOps}
                          value={m.occupiedPP}
                          onChange={(e) => {
                            const occupiedPP = Math.min(m.totalPP, Math.max(0, Math.round(Number(e.target.value) || 0)));
                            upsertLayoutObject({
                              ...o,
                              properties: { ...o.properties, nestainer: { ...ns, occupiedPP } },
                            });
                          }}
                          className="w-20 border border-slate-200 rounded px-2 py-1 text-right font-mono"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-700 font-semibold">{m.availablePP} PP</td>
                    </tr>
                  );
                }
                const m = calculateShelvingMetrics(o);
                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium">{o.name}</td>
                    <td className="py-2.5 px-4">Steel Shelving ({m.shelfCount} shelves)</td>
                    <td className="py-2.5 px-4 text-right font-mono">{m.footprintArea.toFixed(1)}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-400">—</td>
                    <td className="py-2.5 px-4 text-right font-mono">{m.storageVolumeCbm.toFixed(1)}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{m.totalCapacityKg} kg</td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500">{m.occupiedPct}%</td>
                    <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{100 - m.occupiedPct}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MHE AISLE PRESETS */}
      {tab === 'aisles' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs text-slate-600">
            Initial user aisle presets. All widths are editable and trigger live aisle-width validation warnings in the geometry engine.
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">MHE Type</th>
                <th className="py-2.5 px-4 text-right">Default Aisle Width (m)</th>
                <th className="py-2.5 px-4 text-right">Min Turning Radius (m)</th>
                <th className="py-2.5 px-4 text-right">Max Lift Height (m)</th>
                <th className="py-2.5 px-4">Engineering Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mhePresets.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{p.name}</td>
                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="number"
                      step="0.05"
                      disabled={!permissions.canManageUsersAndSettings && !permissions.canEditLayout}
                      value={p.defaultAisleWidth}
                      onChange={(e) => updateMhePreset({ ...p, defaultAisleWidth: Number(e.target.value) })}
                      className="w-24 border border-slate-200 rounded px-2 py-1 text-right font-mono disabled:bg-slate-50"
                    />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono">{p.minTurningRadius} m</td>
                  <td className="py-2.5 px-4 text-right font-mono">{p.maxLiftHeight} m</td>
                  <td className="py-2.5 px-4 text-slate-500">{p.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

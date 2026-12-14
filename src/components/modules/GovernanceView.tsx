import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  History,
  Link2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Shield,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ROLE_LABELS } from '../../engine/rbac';
import { AppUser, UserRole } from '../../types/warehouse';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../utils/seedScoping';
import { buildMemberDocId, isSampleExampleEmail, normalizeEmail } from '../../utils/realtimeSync';
import {
  checkRemoteAppVersion,
  forceRefreshAppBuild,
  getCurrentAppBuildVersion,
} from '../../utils/appUpdater';
import { copyTextWithFallback, getShareLinkInfo } from '../../utils/shareLink';
import { PWAInstallButton } from '../common/PWAInstallButton';

type GovTab = 'versions' | 'audit' | 'users' | 'settings';

export const GovernanceView: React.FC<{ initialTab?: GovTab }> = ({ initialTab = 'versions' }) => {
  const {
    layoutVersions,
    auditLogs,
    users,
    sites,
    floors,
    customers,
    selectedFloorId,
    floorBreakdowns,
    language,
    setLanguage,
    activeRole,
    permissions,
    firebaseUser,
    dbState,
    workspaceAccessMode,
    teamSyncProgress,
    lastRealtimeSyncAt,
    saveLayoutVersion,
    restoreLayoutVersion,
    upsertUser,
    deleteUser,
    syncTeamAccessToWorkspace,
    setActiveModule,
    syncDemoDataToFirestore,
    loginWithGoogle,
    authInProgress,
  } = useApp();

  const [tab, setTab] = useState<GovTab>(
    initialTab === 'users' && !permissions.canManageUsersAndSettings ? 'versions' : initialTab
  );
  const activeTab: GovTab =
    tab === 'users' && !permissions.canManageUsersAndSettings ? 'versions' : tab;

  // Version snapshot form
  const [verLabel, setVerLabel] = useState('');
  const [verRemarks, setVerRemarks] = useState('');
  const [verNotice, setVerNotice] = useState<string | null>(null);
  const [verError, setVerError] = useState<string | null>(null);
  const [savingVersion, setSavingVersion] = useState(false);

  // Audit filter
  const [auditFilter, setAuditFilter] = useState('');

  // Add/Edit User form
  const [uEmail, setUEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uRole, setURole] = useState<UserRole>('warehouse_pic');
  const [uSites, setUSites] = useState<string[]>(sites.slice(0, 1).map((s) => s.id));
  const [uCustId, setUCustId] = useState(customers[0]?.id || '');

  // Cloud sync status
  const [syncing, setSyncing] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [savingMember, setSavingMember] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [memberNotice, setMemberNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const shareLinkInfo = useMemo(
    () =>
      getShareLinkInfo(
        typeof window !== 'undefined' ? window.location.href : '',
        import.meta.env.VITE_SHARED_APP_URL
      ),
    []
  );

  const handleCopyShareLink = async () => {
    const ok = await copyTextWithFallback(shareLinkInfo.shareUrl);
    if (ok) {
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 2400);
    }
  };

  const selectedFloor = floors.find((f) => f.id === selectedFloorId);
  const currentBreakdown = selectedFloor ? floorBreakdowns[selectedFloor.id] : undefined;

  const filteredLogs = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.entityType.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.userName.toLowerCase().includes(q) ||
        l.remarks.toLowerCase().includes(q)
    );
  }, [auditLogs, auditFilter]);

  const handleSaveSnapshot = async (status: 'draft' | 'published') => {
    if (!selectedFloor || savingVersion) return;
    setVerError(null);
    setVerNotice(null);
    setSavingVersion(true);
    try {
      await saveLayoutVersion(
        selectedFloor.id,
        verLabel.trim() || `Snapshot ${new Date().toISOString().slice(11, 16)}`,
        status,
        verRemarks.trim() || `Saved ${status} layout revision`
      );
      setVerLabel('');
      setVerRemarks('');
      setVerNotice(`Saved ${status} layout version for ${selectedFloor.name}.`);
    } catch (err) {
      setVerError(err instanceof Error ? err.message : `Failed to save ${status} layout version.`);
    } finally {
      setSavingVersion(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = normalizeEmail(uEmail);
    if (!cleanEmail || !uName.trim() || savingMember) return;
    setSavingMember(true);
    setMemberNotice(null);
    try {
      const newUsr: AppUser = {
        uid: buildMemberDocId(cleanEmail),
        email: cleanEmail,
        displayName: uName.trim(),
        role: uRole,
        assignedSiteIds: uRole === 'super_admin' ? sites.map((s) => s.id) : uSites,
        assignedCustomerId: uRole === 'customer_viewer' ? uCustId : undefined,
        status: 'active',
      };
      const res = await upsertUser(newUsr);
      setUEmail('');
      setUName('');
      if (res.savedToCloud) {
        setMemberNotice({
          tone: 'success',
          text:
            language === 'id'
              ? `Akses untuk ${cleanEmail} tersimpan & disinkronkan realtime ke Cloud.`
              : `Access for ${cleanEmail} saved and synchronized live to Cloud.`,
        });
      } else if (res.error) {
        setMemberNotice({
          tone: 'error',
          text:
            language === 'id'
              ? `Gagal menyimpan ${cleanEmail} ke Cloud Firestore: ${res.error}`
              : `Failed to save ${cleanEmail} to Cloud Firestore: ${res.error}`,
        });
      } else if (res.reason === 'demo_mode') {
        setMemberNotice({
          tone: 'warning',
          text:
            language === 'id'
              ? `Disimpan LOKAL saja (belum masuk Cloud). Anda masih di Mode Sandbox Demo — silakan klik "Masuk dengan Google" menggunakan akun Admin (${BOOTSTRAPPED_ADMIN_EMAIL}) lalu simpan ulang ${cleanEmail} agar perangkat HP/tim bisa tersinkron realtime.`
              : `Saved LOCALLY only (not yet in Cloud). You are in Demo Sandbox Mode — please click "Sign In with Google" with the Admin account (${BOOTSTRAPPED_ADMIN_EMAIL}) and re-save ${cleanEmail} so team devices sync live.`,
        });
      } else {
        setMemberNotice({
          tone: 'warning',
          text:
            language === 'id'
              ? `Hanya Admin Utama (${BOOTSTRAPPED_ADMIN_EMAIL}) yang dapat mendaftarkan email tim ke Cloud Firestore. Perubahan hanya berlaku lokal.`
              : `Only the Primary Admin (${BOOTSTRAPPED_ADMIN_EMAIL}) can register team emails in Cloud Firestore. Change applied locally only.`,
        });
      }
    } finally {
      setSavingMember(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            {language === 'id'
              ? 'Versi Tata Letak, Audit, Pengguna & Pengaturan'
              : 'Versions, Audit Trail, Users & Settings'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {language === 'id'
              ? 'Kontrol versi tata letak, log audit perubahan, hak akses pengguna multi-site, dan sinkronisasi Cloud.'
              : 'Layout version control, immutable audit trail, multi-site user access, and Cloud synchronization.'}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 max-w-full overflow-x-auto">
          {[
            {
              key: 'versions' as GovTab,
              label: language === 'id' ? 'Versi Tata Letak' : 'Layout Versions',
              icon: History,
              visible: true,
            },
            {
              key: 'audit' as GovTab,
              label: language === 'id' ? 'Log Audit' : 'Audit Log',
              icon: Shield,
              visible: true,
            },
            {
              key: 'users' as GovTab,
              label: language === 'id' ? 'Pengguna & RBAC' : 'Users & RBAC',
              icon: Users,
              visible: permissions.canManageUsersAndSettings,
            },
            {
              key: 'settings' as GovTab,
              label: language === 'id' ? 'Pengaturan & Cloud' : 'Settings & Cloud',
              icon: Settings,
              visible: true,
            },
          ]
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
                    activeTab === item.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
        </div>
      </div>

      {/* TAB 1: LAYOUT VERSIONS */}
      {activeTab === 'versions' && (
        <div className="space-y-4">
          {permissions.canEditLayout && selectedFloor && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900">
                  Save Snapshot — {selectedFloor.name} (Current Net Usable:{' '}
                  <span className="font-mono tabular-nums">
                    {currentBreakdown?.netUsableFloorArea.toLocaleString()} m²
                  </span>
                  )
                </div>
                {verNotice && (
                  <span className="text-xs text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {verNotice}
                  </span>
                )}
              </div>
              {verError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {verError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={verLabel}
                  onChange={(e) => setVerLabel(e.target.value)}
                  placeholder="Version Label (e.g. v2.1 Narrow Aisle)"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  value={verRemarks}
                  onChange={(e) => setVerRemarks(e.target.value)}
                  placeholder="Revision remarks..."
                  className="md:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingVersion}
                    onClick={() => handleSaveSnapshot('draft')}
                    className="flex-1 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 rounded-md flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingVersion ? 'Saving...' : 'Draft'}
                  </button>
                  {permissions.canPublishLayout && (
                    <button
                      type="button"
                      disabled={savingVersion}
                      onClick={() => handleSaveSnapshot('published')}
                      className="flex-1 py-1.5 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                    >
                      Publish
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Version</th>
                  <th className="px-4 py-2.5">Floor</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Objects</th>
                  <th className="px-4 py-2.5 text-right">Gross (m²)</th>
                  <th className="px-4 py-2.5 text-right">Net Usable (m²)</th>
                  <th className="px-4 py-2.5">Author & Timestamp</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {layoutVersions.map((v) => {
                  const flr = floors.find((f) => f.id === v.floorId);
                  return (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{v.label}</div>
                        <div className="text-[11px] text-slate-500">{v.remarks}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{flr?.name || v.floorId}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase ${
                            v.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {v.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {v.snapshotObjects?.length ? v.snapshotObjects.length : (v.objectCount ?? 0)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {(v.grossArea ?? 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {(v.netUsableArea ?? 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        <div>{v.createdBy || 'User'}</div>
                        <div className="text-[11px] text-slate-400">
                          {typeof v.createdAt === 'string' ? v.createdAt.slice(0, 16).replace('T', ' ') : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {permissions.canEditLayout && (
                          <button
                            type="button"
                            disabled={(!v.snapshotBoundary || v.snapshotBoundary.length < 3) && (!v.snapshotObjects || v.snapshotObjects.length === 0)}
                            onClick={async () => {
                              setVerError(null);
                              try {
                                await restoreLayoutVersion(v.id);
                                setVerNotice(`Restored layout snapshot "${v.label}".`);
                              } catch (err) {
                                setVerError(
                                  err instanceof Error ? err.message : 'Failed to restore layout snapshot.'
                                );
                              }
                            }}
                            title={
                              (!v.snapshotBoundary || v.snapshotBoundary.length < 3) && (!v.snapshotObjects || v.snapshotObjects.length === 0)
                                ? 'Cloud metadata snapshot (geometry snapshot stored in current session only)'
                                : 'Restore this layout snapshot'
                            }
                            className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 rounded inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: AUDIT LOG */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-slate-800">
              Audit History ({filteredLogs.length} events)
            </div>
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter by entity, action, user, remarks..."
              className="w-64 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
          {!permissions.canViewAuditLog ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Current role ({ROLE_LABELS[activeRole]}) does not have Audit Log access.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">User</th>
                    <th className="px-4 py-2.5">Entity / Action</th>
                    <th className="px-4 py-2.5">Previous</th>
                    <th className="px-4 py-2.5">New Value</th>
                    <th className="px-4 py-2.5">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {l.timestamp.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2 font-medium text-slate-800">{l.userName}</td>
                      <td className="px-4 py-2">
                        <span className="font-semibold text-slate-900">{l.entityType}</span>{' '}
                        <span className="text-[11px] font-mono text-blue-700">{l.action}</span>
                      </td>
                      <td className="px-4 py-2 text-slate-500">{l.previousValue}</td>
                      <td className="px-4 py-2 font-medium text-slate-800">{l.newValue}</td>
                      <td className="px-4 py-2 text-slate-600">{l.remarks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: USERS & RBAC */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 max-w-2xl">
              <div className="font-semibold">
                {language === 'id'
                  ? 'Sinkronisasi Tim Multi-Email (Realtime di HP, Tablet & PC)'
                  : 'Multi-Email Real-Time Team Collaboration (Phone, Tablet & PC)'}
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                {language === 'id'
                  ? 'Tambahkan email Google (Gmail / Google Workspace) setiap rekan tim di bawah ini. Saat rekan tim membuka aplikasi & login dengan email masing-masing, seluruh perubahan 2D/3D, kapasitas, dan alokasi otomatis tersinkron realtime.'
                  : 'Add each teammate’s Google email below. When teammates open the app and sign in with their own Google email, every 2D/3D layout, capacity, and allocation update syncs live in real time.'}
              </p>
            </div>
            {firebaseUser && workspaceAccessMode === 'admin_shared' && (
              <button
                type="button"
                disabled={Boolean(teamSyncProgress)}
                onClick={() => void syncTeamAccessToWorkspace()}
                className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${teamSyncProgress ? 'animate-spin' : ''}`} />
                {language === 'id' ? 'Sinkronkan Akses Tim ke Semua Data' : 'Sync Team Access to All Data'}
              </button>
            )}
          </div>

          {/* Share Link Card for Registered Members */}
          <div
            data-testid="member-share-link-box"
            className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="text-sm font-semibold text-slate-900">
                  {language === 'id'
                    ? 'Link Resmi untuk Dibagikan ke Member (Anti Not Found)'
                    : 'Official Member Share Link (Avoids 404 Not Found)'}
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                {shareLinkInfo.isPrivateEditorPreview
                  ? language === 'id'
                    ? 'Otomatis dikonversi ke URL publik (ais-pre)'
                    : 'Auto-converted to public URL (ais-pre)'
                  : language === 'id'
                    ? 'URL Publik Aktif'
                    : 'Active Public URL'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <code
                data-testid="member-share-url"
                className="flex-1 truncate bg-slate-50 border border-slate-200 rounded-md px-3 py-2 font-mono text-xs text-slate-800 select-all"
              >
                {shareLinkInfo.shareUrl}
              </code>
              <button
                type="button"
                data-testid="btn-copy-member-link"
                onClick={() => void handleCopyShareLink()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-900 text-white hover:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
              >
                {copiedShareLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedShareLink
                  ? language === 'id'
                    ? 'Link Tersalin'
                    : 'Link Copied'
                  : language === 'id'
                    ? 'Salin Link Member'
                    : 'Copy Member Link'}
              </button>
            </div>

            <div className="text-[11px] text-slate-600 leading-relaxed space-y-1 pt-0.5">
              <div>
                {language === 'id'
                  ? '1. Jangan salin URL editor ais-dev-... dari browser Anda karena akan selalu menampilkan "404 Not Found (gambar robot)" di HP/Laptop orang lain — kirimkan link ais-pre-... di atas.'
                  : '1. Never send the ais-dev-... editor URL from your browser bar because teammates will see "404 Not Found" — always send the ais-pre-... link above.'}
              </div>
              <div>
                {language === 'id'
                  ? '2. Jika link ais-pre-... masih menampilkan Not Found, klik tombol Share di pojok kanan atas Google AI Studio dan pastikan akses aplikasi sudah diaktifkan untuk rekan tim.'
                  : '2. If the ais-pre-... link still returns Not Found, click Share in the top-right of Google AI Studio and ensure app sharing access is turned ON.'}
              </div>
              <div>
                {language === 'id'
                  ? '3. Pastikan member login Google menggunakan email persis sama seperti yang tersimpan di tabel bawah ini.'
                  : '3. Make sure teammates sign in with the exact Google email registered in the table below.'}
              </div>
            </div>
          </div>

          {!firebaseUser && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                {language === 'id'
                  ? `Perhatian: Anda masih di Mode Sandbox Demo (belum login). Klik "Masuk dengan Google" menggunakan akun Admin (${BOOTSTRAPPED_ADMIN_EMAIL}) terlebih dahulu agar penambahan email tim tersimpan ke Cloud Firestore.`
                  : `Note: You are currently in Local Demo Mode (not signed in). Click "Sign In with Google" using Admin (${BOOTSTRAPPED_ADMIN_EMAIL}) first so added team emails persist to Cloud Firestore.`}
              </span>
              <button
                type="button"
                disabled={authInProgress}
                onClick={() => void loginWithGoogle()}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {language === 'id' ? 'Masuk dengan Google' : 'Sign In with Google'}
              </button>
            </div>
          )}

          {firebaseUser && workspaceAccessMode !== 'admin_shared' && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg px-3.5 py-2 text-xs text-amber-950">
              {language === 'id'
                ? `Anda sedang login sebagai ${firebaseUser.email}. Untuk mendaftarkan email anggota tim ke Cloud Firestore, login sebagai Admin Utama (${BOOTSTRAPPED_ADMIN_EMAIL}).`
                : `You are signed in as ${firebaseUser.email}. To register team member emails in Cloud Firestore, sign in as Primary Admin (${BOOTSTRAPPED_ADMIN_EMAIL}).`}
            </div>
          )}

          {teamSyncProgress && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg px-3.5 py-2 text-xs text-blue-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{teamSyncProgress}</span>
            </div>
          )}

          {memberNotice && (
            <div
              data-testid="member-save-notice"
              className={`rounded-lg px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border ${
                memberNotice.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : memberNotice.tone === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 ${
                    memberNotice.tone === 'success'
                      ? 'text-emerald-600'
                      : memberNotice.tone === 'error'
                        ? 'text-red-600'
                        : 'text-amber-600'
                  }`}
                />
                <span>{memberNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 font-medium whitespace-nowrap shrink-0"
              >
                {copiedShareLink ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                {copiedShareLink
                  ? language === 'id'
                    ? 'Link Tersalin'
                    : 'Copied'
                  : language === 'id'
                    ? 'Salin Link Member'
                    : 'Copy Member Link'}
              </button>
            </div>
          )}

          {permissions.canManageUsersAndSettings && (
            <form
              onSubmit={handleAddUser}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
            >
              <div className="text-sm font-semibold text-slate-900">
                {language === 'id'
                  ? 'Tambah / Perbarui Email Anggota Tim & Hak Akses'
                  : 'Assign User Email, Role & Site Permissions'}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="email"
                  required
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="nama.staff@gmail.com"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  required
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  placeholder={language === 'id' ? 'Nama Lengkap' : 'Full Name'}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                {uRole === 'customer_viewer' ? (
                  <select
                    value={uCustId}
                    onChange={(e) => setUCustId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        Customer: {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="submit"
                    disabled={savingMember}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                  >
                    {savingMember
                      ? language === 'id'
                        ? 'Menyimpan...'
                        : 'Saving...'
                      : language === 'id'
                        ? 'Simpan & Aktifkan Akses'
                        : 'Add / Update User'}
                  </button>
                )}
              </div>

              {uRole !== 'super_admin' && uRole !== 'customer_viewer' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-600 font-medium">
                    {language === 'id' ? 'Site Diizinkan:' : 'Authorized Sites:'}
                  </span>
                  {sites.map((s) => {
                    const checked = uSites.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`px-2 py-1 border rounded cursor-pointer flex items-center gap-1 ${
                          checked ? 'bg-blue-50 border-blue-400 text-blue-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setUSites((prev) =>
                              prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                            )
                          }
                        />
                        {s.code}
                      </label>
                    );
                  })}
                </div>
              )}

              {uRole === 'customer_viewer' && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingMember}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                  >
                    {language === 'id' ? 'Simpan Customer Viewer' : 'Assign Customer Viewer'}
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">{language === 'id' ? 'Pengguna' : 'User'}</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">{language === 'id' ? 'Peran' : 'Role'}</th>
                  <th className="px-4 py-2.5">
                    {language === 'id' ? 'Cakupan Site / Akses' : 'Authorized Sites / Scope'}
                  </th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">{language === 'id' ? 'Aksi' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isMainAdmin = normalizeEmail(u.email) === BOOTSTRAPPED_ADMIN_EMAIL;
                  const isSampleUser = isSampleExampleEmail(u.email);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        <span>{u.displayName}</span>
                        {isMainAdmin && (
                          <span className="ml-1.5 text-[11px] font-medium text-emerald-700">
                            · Owner
                          </span>
                        )}
                        {!isMainAdmin && isSampleUser && (
                          <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                            · {language === 'id' ? 'Contoh Demo' : 'Demo Sample'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{u.email}</td>
                      <td className="px-4 py-2.5">
                        {isMainAdmin || !permissions.canManageUsersAndSettings ? (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-medium">
                            {ROLE_LABELS[u.role]}
                          </span>
                        ) : (
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) => {
                              void upsertUser({ ...u, role: e.target.value as UserRole });
                            }}
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800"
                          >
                            {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {u.role === 'customer_viewer'
                          ? `Customer Only (${customers.find((c) => c.id === u.assignedCustomerId)?.name || u.assignedCustomerId || '-'})`
                          : u.assignedSiteIds.length === 0
                            ? language === 'id'
                              ? 'Semua Site'
                              : 'All Sites'
                            : u.assignedSiteIds
                                .map((sid) => sites.find((s) => s.id === sid)?.code || sid)
                                .join(', ')}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            u.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {!isMainAdmin && permissions.canManageUsersAndSettings && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void upsertUser({
                                  ...u,
                                  status: u.status === 'active' ? 'inactive' : 'active',
                                });
                              }}
                              className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-white hover:bg-slate-50 text-slate-700"
                            >
                              {u.status === 'active'
                                ? language === 'id'
                                  ? 'Nonaktifkan'
                                  : 'Disable'
                                : language === 'id'
                                  ? 'Aktifkan'
                                  : 'Enable'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${u.email}`}
                              onClick={() => {
                                void deleteUser(u.uid);
                              }}
                              className="p-1 text-slate-500 hover:text-red-600 rounded hover:bg-red-50"
                              title={language === 'id' ? 'Hapus akses tim' : 'Revoke team access'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: APPLICATION SETTINGS & CLOUD */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {language === 'id'
                ? 'Bahasa & Sinkronisasi Cloud'
                : 'Localization & Cloud Synchronization'}
            </h2>

            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <div>
                <div className="text-xs font-medium text-slate-800">
                  {language === 'id' ? 'Bahasa Antarmuka' : 'Interface Language'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {language === 'id'
                    ? 'Pilih Bahasa Indonesia atau English'
                    : 'Switch between English and Bahasa Indonesia'}
                </div>
              </div>
              <div className="flex rounded-md border border-slate-300 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`px-3 py-1 text-xs font-medium ${
                    language === 'en' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('id')}
                  className={`px-3 py-1 text-xs font-medium ${
                    language === 'id' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                  }`}
                >
                  Bahasa ID
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-800">
                Cloud Firestore Status:{' '}
                <span className="font-mono text-blue-700">{dbState}</span>
                {lastRealtimeSyncAt && (
                  <span className="ml-2 text-[11px] font-normal text-emerald-700">
                    ({language === 'id' ? 'Sinkron terakhir' : 'Last live sync'}:{' '}
                    {new Date(lastRealtimeSyncAt).toLocaleTimeString()})
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {firebaseUser
                  ? language === 'id'
                    ? `Masuk sebagai ${firebaseUser.email}. Semua perubahan tata letak & alokasi tersimpan otomatis ke Cloud Firestore.`
                    : `Signed in as ${firebaseUser.email}. All layout and allocation changes sync automatically to Cloud Firestore.`
                  : language === 'id'
                    ? 'Masuk dengan Google dari header atas untuk menyinkronkan data ke Cloud Firestore.'
                    : 'Sign in with Google from the top header to synchronize data live with Cloud Firestore.'}
              </p>
              {firebaseUser && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    setSyncing(true);
                    await syncDemoDataToFirestore();
                    setSyncing(false);
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {syncing
                    ? language === 'id'
                      ? 'Menyinkronkan ke Firestore...'
                      : 'Syncing to Firestore...'
                    : language === 'id'
                      ? 'Sinkronkan Ulang Workspace ke Cloud Firestore'
                      : 'Push Current Workspace to Cloud Firestore'}
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900">
                  {language === 'id'
                    ? 'Install Aplikasi (HP, Tablet & PC) & Update Otomatis'
                    : 'Install App (Smartphone, Tablet & PC) & Auto-Update'}
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {language === 'id'
                    ? 'WH SPACE 360 mendukung instalasi langsung (PWA) di Android, iPhone/iPad, dan Windows/Mac. Data tersinkron realtime via Cloud Firestore, dan pembaruan aplikasi dicek otomatis setiap 30 detik.'
                    : 'WH SPACE 360 installs directly as a Progressive Web App on Android, iPhone/iPad, and Windows/Mac. Data syncs live via Cloud Firestore, and app updates are checked automatically every 30 seconds.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <PWAInstallButton language={language} alwaysShowGuide compact={false} />
              <button
                type="button"
                data-testid="btn-check-app-update"
                disabled={checkingUpdate}
                onClick={async () => {
                  setCheckingUpdate(true);
                  setUpdateStatusMsg(null);
                  const res = await checkRemoteAppVersion();
                  if (res.updateAvailable) {
                    setUpdateStatusMsg(
                      language === 'id'
                        ? 'Versi aplikasi baru ditemukan! Memperbarui & memuat ulang...'
                        : 'New app version found! Clearing cache & reloading...'
                    );
                    await forceRefreshAppBuild();
                    return;
                  }
                  setCheckingUpdate(false);
                  setUpdateStatusMsg(
                    language === 'id'
                      ? `Aplikasi sudah menggunakan versi terbaru (${getCurrentAppBuildVersion().slice(0, 16).replace('T', ' ')}).`
                      : `App is up to date (build ${getCurrentAppBuildVersion().slice(0, 16).replace('T', ' ')}).`
                  );
                }}
                className="px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                {language === 'id' ? 'Cek & Perbarui Aplikasi' : 'Check & Update App'}
              </button>
              {permissions.canManageUsersAndSettings && (
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" />
                  {language === 'id' ? 'Kelola Email Tim' : 'Manage Team Emails'}
                </button>
              )}
            </div>

            {updateStatusMsg && (
              <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-1.5">
                {updateStatusMsg}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                {language === 'id'
                  ? 'Preset Lebar Aisle MHE & Konfigurasi Rak'
                  : 'MHE Aisle Width Presets & Rack Config'}
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('storage_config')}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>{language === 'id' ? 'Buka Menu' : 'Open'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

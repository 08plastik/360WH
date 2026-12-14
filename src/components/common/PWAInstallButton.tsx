import React, { useState } from 'react';
import { Check, Copy, Download, Laptop, RefreshCw, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { LanguageCode } from '../../types/warehouse';
import { forceRefreshAppBuild, getCurrentAppBuildVersion } from '../../utils/appUpdater';
import { copyTextWithFallback, getShareLinkInfo } from '../../utils/shareLink';

interface PWAInstallButtonProps {
  language?: LanguageCode;
  alwaysShowGuide?: boolean;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language = 'en',
  alwaysShowGuide = false,
  compact = true,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Suppress header button automatically when already running as an installed standalone PWA
  if (isInstalled && !alwaysShowGuide) {
    return null;
  }

  const shareInfo = getShareLinkInfo(
    typeof window !== 'undefined' ? window.location.href : '',
    import.meta.env.VITE_SHARED_APP_URL
  );
  const shareUrl = shareInfo.shareUrl;
  const rawBuildVersion = getCurrentAppBuildVersion();
  const buildLabel =
    rawBuildVersion === 'dev' ? 'dev' : rawBuildVersion.slice(0, 16).replace('T', ' ');

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    const ok = await copyTextWithFallback(shareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const label = isInstallable
    ? language === 'id'
      ? 'Install Aplikasi'
      : 'Install App'
    : isIOS
      ? language === 'id'
        ? 'Install iOS'
        : 'Install on iOS'
      : language === 'id'
        ? 'Install / Multi-Perangkat'
        : 'Install / Devices';

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={handleClick}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap'
            : 'inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap'
        }
        title={
          language === 'id'
            ? 'Install aplikasi di HP, Tablet, atau PC'
            : 'Install app on Smartphone, Tablet, or PC'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 id="pwa-install-guide-title" className="text-sm font-semibold text-slate-900">
                  {language === 'id'
                    ? 'Install WH SPACE 360 di Smartphone, Tablet & PC'
                    : 'Install WH SPACE 360 on Smartphone, Tablet & PC'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {language === 'id'
                    ? 'Aplikasi terinstall sebagai App mandiri & tersinkron otomatis secara realtime.'
                    : 'Installs as a standalone app with automatic real-time Cloud Firestore sync.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close install guide"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              {shareInfo.isPrivateEditorPreview && (
                <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-[11px] text-amber-950 leading-relaxed space-y-1">
                  <div className="font-semibold">
                    {language === 'id'
                      ? 'Penting: Jangan Kirim Link Editor (ais-dev) — Gunakan Link Publik (ais-pre)'
                      : 'Important: Never Send Editor URL (ais-dev) — Use the Public Link (ais-pre)'}
                  </div>
                  <p>
                    {language === 'id'
                      ? 'URL editor ais-dev hanya bisa dibuka oleh pemilik dan akan muncul "404 Not Found (gambar robot)" di HP/Laptop member. Link di bawah sudah otomatis diubah ke link publik (ais-pre). Pastikan juga tombol Share di pojok kanan atas Google AI Studio sudah diaktifkan.'
                      : 'The ais-dev editor URL is private to the creator and displays "404 Not Found" on teammates’ devices. The link below has been automatically converted to the public (ais-pre) URL. Also verify Share access is enabled in the top-right of Google AI Studio.'}
                  </p>
                </div>
              )}

              {/* Shareable Public URL */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-600">
                  {language === 'id'
                    ? 'Link Publik Aplikasi untuk Member (HP, Tablet & PC):'
                    : 'Public Team App Link (Phone, Tablet & PC):'}
                </div>
                <div className="flex items-center gap-2">
                  <code
                    data-testid="pwa-share-url-code"
                    className="flex-1 truncate bg-white border border-slate-200 rounded px-2.5 py-1.5 font-mono text-[11px] text-slate-800"
                  >
                    {shareUrl}
                  </code>
                  <button
                    type="button"
                    data-testid="pwa-copy-link-btn"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 text-white hover:bg-slate-800 font-medium whitespace-nowrap shrink-0"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied
                      ? language === 'id'
                        ? 'Tersalin'
                        : 'Copied'
                      : language === 'id'
                        ? 'Salin Link'
                        : 'Copy Link'}
                  </button>
                </div>
              </div>

              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setShowGuide(false);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  {language === 'id'
                    ? 'Install Langsung di Perangkat Ini'
                    : 'Install Directly on This Device'}
                </button>
              )}

              <div className="grid grid-cols-1 gap-2.5">
                <div className="flex gap-3 p-3 rounded-lg border border-slate-200">
                  <Smartphone className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-900">
                      {language === 'id' ? 'Android (HP & Tablet — Chrome / Edge)' : 'Android (Phone & Tablet — Chrome / Edge)'}
                    </div>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      {language === 'id'
                        ? 'Buka link di Chrome, tekan tombol "Install Aplikasi" atau ketuk menu ⋮ (kanan atas) → "Tambahkan ke layar utama" / "Install app".'
                        : 'Open the link in Chrome, tap "Install App" or open menu ⋮ (top-right) → "Add to Home screen" / "Install app".'}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-3 rounded-lg border border-slate-200">
                  <Tablet className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-900">
                      {language === 'id' ? 'iPhone & iPad (Safari)' : 'iPhone & iPad (Safari)'}
                    </div>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      {language === 'id'
                        ? 'Buka link di Safari, ketuk ikon Bagikan (Share ↑) di bilah bawah/atas, lalu pilih "Tambahkan ke Layar Utama" (Add to Home Screen).'
                        : 'Open the link in Safari, tap the Share button (↑), then scroll and tap "Add to Home Screen".'}
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 p-3 rounded-lg border border-slate-200">
                  <Laptop className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-900">
                      {language === 'id' ? 'PC / Laptop (Windows & Mac — Chrome / Edge)' : 'PC / Laptop (Windows & Mac — Chrome / Edge)'}
                    </div>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      {language === 'id'
                        ? 'Buka link di Chrome/Edge, klik ikon Install (⊕) di sebelah kanan bilah alamat atau klik tombol "Install Aplikasi" di header atas.'
                        : 'Open the link in Chrome/Edge, click the Install icon (⊕) on the right side of the address bar or click "Install App" in the header.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-[11px] text-blue-900 leading-relaxed">
                <strong>{language === 'id' ? 'Sinkronisasi Realtime Antar Email:' : 'Real-Time Multi-Email Sync:'}</strong>{' '}
                {language === 'id'
                  ? 'Admin cukup menambahkan email Google rekan tim di menu Versi, Audit & Pengaturan → Pengguna & RBAC. Setelah rekan tim login dengan email Google masing-masing, semua data 2D/3D, kapasitas, dan alokasi otomatis berubah realtime di semua perangkat.'
                  : 'Admin simply adds team members’ Google emails under Versions, Audit & Settings → Users & RBAC. Once teammates sign in with their own Google email, all 2D/3D layouts, capacities, and allocations synchronize live across every device.'}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="pwa-force-refresh-btn"
                  onClick={() => void forceRefreshAppBuild()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>{language === 'id' ? 'Hapus Cache & Muat Versi Terbaru' : 'Clear Cache & Reload Latest Version'}</span>
                </button>
                <span className="text-[11px] text-slate-500 tabular-nums" data-testid="pwa-build-version">
                  Build: {buildLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800"
              >
                {language === 'id' ? 'Tutup' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { LanguageCode } from '../../types/warehouse';

export const OfflineIndicator: React.FC<{ language?: LanguageCode }> = ({ language = 'en' }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      data-testid="pwa-offline-indicator"
      className="no-print fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {language === 'id'
          ? 'Mode Offline — Koneksi terputus. Sinkronisasi realtime akan dilanjutkan saat online.'
          : 'Offline Mode — Connection lost. Real-time sync will resume automatically when online.'}
      </span>
    </div>
  );
};

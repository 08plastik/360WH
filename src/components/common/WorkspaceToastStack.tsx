import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bell, Info, X } from 'lucide-react';
import { WorkspaceToastItem } from '../../utils/workspaceNotifications';

interface WorkspaceToastCardProps {
  item: WorkspaceToastItem;
  dismissLabel: string;
  onDismiss: (item: WorkspaceToastItem, manual: boolean) => void;
  onAction?: (item: WorkspaceToastItem) => void;
}

const TONE_STYLES: Record<
  WorkspaceToastItem['tone'],
  {
    card: string;
    iconWrap: string;
    title: string;
    body: string;
    badge: string;
  }
> = {
  info: {
    card: 'bg-white/95 border-blue-200 shadow-blue-950/10',
    iconWrap: 'bg-blue-50 text-blue-600 border-blue-100',
    title: 'text-slate-900',
    body: 'text-slate-600',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  warning: {
    card: 'bg-white/95 border-amber-200 shadow-amber-950/10',
    iconWrap: 'bg-amber-50 text-amber-600 border-amber-100',
    title: 'text-slate-900',
    body: 'text-slate-600',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  neutral: {
    card: 'bg-white/95 border-slate-200 shadow-slate-950/10',
    iconWrap: 'bg-slate-100 text-slate-600 border-slate-200',
    title: 'text-slate-900',
    body: 'text-slate-600',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const WorkspaceToastCard: React.FC<WorkspaceToastCardProps> = ({
  item,
  dismissLabel,
  onDismiss,
  onAction,
}) => {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => {
      onDismiss(item, false);
    }, item.autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [item, onDismiss, paused]);

  const style = TONE_STYLES[item.tone];
  const Icon = item.tone === 'info' ? Info : item.tone === 'warning' ? AlertTriangle : Bell;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={`workspace-toast-${item.id}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto rounded-xl border shadow-lg backdrop-blur-sm p-3.5 transition-all ${style.card}`}
    >
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${style.iconWrap}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-semibold ${style.title}`}>{item.title}</span>
            {item.badge && (
              <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${style.badge}`}>
                {item.badge}
              </span>
            )}
          </div>
          <p className={`mt-1 text-xs leading-relaxed ${style.body}`}>{item.message}</p>
          {item.actionLabel && onAction && (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onAction(item)}
                className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors"
              >
                {item.actionLabel}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item, true)}
          aria-label={dismissLabel}
          className="p-1 -m-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

interface WorkspaceToastStackProps {
  items: WorkspaceToastItem[];
  dismissLabel: string;
  onDismiss: (item: WorkspaceToastItem, manual: boolean) => void;
  onAction?: (item: WorkspaceToastItem) => void;
}

export const WorkspaceToastStack: React.FC<WorkspaceToastStackProps> = ({
  items,
  dismissLabel,
  onDismiss,
  onAction,
}) => {
  if (items.length === 0) return null;

  return (
    <div
      data-testid="workspace-toast-stack"
      className="no-print pointer-events-none fixed bottom-4 right-4 z-40 flex flex-col gap-2.5 w-[min(24rem,calc(100vw-2rem))]"
    >
      {items.map((item) => (
        <WorkspaceToastCard
          key={item.key}
          item={item}
          dismissLabel={dismissLabel}
          onDismiss={onDismiss}
          onAction={onAction}
        />
      ))}
    </div>
  );
};

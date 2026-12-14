import React from 'react';
import { Eye, EyeOff, Lock, PanelLeftClose, Plus, Unlock } from 'lucide-react';
import { t } from '../../i18n/translations';
import { LanguageCode } from '../../types/warehouse';
import {
  LibraryTemplate,
  OBJECT_CATEGORIES,
  VISIBLE_LIBRARY_BY_CATEGORY,
  getCategoryLabel,
  getTemplateLabel,
} from './editorLibrary';

export interface CategoryLockStat {
  total: number;
  locked: number;
  allLocked: boolean;
}

interface ObjectLibrarySidebarProps {
  language: LanguageCode;
  canEdit: boolean;
  isBoundaryLocked: boolean;
  hiddenCategories: Record<string, boolean>;
  categoryLockStats: Record<string, CategoryLockStat>;
  onApplyBoundaryPreset: (preset: 'rect' | 'l_shape' | 'u_shape') => void;
  onToggleBoundaryLock: () => void;
  onToggleCategoryVisibility: (cat: string) => void;
  onToggleCategoryLock: (cat: string) => void;
  onPlaceTemplate: (tpl: LibraryTemplate) => void;
  onCollapse?: () => void;
  className?: string;
}

export const ObjectLibrarySidebar: React.FC<ObjectLibrarySidebarProps> = React.memo(
  ({
    language,
    canEdit,
    isBoundaryLocked,
    hiddenCategories,
    categoryLockStats,
    onApplyBoundaryPreset,
    onToggleBoundaryLock,
    onToggleCategoryVisibility,
    onToggleCategoryLock,
    onPlaceTemplate,
    onCollapse,
    className,
  }) => {
    return (
      <aside
        data-testid="editor-left-panel"
        className={`w-60 bg-white border-r border-slate-200 flex flex-col shrink-0 overflow-y-auto ${className || ''}`}
      >
        <div className="p-3 border-b border-slate-200">
          <div className="flex items-center justify-between gap-1.5 mb-2">
            <span className="text-xs font-semibold text-slate-900 truncate">
              {t(language, 'boundaryPresets')}
            </span>
            <div className="flex items-center gap-1 shrink-0">
            {canEdit && (
              <button
                type="button"
                onClick={onToggleBoundaryLock}
                title={
                  isBoundaryLocked
                    ? t(language, 'unlockBoundaryTitle')
                    : t(language, 'lockBoundaryTitle')
                }
                aria-label={
                  isBoundaryLocked
                    ? t(language, 'unlockBoundaryTitle')
                    : t(language, 'lockBoundaryTitle')
                }
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 border ${
                  isBoundaryLocked
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                }`}
              >
                {isBoundaryLocked ? (
                  <>
                    <Lock className="w-3 h-3" />
                    <span>{t(language, 'btnLocked')}</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3" />
                    <span>{t(language, 'btnOpen')}</span>
                  </>
                )}
              </button>
            )}
            {onCollapse && (
              <button
                type="button"
                data-testid="hide-left-panel-btn"
                onClick={onCollapse}
                title={language === 'id' ? 'Sembunyikan ke kiri' : 'Hide panel to left'}
                aria-label={language === 'id' ? 'Sembunyikan panel Boundary ke kiri' : 'Hide Boundary panel to left'}
                className="p-1 rounded border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={!canEdit || isBoundaryLocked}
              onClick={() => onApplyBoundaryPreset('rect')}
              title={isBoundaryLocked ? t(language, 'unlockBoundaryHint') : '60×40m'}
              className="px-2 py-1 text-[11px] border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              {t(language, 'presetRect')}
            </button>
            <button
              type="button"
              disabled={!canEdit || isBoundaryLocked}
              onClick={() => onApplyBoundaryPreset('l_shape')}
              title={isBoundaryLocked ? t(language, 'unlockBoundaryHint') : t(language, 'presetLShape')}
              className="px-2 py-1 text-[11px] border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              {t(language, 'presetLShape')}
            </button>
            <button
              type="button"
              disabled={!canEdit || isBoundaryLocked}
              onClick={() => onApplyBoundaryPreset('u_shape')}
              title={isBoundaryLocked ? t(language, 'unlockBoundaryHint') : t(language, 'presetUShape')}
              className="px-2 py-1 text-[11px] border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              {t(language, 'presetUShape')}
            </button>
          </div>
        </div>

        <div className="p-3 space-y-4 flex-1 overflow-y-auto">
          {OBJECT_CATEGORIES.map((cat) => {
            const hidden = Boolean(hiddenCategories[cat]);
            const stat = categoryLockStats[cat] || { total: 0, locked: 0, allLocked: false };
            const templates = VISIBLE_LIBRARY_BY_CATEGORY.get(cat) || [];
            const catDisplay = getCategoryLabel(cat, language);

            return (
              <div key={cat}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                    <span>{catDisplay}</span>
                    {stat.locked > 0 && (
                      <span className="text-[10px] font-mono text-amber-600">
                        ({stat.locked}/{stat.total})
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        disabled={stat.total === 0}
                        data-testid={`lock-category-${cat}`}
                        aria-label={
                          stat.allLocked
                            ? `${t(language, 'btnUnlockAll')} ${catDisplay}`
                            : `${t(language, 'btnLockAll')} ${catDisplay}`
                        }
                        title={
                          stat.total === 0
                            ? `${catDisplay} (0)`
                            : stat.allLocked
                              ? `${t(language, 'btnUnlockAll')} ${catDisplay} (${stat.total})`
                              : `${t(language, 'btnLockAll')} ${catDisplay} (${stat.total})`
                        }
                        onClick={() => onToggleCategoryLock(cat)}
                        className={`p-0.5 rounded disabled:opacity-30 ${
                          stat.allLocked
                            ? 'text-amber-600 bg-amber-50 hover:bg-amber-100'
                            : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {stat.allLocked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Toggle ${catDisplay}`}
                      onClick={() => onToggleCategoryVisibility(cat)}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                    >
                      {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.type}
                      type="button"
                      data-testid={`library-tpl-${tpl.type}`}
                      disabled={!canEdit}
                      onClick={() => onPlaceTemplate(tpl)}
                      className="w-full flex items-center justify-between px-2 py-1.5 text-left text-xs rounded border border-slate-100 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-45"
                    >
                      <span className="truncate text-slate-800">
                        {getTemplateLabel(tpl, language)}
                      </span>
                      <Plus className="w-3 h-3 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    );
  }
);

ObjectLibrarySidebar.displayName = 'ObjectLibrarySidebar';

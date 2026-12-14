import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  commitNumericDraft,
  formatNumericDisplay,
  parseLiveNumericDraft,
  stepNumericValue,
} from '../../utils/numericInput';

export interface NumericInputProps {
  value: number;
  onChange: (nextValue: number) => void;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  disabled?: boolean;
  className?: string;
  title?: string;
  'data-testid'?: string;
  'aria-label'?: string;
  /** Change this key (e.g. selected object ID) to reset any in-progress draft immediately */
  resetKey?: string | number;
  /** Show compact inline up/down stepper buttons (default true) */
  showSteppers?: boolean;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onChange,
  step = 0.5,
  min,
  max,
  decimals = 3,
  disabled = false,
  className = '',
  title,
  'data-testid': dataTestId,
  'aria-label': ariaLabel,
  resetKey,
  showSteppers = true,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const valueRef = useRef(value);
  const draftRef = useRef<string>(formatNumericDisplay(value, decimals));
  const onChangeRef = useRef(onChange);

  valueRef.current = value;
  onChangeRef.current = onChange;

  const [draft, setDraft] = useState<string>(() => formatNumericDisplay(value, decimals));
  draftRef.current = draft;

  // Reset draft immediately when switching target entity (resetKey changes)
  useEffect(() => {
    const formatted = formatNumericDisplay(valueRef.current, decimals);
    draftRef.current = formatted;
    setDraft(formatted);
  }, [resetKey, decimals]);

  // Sync external value updates when the user is NOT actively typing in this field
  useEffect(() => {
    if (!isFocusedRef.current) {
      const formatted = formatNumericDisplay(value, decimals);
      if (draftRef.current !== formatted) {
        draftRef.current = formatted;
        setDraft(formatted);
      }
    }
  }, [value, decimals]);

  const applyStep = useCallback(
    (direction: 1 | -1, multiplier = 1) => {
      if (disabled) return;
      const base = commitNumericDraft(draftRef.current, valueRef.current, min, max, decimals);
      const next = stepNumericValue(base, direction, step * multiplier, min, max, decimals);
      const formatted = formatNumericDisplay(next, decimals);
      draftRef.current = formatted;
      setDraft(formatted);
      if (next !== valueRef.current) {
        valueRef.current = next;
        onChangeRef.current(next);
      }
    },
    [disabled, step, min, max, decimals]
  );

  // Non-passive mouse wheel listener so scrolling up/down when focused smoothly steps
  // the number without scrolling the parent Properties sidebar away.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (disabled) return;
      if (document.activeElement !== el) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;
      const direction: 1 | -1 = e.deltaY < 0 ? 1 : -1;
      applyStep(direction, e.shiftKey ? 5 : 1);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [disabled, applyStep]);

  const handleFocus = () => {
    isFocusedRef.current = true;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    draftRef.current = raw;
    setDraft(raw);
    const liveVal = parseLiveNumericDraft(raw, min, max, decimals);
    if (liveVal !== null && liveVal !== valueRef.current) {
      valueRef.current = liveVal;
      onChangeRef.current(liveVal);
    }
  };

  const commitCurrentDraft = () => {
    const committed = commitNumericDraft(draftRef.current, valueRef.current, min, max, decimals);
    const formatted = formatNumericDisplay(committed, decimals);
    draftRef.current = formatted;
    setDraft(formatted);
    if (committed !== valueRef.current) {
      valueRef.current = committed;
      onChangeRef.current(committed);
    }
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    commitCurrentDraft();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      applyStep(1, e.shiftKey ? 5 : 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      applyStep(-1, e.shiftKey ? 5 : 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitCurrentDraft();
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      const reverted = formatNumericDisplay(valueRef.current, decimals);
      draftRef.current = reverted;
      setDraft(reverted);
      isFocusedRef.current = false;
      inputRef.current?.blur();
    }
  };

  return (
    <div className="relative flex items-center">
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        data-testid={dataTestId}
        aria-label={ariaLabel}
        title={title || 'Type number, use Arrow Up/Down, or scroll wheel while focused'}
        disabled={disabled}
        value={draft}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={`w-full border border-slate-200 rounded py-1 font-mono tabular-nums focus:outline-none focus:border-slate-500 disabled:bg-slate-50 disabled:text-slate-500 ${
          showSteppers ? 'pl-2 pr-5' : 'px-2'
        } ${className}`}
      />
      {showSteppers && !disabled && (
        <div className="absolute right-0.5 inset-y-0.5 flex flex-col justify-center">
          <button
            type="button"
            tabIndex={-1}
            aria-label={ariaLabel ? `Increase ${ariaLabel}` : 'Increase value'}
            data-testid={dataTestId ? `${dataTestId}-inc` : undefined}
            onMouseDown={(e) => {
              e.preventDefault();
              inputRef.current?.focus();
              applyStep(1, e.shiftKey ? 5 : 1);
            }}
            className="h-3.5 w-4 flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-t"
          >
            <ChevronUp className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={ariaLabel ? `Decrease ${ariaLabel}` : 'Decrease value'}
            data-testid={dataTestId ? `${dataTestId}-dec` : undefined}
            onMouseDown={(e) => {
              e.preventDefault();
              inputRef.current?.focus();
              applyStep(-1, e.shiftKey ? 5 : 1);
            }}
            className="h-3.5 w-4 flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-b"
          >
            <ChevronDown className="w-2.5 h-2.5" />
          </button>
        </div>
      )}
    </div>
  );
};

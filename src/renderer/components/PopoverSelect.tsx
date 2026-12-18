import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface PopoverSelectOption {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
}

interface PopoverSelectProps {
  value: string;
  options: PopoverSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  leadingIcon?: React.ReactNode;
  disabled?: boolean;
  title?: string;
  placement?: 'top' | 'bottom';
  align?: 'left' | 'right';
  searchable?: boolean;
  searchPlaceholder?: string;
  menuWidthClass?: string;
  triggerClassName?: string;
  triggerStyle?: React.CSSProperties;
  labelClassName?: string;
}

export const PopoverSelect: React.FC<PopoverSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Seleziona',
  leadingIcon,
  disabled = false,
  title,
  placement = 'bottom',
  align = 'left',
  searchable = false,
  searchPlaceholder = 'Cerca...',
  menuWidthClass = 'w-60',
  triggerClassName = '',
  triggerStyle,
  labelClassName = ''
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.description || '').toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (searchable) {
      setTimeout(() => searchRef.current?.focus(), 0);
    }
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, searchable]);

  const menuPosition =
    placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5';
  const menuAlign = align === 'right' ? 'right-0' : 'left-0';

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        disabled={disabled}
        title={title}
        style={triggerStyle}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-border/75 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          open ? 'bg-surface-hover border-border-strong' : 'bg-surface-muted/80 hover:bg-surface-hover'
        } ${triggerClassName}`}
      >
        {leadingIcon && <span className="shrink-0 flex items-center">{leadingIcon}</span>}
        {selected?.icon && !leadingIcon && <span className="shrink-0 flex items-center">{selected.icon}</span>}
        <span className={`truncate flex-1 text-left ${labelClassName}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-ink-muted shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute ${menuPosition} ${menuAlign} ${menuWidthClass} rounded-xl border border-border bg-surface shadow-xl z-50 overflow-hidden`}
        >
          {searchable && options.length > 6 && (
            <div className="p-1.5 border-b border-border/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-canvas border border-border/70 text-[12px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              </div>
            </div>
          )}

          <div className="max-h-72 overflow-y-auto p-1 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-2.5 text-center text-[12px] text-ink-muted">
                Nessun risultato
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                      isSelected
                        ? 'bg-accent-soft text-ink'
                        : 'hover:bg-surface-hover text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-ink truncate">{opt.label}</div>
                      {opt.description && (
                        <div className="text-[11px] text-ink-muted truncate">{opt.description}</div>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-accent shrink-0 stroke-[2.5]" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

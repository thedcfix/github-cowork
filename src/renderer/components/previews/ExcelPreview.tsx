import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Search, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ExcelPreviewCell, ExcelPreviewSheet } from '@shared/types';

function colIndexToLetter(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export const ExcelPreview: React.FC<{ sheets: ExcelPreviewSheet[] }> = ({ sheets }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(100);
  const [selectedCoord, setSelectedCoord] = useState<{ r: number; c: number } | null>(null);
  const [copiedCell, setCopiedCell] = useState(false);

  const current = sheets[activeIdx] || sheets[0];

  useEffect(() => {
    setSelectedCoord(null);
  }, [activeIdx, sheets]);

  const maxCols = useMemo(() => {
    if (!current) return 0;
    return current.rows.reduce((max, row) => Math.max(max, row.length), 0);
  }, [current]);

  const normalizedQuery = search.trim().toLowerCase();

  const matchCount = useMemo(() => {
    if (!current || !normalizedQuery) return 0;
    let count = 0;
    for (const row of current.rows) {
      for (const cell of row) {
        if (
          cell.value.toLowerCase().includes(normalizedQuery) ||
          (cell.formula && cell.formula.toLowerCase().includes(normalizedQuery))
        ) {
          count++;
        }
      }
    }
    return count;
  }, [current, normalizedQuery]);

  if (!current) {
    return (
      <div className="h-full flex items-center justify-center text-[13px] text-ink-muted">
        Nessun foglio disponibile per l&apos;anteprima.
      </div>
    );
  }

  const selectedCell: ExcelPreviewCell | null =
    selectedCoord && current.rows[selectedCoord.r]?.[selectedCoord.c]
      ? current.rows[selectedCoord.r][selectedCoord.c]
      : null;

  const selectedAddress = selectedCoord
    ? `${colIndexToLetter(selectedCoord.c)}${selectedCoord.r + 1}`
    : '';

  const handleCopySelected = () => {
    if (!selectedCell) return;
    navigator.clipboard.writeText(selectedCell.value);
    setCopiedCell(true);
    setTimeout(() => setCopiedCell(false), 1400);
  };

  return (
    <div className="h-full flex flex-col bg-canvas">
      {/* Compact Claude-style Spreadsheet Toolbar */}
      <div className="px-3 py-1.5 border-b border-border/70 bg-surface/80 flex items-center justify-between gap-2 shrink-0">
        <div className="relative flex-1 max-w-[230px]">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca nel foglio..."
            className="w-full pl-8 pr-6 py-1 rounded-lg bg-canvas border border-border/80 text-[12px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-ink-muted hover:text-ink"
              title="Pulisci ricerca"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11.5px] text-ink-muted shrink-0 tabular-nums">
          {normalizedQuery && (
            <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent font-medium">
              {matchCount} {matchCount === 1 ? 'cella' : 'celle'}
            </span>
          )}
          <span className="hidden sm:inline">
            {current.rows.length} righe · {maxCols} col
          </span>

          {/* Compact Zoom Control */}
          <div className="flex items-center gap-0.5 pl-1 border-l border-border/70">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(70, z - 10))}
              disabled={zoom <= 70}
              className="p-1 rounded hover:bg-surface-hover text-ink-secondary hover:text-ink disabled:opacity-35 transition-colors"
              title="Riduci zoom foglio"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="px-1 py-0.5 rounded hover:bg-surface-hover text-[11px] font-medium text-ink-secondary min-w-[36px] text-center"
              title="Ripristina zoom 100%"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(130, z + 10))}
              disabled={zoom >= 130}
              className="p-1 rounded hover:bg-surface-hover text-ink-secondary hover:text-ink disabled:opacity-35 transition-colors"
              title="Aumenta zoom foglio"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Always-visible Formula / Cell Inspector Bar */}
      <div className="px-3 py-1 border-b border-border bg-surface-muted/65 flex items-center gap-2 text-[12px] shrink-0">
        <span className="px-1.5 py-0.5 rounded bg-surface border border-border font-mono text-[11px] font-semibold text-accent min-w-[34px] text-center shrink-0">
          {selectedAddress || '—'}
        </span>
        <span className="text-[11px] font-mono text-ink-muted shrink-0">ƒx</span>
        {selectedCell ? (
          <>
            <span className="flex-1 min-w-0 truncate font-mono text-[11.5px] text-ink">
              {selectedCell.formula
                ? `${selectedCell.formula}  →  ${selectedCell.value}`
                : selectedCell.value || '—'}
            </span>
            <button
              type="button"
              onClick={handleCopySelected}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-surface-hover text-[11px] text-ink-secondary hover:text-ink shrink-0"
              title="Copia valore cella"
            >
              {copiedCell ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCell ? 'Copiato' : 'Copia'}</span>
            </button>
          </>
        ) : (
          <span className="flex-1 min-w-0 truncate text-[11.5px] text-ink-muted">
            Clicca una cella per ispezionare valore o formula
          </span>
        )}
      </div>

      {/* Framed High-Contrast Spreadsheet Canvas */}
      <div className="flex-1 min-h-0 overflow-auto bg-[#e8ebef] dark:bg-[#141518] p-2.5">
        <div className="inline-block min-w-full rounded-lg border border-[#c3c9d4] dark:border-[#3c4048] bg-white dark:bg-[#1e2026] shadow-sm overflow-hidden">
          <table
            style={{ zoom: `${zoom}%` }}
            className="border-collapse text-[12px] tabular-nums min-w-full"
          >
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 w-9 min-w-[36px] bg-[#edf0f4] dark:bg-[#272a31] border-b border-r border-[#c3c9d4] dark:border-[#3c4048] text-[10.5px] font-medium text-ink-muted text-center select-none" />
                {Array.from({ length: maxCols }, (_, cIdx) => (
                  <th
                    key={cIdx}
                    className={`px-2 py-1 border-b border-r border-[#c3c9d4] dark:border-[#3c4048] text-[10.5px] font-semibold text-center select-none ${
                      selectedCoord?.c === cIdx
                        ? 'text-accent bg-accent/15'
                        : 'bg-[#edf0f4] dark:bg-[#272a31] text-ink-secondary'
                    }`}
                  >
                    {colIndexToLetter(cIdx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.rows.map((row, rIdx) => {
                const isRowSelected = selectedCoord?.r === rIdx;
                const isZebra = rIdx % 2 === 1;
                return (
                  <tr key={rIdx} className="group">
                    {/* Sticky row number */}
                    <td
                      className={`sticky left-0 z-10 w-9 min-w-[36px] px-1.5 py-1.5 border-b border-r border-[#c3c9d4] dark:border-[#3c4048] text-[10.5px] text-center select-none font-medium ${
                        isRowSelected
                          ? 'bg-accent/15 text-accent'
                          : 'bg-[#edf0f4] dark:bg-[#272a31] text-ink-secondary'
                      }`}
                    >
                      {rIdx + 1}
                    </td>

                    {Array.from({ length: maxCols }, (_, cIdx) => {
                      const cell = row[cIdx] || { value: '' };
                      const isSelected = isRowSelected && selectedCoord?.c === cIdx;
                      const isMatch =
                        Boolean(normalizedQuery) &&
                        (cell.value.toLowerCase().includes(normalizedQuery) ||
                          Boolean(cell.formula && cell.formula.toLowerCase().includes(normalizedQuery)));

                      return (
                        <td
                          key={cIdx}
                          onClick={() => setSelectedCoord({ r: rIdx, c: cIdx })}
                          title={cell.formula ? `Formula: ${cell.formula}` : cell.value || undefined}
                          className={`px-2.5 py-1.5 border-b border-r border-[#d4d9e2] dark:border-[#32363f] whitespace-nowrap max-w-[190px] truncate cursor-cell transition-colors ${
                            cell.isHeader
                              ? 'bg-[#1B365D] text-white font-semibold border-[#2a4a78]'
                              : isMatch
                                ? 'bg-amber-200/80 dark:bg-amber-500/30 text-ink font-medium'
                                : cell.isBold
                                  ? 'bg-[#f4f6f9] dark:bg-[#282b33] font-semibold text-ink'
                                  : isZebra
                                    ? 'bg-[#fafbfc] dark:bg-[#22242b] text-ink group-hover:bg-accent/5'
                                    : 'bg-white dark:bg-[#1e2026] text-ink group-hover:bg-accent/5'
                          } ${
                            cell.align === 'right'
                              ? 'text-right'
                              : cell.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          } ${isSelected ? 'ring-2 ring-inset ring-accent relative z-10' : ''}`}
                        >
                          <span>{cell.value}</span>
                          {cell.formula && (
                            <span
                              className="inline-block w-1.5 h-1.5 rounded-full bg-accent ml-1.5 align-middle"
                              title={`Formula: ${cell.formula}`}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Excel-style Bottom Sheet Tabs Bar */}
      <div className="px-2.5 py-1.5 border-t border-border bg-surface-muted/70 flex items-center gap-1 overflow-x-auto shrink-0">
        {sheets.map((s, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={s.name}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`px-3 py-1 text-[12px] font-medium rounded-lg transition-colors shrink-0 ${
                isActive
                  ? 'bg-surface text-accent border border-border shadow-sm'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-hover'
              }`}
            >
              {s.name}
            </button>
          );
        })}
      </div>
    </div>
  );
};

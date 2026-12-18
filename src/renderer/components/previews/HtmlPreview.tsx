import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Copy, Eye } from 'lucide-react';

interface HtmlPreviewProps {
  html: string;
}

interface FixedPageMetrics {
  widthPx: number;
  heightPx: number;
}

function cssLengthToPx(value: number, unit: string): number {
  switch (unit.toLowerCase()) {
    case 'mm':
      return Math.round(value * 3.7795275591);
    case 'cm':
      return Math.round(value * 37.795275591);
    case 'in':
      return Math.round(value * 96);
    case 'pt':
      return Math.round(value * 1.3333333333);
    default:
      return Math.round(value);
  }
}

/**
 * Detects fixed print-oriented page dimensions (such as A4 `210mm x 297mm`)
 * so print-styled HTML reports scale cleanly inside narrow side panels.
 */
function detectFixedPageMetrics(html: string): FixedPageMetrics | null {
  const styleBlocks = Array.from(html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi))
    .map((m) => m[1])
    .join('\n');
  if (!styleBlocks) return null;

  const bodyMatch = styleBlocks.match(/\bbody\s*\{([^}]*)\}/i);
  const bodyCss = bodyMatch ? bodyMatch[1] : '';

  const widthMatch = bodyCss.match(/(?:^|[;\s])width\s*:\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|px|pt)\b/i);
  const heightMatch = bodyCss.match(/(?:^|[;\s])(?:min-)?height\s*:\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|px|pt)\b/i);

  if (widthMatch) {
    const widthPx = cssLengthToPx(parseFloat(widthMatch[1]), widthMatch[2]);
    if (widthPx >= 480 && widthPx <= 2000) {
      const heightPx = heightMatch
        ? Math.max(400, cssLengthToPx(parseFloat(heightMatch[1]), heightMatch[2]))
        : Math.round(widthPx * 1.4142);
      return { widthPx, heightPx };
    }
  }

  const pageMatch = styleBlocks.match(/@page\s*\{([^}]*)\}/i);
  if (pageMatch) {
    const pageCss = pageMatch[1];
    if (/size\s*:\s*a4\s+landscape/i.test(pageCss)) {
      return { widthPx: 1123, heightPx: 794 };
    }
    if (/size\s*:\s*a4/i.test(pageCss)) {
      return { widthPx: 794, heightPx: 1123 };
    }
  }

  return null;
}

export const HtmlPreview: React.FC<HtmlPreviewProps> = ({ html }) => {
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  const pageMetrics = useMemo(() => detectFixedPageMetrics(html), [html]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  const scale = useMemo(() => {
    if (!pageMetrics || containerWidth <= 0) return 1;
    const available = Math.max(240, containerWidth - 32);
    return Math.min(1, available / pageMetrics.widthPx);
  }, [pageMetrics, containerWidth]);

  return (
    <div className="h-full flex flex-col bg-canvas">
      {/* Toolbar */}
      <div className="px-3 py-1.5 border-b border-border flex items-center justify-between gap-2 bg-surface/60 shrink-0">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-surface-muted border border-border/70">
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors ${
              mode === 'preview'
                ? 'bg-surface text-ink shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Anteprima</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('source')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors ${
              mode === 'source'
                ? 'bg-surface text-ink shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Codice</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(html);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
          className="inline-flex items-center gap-1 text-[11.5px] text-ink-muted hover:text-ink transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copiato' : 'Copia HTML'}</span>
        </button>
      </div>

      {/* Content */}
      {mode === 'preview' ? (
        pageMetrics ? (
          <div ref={containerRef} className="flex-1 min-h-0 overflow-auto p-4 flex justify-center items-start bg-canvas">
            <div
              className="bg-white rounded-lg shadow-card border border-border/70 overflow-hidden shrink-0"
              style={{
                width: `${Math.round(pageMetrics.widthPx * scale)}px`,
                height: `${Math.round(pageMetrics.heightPx * scale)}px`
              }}
            >
              <iframe
                title="Anteprima HTML"
                srcDoc={html}
                sandbox="allow-scripts"
                className="border-0 bg-white block"
                style={{
                  width: `${pageMetrics.widthPx}px`,
                  height: `${pageMetrics.heightPx}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left'
                }}
              />
            </div>
          </div>
        ) : (
          <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden bg-white">
            <iframe
              title="Anteprima HTML"
              srcDoc={html}
              sandbox="allow-scripts"
              className="w-full h-full border-0 bg-white block"
            />
          </div>
        )
      ) : (
        <pre className="flex-1 overflow-auto p-4 text-[12.5px] leading-relaxed font-mono text-ink whitespace-pre-wrap break-words m-0">
          {html}
        </pre>
      )}
    </div>
  );
};

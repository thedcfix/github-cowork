import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  registerRef: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  targetWidth,
  registerRef
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(1.414);

  useEffect(() => {
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const render = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        if (baseViewport.width > 0) {
          setAspectRatio(baseViewport.height / baseViewport.width);
        }

        const safeWidth = Math.max(240, targetWidth);
        const cssScale = safeWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const viewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        await renderTask.promise;
      } catch (err) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          // Ignore transient cancellation errors during fast resize/zoom
        }
      }
    };

    render();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth]);

  return (
    <div
      ref={(el) => registerRef(pageNumber, el)}
      data-page={pageNumber}
      className="mx-auto bg-white rounded-lg border border-border/70 shadow-card overflow-hidden shrink-0"
      style={{
        width: `${Math.max(240, Math.floor(targetWidth))}px`,
        minHeight: `${Math.floor(Math.max(240, targetWidth) * aspectRatio)}px`
      }}
    >
      <canvas ref={canvasRef} className="block" />
    </div>
  );
};

export const PdfPreview: React.FC<{ dataBase64: string }> = ({ dataBase64 }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [containerWidth, setContainerWidth] = useState(640);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Measure available container width for automatic fit-to-width
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.max(260, el.clientWidth - 28);
      setContainerWidth(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load PDF document from base64
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setLoading(true);
    setError(null);
    setCurrentPage(1);

    try {
      const binary = atob(dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      loadingTask = pdfjsLib.getDocument({ data: bytes });
      loadingTask.promise
        .then((doc) => {
          if (cancelled) {
            return;
          }
          setPdfDoc(doc);
          setNumPages(doc.numPages);
          setLoading(false);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Impossibile aprire il PDF');
            setLoading(false);
          }
        });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dati PDF non validi');
      setLoading(false);
    }

    return () => {
      cancelled = true;
      if (loadingTask) {
        loadingTask.destroy().catch(() => {
          // ignore cleanup errors
        });
      }
      setPdfDoc(null);
    };
  }, [dataBase64]);

  const registerPageRef = (pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefs.current.set(pageNumber, el);
    } else {
      pageRefs.current.delete(pageNumber);
    }
  };

  // Track visible page on scroll
  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container || numPages <= 1) return;
    const viewMid = container.scrollTop + container.clientHeight * 0.35;
    let bestPage = 1;
    let bestDist = Infinity;
    for (let p = 1; p <= numPages; p++) {
      const el = pageRefs.current.get(p);
      if (!el) continue;
      const dist = Math.abs(el.offsetTop - viewMid);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = p;
      }
    }
    setCurrentPage(bestPage);
  };

  const scrollToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(numPages, page));
    setCurrentPage(clamped);
    const el = pageRefs.current.get(clamped);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const targetWidth = Math.floor(containerWidth * zoomFactor);

  return (
    <div className="h-full w-full flex flex-col bg-canvas">
      {/* Compact Claude-style PDF toolbar */}
      <div className="px-3 py-1.5 border-b border-border/70 bg-surface/80 flex items-center justify-between gap-2 shrink-0 text-[12px] text-ink-secondary">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={currentPage <= 1 || numPages === 0}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Pagina precedente"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 font-medium text-ink tabular-nums">
            {numPages > 0 ? `${currentPage} / ${numPages}` : '—'}
          </span>
          <button
            type="button"
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={currentPage >= numPages || numPages === 0}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Pagina successiva"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
            disabled={zoomFactor <= 0.6}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Riduci zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomFactor(1)}
            className="px-2 py-0.5 rounded-md hover:bg-surface-hover text-[11.5px] font-medium text-ink tabular-nums transition-colors"
            title="Adatta alla larghezza"
          >
            {zoomFactor === 1 ? 'Adatta' : `${Math.round(zoomFactor * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
            disabled={zoomFactor >= 2.2}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Aumenta zoom"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {zoomFactor !== 1 && (
            <button
              type="button"
              onClick={() => setZoomFactor(1)}
              className="p-1 rounded-md hover:bg-surface-hover text-accent transition-colors"
              title="Ripristina larghezza intera"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Full-width scrollable pages canvas */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-auto p-3.5 space-y-3.5"
      >
        {loading ? (
          <div className="h-full flex items-center justify-center gap-2 text-[13px] text-ink-muted">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            <span>Rendering PDF…</span>
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-red-500">
            {error}
          </div>
        ) : pdfDoc ? (
          Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
            <PdfPageCanvas
              key={`${pageNum}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              targetWidth={targetWidth}
              registerRef={registerPageRef}
            />
          ))
        ) : null}
      </div>
    </div>
  );
};

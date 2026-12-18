import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, StickyNote } from 'lucide-react';
import type { PptxPreviewSlide } from '@shared/types';

const SLIDE_BASE_WIDTH = 720;
const SLIDE_BASE_HEIGHT = 405;

interface ScaledSlideProps {
  html: string;
  width: number;
  className?: string;
}

const ScaledSlide: React.FC<ScaledSlideProps> = ({ html, width, className = '' }) => {
  const safeWidth = Math.max(180, width);
  const scale = safeWidth / SLIDE_BASE_WIDTH;
  const scaledHeight = Math.round(SLIDE_BASE_HEIGHT * scale);

  return (
    <div
      className={`relative overflow-hidden bg-white select-none ${className}`}
      style={{ width: `${safeWidth}px`, height: `${scaledHeight}px` }}
    >
      <div
        style={{
          width: `${SLIDE_BASE_WIDTH}px`,
          height: `${SLIDE_BASE_HEIGHT}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left'
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
};

export const PptxPreview: React.FC<{ slides: PptxPreviewSlide[] }> = ({ slides }) => {
  const [currentSlide, setCurrentSlide] = useState(1);
  const [stageWidth, setStageWidth] = useState(520);
  const containerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    setCurrentSlide(1);
    if (containerRef.current) containerRef.current.scrollTop = 0;
  }, [slides]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setStageWidth(Math.max(260, el.clientWidth - 28));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || slides.length === 0) return;
    if (container.scrollTop <= 8) {
      setCurrentSlide(1);
      return;
    }
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 16) {
      setCurrentSlide(slides.length);
      return;
    }
    const containerTop = container.getBoundingClientRect().top;
    const midY = containerTop + container.clientHeight * 0.35;

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < slides.length; i++) {
      const el = slideRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const center = (rect.top + rect.bottom) / 2;
      const dist = Math.abs(center - midY);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setCurrentSlide(bestIdx + 1);
  };

  const scrollToSlide = (targetOneBased: number) => {
    const clamped = Math.max(1, Math.min(slides.length, targetOneBased));
    const el = slideRefs.current[clamped - 1];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setCurrentSlide(clamped);
    }
  };

  if (!slides || slides.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-ink-muted">
        Anteprima slide non disponibile. Usa il pulsante &ldquo;Apri&rdquo; per visualizzare la presentazione in PowerPoint.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-canvas">
      {/* Slim Claude-style Vertical Scroll Slide Toolbar */}
      <div className="px-3 py-1.5 border-b border-border/70 bg-surface/80 flex items-center justify-between gap-2 shrink-0 text-[12px] text-ink-secondary">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentSlide <= 1}
            onClick={() => scrollToSlide(currentSlide - 1)}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Slide precedente"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 font-medium text-ink tabular-nums">
            Slide {currentSlide} / {slides.length}
          </span>
          <button
            type="button"
            disabled={currentSlide >= slides.length}
            onClick={() => scrollToSlide(currentSlide + 1)}
            className="p-1 rounded-md hover:bg-surface-hover disabled:opacity-35 transition-colors"
            title="Slide successiva"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="text-[11.5px] text-ink-muted truncate">
          {slides[currentSlide - 1]?.title || ''}
        </span>
      </div>

      {/* Continuous Vertical Scroll Slide Deck */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto bg-[#e8ebef] dark:bg-[#141518] p-3.5"
      >
        <div className="space-y-4">
          {slides.map((s, idx) => (
            <div
              key={s.index}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              className="scroll-mt-3 space-y-2"
            >
              <div className="mx-auto w-fit rounded-xl overflow-hidden border border-[#c8cdd6] dark:border-[#3c4048] shadow-md bg-white">
                <ScaledSlide html={s.html} width={stageWidth} />
              </div>

              {s.notes && (
                <div className="mx-auto rounded-lg bg-surface border border-border/80 px-3 py-2 text-[11.5px] text-ink-secondary" style={{ maxWidth: `${stageWidth}px` }}>
                  <div className="flex items-center gap-1.5 font-semibold text-ink mb-0.5">
                    <StickyNote className="w-3 h-3 text-accent" /> Note relatore
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed m-0">{s.notes}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

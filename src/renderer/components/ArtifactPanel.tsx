import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  PanelRightClose,
  Presentation,
  Sparkles
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import type { ArtifactItem, ArtifactPreviewData, AttachmentItem } from '@shared/types';
import { PdfPreview } from './previews/PdfPreview';
import { WordPreview } from './previews/WordPreview';
import { ExcelPreview } from './previews/ExcelPreview';
import { PptxPreview } from './previews/PptxPreview';
import { HtmlPreview } from './previews/HtmlPreview';

type DocFilter = 'all' | 'output' | 'input';
type PanelView = 'preview' | 'list';

interface UnifiedDocEntry {
  key: string;
  direction: 'output' | 'input';
  id: string;
  title: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  badge: string;
  artifact?: ArtifactItem;
  attachment?: AttachmentItem;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getEntryIcon(entry: UnifiedDocEntry) {
  if (entry.artifact) {
    switch (entry.artifact.type) {
      case 'word':
        return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
      case 'excel':
        return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'powerpoint':
        return <Presentation className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />;
      case 'pdf':
        return <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
      case 'image':
        return <ImageIcon className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />;
      case 'file':
        break;
    }
  }
  const ext = entry.fileName.split('.').pop()?.toLowerCase() || '';
  if (entry.attachment?.isImage || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) {
    return <ImageIcon className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />;
  }
  if (ext === 'pdf') return <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
  if (ext === 'docx') return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
  if (ext === 'xlsx' || ext === 'csv' || ext === 'tsv') {
    return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  }
  if (
    [
      'ts', 'tsx', 'js', 'jsx', 'py', 'json', 'md', 'markdown', 'html', 'htm', 'css', 'sql', 'yaml', 'yml', 'xml',
      'sh', 'ps1', 'bat', 'toml', 'go', 'rs', 'java', 'cs', 'c', 'cpp'
    ].includes(ext)
  ) {
    return <FileCode2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />;
  }
  return <File className="w-4 h-4 text-ink-muted shrink-0" />;
}

export const ArtifactPanel: React.FC = () => {
  const {
    sidebarOpen,
    messages,
    artifacts,
    activeArtifactId,
    activeInputFileId,
    artifactPanelOpen,
    openArtifact,
    openInputFile,
    closeArtifactPanel,
    setDraftPrompt
  } = useAppStore();

  const [view, setView] = useState<PanelView>('preview');
  const [filter, setFilter] = useState<DocFilter>('all');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [preview, setPreview] = useState<ArtifactPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number>(() => window.innerWidth);
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('copilot-desktop:artifact-panel-width'));
      if (saved >= 360 && saved <= 1200) return saved;
    } catch {
      // ignore
    }
    return Math.min(580, Math.max(380, Math.round(window.innerWidth * 0.44)));
  });
  const [resizing, setResizing] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Keep a healthy minimum width for the chat column (messages + single-row composer)
  const computeMaxPanelWidth = (winW: number, isSidebarOpen: boolean): number => {
    const sidebarW = isSidebarOpen ? 272 : 0;
    const minChatW = 546;
    const available = winW - sidebarW - minChatW;
    return Math.max(360, Math.min(Math.floor(winW * 0.65), available));
  };

  const maxPanelWidth = computeMaxPanelWidth(windowWidth, sidebarOpen);
  const effectivePanelWidth = Math.max(360, Math.min(panelWidth, maxPanelWidth));

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startWidth = effectivePanelWidth;

    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      const maxW = computeMaxPanelWidth(window.innerWidth, useAppStore.getState().sidebarOpen);
      const next = Math.max(360, Math.min(maxW, startWidth + delta));
      setPanelWidth(next);
    };

    const onUp = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      const maxW = computeMaxPanelWidth(window.innerWidth, useAppStore.getState().sidebarOpen);
      const finalWidth = Math.max(360, Math.min(maxW, startWidth + delta));
      try {
        localStorage.setItem('copilot-desktop:artifact-panel-width', String(finalWidth));
      } catch {
        // ignore
      }
      setResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Close quick-switcher popover when clicking outside
  useEffect(() => {
    if (!switcherOpen) return;
    const onDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [switcherOpen]);

  // Collect all input attachments from user messages in this chat
  const inputEntries = useMemo<UnifiedDocEntry[]>(() => {
    const seen = new Set<string>();
    const list: UnifiedDocEntry[] = [];
    for (const msg of messages) {
      for (const att of msg.attachments || []) {
        if (seen.has(att.id)) continue;
        seen.add(att.id);
        const ext = att.name.split('.').pop()?.toUpperCase() || 'FILE';
        list.push({
          key: `input:${att.id}`,
          direction: 'input',
          id: att.id,
          title: att.name,
          fileName: att.name,
          filePath: att.path,
          fileSize: att.size,
          badge: ext.slice(0, 6),
          attachment: att
        });
      }
    }
    return list;
  }, [messages]);

  const outputEntries = useMemo<UnifiedDocEntry[]>(() => {
    return artifacts.map((a) => ({
      key: `output:${a.id}`,
      direction: 'output',
      id: a.id,
      title: a.title,
      fileName: a.fileName,
      filePath: a.filePath,
      fileSize: a.fileSize,
      badge:
        a.type === 'word'
          ? 'DOCX'
          : a.type === 'excel'
            ? 'XLSX'
            : a.type === 'powerpoint'
              ? 'PPTX'
              : a.type === 'pdf'
                ? 'PDF'
                : a.type === 'image'
                  ? (a.fileName.includes('.') ? a.fileName.split('.').pop()?.toUpperCase().slice(0, 6) : '') || 'IMG'
                  : (a.fileName.includes('.') ? a.fileName.split('.').pop()?.toUpperCase().slice(0, 6) : '') || 'FILE',
      artifact: a
    }));
  }, [artifacts]);

  const allEntries = useMemo(() => [...outputEntries, ...inputEntries], [outputEntries, inputEntries]);

  const visibleEntries = useMemo(() => {
    if (filter === 'output') return outputEntries;
    if (filter === 'input') return inputEntries;
    return allEntries;
  }, [filter, allEntries, outputEntries, inputEntries]);

  // Jump straight to full-height preview whenever a specific artifact or input file is opened
  useEffect(() => {
    if (activeArtifactId || activeInputFileId) {
      setView('preview');
      setSwitcherOpen(false);
    }
  }, [activeArtifactId, activeInputFileId]);

  const activeEntry = useMemo<UnifiedDocEntry | null>(() => {
    if (activeArtifactId) {
      const found = outputEntries.find((e) => e.id === activeArtifactId);
      if (found) return found;
    }
    if (activeInputFileId) {
      const found = inputEntries.find((e) => e.id === activeInputFileId);
      if (found) return found;
    }
    return allEntries[allEntries.length - 1] || null;
  }, [activeArtifactId, activeInputFileId, outputEntries, inputEntries, allEntries]);

  useEffect(() => {
    if (!artifactPanelOpen || view !== 'preview' || !activeEntry) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    const loader =
      activeEntry.direction === 'output'
        ? window.desktopApi.getArtifactPreview(activeEntry.id)
        : window.desktopApi.getFilePreview(activeEntry.filePath);

    loader
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [artifactPanelOpen, view, activeEntry?.key, activeEntry?.fileSize, activeEntry?.artifact?.createdAt]);

  if (!artifactPanelOpen) return null;

  const handleSelectEntry = (entry: UnifiedDocEntry) => {
    if (entry.direction === 'output') {
      openArtifact(entry.id);
    } else {
      openInputFile(entry.id);
    }
    setView('preview');
    setSwitcherOpen(false);
  };

  const showingPreview = view === 'preview' && activeEntry !== null;

  return (
    <aside
      style={{ width: `${effectivePanelWidth}px` }}
      className={`relative h-full border-l border-border bg-surface flex flex-col shrink-0 ${
        resizing ? 'select-none' : ''
      }`}
    >
      {/* Drag-to-resize handle on left edge */}
      <div
        onMouseDown={startResize}
        title="Trascina per ridimensionare il pannello"
        className={`absolute left-0 top-0 bottom-0 w-1.5 -translate-x-1/2 cursor-col-resize z-30 transition-colors ${
          resizing ? 'bg-accent/60' : 'hover:bg-accent/40'
        }`}
      />

      {showingPreview && activeEntry ? (
        <>
          {/* Compact Preview Header: Collapse Panel (left) + Back to Library + Quick File Switcher */}
          <div className="h-[46px] pl-2.5 pr-[142px] border-b border-border flex items-center gap-1.5 shrink-0 app-drag">
            <button
              onClick={closeArtifactPanel}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors shrink-0 app-no-drag"
              title="Nascondi pannello documenti (Ctrl+Shift+D)"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>

            <span className="h-4 w-px bg-border/80 shrink-0" />

            <div className="flex items-center gap-1.5 min-w-0 flex-1 app-no-drag">
              <button
                onClick={() => setView('list')}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors shrink-0"
                title="Mostra l'elenco di tutti i file (Input e Output)"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>File ({allEntries.length})</span>
              </button>

              <span className="text-border select-none">/</span>

              {/* Quick Switcher Dropdown */}
              <div className="relative min-w-0 flex-1" ref={switcherRef}>
                <button
                  onClick={() => allEntries.length > 1 && setSwitcherOpen((o) => !o)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-lg max-w-full transition-colors ${
                    allEntries.length > 1 ? 'hover:bg-surface-hover cursor-pointer' : 'cursor-default'
                  }`}
                  title={activeEntry.fileName}
                >
                  {getEntryIcon(activeEntry)}
                  <span className="text-[13px] font-semibold text-ink truncate">{activeEntry.title}</span>
                  {allEntries.length > 1 && (
                    <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                  )}
                </button>

                {switcherOpen && allEntries.length > 1 && (
                  <div className="absolute left-0 top-full mt-1 w-80 max-h-72 overflow-y-auto rounded-xl border border-border bg-surface shadow-xl z-30 p-1.5 space-y-0.5">
                    {allEntries.map((entry) => {
                      const isCurrent = entry.key === activeEntry.key;
                      return (
                        <button
                          key={entry.key}
                          onClick={() => handleSelectEntry(entry)}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                            isCurrent
                              ? 'bg-accent-soft text-ink'
                              : 'hover:bg-surface-hover text-ink-secondary'
                          }`}
                        >
                          {getEntryIcon(entry)}
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-ink truncate">{entry.title}</div>
                            <div className="text-[11px] text-ink-muted">
                              {entry.badge} · {formatBytes(entry.fileSize)}
                            </div>
                          </div>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                              entry.direction === 'output'
                                ? 'bg-accent/15 text-accent'
                                : 'bg-surface-muted text-ink-muted border border-border/70'
                            }`}
                          >
                            {entry.direction === 'output' ? 'Output' : 'Input'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Slim Action Bar */}
          <div className="px-3 py-1.5 border-b border-border bg-surface-muted/45 flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => window.desktopApi.openArtifactExternal(activeEntry.filePath)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent hover:bg-accent-hover text-white text-[12px] font-medium transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Apri
            </button>
            {activeEntry.direction === 'output' && (
              <button
                onClick={() => window.desktopApi.saveArtifactAs(activeEntry.filePath, activeEntry.fileName)}
                className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[12px]"
                title="Salva una copia con nome"
              >
                <Download className="w-3.5 h-3.5" /> Salva
              </button>
            )}
            <button
              onClick={() =>
                setDraftPrompt(
                  activeEntry.direction === 'output'
                    ? `Aggiorna il documento esistente "${activeEntry.fileName}" sovrascrivendo lo stesso file (${activeEntry.filePath}): `
                    : `Analizza il file allegato "${activeEntry.fileName}" (${activeEntry.filePath}): `
                )
              }
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink-secondary text-[12px] ml-auto"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              {activeEntry.direction === 'output' ? 'Migliora' : 'Usa nel prompt'}
            </button>
          </div>

          {/* Full-Height Preview Canvas */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {loading ? (
              <div className="h-full flex items-center justify-center gap-2 text-[13px] text-ink-muted">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                <span>Caricamento anteprima…</span>
              </div>
            ) : error ? (
              <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-red-500">
                {error}
              </div>
            ) : preview?.type === 'pdf' ? (
              <PdfPreview dataBase64={preview.dataBase64} />
            ) : preview?.type === 'word' ? (
              <WordPreview html={preview.html} />
            ) : preview?.type === 'excel' ? (
              <ExcelPreview sheets={preview.sheets} />
            ) : preview?.type === 'powerpoint' ? (
              <PptxPreview slides={preview.slides} />
            ) : preview?.type === 'html' ? (
              <HtmlPreview html={preview.html} />
            ) : preview?.type === 'image' ? (
              <div className="h-full w-full overflow-auto bg-canvas p-6 flex items-center justify-center">
                <img
                  src={preview.dataUrl}
                  alt={activeEntry.fileName}
                  className="max-w-full max-h-full object-contain rounded-xl border border-border shadow-card"
                />
              </div>
            ) : preview?.type === 'text' ? (
              <div className="h-full flex flex-col bg-canvas">
                <div className="px-4 py-1.5 border-b border-border flex items-center justify-between text-[11.5px] text-ink-muted">
                  <span className="font-mono uppercase">{preview.language || 'text'}</span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(preview.content);
                      setCopiedText(true);
                      setTimeout(() => setCopiedText(false), 1600);
                    }}
                    className="flex items-center gap-1 hover:text-ink"
                  >
                    {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedText ? 'Copiato' : 'Copia testo'}</span>
                  </button>
                </div>
                <pre className="flex-1 overflow-auto p-4 text-[12.5px] leading-relaxed font-mono text-ink whitespace-pre-wrap break-words m-0">
                  {preview.content}
                </pre>
              </div>
            ) : preview?.type === 'binary' ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-surface-muted border border-border flex items-center justify-center">
                  <File className="w-6 h-6 text-ink-muted" />
                </div>
                <div>
                  <div className="text-[14px] font-medium text-ink">{preview.fileName}</div>
                  <div className="text-[12px] text-ink-muted mt-0.5">
                    {preview.mimeType} · {formatBytes(preview.fileSize)}
                  </div>
                </div>
                <button
                  onClick={() => window.desktopApi.openArtifactExternal(preview.filePath)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[12.5px] font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Apri con app predefinita
                </button>
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <>
          {/* Library View Header */}
          <div className="h-[46px] pl-2.5 pr-[142px] border-b border-border flex items-center gap-2 shrink-0 app-drag">
            <button
              onClick={closeArtifactPanel}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors shrink-0 app-no-drag"
              title="Nascondi pannello documenti (Ctrl+Shift+D)"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>

            <span className="h-4 w-px bg-border/80 shrink-0" />

            <div className="flex items-center gap-2 min-w-0 app-no-drag">
              <FileText className="w-4 h-4 text-accent shrink-0" />
              <span className="text-[13.5px] font-semibold text-ink truncate">Documenti & File</span>
              <span className="text-[11.5px] px-1.5 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-border/70">
                {allEntries.length}
              </span>
            </div>
          </div>

          {/* Filter Tabs: Tutti / Output / Input */}
          <div className="px-4 py-2 border-b border-border/80 bg-surface-muted/40 flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors ${
                filter === 'all'
                  ? 'bg-surface text-ink border border-border shadow-card'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-hover'
              }`}
            >
              Tutti ({allEntries.length})
            </button>
            <button
              onClick={() => setFilter('output')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors ${
                filter === 'output'
                  ? 'bg-surface text-accent border border-accent/40 shadow-card'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-hover'
              }`}
            >
              <ArrowUpFromLine className="w-3 h-3" />
              Output ({outputEntries.length})
            </button>
            <button
              onClick={() => setFilter('input')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors ${
                filter === 'input'
                  ? 'bg-surface text-ink border border-border shadow-card'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-hover'
              }`}
            >
              <ArrowDownToLine className="w-3 h-3" />
              Input ({inputEntries.length})
            </button>
          </div>

          {/* Full-Height File Library List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5 bg-canvas/40">
            {visibleEntries.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center text-ink-muted gap-2">
                <FileText className="w-8 h-8 opacity-35" />
                <div className="text-[13.5px] font-medium text-ink-secondary">
                  {filter === 'output'
                    ? 'Nessun documento generato in questa chat'
                    : filter === 'input'
                      ? 'Nessun file allegato in questa chat'
                      : 'Nessun documento o file allegato'}
                </div>
                <p className="text-[12px] max-w-xs">
                  Qui trovi tutti i documenti generati da Copilot (Word, Excel, PowerPoint, PDF) e i file allegati come input.
                </p>
              </div>
            ) : (
              visibleEntries.map((entry) => (
                <div
                  key={entry.key}
                  onClick={() => handleSelectEntry(entry)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleSelectEntry(entry)}
                  className="group flex items-center gap-3 px-3 py-2.5 rounded-xl bg-surface border border-border hover:border-accent/60 hover:shadow-card transition-all cursor-pointer"
                >
                  <div className="p-2 rounded-lg bg-surface-muted group-hover:bg-accent-soft transition-colors">
                    {getEntryIcon(entry)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-ink truncate">{entry.title}</div>
                    <div className="text-[11.5px] text-ink-muted flex items-center gap-1.5 truncate">
                      <span>{entry.badge}</span>
                      <span>·</span>
                      <span>{formatBytes(entry.fileSize)}</span>
                      <span>·</span>
                      <span className="truncate">{entry.fileName}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[10.5px] px-1.5 py-0.5 rounded font-medium ${
                        entry.direction === 'output'
                          ? 'bg-accent/15 text-accent'
                          : 'bg-surface-muted text-ink-muted border border-border/70'
                      }`}
                    >
                      {entry.direction === 'output' ? 'Output' : 'Input'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.desktopApi.openArtifactExternal(entry.filePath);
                      }}
                      className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Apri con app predefinita"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </aside>
  );
};

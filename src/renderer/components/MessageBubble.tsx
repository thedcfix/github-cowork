import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CornerDownRight,
  File,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderSearch,
  Globe,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Presentation,
  Search,
  Terminal,
  Wrench,
  XCircle
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import { PixelLoader } from './PixelLoader';
import type { ArtifactItem, ChatMessage } from '@shared/types';
import { formatExecutionDuration } from '@shared/format-duration';
import {
  buildMessageTimeline,
  extractToolDetail,
  type ToolCategory,
  type ToolCategoryGroup
} from '@shared/tool-grouping';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getArtifactVisual(artifact: ArtifactItem) {
  switch (artifact.type) {
    case 'word':
      return { icon: <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />, label: 'Word · DOCX' };
    case 'excel':
      return { icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />, label: 'Excel · XLSX' };
    case 'powerpoint':
      return { icon: <Presentation className="w-4 h-4 text-orange-600 dark:text-orange-400" />, label: 'PowerPoint · PPTX' };
    case 'pdf':
      return { icon: <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />, label: 'PDF' };
    case 'image': {
      const ext = artifact.fileName.includes('.') ? artifact.fileName.split('.').pop()?.toUpperCase() : '';
      return {
        icon: <ImageIcon className="w-4 h-4 text-violet-600 dark:text-violet-400" />,
        label: ext ? `Immagine · ${ext}` : 'Immagine'
      };
    }
    case 'file': {
      const extLower = artifact.fileName.includes('.') ? artifact.fileName.split('.').pop()?.toLowerCase() || '' : '';
      const extUpper = extLower ? extLower.toUpperCase() : 'FILE';
      if (extLower === 'csv' || extLower === 'tsv') {
        return { icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />, label: extUpper };
      }
      if (
        [
          'ts', 'tsx', 'js', 'jsx', 'py', 'json', 'md', 'markdown', 'html', 'htm', 'css', 'sql', 'yaml', 'yml', 'xml',
          'sh', 'ps1', 'bat', 'toml', 'go', 'rs', 'java', 'cs'
        ].includes(extLower)
      ) {
        return { icon: <FileCode2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />, label: extUpper };
      }
      return { icon: <File className="w-4 h-4 text-ink-muted" />, label: `File · ${extUpper}` };
    }
  }
}

const CodeBlock: React.FC<{ children?: React.ReactNode; className?: string }> = ({ children, className }) => {
  const [copied, setCopied] = useState(false);
  const lang = className?.replace(/language-/, '').replace(/hljs\s*/, '') || '';

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      return extractText(node.props.children);
    }
    return '';
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(extractText(children));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-border bg-[#1E1E1C] text-[#E2E8F0]">
      <div className="px-3.5 py-1.5 bg-[#282825] border-b border-white/10 flex items-center justify-between text-[11.5px] text-neutral-400">
        <span className="font-mono">{lang || 'code'}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 hover:text-white transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copiato' : 'Copia'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono m-0">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
};

function getCategoryIcon(category: ToolCategory) {
  switch (category) {
    case 'search':
      return <Search className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />;
    case 'fetch':
      return <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
    case 'docgen':
      return <FilePlus2 className="w-3.5 h-3.5 text-accent shrink-0" />;
    case 'files':
      return <FolderSearch className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    case 'terminal':
      return <Terminal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'other':
      return <Wrench className="w-3.5 h-3.5 text-ink-muted shrink-0" />;
  }
}

const ThinkingBlock: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-border/80 bg-surface-muted/60 overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-[12px] font-medium text-ink-secondary hover:text-ink transition-colors"
      >
        <Brain className="w-3.5 h-3.5 text-accent shrink-0" />
        <span>Ragionamento</span>
        {open ? <ChevronDown className="w-3.5 h-3.5 ml-auto" /> : <ChevronRight className="w-3.5 h-3.5 ml-auto" />}
      </button>
      {open && (
        <div className="px-3.5 pb-3 pt-1.5 text-[12.5px] text-ink-muted whitespace-pre-wrap border-t border-border/60 leading-relaxed">
          {text}
        </div>
      )}
    </div>
  );
};

const ToolCategoryRow: React.FC<{ group: ToolCategoryGroup }> = ({ group }) => {
  const [expanded, setExpanded] = useState(false);
  const runningCount = group.items.filter((i) => i.status === 'running').length;
  const failedCount = group.items.filter((i) => i.status === 'failed').length;
  const count = group.items.length;
  const unit = count === 1 ? group.singularUnit : group.pluralUnit;

  // Show preview of single item or latest running item right in the header
  const highlightItem = group.items.find((i) => i.status === 'running') || (count === 1 ? group.items[0] : null);
  const highlightDetail = highlightItem ? extractToolDetail(highlightItem) : undefined;

  return (
    <div className="rounded-xl border border-border/80 bg-surface-muted/55 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-3 py-2 flex items-center gap-2 text-[12.5px] text-ink-secondary hover:text-ink hover:bg-surface-hover/50 transition-colors text-left"
      >
        {runningCount > 0 ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
        ) : (
          getCategoryIcon(group.category)
        )}
        <span className="font-medium text-ink shrink-0">{group.label}</span>
        <span className="text-[11.5px] px-1.5 py-0.5 rounded-md bg-surface border border-border/70 text-ink-muted shrink-0">
          {runningCount > 0 ? `${runningCount} in corso · ` : ''}
          {count} {unit}
        </span>
        {failedCount > 0 && (
          <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-red-500/10 text-red-600 dark:text-red-400 shrink-0">
            {failedCount} errori
          </span>
        )}
        {highlightDetail && !expanded && (
          <span className="text-[12px] text-ink-muted truncate flex-1 min-w-0">
            — {highlightDetail}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 ml-auto shrink-0 text-ink-muted" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 ml-auto shrink-0 text-ink-muted" />
        )}
      </button>

      {expanded && (
        <div className="divide-y divide-border/50 border-t border-border/60 bg-surface/60">
          {group.items.map((tc) => {
            const detail = extractToolDetail(tc);
            return (
              <div key={tc.id} className="px-3.5 py-2 text-[12px] flex items-start gap-2">
                {tc.status === 'running' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent mt-0.5 shrink-0" />
                ) : tc.status === 'failed' ? (
                  <XCircle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-ink truncate">{tc.title || tc.name}</div>
                  {detail && detail !== (tc.title || tc.name) && (
                    <div className="text-ink-muted truncate mt-0.5 font-mono text-[11px]">{detail}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const MarkdownContent: React.FC<{ text: string; muted?: boolean }> = ({ text, muted }) => (
  <div className={muted ? 'chat-prose text-[13.5px] text-ink-secondary' : 'chat-prose'}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeHighlight]}
      components={{
        pre({ children }) {
          const child = React.Children.only(children) as React.ReactElement<{
            className?: string;
            children?: React.ReactNode;
          }>;
          return <CodeBlock className={child?.props?.className}>{child?.props?.children}</CodeBlock>;
        },
        a({ href, children }) {
          const safeHref = (href || '').trim();
          const isExternalWeb = /^https?:\/\//i.test(safeHref);
          const isDocumentLink = /\.(pdf|docx?|xlsx?|pptx?|csv)(\?|#|$)/i.test(safeHref);
          // Never render local/file/document links in chat text — all documents are accessed via the Documenti panel
          if (!isExternalWeb || isDocumentLink) {
            return <span className="font-medium text-ink">{children}</span>;
          }
          return (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                window.open(safeHref, '_blank', 'noopener,noreferrer');
              }}
            >
              {children}
            </a>
          );
        }
      }}
    >
      {text}
    </ReactMarkdown>
  </div>
);

export const MessageBubble: React.FC<{ message: ChatMessage; isStreaming?: boolean }> = ({
  message,
  isStreaming
}) => {
  const openArtifact = useAppStore((s) => s.openArtifact);
  const openInputFile = useAppStore((s) => s.openInputFile);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const timeline = useMemo(() => buildMessageTimeline(message), [message]);

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl px-4 py-3 bg-surface-hover border border-border/70 text-ink shadow-card">
          {message.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2.5">
              {message.attachments.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => openInputFile(att.id)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-border hover:border-accent/60 text-[12px] transition-colors"
                  title="Apri nel pannello Documenti"
                >
                  {att.isImage && att.previewDataUrl ? (
                    <img
                      src={att.previewDataUrl}
                      alt={att.name}
                      className="w-8 h-8 rounded object-cover"
                    />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 text-accent" />
                  )}
                  <span className="max-w-[160px] truncate text-ink-secondary">{att.name}</span>
                </button>
              ))}
            </div>
          )}
          <div className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{message.content}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start">
      <div className="flex-1 min-w-0 space-y-3">
        {/* Chronological step-by-step timeline */}
        {timeline.length > 0 ? (
          timeline.map((block) => {
            if (block.kind === 'thinking') {
              return <ThinkingBlock key={block.id} text={block.text} />;
            }
            if (block.kind === 'step_text') {
              return (
                <div
                  key={block.id}
                  className="pl-3 border-l-2 border-border/90 text-ink-secondary"
                >
                  <MarkdownContent text={block.text} muted />
                </div>
              );
            }
            if (block.kind === 'steering') {
              return (
                <div key={block.id} className="flex justify-end py-1">
                  <div className="max-w-[80%] rounded-2xl px-3.5 py-2.5 bg-accent-soft/70 border border-accent/35 text-ink shadow-card">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-accent mb-1">
                      <CornerDownRight className="w-3 h-3" />
                      <span>Steering</span>
                    </div>
                    {block.attachments && block.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {block.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => openInputFile(att.id)}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface border border-border hover:border-accent/60 text-[11.5px] transition-colors"
                            title="Apri nel pannello Documenti"
                          >
                            <Paperclip className="w-3 h-3 text-accent" />
                            <span className="max-w-[140px] truncate text-ink-secondary">{att.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="text-[14px] leading-relaxed whitespace-pre-wrap break-words">{block.text}</div>
                  </div>
                </div>
              );
            }
            if (block.kind === 'tool_step') {
              return (
                <div key={block.id} className="space-y-1.5 pl-3 border-l-2 border-accent/35">
                  {block.groups.map((grp) => (
                    <ToolCategoryRow key={`${block.id}-${grp.category}`} group={grp} />
                  ))}
                </div>
              );
            }
            return <MarkdownContent key={block.id} text={block.text} />;
          })
        ) : isStreaming ? (
          <div className="flex items-center gap-2.5 text-[13.5px] text-ink-muted py-1">
            <PixelLoader size={22} />
            <span>Copilot sta elaborando…</span>
          </div>
        ) : null}

        {isStreaming && timeline.length > 0 && (
          <div className="flex items-center gap-2 text-[12px] text-ink-muted">
            <PixelLoader size={18} />
            <span>In elaborazione…</span>
          </div>
        )}

        {/* Artifact Cards */}
        {message.artifacts.length > 0 && (
          <div className="flex flex-wrap gap-2.5 pt-1">
            {message.artifacts.map((art) => {
              const vis = getArtifactVisual(art);
              return (
                <button
                  key={art.id}
                  onClick={() => openArtifact(art.id)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-border hover:border-accent/60 hover:shadow-card transition-all text-left group/card max-w-sm"
                >
                  <div className="p-2 rounded-lg bg-surface-muted group-hover/card:bg-accent-soft transition-colors">
                    {vis.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-ink truncate">{art.title}</div>
                    <div className="text-[11.5px] text-ink-muted flex items-center gap-1.5">
                      <span>{vis.label}</span>
                      <span>·</span>
                      <span>{formatBytes(art.fileSize)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Footer actions */}
        {(message.content || message.artifacts.length > 0) && !isStreaming && (
          <div className="flex items-center gap-3 pt-1 opacity-55 group-hover:opacity-100 transition-opacity">
            {message.content && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(message.content);
                  setCopiedMsg(true);
                  setTimeout(() => setCopiedMsg(false), 1600);
                }}
                className="flex items-center gap-1 text-[11.5px] text-ink-muted hover:text-ink"
              >
                {copiedMsg ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedMsg ? 'Copiato' : 'Copia'}</span>
              </button>
            )}
            {message.model && <span className="text-[11px] text-ink-muted">{message.model}</span>}
            {typeof message.durationMs === 'number' && (
              <span
                className="inline-flex items-center gap-1 text-[11px] text-ink-muted tabular-nums"
                title="Tempo di esecuzione"
              >
                <Clock className="w-3 h-3" />
                <span>{formatExecutionDuration(message.durationMs)}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

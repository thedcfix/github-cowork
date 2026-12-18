import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  ChevronDown,
  CornerDownRight,
  Cpu,
  ListOrdered,
  ListPlus,
  Paperclip,
  Play,
  Plus,
  Square,
  X
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import { PopoverSelect, type PopoverSelectOption } from './PopoverSelect';
import type { AttachmentItem } from '@shared/types';

const AGENT_MODE_OPTIONS: PopoverSelectOption[] = [
  { value: 'interactive', label: 'Interactive', description: 'Esegue direttamente il task' },
  { value: 'plan', label: 'Plan', description: 'Pianifica i passaggi prima di agire' }
];

export const Composer: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const {
    draftPrompt,
    setDraftPrompt,
    sendMessage,
    steerMessage,
    enqueueMessage,
    removeQueuedMessage,
    promoteQueuedMessage,
    cancelGeneration,
    activeChatId,
    chats,
    streamingByChat,
    queuedByChat,
    sessionConfig,
    draftConfig,
    settings,
    setChatConfigOption,
    copilotStatus
  } = useAppStore();

  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sendMenuRef = useRef<HTMLDivElement>(null);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const isStreaming = Boolean(activeChatId && streamingByChat[activeChatId]);
  const queuedMessages = (activeChatId && queuedByChat[activeChatId]) || [];
  const hasInput = Boolean(draftPrompt.trim() || attachments.length > 0);
  const canSubmit = hasInput && copilotStatus.authenticated;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 200);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [draftPrompt]);

  useEffect(() => {
    if (!isStreaming) setSendMenuOpen(false);
  }, [isStreaming]);

  useEffect(() => {
    if (!sendMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (sendMenuRef.current && !sendMenuRef.current.contains(e.target as Node)) {
        setSendMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSendMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [sendMenuOpen]);

  const handleSend = async () => {
    const text = draftPrompt.trim();
    if ((!text && attachments.length === 0) || !copilotStatus.authenticated) return;
    const toSend = attachments;
    setAttachments([]);
    setSendMenuOpen(false);
    if (isStreaming) {
      await steerMessage(text || 'Analizza i file allegati.', toSend);
    } else {
      await sendMessage(text || 'Analizza i file allegati.', toSend);
    }
  };

  const handleEnqueue = async () => {
    const text = draftPrompt.trim();
    if ((!text && attachments.length === 0) || !copilotStatus.authenticated) return;
    const toSend = attachments;
    setAttachments([]);
    setSendMenuOpen(false);
    await enqueueMessage(text || 'Analizza i file allegati.', toSend);
  };

  const handlePickFiles = async () => {
    const picked = await window.desktopApi.pickAttachmentFiles();
    if (picked.length > 0) {
      setAttachments((prev) => [...prev, ...picked]);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    const prepared: AttachmentItem[] = [];
    for (const f of files) {
      const filePath = (f as File & { path?: string }).path;
      if (filePath) {
        const item = await window.desktopApi.prepareDroppedFile(filePath);
        if (item) prepared.push(item);
      }
    }
    if (prepared.length > 0) {
      setAttachments((prev) => [...prev, ...prepared]);
    }
  };

  const hiddenSet = useMemo(() => new Set(settings.hiddenModels || []), [settings.hiddenModels]);

  const allowedModels = useMemo(() => {
    if (hiddenSet.size === 0) return sessionConfig.models;
    const filtered = sessionConfig.models.filter((m) => !hiddenSet.has(m.value));
    return filtered.length > 0 ? filtered : sessionConfig.models;
  }, [sessionConfig.models, hiddenSet]);

  const isValidVisibleModel = (val?: string | null) =>
    Boolean(
      val &&
        !hiddenSet.has(val) &&
        (sessionConfig.models.length === 0 || allowedModels.some((m) => m.value === val))
    );

  const currentModel =
    activeChat?.model ||
    (draftConfig.model && !hiddenSet.has(draftConfig.model) ? draftConfig.model : undefined) ||
    (isValidVisibleModel(settings.defaultModel) ? settings.defaultModel : undefined) ||
    (isValidVisibleModel(sessionConfig.currentModel) ? sessionConfig.currentModel : undefined) ||
    allowedModels[0]?.value ||
    '';

  const validEffortValues = useMemo(
    () => new Set(sessionConfig.reasoningEfforts.map((r) => r.value)),
    [sessionConfig.reasoningEfforts]
  );
  const rawEffort =
    activeChat?.reasoningEffort || draftConfig.reasoningEffort || sessionConfig.currentReasoningEffort || '';
  const currentEffort = validEffortValues.has(rawEffort)
    ? rawEffort
    : sessionConfig.currentReasoningEffort && validEffortValues.has(sessionConfig.currentReasoningEffort)
      ? sessionConfig.currentReasoningEffort
      : sessionConfig.reasoningEfforts[0]?.value || '';
  const currentMode = activeChat?.agentMode || draftConfig.agentMode || 'interactive';

  const visibleModels = useMemo(() => {
    if (hiddenSet.size === 0) return sessionConfig.models;
    const filtered = sessionConfig.models.filter(
      (m) => !hiddenSet.has(m.value) || Boolean(activeChat?.model && m.value === activeChat.model)
    );
    return filtered.length > 0 ? filtered : sessionConfig.models;
  }, [sessionConfig.models, hiddenSet, activeChat?.model]);

  const effortConfigId =
    sessionConfig.rawConfigOptions.find(
      (o) =>
        o.category === 'thought_level' ||
        o.id.toLowerCase().includes('reasoning') ||
        o.id.toLowerCase().includes('effort')
    )?.id || 'reasoning_effort';

  const modelOptions = useMemo<PopoverSelectOption[]>(
    () =>
      visibleModels.map((m) => ({
        value: m.value,
        label: m.name,
        description: m.description
      })),
    [visibleModels]
  );

  // Calibrate fixed width of the model dropdown to the longest visible model name
  const modelTriggerWidth = useMemo(() => {
    const labels =
      modelOptions.length > 0
        ? modelOptions.map((o) => o.label)
        : [copilotStatus.authenticated ? 'Modello predefinito' : 'Accedi per i modelli'];
    let maxTextPx = 0;
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const fontFamily = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
        ctx.font = `400 12px ${fontFamily}`;
        for (const label of labels) {
          maxTextPx = Math.max(maxTextPx, ctx.measureText(label).width);
        }
      }
    } catch {
      // Fallback character-based estimate
      const longestLen = Math.max(...labels.map((l) => l.length));
      maxTextPx = longestLen * 7;
    }
    // Overhead: px-2 (16) + leadingIcon (14) + 2*gap-1.5 (12) + chevron (14) + border/buffer (12) = 68px
    return Math.max(140, Math.min(270, Math.ceil(maxTextPx) + 68));
  }, [modelOptions, copilotStatus.authenticated]);

  const formatEffortLabel = (raw: string): string => {
    const lower = raw.trim().toLowerCase();
    if (lower === 'xhigh') return 'XHigh';
    return lower ? lower.charAt(0).toUpperCase() + lower.slice(1) : raw;
  };

  const effortOptions = useMemo<PopoverSelectOption[]>(
    () =>
      sessionConfig.reasoningEfforts.map((r) => ({
        value: r.value,
        label: formatEffortLabel(r.name),
        description: r.description
      })),
    [sessionConfig.reasoningEfforts]
  );

  return (
    <div className={embedded ? 'w-full' : 'shrink-0 px-4 sm:px-6 pb-5 pt-2.5 bg-canvas'}>
      {/* Queued messages tray */}
      {queuedMessages.length > 0 && (
        <div className="max-w-3xl mx-auto mb-2 rounded-xl bg-surface border border-border/80 shadow-card overflow-hidden">
          <div className="px-3 py-1.5 bg-surface-muted/70 border-b border-border/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-secondary">
              <ListOrdered className="w-3.5 h-3.5 text-accent" />
              <span>In coda ({queuedMessages.length})</span>
            </div>
            <span className="text-[11px] text-ink-muted">
              {isStreaming
                ? 'Partiranno automaticamente al termine del task attuale'
                : 'Pronti per essere avviati'}
            </span>
          </div>
          <div className="divide-y divide-border/50 max-h-36 overflow-y-auto">
            {queuedMessages.map((item, idx) => (
              <div key={item.id} className="px-3 py-2 flex items-center gap-2 text-[12.5px]">
                <span className="text-[11px] font-mono text-ink-muted shrink-0 w-5">#{idx + 1}</span>
                <span className="flex-1 min-w-0 truncate text-ink">{item.content}</span>
                {item.attachments.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-muted text-[11px] text-ink-muted shrink-0">
                    <Paperclip className="w-3 h-3" />
                    {item.attachments.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => promoteQueuedMessage(item.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-accent hover:bg-accent-soft transition-colors shrink-0"
                  title={isStreaming ? 'Invia subito come Steering' : 'Avvia subito questo messaggio'}
                >
                  {isStreaming ? (
                    <>
                      <CornerDownRight className="w-3 h-3" />
                      <span>Steer</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>Avvia ora</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => removeQueuedMessage(item.id)}
                  className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors shrink-0"
                  title="Rimuovi dalla coda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`max-w-3xl mx-auto rounded-2xl bg-surface border border-border/80 shadow-composer transition-colors focus-within:border-border-strong ${
          dragging ? 'border-accent' : ''
        }`}
      >
        {/* Attachment chips */}
        {attachments.length > 0 && (
          <div className="px-3.5 pt-3 flex flex-wrap gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-lg bg-surface-muted border border-border text-[12px]"
              >
                {att.isImage && att.previewDataUrl ? (
                  <img src={att.previewDataUrl} alt={att.name} className="w-6 h-6 rounded object-cover" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5 text-ink-muted" />
                )}
                <span className="max-w-[150px] truncate text-ink-secondary">{att.name}</span>
                <button
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  className="p-0.5 rounded hover:bg-border text-ink-muted hover:text-ink"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Textarea */}
        <div className={embedded ? 'px-4 pt-3.5 pb-2.5' : 'px-4 pt-3 pb-2'}>
          <textarea
            ref={textareaRef}
            rows={embedded ? 2 : 1}
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (isStreaming && (e.ctrlKey || e.metaKey)) {
                  void handleEnqueue();
                } else {
                  void handleSend();
                }
              }
            }}
            placeholder={
              !copilotStatus.authenticated
                ? 'Accedi a GitHub Copilot CLI per iniziare a chattare…'
                : isStreaming
                  ? 'Scrivi per fare steering sul task in corso (Invio = Steering · Ctrl+Invio = In coda)…'
                  : 'Scrivi un messaggio o chiedi di creare un file Word, Excel, PowerPoint o PDF…'
            }
            className={`w-full resize-none bg-transparent text-[15px] text-ink placeholder:text-ink-muted focus:outline-none leading-relaxed max-h-[200px] overflow-hidden no-scrollbar ${
              embedded ? 'min-h-[48px]' : ''
            }`}
          />
        </div>

        {/* Bottom toolbar */}
        <div className="px-3 pb-2.5 flex items-end justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
            {/* Attach button */}
            <button
              type="button"
              onClick={handlePickFiles}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors shrink-0"
              title="Allega file o immagini"
            >
              <Plus className="w-4 h-4" />
            </button>

            {/* Model selector */}
            <PopoverSelect
              value={currentModel}
              options={modelOptions}
              onChange={(v) => setChatConfigOption('model', v)}
              disabled={modelOptions.length === 0}
              placeholder={copilotStatus.authenticated ? 'Modello predefinito' : 'Accedi per i modelli'}
              leadingIcon={<Cpu className="w-3.5 h-3.5 text-accent" />}
              placement="top"
              searchable
              searchPlaceholder="Cerca modello..."
              menuWidthClass="w-72"
              title="Modello AI disponibile su GitHub Copilot CLI"
              triggerClassName="h-7 px-2 text-[12px] text-ink-secondary"
              triggerStyle={{ width: `${modelTriggerWidth}px` }}
            />

            {/* Reasoning effort (if supported by selected model) */}
            {effortOptions.length > 0 && (
              <PopoverSelect
                value={currentEffort}
                options={effortOptions}
                onChange={(v) => setChatConfigOption(effortConfigId, v)}
                leadingIcon={<Brain className="w-3.5 h-3.5 text-accent" />}
                placement="top"
                menuWidthClass="w-48"
                title="Livello di ragionamento (Reasoning Effort)"
                triggerClassName="w-[112px] h-7 px-2 text-[12px] text-ink-secondary"
              />
            )}

            {/* Agent Mode (Interactive / Plan) */}
            <PopoverSelect
              value={currentMode}
              options={AGENT_MODE_OPTIONS}
              onChange={(v) => setChatConfigOption('mode', v)}
              placement="top"
              menuWidthClass="w-56"
              title="Modalità agente"
              triggerClassName="w-[104px] h-7 px-2 text-[12px] text-ink-secondary"
            />
          </div>

          {/* Send / Steering + Queue / Stop controls */}
          {isStreaming ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Stop current task */}
              <button
                type="button"
                onClick={() => cancelGeneration()}
                className="w-8 h-8 shrink-0 rounded-xl bg-surface-muted border border-border text-ink hover:bg-surface-hover flex items-center justify-center transition-colors"
                title="Interrompi generazione"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>

              {/* Split Steering / Queue button */}
              <div ref={sendMenuRef} className="relative shrink-0">
                <div
                  className={`inline-flex items-center h-8 rounded-xl overflow-hidden bg-accent text-white transition-opacity ${
                    canSubmit ? 'opacity-100 shadow-sm' : 'opacity-40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={!canSubmit}
                    className={`h-8 w-8 flex items-center justify-center transition-colors ${
                      canSubmit
                        ? 'hover:bg-accent-hover cursor-pointer'
                        : 'cursor-not-allowed'
                    }`}
                    title="Invia come Steering: guida il task in corso (Invio)"
                    aria-label="Invia come Steering"
                  >
                    <CornerDownRight className="w-4 h-4 stroke-[2.2]" />
                  </button>
                  <span className="w-px h-4 bg-white/25 shrink-0" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setSendMenuOpen((v) => !v)}
                    disabled={!copilotStatus.authenticated}
                    className={`h-8 w-6 flex items-center justify-center transition-colors disabled:cursor-not-allowed ${
                      canSubmit
                        ? 'hover:bg-accent-hover'
                        : 'hover:bg-white/10'
                    }`}
                    title="Scegli Steering o Metti in coda"
                    aria-label="Opzioni invio: Steering o Metti in coda"
                    aria-expanded={sendMenuOpen}
                    aria-haspopup="menu"
                  >
                    <ChevronDown className="w-3.5 h-3.5 stroke-[2.2]" />
                  </button>
                </div>

                {sendMenuOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-full right-0 mb-2 w-64 rounded-xl bg-surface border border-border shadow-panel p-1.5 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSubmit}
                      onClick={() => void handleSend()}
                      className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-start gap-2.5"
                    >
                      <CornerDownRight className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-ink">Steering</span>
                          <span className="text-[10.5px] font-mono text-ink-muted bg-surface-muted px-1.5 py-0.5 rounded">
                            Invio
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                          Guida subito il task in corso senza interromperlo
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSubmit}
                      onClick={() => void handleEnqueue()}
                      className="w-full mt-0.5 px-2.5 py-2 rounded-lg text-left hover:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-start gap-2.5"
                    >
                      <ListPlus className="w-4 h-4 text-ink-secondary mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-ink">Metti in coda</span>
                          <span className="text-[10.5px] font-mono text-ink-muted bg-surface-muted px-1.5 py-0.5 rounded">
                            Ctrl+Invio
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                          Esegue il messaggio al termine del task attuale
                        </p>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!canSubmit}
              className="w-8 h-8 shrink-0 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors shadow-sm"
              title="Invia messaggio (Invio)"
            >
              <ArrowUp className="w-4 h-4 stroke-[2.4]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

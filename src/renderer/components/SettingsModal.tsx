import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  X
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import type { MemoryCategory, PermissionMode, ThemeMode } from '@shared/types';

type SettingsTab = 'general' | 'memory';

const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  profile: 'Profilo',
  preference: 'Preferenze',
  project: 'Progetti',
  workflow: 'Workflow',
  general: 'Generale'
};

const MEMORY_CATEGORIES: MemoryCategory[] = ['preference', 'profile', 'project', 'workflow', 'general'];

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    settings,
    updateSettings,
    sessionConfig,
    copilotStatus,
    reconnectCopilot,
    launchCopilotLogin,
    memories,
    refreshMemories,
    addMemory,
    updateMemory,
    deleteMemory,
    clearMemories
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [modelSearch, setModelSearch] = useState('');

  // Memory management state
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryCategory>('preference');
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryCategoryFilter, setMemoryCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState('');
  const [editingMemoryCategory, setEditingMemoryCategory] = useState<MemoryCategory>('general');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    if (settingsOpen) {
      void refreshMemories();
      setConfirmClearAll(false);
      setEditingMemoryId(null);
    }
  }, [settingsOpen, refreshMemories]);

  const hiddenSet = useMemo(() => new Set(settings.hiddenModels || []), [settings.hiddenModels]);
  const allModels = sessionConfig.models;

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return allModels;
    return allModels.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.value.toLowerCase().includes(q) ||
        (m.description || '').toLowerCase().includes(q)
    );
  }, [allModels, modelSearch]);

  const visibleModels = useMemo(
    () => allModels.filter((m) => !hiddenSet.has(m.value)),
    [allModels, hiddenSet]
  );

  const filteredMemories = useMemo(() => {
    const q = memorySearch.trim().toLowerCase();
    return memories.filter((m) => {
      if (memoryCategoryFilter !== 'all' && m.category !== memoryCategoryFilter) return false;
      if (!q) return true;
      return (
        m.content.toLowerCase().includes(q) ||
        MEMORY_CATEGORY_LABELS[m.category].toLowerCase().includes(q)
      );
    });
  }, [memories, memorySearch, memoryCategoryFilter]);

  if (!settingsOpen) return null;

  const memoryEnabled = settings.memoryEnabled !== false;

  const handleAddMemory = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = newMemoryText.trim();
    if (!text) return;
    await addMemory(text, newMemoryCategory);
    setNewMemoryText('');
  };

  const startEditMemory = (id: string, content: string, category: MemoryCategory) => {
    setEditingMemoryId(id);
    setEditingMemoryText(content);
    setEditingMemoryCategory(category);
  };

  const saveEditMemory = async () => {
    if (!editingMemoryId || !editingMemoryText.trim()) return;
    await updateMemory(editingMemoryId, editingMemoryText.trim(), editingMemoryCategory);
    setEditingMemoryId(null);
  };

  const handleClearAllMemories = async () => {
    await clearMemories();
    setConfirmClearAll(false);
    setEditingMemoryId(null);
  };

  const visibleCount = visibleModels.length;
  const activeDefaultModel =
    settings.defaultModel && visibleModels.some((m) => m.value === settings.defaultModel)
      ? settings.defaultModel
      : '';

  const toggleModelVisibility = async (modelValue: string) => {
    const next = new Set(hiddenSet);
    let clearDefault = false;
    if (next.has(modelValue)) {
      next.delete(modelValue);
    } else {
      // Keep at least one model visible
      if (visibleCount <= 1) return;
      next.add(modelValue);
      if (settings.defaultModel === modelValue) {
        clearDefault = true;
      }
    }
    await updateSettings({
      hiddenModels: Array.from(next),
      ...(clearDefault ? { defaultModel: '' } : {})
    });
  };

  const showAllModels = async () => {
    await updateSettings({ hiddenModels: [] });
  };

  const hideInternalModels = async () => {
    const next = new Set(hiddenSet);
    for (const m of allModels) {
      if (/\binternal\b/i.test(m.name) || /\binternal\b/i.test(m.value)) {
        next.add(m.value);
      }
    }
    if (allModels.length - next.size >= 1) {
      const clearDefault = Boolean(settings.defaultModel && next.has(settings.defaultModel));
      await updateSettings({
        hiddenModels: Array.from(next),
        ...(clearDefault ? { defaultModel: '' } : {})
      });
    }
  };

  const hasInternalVisible = allModels.some(
    (m) => !hiddenSet.has(m.value) && (/\binternal\b/i.test(m.name) || /\binternal\b/i.test(m.value))
  );

  const pickOutputDir = async () => {
    const folder = await window.desktopApi.pickWorkspaceFolder();
    if (folder) {
      await updateSettings({ defaultOutputDir: folder });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="w-full max-w-xl h-[min(680px,85vh)] flex flex-col rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-4 pb-0 border-b border-border shrink-0">
          <div className="flex items-center justify-between pb-3">
            <div className="flex items-baseline gap-2">
              <h2 className="font-serif text-[18px] font-semibold text-ink">Impostazioni</h2>
              {copilotStatus.appVersion && (
                <span className="text-[11.5px] font-mono text-ink-muted">v{copilotStatus.appVersion}</span>
              )}
            </div>
            <button
              onClick={() => setSettingsOpen(false)}
              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 -mb-px">
            <button
              type="button"
              onClick={() => setActiveTab('general')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium border-b-2 transition-colors ${
                activeTab === 'general'
                  ? 'border-accent text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Generale</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('memory')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium border-b-2 transition-colors ${
                activeTab === 'memory'
                  ? 'border-accent text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Memoria</span>
              <span
                className={`text-[10.5px] px-1.5 py-0.5 rounded-full font-medium leading-none ${
                  memoryEnabled
                    ? 'bg-accent-soft text-accent'
                    : 'bg-surface-muted text-ink-muted'
                }`}
              >
                {memories.length}
              </span>
            </button>
          </div>
        </div>

        {activeTab === 'general' ? (
        <div className="flex-1 min-h-0 p-5 space-y-5 text-[13.5px] overflow-y-auto">
          {/* Copilot CLI Status */}
          <div className="p-3.5 rounded-xl bg-surface-muted border border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink">GitHub Copilot CLI</span>
              <span
                className={`text-[12px] px-2 py-0.5 rounded-full font-medium ${
                  copilotStatus.authenticated
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                }`}
              >
                {copilotStatus.authenticated
                  ? copilotStatus.version
                    ? `Connesso · CLI v${copilotStatus.version}`
                    : 'Connesso'
                  : copilotStatus.installed
                    ? 'Non autenticato'
                    : 'Non trovato'}
              </span>
            </div>
            {copilotStatus.error && <p className="text-[12px] text-ink-muted">{copilotStatus.error}</p>}
            <div className="flex items-center gap-2 pt-1">
              {!copilotStatus.authenticated && copilotStatus.installed && (
                <button
                  onClick={() => launchCopilotLogin()}
                  disabled={Boolean(copilotStatus.loginInProgress)}
                  className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-[12px] font-medium"
                >
                  {copilotStatus.loginInProgress ? 'Autorizzazione nel browser...' : 'Accedi dal browser'}
                </button>
              )}
              <button
                onClick={() => reconnectCopilot()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[12px]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Riconnetti
              </button>
            </div>
          </div>

          {/* Theme */}
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-ink">Tema interfaccia</div>
              <div className="text-[12px] text-ink-muted">Palette calda in stile Claude</div>
            </div>
            <select
              value={settings.theme}
              onChange={(e) => updateSettings({ theme: e.target.value as ThemeMode })}
              className="px-3 py-1.5 rounded-lg border border-border bg-canvas text-ink text-[13px]"
            >
              <option value="light">Chiaro</option>
              <option value="dark">Scuro</option>
              <option value="system">Sistema</option>
            </select>
          </div>

          {/* Default permission mode */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium text-ink">Permessi predefiniti nuove chat</div>
              <div className="text-[12px] text-ink-muted">Controllo sui tool di Copilot CLI</div>
            </div>
            <select
              value={settings.defaultPermissionMode}
              onChange={(e) => updateSettings({ defaultPermissionMode: e.target.value as PermissionMode })}
              className="px-3 py-1.5 rounded-lg border border-border bg-canvas text-ink text-[13px] shrink-0"
            >
              <option value="ask">Chiedi conferma</option>
              <option value="auto">Auto-approva</option>
              <option value="readonly">Solo lettura</option>
            </select>
          </div>

          {/* Default AI Model */}
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="font-medium text-ink">Modello AI predefinito</div>
              <div className="text-[12px] text-ink-muted">Usato automaticamente per le nuove chat</div>
            </div>
            <select
              value={activeDefaultModel}
              disabled={visibleModels.length === 0}
              onChange={(e) => updateSettings({ defaultModel: e.target.value })}
              className="px-3 py-1.5 rounded-lg border border-border bg-canvas text-ink text-[13px] max-w-[240px] truncate disabled:opacity-60 shrink-0"
            >
              {visibleModels.length === 0 ? (
                <option value="">
                  {copilotStatus.authenticated ? 'Nessun modello disponibile' : 'Accedi per scegliere'}
                </option>
              ) : (
                <>
                  <option value="">Automatico (Copilot CLI)</option>
                  {visibleModels.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          {/* Default Output Folder */}
          <div className="space-y-1.5">
            <div className="font-medium text-ink">Cartella predefinita documenti generati</div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={settings.defaultOutputDir}
                className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-canvas text-[12.5px] text-ink-secondary truncate"
              />
              <button
                onClick={pickOutputDir}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-[12.5px] text-ink shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Cambia
              </button>
            </div>
          </div>

          {/* Visible models in dropdown */}
          <div className="space-y-2.5 pt-2 border-t border-border/70">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-medium text-ink">Modelli visibili nel selettore</div>
                <div className="text-[12px] text-ink-muted">
                  Scegli quali modelli mostrare nel menu. I nuovi modelli di GitHub Copilot appariranno automaticamente.
                </div>
              </div>
              {allModels.length > 0 && (
                <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-surface-muted border border-border text-ink-secondary shrink-0">
                  {visibleCount} / {allModels.length}
                </span>
              )}
            </div>

            {allModels.length === 0 ? (
              <div className="p-3 rounded-xl bg-surface-muted border border-border/70 text-[12px] text-ink-muted">
                {copilotStatus.authenticated
                  ? 'Nessun modello rilevato al momento. Prova a cliccare Riconnetti.'
                  : 'Accedi a GitHub Copilot per caricare i modelli disponibili.'}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="Filtra modelli..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-border bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                    />
                  </div>
                  {hiddenSet.size > 0 && (
                    <button
                      type="button"
                      onClick={showAllModels}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-[12px] text-ink shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" /> Mostra tutti
                    </button>
                  )}
                  {hasInternalVisible && (
                    <button
                      type="button"
                      onClick={hideInternalModels}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-[12px] text-ink-secondary shrink-0"
                    >
                      <EyeOff className="w-3.5 h-3.5" /> Nascondi interni
                    </button>
                  )}
                </div>

                <div className="max-h-56 overflow-y-auto rounded-xl border border-border bg-canvas divide-y divide-border/60">
                  {filteredModels.length === 0 ? (
                    <div className="p-3 text-center text-[12px] text-ink-muted">
                      Nessun modello corrisponde a &ldquo;{modelSearch}&rdquo;
                    </div>
                  ) : (
                    filteredModels.map((m) => {
                      const isVisible = !hiddenSet.has(m.value);
                      const isLastVisible = isVisible && visibleCount <= 1;
                      const isDefault = activeDefaultModel === m.value;
                      return (
                        <button
                          key={m.value}
                          type="button"
                          disabled={isLastVisible}
                          onClick={() => toggleModelVisibility(m.value)}
                          className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left transition-colors ${
                            isLastVisible
                              ? 'opacity-70 cursor-not-allowed'
                              : 'hover:bg-surface-hover cursor-pointer'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-[12.5px] font-medium truncate ${
                                  isVisible ? 'text-ink' : 'text-ink-muted line-through'
                                }`}
                              >
                                {m.name}
                              </span>
                              {isDefault && (
                                <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-accent-soft text-accent shrink-0">
                                  Predefinito
                                </span>
                              )}
                            </div>
                            {m.description && (
                              <div className="text-[11px] text-ink-muted truncate">{m.description}</div>
                            )}
                          </div>
                          <span
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                              isVisible
                                ? 'bg-accent border-accent text-white'
                                : 'bg-surface border-border text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        ) : (
        <div className="flex-1 min-h-0 p-5 space-y-4 text-[13.5px] overflow-y-auto">
          {/* Memory enable toggle */}
          <div className="p-3.5 rounded-xl bg-surface-muted border border-border flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium text-ink">Memoria locale tra le chat</span>
                <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-surface border border-border text-ink-secondary">
                  Solo su questo PC
                </span>
              </div>
              <p className="text-[12px] text-ink-muted leading-relaxed">
                Quando attiva, Copilot Desktop ricorda preferenze, contesto e regole utili tra una chat e l&rsquo;altra.
                I ricordi sono salvati esclusivamente nel database locale dell&rsquo;app (non su GitHub Copilot Memory).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={memoryEnabled}
              onClick={() => updateSettings({ memoryEnabled: !memoryEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer mt-0.5 ${
                memoryEnabled ? 'bg-accent' : 'bg-border-strong'
              }`}
              title={memoryEnabled ? 'Disattiva memoria locale' : 'Attiva memoria locale'}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                  memoryEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {!memoryEnabled && (
            <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[12px] text-amber-800 dark:text-amber-300">
              La memoria è disattivata: i ricordi esistenti restano salvati qui ma non vengono letti né aggiornati nelle chat.
            </div>
          )}

          {/* Add memory manually */}
          <form onSubmit={handleAddMemory} className="space-y-2">
            <div className="text-[12.5px] font-medium text-ink">Aggiungi un ricordo manualmente</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                maxLength={500}
                placeholder="Es. Rispondi sempre in italiano conciso, preferisco slide in stile editoriale..."
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-border bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
              />
              <select
                value={newMemoryCategory}
                onChange={(e) => setNewMemoryCategory(e.target.value as MemoryCategory)}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-canvas text-[12px] text-ink shrink-0"
                title="Categoria del ricordo"
              >
                {MEMORY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {MEMORY_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!newMemoryText.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white text-[12px] font-medium shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Aggiungi
              </button>
            </div>
          </form>

          {/* Search, category filter & clear all */}
          <div className="pt-2 border-t border-border/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[12.5px] font-medium text-ink">
                Ricordi salvati ({memories.length})
              </div>
              {memories.length > 0 && (
                confirmClearAll ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11.5px] text-red-600 dark:text-red-400 font-medium">
                      Eliminare tutti i {memories.length} ricordi?
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleClearAllMemories()}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11.5px] font-medium transition-colors"
                    >
                      Sì, cancella tutti
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-1 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[11.5px] transition-colors"
                    >
                      Annulla
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-[11.5px] font-medium transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Cancella tutti
                  </button>
                )
              )}
            </div>

            {memories.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[160px]">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memorySearch}
                    onChange={(e) => setMemorySearch(e.target.value)}
                    placeholder="Cerca nei ricordi..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-border bg-canvas text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
                </div>
                <select
                  value={memoryCategoryFilter}
                  onChange={(e) => setMemoryCategoryFilter(e.target.value as MemoryCategory | 'all')}
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-canvas text-[12px] text-ink shrink-0"
                >
                  <option value="all">Tutte le categorie</option>
                  {MEMORY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {MEMORY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {memories.length === 0 ? (
              <div className="p-6 rounded-xl bg-surface-muted/70 border border-border/70 text-center space-y-1">
                <Brain className="w-5 h-5 text-ink-muted mx-auto opacity-70" />
                <div className="text-[13px] font-medium text-ink">Nessun ricordo salvato</div>
                <p className="text-[12px] text-ink-muted max-w-sm mx-auto">
                  Puoi aggiungerne uno qui sopra oppure dire in chat &ldquo;ricordati che...&rdquo;: l&rsquo;assistente lo salverà localmente.
                </p>
              </div>
            ) : filteredMemories.length === 0 ? (
              <div className="p-4 rounded-xl bg-canvas border border-border text-center text-[12px] text-ink-muted">
                Nessun ricordo corrisponde ai filtri selezionati.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-border bg-canvas divide-y divide-border/60">
                {filteredMemories.map((mem) => {
                  const isEditing = editingMemoryId === mem.id;
                  return (
                    <div key={mem.id} className="p-3 space-y-2">
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={editingMemoryText}
                            onChange={(e) => setEditingMemoryText(e.target.value)}
                            maxLength={500}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-accent bg-surface text-[12.5px] text-ink focus:outline-none resize-none"
                            autoFocus
                          />
                          <div className="flex items-center justify-between gap-2">
                            <select
                              value={editingMemoryCategory}
                              onChange={(e) => setEditingMemoryCategory(e.target.value as MemoryCategory)}
                              className="px-2 py-1 rounded-lg border border-border bg-surface text-[11.5px] text-ink"
                            >
                              {MEMORY_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {MEMORY_CATEGORY_LABELS[cat]}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingMemoryId(null)}
                                className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-surface-hover text-[11.5px] text-ink-secondary"
                              >
                                Annulla
                              </button>
                              <button
                                type="button"
                                disabled={!editingMemoryText.trim()}
                                onClick={() => void saveEditMemory()}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-white text-[11.5px] font-medium"
                              >
                                <Check className="w-3 h-3" /> Salva
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-[12.5px] text-ink leading-relaxed break-words">{mem.content}</p>
                            <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-ink-muted">
                              <span className="px-1.5 py-0.5 rounded bg-surface-muted border border-border/70 text-ink-secondary font-medium">
                                {MEMORY_CATEGORY_LABELS[mem.category]}
                              </span>
                              <span>·</span>
                              <span>{mem.source === 'manual' ? 'Manuale' : 'Automatico'}</span>
                              <span>·</span>
                              <span>{new Date(mem.updatedAt).toLocaleDateString('it-IT')}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditMemory(mem.id, mem.content, mem.category)}
                              className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
                              title="Modifica ricordo"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteMemory(mem.id)}
                              className="p-1.5 rounded-lg text-ink-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Elimina ricordo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

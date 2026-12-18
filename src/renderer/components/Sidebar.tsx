import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import { AppLogo } from './AppLogo';
import type { ChatSession } from '@shared/types';

function groupChats(chats: ChatSession[]): Array<{ label: string; items: ChatSession[] }> {
  const pinned: ChatSession[] = [];
  const today: ChatSession[] = [];
  const yesterday: ChatSession[] = [];
  const last7: ChatSession[] = [];
  const older: ChatSession[] = [];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDay = 86400000;

  for (const chat of chats) {
    if (chat.pinned) {
      pinned.push(chat);
      continue;
    }
    const ts = new Date(chat.updatedAt).getTime();
    if (ts >= startOfToday) today.push(chat);
    else if (ts >= startOfToday - oneDay) yesterday.push(chat);
    else if (ts >= startOfToday - 7 * oneDay) last7.push(chat);
    else older.push(chat);
  }

  return [
    { label: 'Fissate', items: pinned },
    { label: 'Oggi', items: today },
    { label: 'Ieri', items: yesterday },
    { label: 'Ultimi 7 giorni', items: last7 },
    { label: 'Precedenti', items: older }
  ].filter((g) => g.items.length > 0);
}

export const Sidebar: React.FC = () => {
  const {
    chats,
    activeChatId,
    streamingByChat,
    chatOutcomeByChat,
    searchQuery,
    setSearchQuery,
    selectChat,
    startNewChat,
    updateChatById,
    deleteChat,
    exportChat,
    setSidebarOpen,
    setSettingsOpen,
    settings,
    setTheme,
    copilotStatus
  } = useAppStore();

  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onFocusSearch = () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('copilot-focus-search', onFocusSearch);
    return () => window.removeEventListener('copilot-focus-search', onFocusSearch);
  }, []);

  const groups = useMemo(() => groupChats(chats), [chats]);

  const startRename = (chat: ChatSession) => {
    setRenamingId(chat.id);
    setRenameValue(chat.title);
    setMenuChatId(null);
  };

  const commitRename = async () => {
    if (renamingId && renameValue.trim()) {
      await updateChatById(renamingId, { title: renameValue.trim() });
    }
    setRenamingId(null);
  };

  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
  };

  return (
    <aside className="w-[272px] shrink-0 h-full bg-sidebar border-r border-border flex flex-col select-none">
      {/* Header */}
      <div className="h-[46px] px-3 flex items-center justify-between gap-1 app-drag">
        <div className="flex items-center gap-1.5 min-w-0">
          <AppLogo size={26} className="shadow-sm rounded-[8px] shrink-0" />
          <span className="font-serif font-semibold text-[15px] tracking-tight text-ink whitespace-nowrap">
            Copilot Desktop
          </span>
          {copilotStatus.appVersion && (
            <span
              className="text-[10px] font-mono text-ink-muted bg-surface-hover/80 px-1.5 py-0.5 rounded-md leading-none whitespace-nowrap shrink-0"
              title={`Versione app Copilot Desktop v${copilotStatus.appVersion}`}
            >
              v{copilotStatus.appVersion}
            </span>
          )}
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors shrink-0 app-no-drag"
          title="Nascondi barra laterale (Ctrl+B)"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* New Chat Button */}
      <div className="px-3 pb-2.5">
        <button
          onClick={() => startNewChat()}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-accent/10 hover:bg-accent/15 text-accent font-medium text-[13.5px] transition-colors"
          title="Nuova chat (Ctrl+N)"
        >
          <span className="flex items-center gap-2.5">
            <Plus className="w-4 h-4 stroke-[2.2]" />
            <span>Nuova chat</span>
          </span>
          <span className="text-[10.5px] font-normal text-accent/70">Ctrl+N</span>
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca… (Ctrl+K)"
            className="w-full pl-8 pr-3 py-1.5 text-[13px] rounded-lg bg-surface/70 border border-border focus:outline-none focus:border-accent/60 text-ink placeholder:text-ink-muted transition-colors"
          />
        </div>
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto px-2 space-y-4">
        {groups.length === 0 ? (
          <div className="px-3 py-8 text-center text-[12.5px] text-ink-muted">
            {searchQuery ? 'Nessuna conversazione trovata.' : 'Nessuna conversazione salvata.'}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((chat) => {
                  const isActive = chat.id === activeChatId;
                  const isRenaming = renamingId === chat.id;
                  const isStreaming = Boolean(streamingByChat[chat.id]);
                  const outcome = !isStreaming ? chatOutcomeByChat[chat.id] : undefined;
                  const isCompletedUnread = outcome === 'completed';
                  const isErrorUnread = outcome === 'error';

                  return (
                    <div
                      key={chat.id}
                      onClick={() => !isRenaming && selectChat(chat.id)}
                      className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-surface shadow-card text-ink'
                          : isCompletedUnread
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold hover:bg-surface-hover'
                            : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                      }`}
                    >
                      {isStreaming ? (
                        <Loader2
                          className="w-3.5 h-3.5 shrink-0 text-accent animate-spin"
                          aria-label="In elaborazione"
                        />
                      ) : isCompletedUnread ? (
                        <CheckCircle2
                          className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-label="Completata"
                        />
                      ) : isErrorUnread ? (
                        <AlertCircle
                          className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                          aria-label="Errore"
                        />
                      ) : chat.pinned ? (
                        <Pin className="w-3.5 h-3.5 shrink-0 text-accent" />
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      )}

                      {isRenaming ? (
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 min-w-0 bg-canvas border border-accent rounded px-1.5 py-0.5 text-[13px] text-ink focus:outline-none"
                        />
                      ) : (
                        <span className="flex-1 min-w-0 truncate text-[13px]">{chat.title}</span>
                      )}

                      {!isRenaming && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuChatId(menuChatId === chat.id ? null : chat.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-border/60 text-ink-muted hover:text-ink transition-opacity shrink-0"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {menuChatId === chat.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 top-9 z-30 w-44 rounded-xl bg-surface border border-border shadow-lg py-1 text-[12.5px]"
                        >
                          <button
                            onClick={() => startRename(chat)}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-surface-hover text-ink"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Rinomina
                          </button>
                          <button
                            onClick={async () => {
                              setMenuChatId(null);
                              await updateChatById(chat.id, { pinned: !chat.pinned });
                            }}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-surface-hover text-ink"
                          >
                            <Pin className="w-3.5 h-3.5" /> {chat.pinned ? 'Rimuovi fissaggio' : 'Fissa in alto'}
                          </button>
                          <button
                            onClick={async () => {
                              setMenuChatId(null);
                              await exportChat(chat.id);
                            }}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-surface-hover text-ink"
                          >
                            <Download className="w-3.5 h-3.5" /> Esporta Markdown
                          </button>
                          <div className="my-1 border-t border-border" />
                          <button
                            onClick={async () => {
                              setMenuChatId(null);
                              await deleteChat(chat.id);
                            }}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-red-500/10 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Elimina
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="p-3 border-t border-border flex items-center justify-between gap-2">
        <button
          onClick={() => setSettingsOpen(true)}
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-hover text-[12px] text-ink-secondary transition-colors min-w-0"
          title="Stato Copilot CLI e Impostazioni"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              copilotStatus.authenticated
                ? 'bg-emerald-500'
                : copilotStatus.connecting
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-amber-500'
            }`}
          />
          <span className="truncate">
            {copilotStatus.authenticated
              ? copilotStatus.version
                ? `Copilot CLI v${copilotStatus.version}`
                : 'Copilot attivo'
              : copilotStatus.connecting
                ? 'Connessione…'
                : 'Accesso richiesto'}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
            title={settings.theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          >
            {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
            title="Impostazioni"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};

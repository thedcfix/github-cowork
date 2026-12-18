import React, { useState } from 'react';
import {
  FileText,
  PanelLeftOpen,
  Shield,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { useAppStore } from '../store/app-store';
import { PopoverSelect, type PopoverSelectOption } from './PopoverSelect';
import type { PermissionMode } from '@shared/types';

const PERMISSION_OPTIONS: PopoverSelectOption[] = [
  {
    value: 'auto',
    label: 'Auto-approva',
    description: 'Esegue i tool senza chiedere conferma',
    icon: <ShieldAlert className="w-3.5 h-3.5 text-accent" />
  },
  {
    value: 'ask',
    label: 'Chiedi conferma',
    description: 'Chiede prima di eseguire comandi o modifiche',
    icon: <Shield className="w-3.5 h-3.5 text-amber-600" />
  },
  {
    value: 'readonly',
    label: 'Solo lettura',
    description: 'Blocca scritture e comandi sul sistema',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
  }
];

export const TopBar: React.FC = () => {
  const {
    sidebarOpen,
    setSidebarOpen,
    settings,
    chats,
    activeChatId,
    messages,
    updateActiveChat,
    draftConfig,
    setDraftPermissionMode,
    artifacts,
    artifactPanelOpen,
    toggleArtifactPanel
  } = useAppStore();

  const inputFilesCount = React.useMemo(() => {
    const ids = new Set<string>();
    for (const m of messages) {
      for (const a of m.attachments || []) ids.add(a.id);
    }
    return ids.size;
  }, [messages]);
  const totalDocsCount = artifacts.length + inputFilesCount;

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const handlePermissionChange = async (mode: PermissionMode) => {
    if (!activeChat) {
      setDraftPermissionMode(mode);
    } else {
      await updateActiveChat({ permissionMode: mode });
    }
  };

  const currentPerm =
    activeChat?.permissionMode || draftConfig.permissionMode || settings.defaultPermissionMode || 'auto';

  return (
    <header
      className={`h-[46px] shrink-0 pl-3.5 border-b border-border/60 flex items-center justify-between gap-2.5 bg-canvas/95 backdrop-blur-sm app-drag ${
        artifactPanelOpen ? 'pr-3.5' : 'pr-[142px]'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 app-no-drag">
        {!sidebarOpen && (
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
            title="Mostra barra laterale (Ctrl+B)"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {activeChat ? (
          editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={async () => {
                if (titleDraft.trim()) await updateActiveChat({ title: titleDraft.trim() });
                setEditingTitle(false);
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  if (titleDraft.trim()) await updateActiveChat({ title: titleDraft.trim() });
                  setEditingTitle(false);
                }
                if (e.key === 'Escape') setEditingTitle(false);
              }}
              className="px-2 py-0.5 rounded-md bg-surface border border-accent text-[13.5px] font-medium text-ink focus:outline-none w-56"
            />
          ) : (
            <button
              onClick={() => {
                setTitleDraft(activeChat.title);
                setEditingTitle(true);
              }}
              className="text-[13.5px] font-medium text-ink hover:bg-surface-hover px-2 py-1 rounded-lg truncate max-w-[320px] transition-colors"
              title="Clicca per rinominare"
            >
              {activeChat.title}
            </button>
          )
        ) : (
          <span className="text-[13.5px] font-medium text-ink-secondary px-1">Nuova conversazione</span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
        {/* Permission selector */}
        <PopoverSelect
          value={currentPerm}
          options={PERMISSION_OPTIONS}
          onChange={(v) => handlePermissionChange(v as PermissionMode)}
          align="right"
          menuWidthClass="w-64"
          title="Livello permessi Copilot CLI per questa chat"
          triggerClassName="px-2.5 py-1 text-[12px] text-ink-secondary bg-surface"
          labelClassName="max-w-[108px]"
        />

        {/* Documents (Input & Output) panel toggle */}
        <button
          onClick={toggleArtifactPanel}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] font-medium transition-colors ${
            artifactPanelOpen
              ? 'border-accent/70 bg-accent-soft text-accent'
              : 'border-border bg-surface text-ink-secondary hover:bg-surface-hover hover:text-ink'
          }`}
          title="Apri pannello Documenti (Ctrl+Shift+D)"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>{totalDocsCount > 0 ? `Documenti (${totalDocsCount})` : 'Documenti'}</span>
        </button>
      </div>
    </header>
  );
};

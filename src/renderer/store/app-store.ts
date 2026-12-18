import { create } from 'zustand';
import { getArtifactPriority, pickPreferredArtifact } from '@shared/artifact-priority';
import type {
  AgentMode,
  AppSettings,
  ArtifactItem,
  AttachmentItem,
  ChatMessage,
  ChatSession,
  CopilotStatus,
  ElicitationRequestEvent,
  MemoryCategory,
  MemoryItem,
  MessageSegment,
  PermissionMode,
  PermissionRequestEvent,
  QueuedMessageItem,
  SessionConfigState,
  StreamEvent,
  ThemeMode
} from '@shared/types';

interface AppState {
  // Status & Settings
  copilotStatus: CopilotStatus;
  settings: AppSettings;
  sessionConfig: SessionConfigState;

  // Navigation & UI
  sidebarOpen: boolean;
  settingsOpen: boolean;
  searchQuery: string;
  draftPrompt: string;
  draftConfig: {
    model?: string;
    reasoningEffort?: string;
    agentMode?: AgentMode;
    permissionMode?: PermissionMode;
  };

  // Chats & Messages
  chats: ChatSession[];
  activeChatId: string | null;
  messages: ChatMessage[];
  artifacts: ArtifactItem[];
  activeArtifactId: string | null;
  activeInputFileId: string | null;
  artifactPanelOpen: boolean;
  streamingByChat: Record<string, boolean>;
  queuedByChat: Record<string, QueuedMessageItem[]>;
  chatOutcomeByChat: Record<string, 'completed' | 'error'>;

  // Interactive requests
  pendingPermissions: PermissionRequestEvent[];
  pendingElicitations: ElicitationRequestEvent[];

  // Local App Memories
  memories: MemoryItem[];

  // Actions
  init: () => Promise<void>;
  refreshChats: (query?: string) => Promise<void>;
  setSearchQuery: (q: string) => void;
  setSidebarOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setDraftPrompt: (text: string) => void;

  selectChat: (chatId: string) => Promise<void>;
  startNewChat: () => void;
  setDraftPermissionMode: (mode: PermissionMode) => void;
  createNewChat: () => Promise<ChatSession>;
  updateActiveChat: (
    patch: Partial<Pick<ChatSession, 'title' | 'workspacePath' | 'permissionMode' | 'model' | 'reasoningEffort' | 'agentMode' | 'pinned'>>
  ) => Promise<void>;
  updateChatById: (
    chatId: string,
    patch: Partial<Pick<ChatSession, 'title' | 'pinned'>>
  ) => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  exportChat: (chatId: string) => Promise<void>;

  sendMessage: (content: string, attachments: AttachmentItem[]) => Promise<void>;
  steerMessage: (content: string, attachments: AttachmentItem[]) => Promise<void>;
  enqueueMessage: (content: string, attachments: AttachmentItem[]) => Promise<void>;
  removeQueuedMessage: (queueId: string) => Promise<void>;
  promoteQueuedMessage: (queueId: string) => Promise<void>;
  cancelGeneration: () => Promise<void>;
  setChatConfigOption: (configId: string, value: string) => Promise<void>;

  openArtifact: (artifactId: string) => void;
  openInputFile: (attachmentId: string) => void;
  closeArtifactPanel: () => void;
  toggleArtifactPanel: () => void;

  respondPermission: (requestId: string, optionId: string | null, rememberForChat?: boolean) => Promise<void>;
  respondElicitation: (requestId: string, action: 'accept' | 'decline' | 'cancel', content?: Record<string, unknown>) => Promise<void>;

  setTheme: (theme: ThemeMode) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshMemories: () => Promise<void>;
  addMemory: (content: string, category?: MemoryCategory) => Promise<void>;
  updateMemory: (id: string, content: string, category?: MemoryCategory) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;
  clearMemories: () => Promise<void>;
  reconnectCopilot: () => Promise<void>;
  launchCopilotLogin: () => Promise<void>;

  handleStreamEvent: (evt: StreamEvent) => void;
}

function applyThemeToDom(theme: ThemeMode): void {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
}

export const useAppStore = create<AppState>((set, get) => ({
  copilotStatus: { installed: true, authenticated: false, connecting: true },
  settings: {
    theme: 'light',
    defaultOutputDir: '',
    defaultPermissionMode: 'auto',
    hiddenModels: [],
    memoryEnabled: true
  },
  sessionConfig: { models: [], reasoningEfforts: [], modes: [], rawConfigOptions: [] },

  sidebarOpen: true,
  settingsOpen: false,
  searchQuery: '',
  draftPrompt: '',
  draftConfig: {},

  chats: [],
  activeChatId: null,
  messages: [],
  artifacts: [],
  activeArtifactId: null,
  activeInputFileId: null,
  artifactPanelOpen: false,
  streamingByChat: {},
  queuedByChat: {},
  chatOutcomeByChat: {},

  pendingPermissions: [],
  pendingElicitations: [],
  memories: [],

  init: async () => {
    const api = window.desktopApi;
    const [settings, status, chats, config, memories] = await Promise.all([
      api.getSettings(),
      api.getCopilotStatus(),
      api.listChats(),
      api.getSessionConfig(),
      api.listMemories()
    ]);

    applyThemeToDom(settings.theme);
    set({ settings, copilotStatus: status, chats, sessionConfig: config, memories });

    api.onCopilotStatusChanged((nextStatus) => {
      set({ copilotStatus: nextStatus });
      if (nextStatus.authenticated) {
        api.getSessionConfig(get().activeChatId || undefined).then((cfg) => {
          if (cfg.models.length > 0) set({ sessionConfig: cfg });
        });
      }
    });

    api.onStreamEvent((evt) => {
      get().handleStreamEvent(evt);
    });

    api.onPermissionRequest((req) => {
      set((s) => ({ pendingPermissions: [...s.pendingPermissions, req] }));
    });

    api.onElicitationRequest((req) => {
      set((s) => ({ pendingElicitations: [...s.pendingElicitations, req] }));
    });

    api.onMemoriesChanged((nextMemories) => {
      set({ memories: nextMemories });
    });
  },

  refreshChats: async (query?: string) => {
    const q = query !== undefined ? query : get().searchQuery;
    const chats = await window.desktopApi.listChats(q);
    set({ chats });
  },

  setSearchQuery: (q: string) => {
    set({ searchQuery: q });
    get().refreshChats(q);
  },

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setDraftPrompt: (text) => set({ draftPrompt: text }),

  selectChat: async (chatId: string) => {
    const data = await window.desktopApi.getChat(chatId);
    if (!data) return;
    const config = await window.desktopApi.getSessionConfig(chatId);
    set((s) => {
      const nextOutcomes = { ...s.chatOutcomeByChat };
      delete nextOutcomes[chatId];
      const lastUserPrompt = [...data.messages].reverse().find((m) => m.role === 'user')?.content;
      const latestAssistantWithArtifacts = [...data.messages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.artifacts.length > 0);
      const preferredArtifact = latestAssistantWithArtifacts
        ? pickPreferredArtifact(latestAssistantWithArtifacts.artifacts, lastUserPrompt)
        : pickPreferredArtifact(data.artifacts, lastUserPrompt);
      return {
        activeChatId: chatId,
        messages: data.messages,
        artifacts: data.artifacts,
        queuedByChat: { ...s.queuedByChat, [chatId]: data.queuedMessages || [] },
        activeArtifactId: preferredArtifact?.id ?? null,
        artifactPanelOpen: false,
        chatOutcomeByChat: nextOutcomes,
        sessionConfig: config.models.length > 0 ? config : s.sessionConfig
      };
    });
  },

  startNewChat: () => {
    const { settings, sessionConfig } = get();
    const hiddenSet = new Set(settings.hiddenModels || []);
    const visibleModels = sessionConfig.models.filter((m) => !hiddenSet.has(m.value));
    const preferredModel =
      (settings.defaultModel && visibleModels.some((m) => m.value === settings.defaultModel)
        ? settings.defaultModel
        : undefined) ||
      visibleModels[0]?.value;

    set({
      activeChatId: null,
      messages: [],
      artifacts: [],
      activeArtifactId: null,
      activeInputFileId: null,
      artifactPanelOpen: false,
      draftConfig: {}
    });

    window.desktopApi.getSessionConfig(undefined, preferredModel).then((cfg) => {
      if (get().activeChatId === null && !get().draftConfig.model && cfg.models.length > 0) {
        set({ sessionConfig: cfg });
      }
    }).catch(() => {});
  },

  setDraftPermissionMode: (mode: PermissionMode) => {
    set((s) => ({ draftConfig: { ...s.draftConfig, permissionMode: mode } }));
  },

  createNewChat: async () => {
    const { draftConfig: draft, settings, sessionConfig } = get();
    const hiddenSet = new Set(settings.hiddenModels || []);
    const allowedModels = sessionConfig.models.filter((m) => !hiddenSet.has(m.value));
    const firstVisibleModel = allowedModels[0]?.value;
    const isValidVisible = (val?: string | null) =>
      Boolean(
        val &&
          !hiddenSet.has(val) &&
          (sessionConfig.models.length === 0 || allowedModels.some((m) => m.value === val))
      );

    const effectiveModel =
      (draft.model && !hiddenSet.has(draft.model) ? draft.model : undefined) ||
      (isValidVisible(settings.defaultModel) ? settings.defaultModel : undefined) ||
      (isValidVisible(sessionConfig.currentModel) ? sessionConfig.currentModel : undefined) ||
      firstVisibleModel ||
      draft.model;

    const created = await window.desktopApi.createChat({
      permissionMode: draft.permissionMode,
      model: effectiveModel,
      agentMode: draft.agentMode
    });
    if (
      draft.reasoningEffort &&
      (sessionConfig.reasoningEfforts.length === 0 ||
        sessionConfig.reasoningEfforts.some((r) => r.value === draft.reasoningEffort))
    ) {
      await window.desktopApi.updateChat(created.id, { reasoningEffort: draft.reasoningEffort });
    }
    const chats = await window.desktopApi.listChats(get().searchQuery);
    set({
      chats,
      activeChatId: created.id,
      messages: [],
      artifacts: [],
      activeArtifactId: null,
      activeInputFileId: null,
      artifactPanelOpen: false,
      draftConfig: {}
    });
    return created;
  },

  updateActiveChat: async (patch) => {
    const chatId = get().activeChatId;
    if (!chatId) return;
    const updated = await window.desktopApi.updateChat(chatId, patch);
    set((s) => ({
      chats: s.chats.map((c) => (c.id === chatId ? { ...c, ...updated } : c))
    }));
  },

  updateChatById: async (chatId, patch) => {
    await window.desktopApi.updateChat(chatId, patch);
    await get().refreshChats();
  },

  deleteChat: async (chatId: string) => {
    await window.desktopApi.deleteChat(chatId);
    const chats = await window.desktopApi.listChats(get().searchQuery);
    if (get().activeChatId === chatId) {
      set({
        chats,
        activeChatId: null,
        messages: [],
        artifacts: [],
        activeArtifactId: null,
        artifactPanelOpen: false
      });
    } else {
      set({ chats });
    }
  },

  exportChat: async (chatId: string) => {
    await window.desktopApi.exportChatMarkdown(chatId);
  },

  sendMessage: async (content: string, attachments: AttachmentItem[]) => {
    let chatId = get().activeChatId;
    if (!chatId) {
      const created = await get().createNewChat();
      chatId = created.id;
    }

    const { userMessage, assistantMessageId } = await window.desktopApi.sendMessage({
      chatId,
      content,
      attachments
    });

    const placeholderAssistant: ChatMessage = {
      id: assistantMessageId,
      chatId,
      role: 'assistant',
      content: '',
      attachments: [],
      toolCalls: [],
      artifacts: [],
      model: get().chats.find((c) => c.id === chatId)?.model || get().sessionConfig.currentModel,
      createdAt: new Date().toISOString()
    };

    set((s) => {
      const nextOutcomes = { ...s.chatOutcomeByChat };
      delete nextOutcomes[chatId!];
      return {
        messages: [...s.messages, userMessage, placeholderAssistant],
        streamingByChat: { ...s.streamingByChat, [chatId!]: true },
        chatOutcomeByChat: nextOutcomes,
        draftPrompt: ''
      };
    });

    get().refreshChats();
  },

  steerMessage: async (content: string, attachments: AttachmentItem[]) => {
    const chatId = get().activeChatId;
    if (!chatId) {
      await get().sendMessage(content, attachments);
      return;
    }

    const res = await window.desktopApi.steerMessage({
      chatId,
      content,
      attachments
    });

    if (res.mode === 'prompt') {
      const placeholderAssistant: ChatMessage = {
        id: res.assistantMessageId,
        chatId,
        role: 'assistant',
        content: '',
        attachments: [],
        toolCalls: [],
        artifacts: [],
        model: get().chats.find((c) => c.id === chatId)?.model || get().sessionConfig.currentModel,
        createdAt: new Date().toISOString()
      };
      set((s) => {
        const nextOutcomes = { ...s.chatOutcomeByChat };
        delete nextOutcomes[chatId];
        return {
          messages: [...s.messages, res.userMessage, placeholderAssistant],
          streamingByChat: { ...s.streamingByChat, [chatId]: true },
          chatOutcomeByChat: nextOutcomes,
          draftPrompt: ''
        };
      });
      get().refreshChats();
    } else {
      set({ draftPrompt: '' });
    }
  },

  enqueueMessage: async (content: string, attachments: AttachmentItem[]) => {
    const chatId = get().activeChatId;
    if (!chatId) {
      await get().sendMessage(content, attachments);
      return;
    }

    const res = await window.desktopApi.enqueueMessage({
      chatId,
      content,
      attachments
    });

    if (res.mode === 'prompt') {
      const placeholderAssistant: ChatMessage = {
        id: res.assistantMessageId,
        chatId,
        role: 'assistant',
        content: '',
        attachments: [],
        toolCalls: [],
        artifacts: [],
        model: get().chats.find((c) => c.id === chatId)?.model || get().sessionConfig.currentModel,
        createdAt: new Date().toISOString()
      };
      set((s) => {
        const nextOutcomes = { ...s.chatOutcomeByChat };
        delete nextOutcomes[chatId];
        return {
          messages: [...s.messages, res.userMessage, placeholderAssistant],
          streamingByChat: { ...s.streamingByChat, [chatId]: true },
          chatOutcomeByChat: nextOutcomes,
          draftPrompt: ''
        };
      });
      get().refreshChats();
    } else {
      set({ draftPrompt: '' });
    }
  },

  removeQueuedMessage: async (queueId: string) => {
    const chatId = get().activeChatId;
    if (!chatId) return;
    const next = await window.desktopApi.removeQueuedMessage({ chatId, queueId });
    set((s) => ({
      queuedByChat: { ...s.queuedByChat, [chatId]: next }
    }));
  },

  promoteQueuedMessage: async (queueId: string) => {
    const chatId = get().activeChatId;
    if (!chatId) return;
    await window.desktopApi.promoteQueuedMessage({ chatId, queueId });
  },

  cancelGeneration: async () => {
    const chatId = get().activeChatId;
    if (!chatId) return;
    await window.desktopApi.cancelGeneration(chatId);
    set((s) => ({ streamingByChat: { ...s.streamingByChat, [chatId]: false } }));
  },

  setChatConfigOption: async (configId: string, value: string) => {
    const chatId = get().activeChatId;
    if (!chatId) {
      const isEffortConfig =
        configId === 'thought_level' ||
        configId.toLowerCase().includes('reasoning') ||
        configId.toLowerCase().includes('effort');

      set((s) => {
        const nextDraft = { ...s.draftConfig };
        const nextSession = { ...s.sessionConfig };
        if (configId === 'model') {
          nextDraft.model = value;
          nextDraft.reasoningEffort = undefined;
          nextSession.currentModel = value;
        } else if (isEffortConfig) {
          nextDraft.reasoningEffort = value;
          nextSession.currentReasoningEffort = value;
        } else if (configId === 'mode') {
          nextDraft.agentMode = value as AgentMode;
          nextSession.currentMode = value as AgentMode;
        }
        return { draftConfig: nextDraft, sessionConfig: nextSession };
      });

      // Dynamically query Copilot CLI for this model's supported reasoning effort levels
      if (configId === 'model') {
        const modelCfg = await window.desktopApi.getSessionConfig(undefined, value).catch(() => null);
        if (modelCfg && get().activeChatId === null && get().draftConfig.model === value) {
          set((s) => ({
            sessionConfig: {
              ...modelCfg,
              currentModel: value,
              currentMode: s.draftConfig.agentMode || modelCfg.currentMode || 'interactive'
            }
          }));
        }
      }
      return;
    }
    const nextCfg = await window.desktopApi.setChatConfig({ chatId, configId, value });
    const chats = await window.desktopApi.listChats(get().searchQuery);
    set({
      chats,
      sessionConfig: nextCfg.models.length > 0 ? nextCfg : get().sessionConfig
    });
  },

  openArtifact: (artifactId: string) => {
    set({ activeArtifactId: artifactId, activeInputFileId: null, artifactPanelOpen: true });
  },

  openInputFile: (attachmentId: string) => {
    set({ activeInputFileId: attachmentId, activeArtifactId: null, artifactPanelOpen: true });
  },

  closeArtifactPanel: () => set({ artifactPanelOpen: false }),

  toggleArtifactPanel: () => set((s) => ({ artifactPanelOpen: !s.artifactPanelOpen })),

  respondPermission: async (requestId, optionId, rememberForChat) => {
    await window.desktopApi.respondPermission({ requestId, optionId, rememberForChat });
    set((s) => ({
      pendingPermissions: s.pendingPermissions.filter((p) => p.requestId !== requestId)
    }));
  },

  respondElicitation: async (requestId, action, content) => {
    await window.desktopApi.respondElicitation({ requestId, action, content });
    set((s) => ({
      pendingElicitations: s.pendingElicitations.filter((e) => e.requestId !== requestId)
    }));
  },

  setTheme: async (theme: ThemeMode) => {
    applyThemeToDom(theme);
    const updated = await window.desktopApi.updateSettings({ theme });
    set({ settings: updated });
  },

  updateSettings: async (patch) => {
    const updated = await window.desktopApi.updateSettings(patch);
    if (patch.theme) applyThemeToDom(patch.theme);
    set({ settings: updated });

    // If defaultModel or hiddenModels changed while on an empty new chat, refresh model-specific effort options
    if ((patch.defaultModel !== undefined || patch.hiddenModels !== undefined) && !get().activeChatId && !get().draftConfig.model) {
      const hiddenSet = new Set(updated.hiddenModels || []);
      const visibleModels = get().sessionConfig.models.filter((m) => !hiddenSet.has(m.value));
      const targetModel =
        (updated.defaultModel && visibleModels.some((m) => m.value === updated.defaultModel)
          ? updated.defaultModel
          : undefined) ||
        visibleModels[0]?.value;
      if (targetModel) {
        const cfg = await window.desktopApi.getSessionConfig(undefined, targetModel).catch(() => null);
        if (cfg && !get().activeChatId && !get().draftConfig.model && cfg.models.length > 0) {
          set({ sessionConfig: cfg });
        }
      }
    }
  },

  refreshMemories: async () => {
    const memories = await window.desktopApi.listMemories();
    set({ memories });
  },

  addMemory: async (content, category) => {
    await window.desktopApi.addMemory({ content, category });
    const memories = await window.desktopApi.listMemories();
    set({ memories });
  },

  updateMemory: async (id, content, category) => {
    await window.desktopApi.updateMemory({ id, content, category });
    const memories = await window.desktopApi.listMemories();
    set({ memories });
  },

  deleteMemory: async (id) => {
    await window.desktopApi.deleteMemory(id);
    const memories = await window.desktopApi.listMemories();
    set({ memories });
  },

  clearMemories: async () => {
    await window.desktopApi.clearMemories();
    set({ memories: [] });
  },

  reconnectCopilot: async () => {
    const status = await window.desktopApi.reconnectCopilot();
    const cfg = await window.desktopApi.getSessionConfig(get().activeChatId || undefined);
    set({
      copilotStatus: status,
      sessionConfig: cfg.models.length > 0 ? cfg : get().sessionConfig
    });
  },

  launchCopilotLogin: async () => {
    await window.desktopApi.launchCopilotLogin();
  },

  handleStreamEvent: (evt: StreamEvent) => {
    const state = get();
    if (evt.type === 'config_update' && evt.config) {
      set({ sessionConfig: evt.config });
      return;
    }

    if (evt.type === 'queue_update' && evt.queuedMessages) {
      set((s) => ({
        queuedByChat: { ...s.queuedByChat, [evt.chatId]: evt.queuedMessages! }
      }));
      return;
    }

    if (evt.type === 'turn_started' && evt.userMessage && evt.assistantMessage) {
      set((s) => {
        const nextOutcomes = { ...s.chatOutcomeByChat };
        delete nextOutcomes[evt.chatId];
        const nextState: Partial<AppState> = {
          streamingByChat: { ...s.streamingByChat, [evt.chatId]: true },
          chatOutcomeByChat: nextOutcomes
        };
        if (evt.chatId === s.activeChatId) {
          const existingIds = new Set(s.messages.map((m) => m.id));
          const toAppend: ChatMessage[] = [];
          if (!existingIds.has(evt.userMessage!.id)) toAppend.push(evt.userMessage!);
          if (!existingIds.has(evt.assistantMessage!.id)) toAppend.push(evt.assistantMessage!);
          if (toAppend.length > 0) {
            nextState.messages = [...s.messages, ...toAppend];
          }
        }
        return nextState;
      });
      get().refreshChats();
      return;
    }

    if (evt.chatId !== state.activeChatId) {
      if (evt.type === 'done' || evt.type === 'error') {
        set((s) => ({
          streamingByChat: { ...s.streamingByChat, [evt.chatId]: false },
          chatOutcomeByChat: {
            ...s.chatOutcomeByChat,
            [evt.chatId]: evt.type === 'done' ? 'completed' : 'error'
          }
        }));
        get().refreshChats();
      }
      return;
    }

    if (evt.type === 'chunk' && evt.text) {
      set((s) => ({
        messages: s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const prevSegments: MessageSegment[] = m.segments ? [...m.segments] : [];
          const last = prevSegments[prevSegments.length - 1];
          let nextContent = m.content;
          if (last && last.type === 'text') {
            prevSegments[prevSegments.length - 1] = { ...last, text: last.text + evt.text! };
          } else {
            if (nextContent && !nextContent.endsWith('\n')) {
              nextContent += '\n\n';
            }
            prevSegments.push({ id: `txt-${prevSegments.length}`, type: 'text', text: evt.text! });
          }
          return { ...m, content: nextContent + evt.text!, segments: prevSegments };
        })
      }));
    } else if (evt.type === 'thinking' && evt.text) {
      set((s) => ({
        messages: s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const prevSegments: MessageSegment[] = m.segments ? [...m.segments] : [];
          const last = prevSegments[prevSegments.length - 1];
          if (last && last.type === 'thinking') {
            prevSegments[prevSegments.length - 1] = { ...last, text: last.text + evt.text! };
          } else {
            prevSegments.push({ id: `thk-${prevSegments.length}`, type: 'thinking', text: evt.text! });
          }
          return { ...m, thinking: (m.thinking || '') + evt.text!, segments: prevSegments };
        })
      }));
    } else if ((evt.type === 'tool_start' || evt.type === 'tool_update') && evt.toolCall) {
      const tc = evt.toolCall;
      set((s) => ({
        messages: s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const exists = m.toolCalls.some((t) => t.id === tc.id);
          const nextTools = exists
            ? m.toolCalls.map((t) => (t.id === tc.id ? tc : t))
            : [...m.toolCalls, tc];
          const prevSegments: MessageSegment[] = m.segments ? [...m.segments] : [];
          const hasToolSeg = prevSegments.some((seg) => seg.type === 'tool' && seg.toolCallId === tc.id);
          if (!hasToolSeg) {
            prevSegments.push({ id: `seg-${tc.id}`, type: 'tool', toolCallId: tc.id });
          }
          return { ...m, toolCalls: nextTools, segments: prevSegments };
        })
      }));
    } else if (evt.type === 'steering_injected' && evt.steeringSegment) {
      const seg = evt.steeringSegment;
      set((s) => ({
        messages: s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const prevSegments: MessageSegment[] = m.segments ? [...m.segments] : [];
          if (prevSegments.some((existing) => existing.id === seg.id)) return m;
          return { ...m, segments: [...prevSegments, seg] };
        })
      }));
    } else if (evt.type === 'artifact_created' && evt.artifact) {
      const art = evt.artifact;
      set((s) => {
        const hasArt = s.artifacts.some((a) => a.id === art.id);
        const nextArtifacts = hasArt ? s.artifacts.map((a) => (a.id === art.id ? art : a)) : [...s.artifacts, art];
        const nextMessages = s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const existsInMsg = m.artifacts.some((a) => a.id === art.id);
          return {
            ...m,
            artifacts: existsInMsg ? m.artifacts.map((a) => (a.id === art.id ? art : a)) : [...m.artifacts, art]
          };
        });

        // Determine the user prompt for this turn so the requested document format takes priority
        const msgIdx = nextMessages.findIndex((m) => m.id === evt.messageId);
        let turnPrompt: string | undefined;
        for (let i = (msgIdx >= 0 ? msgIdx : nextMessages.length) - 1; i >= 0; i--) {
          if (nextMessages[i].role === 'user') {
            turnPrompt = nextMessages[i].content;
            break;
          }
        }

        const currentActive = s.activeArtifactId
          ? nextArtifacts.find((a) => a.id === s.activeArtifactId)
          : undefined;
        const shouldSwitchActive =
          !currentActive ||
          currentActive.messageId !== evt.messageId ||
          getArtifactPriority(art, turnPrompt) >= getArtifactPriority(currentActive, turnPrompt);

        return {
          artifacts: nextArtifacts,
          messages: nextMessages,
          activeArtifactId: shouldSwitchActive ? art.id : s.activeArtifactId,
          activeInputFileId: shouldSwitchActive ? null : s.activeInputFileId,
          artifactPanelOpen: true
        };
      });
    } else if (evt.type === 'done') {
      set((s) => ({
        streamingByChat: { ...s.streamingByChat, [evt.chatId]: false },
        messages:
          typeof evt.durationMs === 'number'
            ? s.messages.map((m) => (m.id === evt.messageId ? { ...m, durationMs: evt.durationMs } : m))
            : s.messages
      }));
      get().refreshChats();
    } else if (evt.type === 'error') {
      const errText = evt.error || 'Impossibile completare la richiesta.';
      set((s) => ({
        streamingByChat: { ...s.streamingByChat, [evt.chatId]: false },
        messages: s.messages.map((m) => {
          if (m.id !== evt.messageId) return m;
          const nextContent = m.content
            ? `${m.content}\n\n**Errore:** ${errText}`
            : `**Errore:** ${errText}`;
          return {
            ...m,
            content: nextContent,
            ...(typeof evt.durationMs === 'number' ? { durationMs: evt.durationMs } : {})
          };
        })
      }));
      get().refreshChats();
    }
  }
}));

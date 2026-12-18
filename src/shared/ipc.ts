import type {
  AgentMode,
  AppSettings,
  ArtifactItem,
  ArtifactPreviewData,
  AttachmentItem,
  ChatMessage,
  ChatSession,
  CopilotStatus,
  ElicitationRequestEvent,
  MemoryCategory,
  MemoryItem,
  PermissionMode,
  PermissionRequestEvent,
  QueuedMessageItem,
  SessionConfigState,
  StreamEvent
} from './types';

export const IPC_CHANNELS = {
  COPILOT_GET_STATUS: 'copilot:get-status',
  COPILOT_RECONNECT: 'copilot:reconnect',
  COPILOT_LAUNCH_LOGIN: 'copilot:launch-login',
  COPILOT_GET_CONFIG: 'copilot:get-config',
  COPILOT_STATUS_CHANGED: 'copilot:status-changed',

  CHATS_LIST: 'chats:list',
  CHATS_GET: 'chats:get',
  CHATS_CREATE: 'chats:create',
  CHATS_UPDATE: 'chats:update',
  CHATS_DELETE: 'chats:delete',
  CHATS_EXPORT_MD: 'chats:export-md',

  CHAT_SEND_MESSAGE: 'chat:send-message',
  CHAT_STEER_MESSAGE: 'chat:steer-message',
  CHAT_ENQUEUE_MESSAGE: 'chat:enqueue-message',
  CHAT_REMOVE_QUEUED: 'chat:remove-queued',
  CHAT_PROMOTE_QUEUED: 'chat:promote-queued',
  CHAT_CANCEL: 'chat:cancel',
  CHAT_SET_CONFIG: 'chat:set-config',
  CHAT_STREAM_EVENT: 'chat:stream-event',

  CHAT_PERMISSION_REQUEST: 'chat:permission-request',
  CHAT_PERMISSION_RESPOND: 'chat:permission-respond',
  CHAT_ELICITATION_REQUEST: 'chat:elicitation-request',
  CHAT_ELICITATION_RESPOND: 'chat:elicitation-respond',

  ARTIFACT_GET_PREVIEW: 'artifact:get-preview',
  FILE_GET_PREVIEW: 'file:get-preview',
  ARTIFACT_OPEN_EXTERNAL: 'artifact:open-external',
  ARTIFACT_SHOW_IN_FOLDER: 'artifact:show-in-folder',
  ARTIFACT_SAVE_AS: 'artifact:save-as',
  DIALOG_PICK_WORKSPACE: 'dialog:pick-workspace',
  DIALOG_PICK_FILES: 'dialog:pick-files',
  DIALOG_PREPARE_FILE: 'dialog:prepare-file',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',

  MEMORIES_LIST: 'memories:list',
  MEMORIES_ADD: 'memories:add',
  MEMORIES_UPDATE: 'memories:update',
  MEMORIES_DELETE: 'memories:delete',
  MEMORIES_CLEAR: 'memories:clear',
  MEMORIES_CHANGED: 'memories:changed'
} as const;

export interface DesktopAPI {
  getCopilotStatus: () => Promise<CopilotStatus>;
  reconnectCopilot: () => Promise<CopilotStatus>;
  launchCopilotLogin: () => Promise<void>;
  getSessionConfig: (chatId?: string, modelOverride?: string) => Promise<SessionConfigState>;
  onCopilotStatusChanged: (cb: (status: CopilotStatus) => void) => () => void;

  listChats: (searchQuery?: string) => Promise<ChatSession[]>;
  getChat: (chatId: string) => Promise<{
    chat: ChatSession;
    messages: ChatMessage[];
    artifacts: ArtifactItem[];
    queuedMessages: QueuedMessageItem[];
  } | null>;
  createChat: (options?: {
    title?: string;
    workspacePath?: string | null;
    permissionMode?: PermissionMode;
    model?: string;
    agentMode?: AgentMode;
  }) => Promise<ChatSession>;
  updateChat: (
    chatId: string,
    patch: Partial<Pick<ChatSession, 'title' | 'workspacePath' | 'permissionMode' | 'model' | 'reasoningEffort' | 'agentMode' | 'pinned'>>
  ) => Promise<ChatSession>;
  deleteChat: (chatId: string) => Promise<void>;
  exportChatMarkdown: (chatId: string) => Promise<{ savedPath?: string }>;

  sendMessage: (payload: { chatId: string; content: string; attachments: AttachmentItem[] }) => Promise<{ userMessage: ChatMessage; assistantMessageId: string }>;
  steerMessage: (payload: { chatId: string; content: string; attachments: AttachmentItem[] }) => Promise<
    | { mode: 'steered' }
    | { mode: 'queued'; item: QueuedMessageItem }
    | { mode: 'prompt'; userMessage: ChatMessage; assistantMessageId: string }
  >;
  enqueueMessage: (payload: { chatId: string; content: string; attachments: AttachmentItem[] }) => Promise<
    | { mode: 'queued'; item: QueuedMessageItem }
    | { mode: 'prompt'; userMessage: ChatMessage; assistantMessageId: string }
  >;
  removeQueuedMessage: (payload: { chatId: string; queueId: string }) => Promise<QueuedMessageItem[]>;
  promoteQueuedMessage: (payload: { chatId: string; queueId: string }) => Promise<void>;
  cancelGeneration: (chatId: string) => Promise<void>;
  setChatConfig: (payload: { chatId: string; configId: string; value: string }) => Promise<SessionConfigState>;
  onStreamEvent: (cb: (event: StreamEvent) => void) => () => void;

  onPermissionRequest: (cb: (req: PermissionRequestEvent) => void) => () => void;
  respondPermission: (payload: { requestId: string; optionId: string | null; rememberForChat?: boolean }) => Promise<void>;
  onElicitationRequest: (cb: (req: ElicitationRequestEvent) => void) => () => void;
  respondElicitation: (payload: { requestId: string; action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }) => Promise<void>;

  getArtifactPreview: (artifactId: string) => Promise<ArtifactPreviewData>;
  getFilePreview: (filePath: string) => Promise<ArtifactPreviewData>;
  openArtifactExternal: (filePath: string) => Promise<void>;
  showArtifactInFolder: (filePath: string) => Promise<void>;
  saveArtifactAs: (filePath: string, defaultName: string) => Promise<{ savedPath?: string }>;
  pickWorkspaceFolder: () => Promise<string | null>;
  pickAttachmentFiles: () => Promise<AttachmentItem[]>;
  prepareDroppedFile: (filePath: string) => Promise<AttachmentItem | null>;

  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;

  listMemories: () => Promise<MemoryItem[]>;
  addMemory: (payload: { content: string; category?: MemoryCategory }) => Promise<MemoryItem>;
  updateMemory: (payload: { id: string; content: string; category?: MemoryCategory }) => Promise<MemoryItem>;
  deleteMemory: (id: string) => Promise<void>;
  clearMemories: () => Promise<void>;
  onMemoriesChanged: (cb: (memories: MemoryItem[]) => void) => () => void;
}

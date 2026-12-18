export type ThemeMode = 'light' | 'dark' | 'system';
export type PermissionMode = 'ask' | 'auto' | 'readonly';
export type AgentMode = 'interactive' | 'plan';
export type ArtifactType = 'word' | 'excel' | 'powerpoint' | 'pdf' | 'image' | 'file';

export interface AttachmentItem {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  size: number;
  isImage: boolean;
  previewDataUrl?: string;
}

export interface ToolCallItem {
  id: string;
  name: string;
  title?: string;
  status: 'running' | 'completed' | 'failed';
  input?: string;
  output?: string;
  startedAt: string;
  completedAt?: string;
}

export interface ArtifactItem {
  id: string;
  chatId: string;
  messageId?: string;
  type: ArtifactType;
  title: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type MessageSegment =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'thinking'; text: string }
  | { id: string; type: 'tool'; toolCallId: string }
  | { id: string; type: 'steering'; text: string; attachments?: AttachmentItem[]; createdAt: string };

export interface QueuedMessageItem {
  id: string;
  chatId: string;
  content: string;
  attachments: AttachmentItem[];
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: string;
  attachments: AttachmentItem[];
  toolCalls: ToolCallItem[];
  segments?: MessageSegment[];
  artifacts: ArtifactItem[];
  model?: string;
  durationMs?: number;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  copilotSessionId?: string | null;
  workspacePath?: string | null;
  permissionMode: PermissionMode;
  model?: string | null;
  reasoningEffort?: string | null;
  agentMode: AgentMode;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview?: string;
}

export interface ConfigOptionChoice {
  value: string;
  name: string;
  description?: string;
  group?: string;
}

export interface ConfigOption {
  id: string;
  name: string;
  category?: string;
  currentValue: string;
  options: ConfigOptionChoice[];
}

export interface SessionConfigState {
  models: ConfigOptionChoice[];
  currentModel?: string;
  reasoningEfforts: ConfigOptionChoice[];
  currentReasoningEffort?: string;
  modes: ConfigOptionChoice[];
  currentMode?: string;
  rawConfigOptions: ConfigOption[];
}

export interface CopilotStatus {
  installed: boolean;
  version?: string;
  appVersion?: string;
  authenticated: boolean;
  connecting: boolean;
  steeringSupported?: boolean;
  loginInProgress?: boolean;
  loginUrl?: string;
  error?: string;
  authCommand?: {
    command: string;
    args: string[];
  };
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string;
}

export interface PermissionRequestEvent {
  requestId: string;
  chatId: string;
  sessionId: string;
  toolName: string;
  toolTitle: string;
  description?: string;
  options: PermissionOption[];
}

export interface ElicitationRequestEvent {
  requestId: string;
  chatId: string;
  sessionId: string;
  message: string;
  requestedSchema: {
    type?: string;
    properties?: Record<
      string,
      {
        type?: string;
        title?: string;
        description?: string;
        enum?: string[];
        default?: unknown;
        oneOf?: { const: string; title: string }[];
      }
    >;
    required?: string[];
  };
}

export type MemoryCategory = 'profile' | 'preference' | 'project' | 'workflow' | 'general';

export type MemorySource = 'auto' | 'manual';

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: MemorySource;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  theme: ThemeMode;
  defaultOutputDir: string;
  defaultPermissionMode: PermissionMode;
  defaultModel?: string;
  hiddenModels?: string[];
  memoryEnabled: boolean;
}

export interface StreamEvent {
  chatId: string;
  messageId: string;
  type:
    | 'chunk'
    | 'thinking'
    | 'tool_start'
    | 'tool_update'
    | 'artifact_created'
    | 'config_update'
    | 'steering_injected'
    | 'queue_update'
    | 'turn_started'
    | 'done'
    | 'error';
  text?: string;
  toolCall?: ToolCallItem;
  artifact?: ArtifactItem;
  config?: SessionConfigState;
  steeringSegment?: Extract<MessageSegment, { type: 'steering' }>;
  queuedMessages?: QueuedMessageItem[];
  userMessage?: ChatMessage;
  assistantMessage?: ChatMessage;
  durationMs?: number;
  error?: string;
}

export interface ExcelPreviewCell {
  value: string;
  formula?: string;
  isBold?: boolean;
  isHeader?: boolean;
  align?: 'left' | 'center' | 'right';
}

export interface ExcelPreviewSheet {
  name: string;
  rows: ExcelPreviewCell[][];
}

export interface PptxPreviewSlide {
  index: number;
  title: string;
  subtitle?: string;
  layout: string;
  html: string;
  notes?: string;
}

export type ArtifactPreviewData =
  | { type: 'pdf'; dataBase64: string; filePath: string }
  | { type: 'word'; html: string; filePath: string }
  | { type: 'excel'; sheets: ExcelPreviewSheet[]; filePath: string }
  | { type: 'powerpoint'; slides: PptxPreviewSlide[]; filePath: string }
  | { type: 'html'; html: string; filePath: string }
  | { type: 'image'; dataUrl: string; filePath: string }
  | { type: 'text'; content: string; language?: string; filePath: string }
  | { type: 'binary'; fileName: string; fileSize: number; mimeType: string; filePath: string };

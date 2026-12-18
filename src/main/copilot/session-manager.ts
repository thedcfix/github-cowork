import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import { execFile, spawn, type ChildProcess } from 'child_process';
import { app } from 'electron';
import {
  AcpClient,
  extractSessionConfig,
  normalizeAgentMode,
  resolveAcpModeValue,
  type AcpInitializeResult,
  type JsonRpcNotification,
  type JsonRpcRequest
} from './acp-client';
import type { DatabaseService } from '../db/database';
import { getArtifactPriority, isCompanionIntermediateHtml } from '../../shared/artifact-priority';
import type {
  ArtifactItem,
  ArtifactType,
  AttachmentItem,
  ChatMessage,
  CopilotStatus,
  ElicitationRequestEvent,
  MessageSegment,
  PermissionOption,
  PermissionRequestEvent,
  QueuedMessageItem,
  SessionConfigState,
  StreamEvent,
  ToolCallItem
} from '../../shared/types';

interface ActiveStreamState {
  chatId: string;
  messageId: string;
  startedAt: number;
  content: string;
  thinking: string;
  toolCalls: Map<string, ToolCallItem>;
  segments: MessageSegment[];
}

const ARTIFACT_MARKER = 'DOCGEN_ARTIFACT_JSON:';

const EXT_TO_ARTIFACT: Record<string, { type: ArtifactType; mime: string }> = {
  '.docx': {
    type: 'word',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  },
  '.xlsx': {
    type: 'excel',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  },
  '.pptx': {
    type: 'powerpoint',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  },
  '.pdf': {
    type: 'pdf',
    mime: 'application/pdf'
  },
  '.png': {
    type: 'image',
    mime: 'image/png'
  },
  '.jpg': {
    type: 'image',
    mime: 'image/jpeg'
  },
  '.jpeg': {
    type: 'image',
    mime: 'image/jpeg'
  },
  '.webp': {
    type: 'image',
    mime: 'image/webp'
  },
  '.gif': {
    type: 'image',
    mime: 'image/gif'
  },
  '.svg': {
    type: 'image',
    mime: 'image/svg+xml'
  },
  '.bmp': {
    type: 'image',
    mime: 'image/bmp'
  },
  '.ico': {
    type: 'image',
    mime: 'image/x-icon'
  },
  '.avif': {
    type: 'image',
    mime: 'image/avif'
  }
};

const GENERIC_EXT_MIME: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.json': 'application/json',
  '.jsonl': 'application/x-ndjson',
  '.xml': 'application/xml',
  '.yaml': 'application/x-yaml',
  '.yml': 'application/x-yaml',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.jsx': 'text/javascript',
  '.py': 'text/x-python',
  '.sql': 'application/sql',
  '.sh': 'application/x-sh',
  '.ps1': 'text/plain',
  '.bat': 'text/plain',
  '.log': 'text/plain',
  '.rtf': 'application/rtf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.7z': 'application/x-7z-compressed',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ics': 'text/calendar',
  '.eml': 'message/rfc822'
};

export function isIgnoredOutputFileName(fileName: string): boolean {
  const base = path.basename(fileName);
  if (!base) return true;
  if (base.startsWith('.') || base.startsWith('~$')) return true;
  const lower = base.toLowerCase();
  if (lower.endsWith('.slides-preview.json')) return true;
  if (/\.(tmp|temp|part|crdownload|bak|swp|swo|lock|lck)$/i.test(lower)) return true;
  return false;
}

export function classifyArtifactFile(filePath: string): { type: ArtifactType; mime: string } {
  const ext = path.extname(filePath).toLowerCase();
  const known = EXT_TO_ARTIFACT[ext];
  if (known) return known;
  return {
    type: 'file',
    mime: GENERIC_EXT_MIME[ext] || 'application/octet-stream'
  };
}

function normalizeSemver(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/^v/i, '');
  const match = trimmed.match(/\b(\d+\.\d+\.\d+(?:-[\w.]+)?)\b/);
  return match ? match[1] : trimmed || undefined;
}

function probeCopilotCliVersion(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      'copilot',
      ['--version'],
      { shell: process.platform === 'win32', timeout: 5000 },
      (err, stdout) => {
        if (err) {
          resolve(undefined);
          return;
        }
        resolve(normalizeSemver(stdout));
      }
    );
  });
}

export class CopilotSessionManager extends EventEmitter {
  private client: AcpClient | null = null;
  private loginProcess: ChildProcess | null = null;
  private db: DatabaseService;
  private mcpServerScriptPath: string;
  private pdfBridgeUrl: string;
  private pdfBridgeToken: string;

  private status: CopilotStatus = {
    installed: false,
    authenticated: false,
    connecting: false
  };

  private loadedSessions = new Set<string>(); // copilotSessionIds active in current ACP process
  private sessionToChat = new Map<string, string>(); // copilotSessionId -> chatId
  private sessionConfigs = new Map<string, SessionConfigState>(); // chatId -> config
  private modelConfigs = new Map<string, SessionConfigState>(); // modelId -> cached model-specific config (reasoningEfforts, etc.)
  private defaultConfig: SessionConfigState = {
    models: [],
    reasoningEfforts: [],
    modes: [],
    rawConfigOptions: []
  };

  private activeStreams = new Map<string, ActiveStreamState>(); // chatId -> active assistant stream
  private persistTimers = new Map<string, NodeJS.Timeout>(); // chatId -> throttled DB flush timer
  private queuedMessages = new Map<string, QueuedMessageItem[]>(); // chatId -> queued follow-up prompts
  private steeringSupported = false;
  private rememberedAllows = new Map<string, Set<string>>(); // chatId -> allowed tool names

  private pendingPermissions = new Map<
    string,
    {
      rpcId: number | string;
      chatId: string;
      toolName: string;
      options: PermissionOption[];
    }
  >();

  private pendingElicitations = new Map<
    string,
    {
      rpcId: number | string;
      chatId: string;
    }
  >();
  private lastMemorySignatureByChat = new Map<string, string>();

  constructor(options: {
    db: DatabaseService;
    mcpServerScriptPath: string;
    pdfBridgeUrl: string;
    pdfBridgeToken: string;
  }) {
    super();
    this.db = options.db;
    this.mcpServerScriptPath = options.mcpServerScriptPath;
    this.pdfBridgeUrl = options.pdfBridgeUrl;
    this.pdfBridgeToken = options.pdfBridgeToken;
  }

  getStatus(): CopilotStatus {
    return { ...this.status };
  }

  getQueuedMessages(chatId: string): QueuedMessageItem[] {
    return [...(this.queuedMessages.get(chatId) || [])];
  }

  private emitQueueUpdate(chatId: string): void {
    const items = this.getQueuedMessages(chatId);
    const activeMsgId = this.activeStreams.get(chatId)?.messageId || '';
    this.emitStream({
      chatId,
      messageId: activeMsgId,
      type: 'queue_update',
      queuedMessages: items
    });
  }

  getActiveStreamSnapshot(chatId: string): {
    messageId: string;
    content: string;
    thinking?: string;
    toolCalls: ToolCallItem[];
    segments: MessageSegment[];
  } | null {
    const stream = this.activeStreams.get(chatId);
    if (!stream) return null;
    return {
      messageId: stream.messageId,
      content: stream.content,
      thinking: stream.thinking || undefined,
      toolCalls: Array.from(stream.toolCalls.values()),
      segments: [...stream.segments]
    };
  }

  private clearPersistTimer(chatId: string): void {
    const t = this.persistTimers.get(chatId);
    if (t) {
      clearTimeout(t);
      this.persistTimers.delete(chatId);
    }
  }

  private flushPersistStream(chatId: string): void {
    this.clearPersistTimer(chatId);
    const stream = this.activeStreams.get(chatId);
    if (!stream) return;
    try {
      this.db.updateMessage(stream.messageId, {
        content: stream.content,
        thinking: stream.thinking || undefined,
        toolCalls: Array.from(stream.toolCalls.values()),
        segments: stream.segments
      });
    } catch {
      // ignore transient persistence error during streaming
    }
  }

  private schedulePersistStream(chatId: string): void {
    if (this.persistTimers.has(chatId)) return;
    const timer = setTimeout(() => {
      this.persistTimers.delete(chatId);
      this.flushPersistStream(chatId);
    }, 1500);
    this.persistTimers.set(chatId, timer);
  }

  getConfigForChat(chatId?: string): SessionConfigState {
    if (chatId && this.sessionConfigs.has(chatId)) {
      return this.sessionConfigs.get(chatId)!;
    }
    return this.defaultConfig;
  }

  private cacheModelConfig(cfg: SessionConfigState): void {
    if (cfg.currentModel && (cfg.models.length > 0 || cfg.rawConfigOptions.length > 0)) {
      this.modelConfigs.set(cfg.currentModel, {
        ...cfg,
        currentMode: 'interactive'
      });
    }
  }

  async getConfigForModel(modelId: string): Promise<SessionConfigState> {
    if (!modelId) return this.defaultConfig;
    const cached = this.modelConfigs.get(modelId);
    if (cached) return cached;

    if (!this.status.authenticated || !this.client?.isConnected) {
      return this.defaultConfig;
    }

    const settings = this.db.getSettings();
    let probeSessionId: string | null = null;
    try {
      fs.mkdirSync(settings.defaultOutputDir, { recursive: true });
      const probe = (await this.client.sendRequest(
        'session/new',
        { cwd: settings.defaultOutputDir, mcpServers: [] },
        15000
      )) as Record<string, unknown>;
      probeSessionId = probe.sessionId ? String(probe.sessionId) : null;
      const baseCfg = extractSessionConfig(probe);
      this.cacheModelConfig(baseCfg);

      if (probeSessionId && baseCfg.currentModel !== modelId) {
        const res = (await this.client.sendRequest(
          'session/set_config_option',
          { sessionId: probeSessionId, configId: 'model', value: modelId },
          15000
        )) as Record<string, unknown>;
        if (res && typeof res === 'object') {
          const modelCfg = extractSessionConfig(res);
          if (modelCfg.models.length > 0 || modelCfg.rawConfigOptions.length > 0) {
            const normalized: SessionConfigState = {
              ...modelCfg,
              currentModel: modelCfg.currentModel || modelId,
              currentMode: 'interactive'
            };
            this.cacheModelConfig(normalized);
            return normalized;
          }
        }
      }
      return this.modelConfigs.get(modelId) || baseCfg;
    } catch {
      return this.modelConfigs.get(modelId) || this.defaultConfig;
    } finally {
      if (probeSessionId && this.client?.isConnected) {
        this.client.sendRequest('session/close', { sessionId: probeSessionId }, 5000).catch(() => {});
      }
    }
  }

  async resolveConfigForChat(chatId?: string, modelOverride?: string): Promise<SessionConfigState> {
    if (modelOverride) {
      return this.getConfigForModel(modelOverride);
    }
    if (chatId) {
      if (this.sessionConfigs.has(chatId)) {
        return this.sessionConfigs.get(chatId)!;
      }
      const chat = this.db.getChatById(chatId);
      if (chat?.model) {
        return this.getConfigForModel(chat.model);
      }
    }
    return this.defaultConfig;
  }

  async initialize(): Promise<CopilotStatus> {
    const appVersion = (() => {
      try {
        return app?.getVersion?.() || undefined;
      } catch {
        return undefined;
      }
    })();
    this.updateStatus({ connecting: true, error: undefined, appVersion });

    try {
      const settings = this.db.getSettings();
      const mcpConfig = JSON.stringify({
        mcpServers: {
          docgen: {
            command: process.execPath,
            args: [this.mcpServerScriptPath],
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              DOCGEN_OUTPUT_DIR: settings.defaultOutputDir,
              DOCGEN_PDF_BRIDGE_URL: this.pdfBridgeUrl,
              DOCGEN_PDF_BRIDGE_TOKEN: this.pdfBridgeToken,
              ...(appVersion ? { COPILOT_DESKTOP_VERSION: appVersion } : {})
            }
          }
        }
      });

      if (this.client) {
        this.client.removeAllListeners();
        this.client.stop();
      }
      this.loadedSessions.clear();
      this.sessionToChat.clear();
      this.modelConfigs.clear();
      this.lastMemorySignatureByChat.clear();

      this.client = new AcpClient({
        copilotCommand: 'copilot',
        additionalMcpConfigJson: mcpConfig,
        clientVersion: appVersion
      });

      this.client.on('notification', (n: JsonRpcNotification) => this.handleNotification(n));
      this.client.on('request', (r: JsonRpcRequest) => this.handleIncomingRequest(r));
      this.client.on('exit', () => {
        this.loadedSessions.clear();
        this.updateStatus({ connecting: false });
      });

      const initResult: AcpInitializeResult = await this.client.start();
      const authMethod = initResult.authMethods?.find((m) => m._meta?.['terminal-auth']);
      const authCommand = authMethod?._meta?.['terminal-auth']
        ? {
            command: authMethod._meta['terminal-auth'].command,
            args: authMethod._meta['terminal-auth'].args
          }
        : { command: 'copilot', args: ['login'] };

      const cliVersion =
        normalizeSemver(initResult.agentInfo?.version) || (await probeCopilotCliVersion());

      this.steeringSupported = Boolean(initResult._meta?.steering?.supported);

      this.updateStatus({
        installed: true,
        version: cliVersion,
        appVersion,
        steeringSupported: this.steeringSupported,
        authCommand,
        connecting: true
      });

      // Probe authentication and discover available models via a lightweight session/new
      try {
        fs.mkdirSync(settings.defaultOutputDir, { recursive: true });
        const probe = (await this.client.sendRequest(
          'session/new',
          { cwd: settings.defaultOutputDir, mcpServers: [] },
          20000
        )) as Record<string, unknown>;

        let initialCfg = extractSessionConfig(probe);
        this.cacheModelConfig(initialCfg);

        // If the user configured a default model (or hid the CLI default), probe its model-specific effort options right away
        const hiddenSet = new Set(settings.hiddenModels || []);
        const visibleModels = initialCfg.models.filter((m) => !hiddenSet.has(m.value));
        const preferredModel =
          (settings.defaultModel && visibleModels.some((m) => m.value === settings.defaultModel)
            ? settings.defaultModel
            : undefined) ||
          (initialCfg.currentModel && !hiddenSet.has(initialCfg.currentModel)
            ? initialCfg.currentModel
            : visibleModels[0]?.value);

        if (probe.sessionId && preferredModel && preferredModel !== initialCfg.currentModel) {
          try {
            const setRes = (await this.client.sendRequest(
              'session/set_config_option',
              { sessionId: String(probe.sessionId), configId: 'model', value: preferredModel },
              15000
            )) as Record<string, unknown>;
            if (setRes && typeof setRes === 'object') {
              const preferredCfg = extractSessionConfig(setRes);
              if (preferredCfg.models.length > 0 || preferredCfg.rawConfigOptions.length > 0) {
                initialCfg = {
                  ...preferredCfg,
                  currentModel: preferredCfg.currentModel || preferredModel,
                  currentMode: 'interactive'
                };
                this.cacheModelConfig(initialCfg);
              }
            }
          } catch {
            // Keep base probe config if preferred model switch fails
          }
        }

        this.defaultConfig = { ...initialCfg, currentMode: 'interactive' };
        if (probe.sessionId) {
          this.client.sendRequest('session/close', { sessionId: String(probe.sessionId) }, 5000).catch(() => {});
        }

        this.updateStatus({
          installed: true,
          authenticated: true,
          connecting: false,
          error: undefined
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isAuthError = message.toLowerCase().includes('auth') || (err as { code?: number }).code === -32000;
        this.updateStatus({
          installed: true,
          authenticated: !isAuthError,
          connecting: false,
          error: isAuthError ? 'Autenticazione GitHub Copilot CLI richiesta' : message
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const notFound = message.includes('ENOENT');
      this.updateStatus({
        installed: !notFound,
        authenticated: false,
        connecting: false,
        error: notFound
          ? 'GitHub Copilot CLI (`copilot`) non trovato nel PATH di sistema.'
          : message
      });
    }

    return this.getStatus();
  }

  launchLoginTerminal(): void {
    // Prevent duplicate concurrent browser OAuth flows
    if (this.loginProcess && !this.loginProcess.killed) {
      return;
    }

    const cmd = this.status.authCommand?.command || 'copilot';
    const baseArgs = this.status.authCommand?.args?.length ? [...this.status.authCommand.args] : ['login'];
    const args = baseArgs.includes('--web-flow') ? baseArgs : [...baseArgs, '--web-flow'];

    this.updateStatus({
      loginInProgress: true,
      loginUrl: undefined,
      error: undefined
    });

    const child = spawn(cmd, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.loginProcess = child;

    let combinedOutput = '';
    const handleOutput = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      combinedOutput += text;
      const urlMatch = text.match(/https:\/\/github\.com\/[^\s]+/);
      if (urlMatch && !this.status.loginUrl) {
        this.updateStatus({ loginUrl: urlMatch[0] });
      }
    };

    child.stdout?.on('data', handleOutput);
    child.stderr?.on('data', handleOutput);

    child.on('error', (err) => {
      this.loginProcess = null;
      this.updateStatus({
        loginInProgress: false,
        loginUrl: undefined,
        error: `Errore avvio login nel browser: ${err.message}`
      });
    });

    child.on('exit', (code) => {
      this.loginProcess = null;
      if (code === 0) {
        this.updateStatus({ loginInProgress: false, loginUrl: undefined, error: undefined });
        void this.initialize();
      } else {
        const lastLine = combinedOutput.trim().split(/\r?\n/).pop();
        this.updateStatus({
          loginInProgress: false,
          loginUrl: undefined,
          error: lastLine || 'Autorizzazione GitHub non completata. Riprova.'
        });
      }
    });
  }

  async ensureSessionForChat(chatId: string): Promise<{ sessionId: string; config: SessionConfigState }> {
    if (!this.client || !this.client.isConnected) {
      await this.initialize();
    }
    if (!this.client || !this.client.isConnected) {
      throw new Error('Copilot CLI non connesso');
    }
    if (!this.status.authenticated) {
      throw new Error('Autenticazione GitHub Copilot CLI richiesta. Fai clic su "Accedi con GitHub" per continuare.');
    }

    const chat = this.db.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');

    const settings = this.db.getSettings();
    const cwd = chat.workspacePath && fs.existsSync(chat.workspacePath) ? chat.workspacePath : settings.defaultOutputDir;
    fs.mkdirSync(cwd, { recursive: true });

    // Already loaded in this ACP connection
    if (chat.copilotSessionId && this.loadedSessions.has(chat.copilotSessionId)) {
      return {
        sessionId: chat.copilotSessionId,
        config: this.sessionConfigs.get(chatId) || this.defaultConfig
      };
    }

    // Try resuming existing Copilot CLI session
    if (chat.copilotSessionId) {
      try {
        const res = (await this.client.sendRequest(
          'session/load',
          { sessionId: chat.copilotSessionId, cwd, mcpServers: [] },
          25000
        )) as Record<string, unknown>;
        const cfg = extractSessionConfig(res);
        this.loadedSessions.add(chat.copilotSessionId);
        this.sessionToChat.set(chat.copilotSessionId, chatId);
        this.sessionConfigs.set(chatId, cfg.models.length > 0 ? cfg : this.defaultConfig);
        return { sessionId: chat.copilotSessionId, config: this.sessionConfigs.get(chatId)! };
      } catch {
        // Fallback to creating a fresh session if the old CLI session no longer exists
      }
    }

    const res = (await this.client.sendRequest('session/new', { cwd, mcpServers: [] }, 25000)) as Record<string, unknown>;
    const sessionId = String(res.sessionId);
    const cfg = extractSessionConfig(res);

    this.loadedSessions.add(sessionId);
    this.sessionToChat.set(sessionId, chatId);
    this.sessionConfigs.set(chatId, cfg.models.length > 0 ? cfg : this.defaultConfig);
    this.db.updateChat(chatId, { copilotSessionId: sessionId });

    // Apply persisted model / reasoning effort / mode if set
    if (chat.model && cfg.currentModel !== chat.model) {
      await this.applyConfigOption(chatId, sessionId, 'model', chat.model).catch(() => {});
    }

    // Re-read config AFTER model switch so reasoning efforts match the active model
    const cfgAfterModel = this.sessionConfigs.get(chatId) || cfg;
    if (chat.reasoningEffort) {
      const effortOpt = cfgAfterModel.rawConfigOptions.find(
        (o) => o.category === 'thought_level' || o.id.toLowerCase().includes('reasoning') || o.id.toLowerCase().includes('effort')
      );
      const isSupportedByModel = cfgAfterModel.reasoningEfforts.some((r) => r.value === chat.reasoningEffort);
      if (effortOpt && isSupportedByModel) {
        if (cfgAfterModel.currentReasoningEffort !== chat.reasoningEffort) {
          await this.applyConfigOption(chatId, sessionId, effortOpt.id, chat.reasoningEffort).catch(() => {});
        }
      } else {
        // Persisted effort is not valid for this model — align DB with model's actual effort
        this.db.updateChat(chatId, { reasoningEffort: cfgAfterModel.currentReasoningEffort ?? null });
      }
    }

    const desiredMode = normalizeAgentMode(chat.agentMode);
    const currentCfg = this.sessionConfigs.get(chatId) || cfgAfterModel;
    if (normalizeAgentMode(currentCfg.currentMode) !== desiredMode) {
      const acpModeValue = resolveAcpModeValue(currentCfg, desiredMode);
      await this.applyConfigOption(chatId, sessionId, 'mode', acpModeValue).catch(() => {});
    }

    return { sessionId, config: this.sessionConfigs.get(chatId) || this.defaultConfig };
  }

  async setChatConfig(chatId: string, configId: string, value: string): Promise<SessionConfigState> {
    const chat = this.db.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');

    let acpValue = value;
    if (configId === 'model') {
      this.db.updateChat(chatId, { model: value });
    } else if (
      configId === 'thought_level' ||
      configId.toLowerCase().includes('reasoning') ||
      configId.toLowerCase().includes('effort')
    ) {
      this.db.updateChat(chatId, { reasoningEffort: value });
    } else if (configId === 'mode') {
      const normalized = normalizeAgentMode(value);
      this.db.updateChat(chatId, { agentMode: normalized });
      acpValue = resolveAcpModeValue(this.getConfigForChat(chatId), normalized);
    }

    if (this.status.authenticated && this.client?.isConnected) {
      const { sessionId } = await this.ensureSessionForChat(chatId);
      const resolvedValue =
        configId === 'mode'
          ? resolveAcpModeValue(this.getConfigForChat(chatId), normalizeAgentMode(value))
          : acpValue;
      await this.applyConfigOption(chatId, sessionId, configId, resolvedValue);

      // When switching models, sync persisted reasoningEffort with the new model's active/supported effort
      if (configId === 'model') {
        const updatedCfg = this.getConfigForChat(chatId);
        this.db.updateChat(chatId, {
          reasoningEffort: updatedCfg.currentReasoningEffort ?? null
        });
      }
    }

    return this.getConfigForChat(chatId);
  }

  private async applyConfigOption(chatId: string, sessionId: string, configId: string, value: string): Promise<void> {
    if (!this.client) return;
    try {
      const res = (await this.client.sendRequest(
        'session/set_config_option',
        { sessionId, configId, value },
        15000
      )) as Record<string, unknown>;
      if (res && typeof res === 'object') {
        const cfg = extractSessionConfig(res);
        if (cfg.rawConfigOptions.length > 0 || cfg.models.length > 0) {
          this.sessionConfigs.set(chatId, cfg);
          this.cacheModelConfig(cfg);
        }
      }
    } catch {
      // Fallback to legacy ACP methods
      if (configId === 'model') {
        await this.client.sendRequest('session/set_model', { sessionId, modelId: value }, 15000);
      } else if (configId === 'mode') {
        await this.client.sendRequest('session/set_mode', { sessionId, modeId: value }, 15000);
      }
    }
  }

  async sendMessage(payload: {
    chatId: string;
    content: string;
    attachments: AttachmentItem[];
  }): Promise<{ userMessage: ChatMessage; assistantMessageId: string }> {
    const { chatId, content, attachments } = payload;
    const chat = this.db.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');

    const existingMessages = this.db.getMessages(chatId);
    const userMessage = this.db.addMessage({
      chatId,
      role: 'user',
      content,
      attachments
    });

    // Auto-title chat on first message
    if (existingMessages.length === 0 && chat.title === 'Nuova conversazione') {
      const autoTitle = content
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 56);
      if (autoTitle) {
        this.db.updateChat(chatId, { title: autoTitle.length >= 56 ? `${autoTitle}…` : autoTitle });
      }
    }

    const assistantMsg = this.db.addMessage({
      chatId,
      role: 'assistant',
      content: '',
      model: chat.model || this.getConfigForChat(chatId).currentModel
    });

    const streamState: ActiveStreamState = {
      chatId,
      messageId: assistantMsg.id,
      startedAt: Date.now(),
      content: '',
      thinking: '',
      toolCalls: new Map(),
      segments: []
    };
    this.activeStreams.set(chatId, streamState);

    // Run ACP prompt asynchronously so IPC returns immediately with userMessage & assistantMessageId
    this.runPromptTurn(chatId, assistantMsg.id, content, attachments).catch((err) => {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const durationMs = Math.max(0, Date.now() - streamState.startedAt);
      const isCurrentStream = this.activeStreams.get(chatId)?.messageId === assistantMsg.id;
      if (isCurrentStream) {
        this.clearPersistTimer(chatId);
        this.activeStreams.delete(chatId);
      }
      const nextContent = streamState.content
        ? `${streamState.content}\n\n**Errore:** ${errorMessage}`
        : `Errore: ${errorMessage}`;
      this.db.updateMessage(assistantMsg.id, {
        content: nextContent,
        thinking: streamState.thinking || undefined,
        toolCalls: Array.from(streamState.toolCalls.values()),
        segments: streamState.segments,
        durationMs
      });
      this.emitStream({
        chatId,
        messageId: assistantMsg.id,
        type: 'error',
        durationMs,
        error: errorMessage
      });
    });

    return { userMessage, assistantMessageId: assistantMsg.id };
  }

  private buildPromptBlocks(
    chatId: string,
    content: string,
    attachments: AttachmentItem[],
    targetDir: string
  ): Array<Record<string, unknown>> {
    const promptBlocks: Array<Record<string, unknown>> = [];

    // Build user text with subtle context for attachments & document output path
    const nonImageFiles = attachments.filter((a) => !a.isImage);
    let finalText = content;
    if (nonImageFiles.length > 0) {
      const fileLines = nonImageFiles.map((f) => `- ${f.name} (${f.path})`).join('\n');
      finalText += `\n\n[File allegati dall'utente:\n${fileLines}]`;
    }

    // Build document & output file generation / in-place update rules
    const existingArtifacts = this.db.getArtifactsByChat(chatId);
    const mentionsDocs = /\b(word|docx|excel|xlsx|powerpoint|pptx|slide|presentazione|pdf|documento|report|foglio|file|output|esporta|salva|crea|genera|immagine|immagini|image|png|jpg|jpeg|webp|svg|grafico|cover|copertina|logo|illustrazione|diagramma|csv|json|markdown|html|xml|yaml|txt|zip|script|aggiorna|modifica|rifinisci|migliora|versione)\b/i.test(
      content
    );
    if (mentionsDocs || existingArtifacts.length > 0) {
      const existingList =
        existingArtifacts.length > 0
          ? `\nFile già presenti in questa chat:\n${existingArtifacts
              .map((a) => `- ${a.fileName} (${a.filePath})`)
              .join('\n')}`
          : '';
      finalText += `\n\n[Nota di sistema per i file di output:
1. Per Word/Excel/PowerPoint/PDF usa i tool dedicati del server MCP "docgen" (create_word_document, create_excel_workbook, create_powerpoint_deck, create_pdf_document) salvando nella cartella "${targetDir}" con impaginazione curata e professionale.
2. Per QUALSIASI altro tipo o estensione di file (immagini .png/.jpg/.webp/.svg, .csv, .md, .txt, .json, .html, .py, .sql, .xml, .yaml, .zip, ecc.), puoi salvarlo nella cartella "${targetDir}" oppure usare il tool "add_output_file" del server MCP "docgen" (che accetta sia fileName + content sia un filePath già creato su disco) per aggiungerlo subito al pannello "Documenti" della chat.
3. NON inserire MAI link Markdown o URL cliccabili ai file generati nel testo della risposta (es. evita "[Scarica...](...)" o link "file://..."): ogni file di output è già accessibile dal pannello "Documenti" dell'app. Menziona il file solo in testo semplice.
4. NON creare MAI nuove versioni o copie con nomi diversi (es. "_v2", "_Rifinita", "_aggiornata") a meno che l'utente non chieda esplicitamente una nuova versione/copia: per modifiche, rifiniture o miglioramenti aggiorna/sovrascrivi SEMPRE lo stesso identico fileName esistente.
5. Salva nella cartella "${targetDir}" SOLO i file finali richiesti dall'utente: NON lasciare nella cartella di output file intermedi o ausiliari (come file .html temporanei usati per generare un PDF, script .py/.js di supporto, ecc.); se ti servono file temporanei, creali nella cartella temporanea di sistema o eliminali prima di concludere.${existingList}]`;
    }

    // Build local app memory context block (100% local SQLite, injected only when enabled and changed)
    const settings = this.db.getSettings();
    const memoryBlock = this.buildLocalMemoryContextBlock(chatId, settings.memoryEnabled);
    if (memoryBlock) {
      finalText += memoryBlock;
    }

    promptBlocks.push({ type: 'text', text: finalText });

    // Include images natively via ACP image blocks
    for (const att of attachments) {
      if (att.isImage && fs.existsSync(att.path)) {
        try {
          const base64 = fs.readFileSync(att.path).toString('base64');
          promptBlocks.push({
            type: 'image',
            data: base64,
            mimeType: att.mimeType || 'image/png'
          });
        } catch {
          // ignore unreadable image
        }
      }
    }

    return promptBlocks;
  }

  private buildLocalMemoryContextBlock(chatId: string, memoryEnabled: boolean): string {
    const prevSig = this.lastMemorySignatureByChat.get(chatId);

    if (!memoryEnabled) {
      const disabledSig = 'disabled';
      this.lastMemorySignatureByChat.set(chatId, disabledSig);
      // Only notify if memory was previously active in this session
      if (prevSig && prevSig !== disabledSig) {
        return `\n\n[Memoria locale dell'app disattivata dall'utente: NON usare i tool save_memory/update_memory/delete_memory e non fare riferimento a ricordi precedenti.]`;
      }
      return '';
    }

    const memories = this.db.listMemories();
    const sig = `enabled:${memories.map((m) => `${m.id}@${m.updatedAt}`).join('|')}`;
    if (prevSig === sig) {
      return '';
    }
    this.lastMemorySignatureByChat.set(chatId, sig);

    const categoryLabels: Record<string, string> = {
      profile: 'Profilo',
      preference: 'Preferenze',
      project: 'Progetti',
      workflow: 'Workflow',
      general: 'Generale'
    };

    const memoriesList =
      memories.length > 0
        ? memories
            .slice(0, 60)
            .map((m) => `- [id:${m.id}] (${categoryLabels[m.category] || m.category}) ${m.content}`)
            .join('\n')
        : '(Nessun ricordo salvato finora)';

    return `\n\n[Memoria locale di Copilot Desktop (salvata solo sul PC dell'utente, gestita dall'app):
Ricordi attuali:
${memoriesList}

Regole per la memoria locale:
- Usa questi ricordi in modo naturale quando pertinenti, senza citarli meccanicamente se non serve.
- Usa SOLO i tool locali "save_memory", "update_memory", "delete_memory" e "list_memories" del server MCP "docgen".
- Salva proattivamente con "save_memory" SOLO informazioni durevoli utili nelle chat future (ruolo/profilo, preferenze di lingua/stile/formato, progetti ricorrenti, regole di workflow) o quando l'utente lo chiede esplicitamente (es. "ricordati che...").
- NON salvare MAI segreti, password, token, chiavi API, credenziali, dati finanziari/sanitari sensibili o dettagli effimeri del singolo task.
- Se l'utente corregge un fatto già ricordato, usa "update_memory" con il suo id; se chiede di dimenticarlo, usa "delete_memory" con il suo id.]`;
  }

  async steerMessage(payload: {
    chatId: string;
    content: string;
    attachments: AttachmentItem[];
  }): Promise<
    | { mode: 'steered' }
    | { mode: 'queued'; item: QueuedMessageItem }
    | { mode: 'prompt'; userMessage: ChatMessage; assistantMessageId: string }
  > {
    const { chatId, content, attachments } = payload;
    const stream = this.activeStreams.get(chatId);
    const chat = this.db.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');

    if (!stream || !chat.copilotSessionId || !this.client?.isConnected) {
      const started = await this.sendMessage(payload);
      return { mode: 'prompt', ...started };
    }

    const settings = this.db.getSettings();
    const targetDir = chat.workspacePath || settings.defaultOutputDir;
    const promptBlocks = this.buildPromptBlocks(chatId, content, attachments, targetDir);

    try {
      const res = (await this.client.sendRequest(
        '_session/steering',
        {
          sessionId: chat.copilotSessionId,
          prompt: promptBlocks,
          _meta: { steering: { idleBehavior: 'promptRequired' } }
        },
        15000
      )) as { outcome?: string; reason?: string } | null;

      if (res && res.outcome === 'promptRequired') {
        // Race condition: the running turn completed just before the steer arrived
        const started = await this.sendMessage(payload);
        return { mode: 'prompt', ...started };
      }

      const steeringSegment: Extract<MessageSegment, { type: 'steering' }> = {
        id: `steer-${crypto.randomUUID()}`,
        type: 'steering',
        text: content,
        attachments: attachments.length > 0 ? attachments : undefined,
        createdAt: new Date().toISOString()
      };
      stream.segments.push(steeringSegment);
      this.schedulePersistStream(chatId);

      this.emitStream({
        chatId,
        messageId: stream.messageId,
        type: 'steering_injected',
        steeringSegment
      });

      return { mode: 'steered' };
    } catch (err) {
      // If the CLI does not support _session/steering, gracefully enqueue so the message is never lost
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: number })?.code;
      if (code === -32601 || msg.toLowerCase().includes('method not found')) {
        return this.enqueueMessage(payload);
      }
      throw err;
    }
  }

  async enqueueMessage(payload: {
    chatId: string;
    content: string;
    attachments: AttachmentItem[];
  }): Promise<
    | { mode: 'queued'; item: QueuedMessageItem }
    | { mode: 'prompt'; userMessage: ChatMessage; assistantMessageId: string }
  > {
    const { chatId, content, attachments } = payload;
    if (!this.activeStreams.has(chatId)) {
      const started = await this.sendMessage(payload);
      return { mode: 'prompt', ...started };
    }

    const item: QueuedMessageItem = {
      id: crypto.randomUUID(),
      chatId,
      content,
      attachments,
      createdAt: new Date().toISOString()
    };
    const queue = this.queuedMessages.get(chatId) || [];
    queue.push(item);
    this.queuedMessages.set(chatId, queue);
    this.emitQueueUpdate(chatId);
    return { mode: 'queued', item };
  }

  removeQueuedMessage(chatId: string, queueId: string): QueuedMessageItem[] {
    const queue = this.queuedMessages.get(chatId) || [];
    const next = queue.filter((q) => q.id !== queueId);
    if (next.length === 0) {
      this.queuedMessages.delete(chatId);
    } else {
      this.queuedMessages.set(chatId, next);
    }
    this.emitQueueUpdate(chatId);
    return next;
  }

  async promoteQueuedMessage(chatId: string, queueId: string): Promise<void> {
    const queue = this.queuedMessages.get(chatId) || [];
    const idx = queue.findIndex((q) => q.id === queueId);
    if (idx === -1) return;
    const [item] = queue.splice(idx, 1);
    if (queue.length === 0) {
      this.queuedMessages.delete(chatId);
    } else {
      this.queuedMessages.set(chatId, queue);
    }
    this.emitQueueUpdate(chatId);

    const res = await this.steerMessage({
      chatId,
      content: item.content,
      attachments: item.attachments
    });
    if (res.mode === 'prompt') {
      const assistantMsg = this.db.getMessages(chatId).find((m) => m.id === res.assistantMessageId);
      if (assistantMsg) {
        this.emitStream({
          chatId,
          messageId: res.assistantMessageId,
          type: 'turn_started',
          userMessage: res.userMessage,
          assistantMessage: assistantMsg
        });
      }
    }
  }

  private async drainNextQueuedMessage(chatId: string): Promise<void> {
    if (this.activeStreams.has(chatId)) return;
    const queue = this.queuedMessages.get(chatId);
    if (!queue || queue.length === 0) return;
    const next = queue.shift()!;
    if (queue.length === 0) {
      this.queuedMessages.delete(chatId);
    }
    this.emitQueueUpdate(chatId);

    const started = await this.sendMessage({
      chatId,
      content: next.content,
      attachments: next.attachments
    });
    const assistantMsg = this.db.getMessages(chatId).find((m) => m.id === started.assistantMessageId);
    if (assistantMsg) {
      this.emitStream({
        chatId,
        messageId: started.assistantMessageId,
        type: 'turn_started',
        userMessage: started.userMessage,
        assistantMessage: assistantMsg
      });
    }
  }

  private async runPromptTurn(
    chatId: string,
    assistantMessageId: string,
    content: string,
    attachments: AttachmentItem[]
  ): Promise<void> {
    const { sessionId } = await this.ensureSessionForChat(chatId);
    const chat = this.db.getChatById(chatId);
    const settings = this.db.getSettings();
    const targetDir = chat?.workspacePath || settings.defaultOutputDir;

    const promptBlocks = this.buildPromptBlocks(chatId, content, attachments, targetDir);

    const turnStartedAt = Date.now();
    const beforeDirSnapshot = this.snapshotArtifactDir(targetDir);

    // No fixed wall-clock timeout (timeoutMs = 0) so long-running agentic tasks
    // (deep research, large PDF processing, xhigh reasoning) can complete naturally.
    try {
      await this.client!.sendRequest(
        'session/prompt',
        {
          sessionId,
          prompt: promptBlocks
        },
        0
      );
    } catch (err) {
      // Still register any output files already produced before the failure
      this.registerNewlyCreatedFilesInDir(chatId, assistantMessageId, targetDir, beforeDirSnapshot, content);
      throw err;
    }

    // Discover any images or documents written directly to targetDir (or referenced by path) outside docgen
    const stream = this.activeStreams.get(chatId);
    const wasExplicitlyCancelled = !stream || stream.messageId !== assistantMessageId;
    const durationMs = Math.max(0, Date.now() - (stream?.startedAt ?? turnStartedAt));
    this.registerNewlyCreatedFilesInDir(chatId, assistantMessageId, targetDir, beforeDirSnapshot, content);
    if (stream && stream.messageId === assistantMessageId) {
      this.clearPersistTimer(chatId);
      this.detectAndRegisterPathArtifacts(chatId, assistantMessageId, stream.content, turnStartedAt, content);
      for (const tc of stream.toolCalls.values()) {
        if (tc.output) {
          this.detectAndRegisterPathArtifacts(chatId, assistantMessageId, tc.output, turnStartedAt, content);
        }
      }
      this.db.updateMessage(assistantMessageId, {
        content: stream.content,
        thinking: stream.thinking || undefined,
        toolCalls: Array.from(stream.toolCalls.values()),
        segments: stream.segments,
        durationMs
      });
      this.activeStreams.delete(chatId);
    }

    if (!wasExplicitlyCancelled) {
      this.emitStream({
        chatId,
        messageId: assistantMessageId,
        type: 'done',
        durationMs
      });

      // Automatically start the next queued message (if any) after normal turn completion
      void this.drainNextQueuedMessage(chatId);
    }
  }

  async cancelGeneration(chatId: string): Promise<void> {
    const chat = this.db.getChatById(chatId);
    if (chat?.copilotSessionId && this.client?.isConnected) {
      this.client.sendNotification('session/cancel', { sessionId: chat.copilotSessionId });
    }
    const stream = this.activeStreams.get(chatId);
    if (stream) {
      const durationMs = Math.max(0, Date.now() - stream.startedAt);
      this.clearPersistTimer(chatId);
      this.db.updateMessage(stream.messageId, {
        content: stream.content || '_(Generazione interrotta)_',
        thinking: stream.thinking || undefined,
        toolCalls: Array.from(stream.toolCalls.values()),
        segments: stream.segments,
        durationMs
      });
      this.activeStreams.delete(chatId);
      this.emitStream({ chatId, messageId: stream.messageId, type: 'done', durationMs });
    }
  }

  respondPermission(requestId: string, optionId: string | null, rememberForChat?: boolean): void {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending || !this.client) return;
    this.pendingPermissions.delete(requestId);

    if (rememberForChat && optionId) {
      const set = this.rememberedAllows.get(pending.chatId) || new Set<string>();
      set.add(pending.toolName);
      this.rememberedAllows.set(pending.chatId, set);
    }

    if (optionId) {
      this.client.sendResponse(pending.rpcId, {
        outcome: { outcome: 'selected', optionId }
      });
    } else {
      this.client.sendResponse(pending.rpcId, {
        outcome: { outcome: 'cancelled' }
      });
    }
  }

  respondElicitation(
    requestId: string,
    action: 'accept' | 'decline' | 'cancel',
    content?: Record<string, unknown>
  ): void {
    const pending = this.pendingElicitations.get(requestId);
    if (!pending || !this.client) return;
    this.pendingElicitations.delete(requestId);

    this.client.sendResponse(pending.rpcId, {
      action,
      ...(action === 'accept' && content ? { content } : {})
    });
  }

  shutdown(): void {
    for (const timer of this.persistTimers.values()) {
      clearTimeout(timer);
    }
    this.persistTimers.clear();
    if (this.loginProcess) {
      this.loginProcess.kill();
      this.loginProcess = null;
    }
    if (this.client) {
      this.client.stop();
      this.client = null;
    }
  }

  private handleNotification(notification: JsonRpcNotification): void {
    if (notification.method !== 'session/update' || !notification.params) return;
    const params = notification.params;
    const sessionId = String(params.sessionId || '');
    const chatId = this.sessionToChat.get(sessionId);
    if (!chatId) return;

    const update = (params.update || params) as Record<string, unknown>;
    const updateType = String(update.sessionUpdate || update.type || '');
    const stream = this.activeStreams.get(chatId);

    if (updateType === 'config_option_update') {
      const cfg = extractSessionConfig(update);
      if (cfg.rawConfigOptions.length > 0 || cfg.models.length > 0) {
        this.sessionConfigs.set(chatId, cfg);
        this.defaultConfig = cfg;
        this.emitStream({
          chatId,
          messageId: stream?.messageId || '',
          type: 'config_update',
          config: cfg
        });
      }
      return;
    }

    if (!stream) return;

    if (updateType === 'agent_message_chunk') {
      const text = this.extractTextFromContent(update.content);
      if (text) {
        const last = stream.segments[stream.segments.length - 1];
        if (last && last.type === 'text') {
          last.text += text;
        } else {
          if (stream.content && !stream.content.endsWith('\n')) {
            stream.content += '\n\n';
          }
          stream.segments.push({ id: crypto.randomUUID(), type: 'text', text });
        }
        stream.content += text;
        this.emitStream({ chatId, messageId: stream.messageId, type: 'chunk', text });
        this.schedulePersistStream(chatId);
      }
      return;
    }

    if (updateType === 'agent_thought_chunk') {
      const text = this.extractTextFromContent(update.content);
      if (text) {
        const last = stream.segments[stream.segments.length - 1];
        if (last && last.type === 'thinking') {
          last.text += text;
        } else {
          stream.segments.push({ id: crypto.randomUUID(), type: 'thinking', text });
        }
        stream.thinking += text;
        this.emitStream({ chatId, messageId: stream.messageId, type: 'thinking', text });
        this.schedulePersistStream(chatId);
      }
      return;
    }

    if (updateType === 'tool_call' || updateType === 'tool_call_update') {
      const toolId = String(update.toolCallId || update.id || crypto.randomUUID());
      const existing = stream.toolCalls.get(toolId);
      const rawStatus = String(update.status || (existing ? existing.status : 'running'));
      const status: ToolCallItem['status'] =
        rawStatus === 'completed'
          ? 'completed'
          : rawStatus === 'failed' || rawStatus === 'error'
            ? 'failed'
            : 'running';

      const outputText = this.extractToolOutput(update.content || update.rawOutput);
      const item: ToolCallItem = {
        id: toolId,
        name: String(update.kind || update.name || existing?.name || 'tool'),
        title: String(update.title || existing?.title || update.name || 'Operazione'),
        status,
        input: update.rawInput ? JSON.stringify(update.rawInput).slice(0, 500) : existing?.input,
        output: outputText || existing?.output,
        startedAt: existing?.startedAt || new Date().toISOString(),
        completedAt: status !== 'running' ? new Date().toISOString() : undefined
      };

      stream.toolCalls.set(toolId, item);
      if (!existing) {
        stream.segments.push({ id: `seg-${toolId}`, type: 'tool', toolCallId: toolId });
      }
      this.emitStream({
        chatId,
        messageId: stream.messageId,
        type: existing ? 'tool_update' : 'tool_start',
        toolCall: item
      });

      if (outputText) {
        this.detectAndRegisterArtifacts(chatId, stream.messageId, outputText);
      }
      if (status !== 'running') {
        this.flushPersistStream(chatId);
      } else {
        this.schedulePersistStream(chatId);
      }
    }
  }

  private handleIncomingRequest(req: JsonRpcRequest): void {
    if (req.method === 'session/request_permission') {
      this.handlePermissionRequest(req);
      return;
    }

    if (req.method === 'elicitation/create') {
      this.handleElicitationRequest(req);
      return;
    }

    this.client?.sendErrorResponse(req.id, -32601, `Method not supported: ${req.method}`);
  }

  private handlePermissionRequest(req: JsonRpcRequest): void {
    const params = (req.params || {}) as Record<string, unknown>;
    const sessionId = String(params.sessionId || '');
    const chatId = this.sessionToChat.get(sessionId) || '';
    const chat = chatId ? this.db.getChatById(chatId) : null;

    const toolCall = (params.toolCall || {}) as Record<string, unknown>;
    const toolName = String(toolCall.kind || toolCall.name || toolCall.title || 'tool');
    const toolTitle = String(toolCall.title || toolName);
    const rawOptions = Array.isArray(params.options) ? params.options : [];
    const options: PermissionOption[] = rawOptions.map((o) => {
      const obj = o as Record<string, unknown>;
      return {
        optionId: String(obj.optionId || obj.id || ''),
        name: String(obj.name || obj.label || obj.optionId || ''),
        kind: String(obj.kind || 'allow_once')
      };
    });

    const allowOption =
      options.find((o) => o.kind === 'allow_once') ||
      options.find((o) => o.kind === 'allow_always') ||
      options[0];
    const rejectOption =
      options.find((o) => o.kind === 'reject_once') || options.find((o) => o.kind === 'reject_always');

    const isDocgenTool =
      toolName.toLowerCase().includes('docgen') ||
      toolTitle.toLowerCase().includes('create_word') ||
      toolTitle.toLowerCase().includes('create_excel') ||
      toolTitle.toLowerCase().includes('create_powerpoint') ||
      toolTitle.toLowerCase().includes('create_pdf') ||
      toolTitle.toLowerCase().includes('add_output_file') ||
      toolTitle.toLowerCase().includes('save_memory') ||
      toolTitle.toLowerCase().includes('update_memory') ||
      toolTitle.toLowerCase().includes('delete_memory') ||
      toolTitle.toLowerCase().includes('list_memories');

    const isReadOnlyTool = ['read', 'search', 'list', 'glob', 'grep', 'view'].some((k) =>
      toolName.toLowerCase().includes(k)
    );

    // Auto-approve in 'auto' mode, for docgen tools, or if remembered for this chat
    const remembered = this.rememberedAllows.get(chatId)?.has(toolName);
    if (chat?.permissionMode === 'auto' || isDocgenTool || remembered) {
      if (allowOption) {
        this.client?.sendResponse(req.id, { outcome: { outcome: 'selected', optionId: allowOption.optionId } });
        return;
      }
    }

    // Readonly mode: allow read-only tools, deny mutating tools
    if (chat?.permissionMode === 'readonly') {
      if (isReadOnlyTool && allowOption) {
        this.client?.sendResponse(req.id, { outcome: { outcome: 'selected', optionId: allowOption.optionId } });
      } else if (rejectOption) {
        this.client?.sendResponse(req.id, { outcome: { outcome: 'selected', optionId: rejectOption.optionId } });
      } else {
        this.client?.sendResponse(req.id, { outcome: { outcome: 'cancelled' } });
      }
      return;
    }

    // Ask user inline in UI
    const requestId = crypto.randomUUID();
    this.pendingPermissions.set(requestId, { rpcId: req.id, chatId, toolName, options });

    const event: PermissionRequestEvent = {
      requestId,
      chatId,
      sessionId,
      toolName,
      toolTitle,
      description: toolCall.rawInput ? JSON.stringify(toolCall.rawInput, null, 2).slice(0, 400) : undefined,
      options
    };
    this.emit('permission-request', event);
  }

  private handleElicitationRequest(req: JsonRpcRequest): void {
    const params = (req.params || {}) as Record<string, unknown>;
    const sessionId = String(params.sessionId || '');
    const chatId = this.sessionToChat.get(sessionId) || '';
    const requestId = crypto.randomUUID();
    this.pendingElicitations.set(requestId, { rpcId: req.id, chatId });

    const event: ElicitationRequestEvent = {
      requestId,
      chatId,
      sessionId,
      message: String(params.message || 'Copilot richiede una conferma'),
      requestedSchema: (params.requestedSchema || {}) as ElicitationRequestEvent['requestedSchema']
    };
    this.emit('elicitation-request', event);
  }

  private detectAndRegisterArtifacts(chatId: string, messageId: string, text: string): void {
    let sourceText = text;
    if (!sourceText.includes(ARTIFACT_MARKER)) {
      // Fallback: Copilot CLI offloads large tool outputs (>20KB) to a temp file ("Saved to: <path>")
      const savedMatch = sourceText.match(/Saved to:\s*([^\r\n]+)/i);
      if (savedMatch) {
        const offloadedPath = savedMatch[1].trim().replace(/^["']|["']$/g, '');
        if (offloadedPath && fs.existsSync(offloadedPath)) {
          try {
            sourceText = fs.readFileSync(offloadedPath, 'utf8');
          } catch {
            // ignore unreadable offloaded output
          }
        }
      }
    }

    const idx = sourceText.indexOf(ARTIFACT_MARKER);
    if (idx !== -1) {
      const jsonPart = sourceText.slice(idx + ARTIFACT_MARKER.length).trim();
      const firstLine = jsonPart.split('\n')[0].trim();
      try {
        const meta = JSON.parse(firstLine) as {
          type: ArtifactType;
          title: string;
          filePath: string;
          previewPath?: string;
          metadata?: Record<string, unknown>;
        };
        if (meta.filePath && fs.existsSync(meta.filePath)) {
          let mergedMetadata: Record<string, unknown> | undefined = meta.metadata
            ? { ...meta.metadata }
            : undefined;
          if (meta.previewPath && fs.existsSync(meta.previewPath)) {
            try {
              const slidesPreview = JSON.parse(fs.readFileSync(meta.previewPath, 'utf8'));
              mergedMetadata = { ...(mergedMetadata || {}), slidesPreview };
              fs.unlinkSync(meta.previewPath);
            } catch {
              // ignore unreadable preview sidecar
            }
          }

          const stat = fs.statSync(meta.filePath);
          const info = classifyArtifactFile(meta.filePath);
          const artifact = this.db.addArtifact({
            chatId,
            messageId,
            type: meta.type || info.type,
            title: meta.title || path.basename(meta.filePath),
            fileName: path.basename(meta.filePath),
            filePath: meta.filePath,
            fileSize: stat.size,
            mimeType: info.mime,
            metadata: mergedMetadata
          });
          this.emitStream({ chatId, messageId, type: 'artifact_created', artifact });
        }
      } catch {
        // ignore malformed marker
      }
    }
  }

  private snapshotArtifactDir(dir: string): Map<string, number> {
    const map = new Map<string, number>();
    if (!dir || !fs.existsSync(dir)) return map;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (isIgnoredOutputFileName(name)) continue;
        const fullPath = path.join(dir, name);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) map.set(fullPath, stat.mtimeMs);
        } catch {
          // ignore unreadable entry
        }
      }
    } catch {
      // ignore unreadable directory
    }
    return map;
  }

  private registerNewlyCreatedFilesInDir(
    chatId: string,
    messageId: string,
    dir: string,
    before: Map<string, number>,
    userPrompt?: string
  ): void {
    if (!dir || !fs.existsSync(dir)) return;
    const existingArtifactsForMsg = this.db
      .getArtifactsByChat(chatId)
      .filter((a) => a.messageId === messageId);
    const existingForMsg = new Set(
      existingArtifactsForMsg.map((a) => path.resolve(a.filePath).toLowerCase())
    );
    try {
      const candidates: Array<{
        fullPath: string;
        baseName: string;
        ext: string;
        size: number;
        info: { type: ArtifactType; mime: string };
      }> = [];

      for (const name of fs.readdirSync(dir)) {
        if (isIgnoredOutputFileName(name)) continue;
        const fullPath = path.join(dir, name);
        try {
          const stat = fs.statSync(fullPath);
          if (!stat.isFile() || stat.size === 0) continue;
          const prevMtime = before.get(fullPath);
          if (prevMtime !== undefined && Math.abs(stat.mtimeMs - prevMtime) < 50) {
            continue;
          }
          const normKey = path.resolve(fullPath).toLowerCase();
          if (existingForMsg.has(normKey)) continue;
          existingForMsg.add(normKey);

          candidates.push({
            fullPath,
            baseName: path.basename(fullPath),
            ext: path.extname(fullPath),
            size: stat.size,
            info: classifyArtifactFile(fullPath)
          });
        } catch {
          // ignore unreadable file
        }
      }

      const turnFileNames = [
        ...existingArtifactsForMsg.map((a) => a.fileName),
        ...candidates.map((c) => c.baseName)
      ];

      // Filter out intermediate companion HTML files generated alongside a PDF deliverable
      const filtered = candidates.filter(
        (c) => !isCompanionIntermediateHtml(c.baseName, turnFileNames, userPrompt)
      );

      // Emit lower-priority files first so the user's primary requested deliverable is emitted last
      filtered.sort(
        (a, b) =>
          getArtifactPriority({ type: a.info.type, fileName: a.baseName }, userPrompt) -
          getArtifactPriority({ type: b.info.type, fileName: b.baseName }, userPrompt)
      );

      for (const c of filtered) {
        const cleanTitle = path.basename(c.fullPath, c.ext).replace(/[_-]+/g, ' ').trim() || c.baseName;
        const artifact = this.db.addArtifact({
          chatId,
          messageId,
          type: c.info.type,
          title: cleanTitle,
          fileName: c.baseName,
          filePath: c.fullPath,
          fileSize: c.size,
          mimeType: c.info.mime
        });
        this.emitStream({ chatId, messageId, type: 'artifact_created', artifact });
      }
    } catch {
      // ignore unreadable dir
    }
  }

  private detectAndRegisterPathArtifacts(
    chatId: string,
    messageId: string,
    text: string,
    turnStartedAt: number,
    userPrompt?: string
  ): void {
    if (!text) return;
    // Match Windows absolute paths (C:\...\file.ext) or POSIX paths (/.../file.ext) for any extension
    const regex = /(?:[A-Za-z]:[\\/][^\s"'`<>|)\]]+|\/[^\s"'`<>|)\]]+)\.[A-Za-z0-9]{1,12}\b/g;
    const matches = text.match(regex);
    if (!matches) return;

    const existingArtifactsForMsg = this.db
      .getArtifactsByChat(chatId)
      .filter((a) => a.messageId === messageId);
    const existingForMsg = new Set(
      existingArtifactsForMsg.map((a) => path.resolve(a.filePath).toLowerCase())
    );

    const candidates: Array<{
      cleaned: string;
      baseName: string;
      ext: string;
      size: number;
      info: { type: ArtifactType; mime: string };
    }> = [];

    for (const rawPath of matches) {
      const cleaned = rawPath.replace(/[.,;:]+$/, '');
      const baseName = path.basename(cleaned);
      if (isIgnoredOutputFileName(baseName)) continue;
      // Skip internal/temp/package paths that are unlikely to be user deliverables
      if (/[\\/](?:node_modules|\.git|AppData[\\/]Local[\\/]Temp)[\\/]/i.test(cleaned)) continue;
      if (!fs.existsSync(cleaned)) continue;
      try {
        const stat = fs.statSync(cleaned);
        if (!stat.isFile() || stat.size === 0) continue;
        // Only register files created or modified during this turn
        if (stat.mtimeMs < turnStartedAt - 2000) continue;
        const normKey = path.resolve(cleaned).toLowerCase();
        if (existingForMsg.has(normKey)) continue;
        existingForMsg.add(normKey);

        candidates.push({
          cleaned,
          baseName,
          ext: path.extname(cleaned),
          size: stat.size,
          info: classifyArtifactFile(cleaned)
        });
      } catch {
        // ignore invalid path
      }
    }

    const turnFileNames = [
      ...existingArtifactsForMsg.map((a) => a.fileName),
      ...candidates.map((c) => c.baseName)
    ];

    const filtered = candidates.filter(
      (c) => !isCompanionIntermediateHtml(c.baseName, turnFileNames, userPrompt)
    );

    filtered.sort(
      (a, b) =>
        getArtifactPriority({ type: a.info.type, fileName: a.baseName }, userPrompt) -
        getArtifactPriority({ type: b.info.type, fileName: b.baseName }, userPrompt)
    );

    for (const c of filtered) {
      const cleanTitle = path.basename(c.cleaned, c.ext).replace(/[_-]+/g, ' ').trim() || c.baseName;
      const artifact = this.db.addArtifact({
        chatId,
        messageId,
        type: c.info.type,
        title: cleanTitle,
        fileName: c.baseName,
        filePath: c.cleaned,
        fileSize: c.size,
        mimeType: c.info.mime
      });
      this.emitStream({ chatId, messageId, type: 'artifact_created', artifact });
    }
  }

  private extractTextFromContent(content: unknown): string {
    if (!content) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((c) => this.extractTextFromContent(c)).join('');
    }
    if (typeof content === 'object') {
      const obj = content as Record<string, unknown>;
      if (typeof obj.text === 'string') return obj.text;
      if (obj.content) return this.extractTextFromContent(obj.content);
    }
    return '';
  }

  private extractToolOutput(content: unknown): string {
    if (!content) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((c) => this.extractToolOutput(c)).filter(Boolean).join('\n');
    }
    if (typeof content === 'object') {
      const obj = content as Record<string, unknown>;
      if (typeof obj.text === 'string') return obj.text;
      if (obj.content) return this.extractToolOutput(obj.content);
    }
    return '';
  }

  private updateStatus(patch: Partial<CopilotStatus>): void {
    this.status = { ...this.status, ...patch };
    this.emit('status-changed', this.getStatus());
  }

  private emitStream(event: StreamEvent): void {
    this.emit('stream-event', event);
  }
}

import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { EventEmitter } from 'events';
import type { ConfigOption, ConfigOptionChoice, SessionConfigState } from '../../shared/types';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse;

export interface AcpClientOptions {
  copilotCommand?: string;
  additionalMcpConfigJson?: string;
  extraEnv?: Record<string, string>;
  clientVersion?: string;
}

export interface AcpInitializeResult {
  protocolVersion: number;
  agentInfo?: { name: string; title?: string; version?: string };
  agentCapabilities?: Record<string, unknown>;
  _meta?: {
    steering?: { supported?: boolean };
    [key: string]: unknown;
  };
  authMethods?: Array<{
    id: string;
    name: string;
    description?: string;
    _meta?: { 'terminal-auth'?: { command: string; args: string[]; label?: string } };
  }>;
}

export function parseJsonRpcLine(line: string): JsonRpcMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && parsed.jsonrpc === '2.0') {
      return parsed as JsonRpcMessage;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeChoice(raw: Record<string, unknown>): ConfigOptionChoice {
  return {
    value: String(raw.value ?? raw.id ?? raw.modelId ?? ''),
    name: String(raw.name ?? raw.label ?? raw.title ?? raw.value ?? raw.id ?? ''),
    description: raw.description ? String(raw.description) : undefined,
    group: raw.group ? String(raw.group) : undefined
  };
}

function pickBetterChoice(existing: ConfigOptionChoice, incoming: ConfigOptionChoice): ConfigOptionChoice {
  const existingDesc = (existing.description || '').trim();
  const incomingDesc = (incoming.description || '').trim();
  const existingRedundant = !existingDesc || existingDesc.toLowerCase() === existing.name.trim().toLowerCase();
  const incomingRedundant = !incomingDesc || incomingDesc.toLowerCase() === incoming.name.trim().toLowerCase();

  let description = existing.description;
  if (existingRedundant && !incomingRedundant) {
    description = incoming.description;
  } else if (!existingRedundant && !incomingRedundant && incomingDesc.length > existingDesc.length) {
    description = incoming.description;
  }

  return {
    value: existing.value,
    name: existing.name || incoming.name,
    description,
    group: existing.group || incoming.group
  };
}

function flattenOptions(rawOptions: unknown): ConfigOptionChoice[] {
  if (!Array.isArray(rawOptions)) return [];
  const result: ConfigOptionChoice[] = [];
  const indexByValue = new Map<string, number>();

  const pushUnique = (choice: ConfigOptionChoice): void => {
    if (!choice.value) return;
    const existingIdx = indexByValue.get(choice.value);
    if (existingIdx !== undefined) {
      result[existingIdx] = pickBetterChoice(result[existingIdx], choice);
      return;
    }
    indexByValue.set(choice.value, result.length);
    result.push(choice);
  };

  for (const item of rawOptions) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (Array.isArray(obj.options)) {
      const groupName = String(obj.name ?? obj.group ?? '');
      for (const sub of obj.options) {
        if (sub && typeof sub === 'object') {
          const choice = normalizeChoice(sub as Record<string, unknown>);
          choice.group = groupName || choice.group;
          pushUnique(choice);
        }
      }
    } else {
      pushUnique(normalizeChoice(obj));
    }
  }
  return result;
}

export function extractSessionConfig(sessionResult: Record<string, unknown> | undefined): SessionConfigState {
  const state: SessionConfigState = {
    models: [],
    reasoningEfforts: [],
    modes: [],
    rawConfigOptions: []
  };

  if (!sessionResult) return state;

  const rawOpts = sessionResult.configOptions;
  if (Array.isArray(rawOpts)) {
    for (const item of rawOpts) {
      if (!item || typeof item !== 'object') continue;
      const opt = item as Record<string, unknown>;
      const id = String(opt.id ?? '');
      const name = String(opt.name ?? id);
      const category = opt.category ? String(opt.category) : undefined;
      const currentValue = String(opt.currentValue ?? '');
      const options = flattenOptions(opt.options);

      const normalized: ConfigOption = { id, name, category, currentValue, options };
      state.rawConfigOptions.push(normalized);

      const key = `${id} ${category ?? ''} ${name}`.toLowerCase();
      if (category === 'model' || id === 'model' || key.includes('model')) {
        state.models = options;
        state.currentModel = currentValue;
      } else if (
        category === 'thought_level' ||
        id.includes('reasoning') ||
        id.includes('effort') ||
        key.includes('reasoning') ||
        key.includes('effort')
      ) {
        state.reasoningEfforts = options;
        state.currentReasoningEffort = currentValue;
      } else if (category === 'mode' || id === 'mode') {
        state.modes = options;
        state.currentMode = normalizeAgentMode(currentValue);
      }
    }
  }

  // Fallback for legacy ACP fields (models / modes)
  if (state.models.length === 0 && sessionResult.models && typeof sessionResult.models === 'object') {
    const modelsObj = sessionResult.models as Record<string, unknown>;
    state.models = flattenOptions(modelsObj.availableModels);
    if (modelsObj.currentModelId) {
      state.currentModel = String(modelsObj.currentModelId);
    }
  }

  if (state.modes.length === 0 && sessionResult.modes && typeof sessionResult.modes === 'object') {
    const modesObj = sessionResult.modes as Record<string, unknown>;
    state.modes = flattenOptions(modesObj.availableModes);
    if (modesObj.currentModeId) {
      state.currentMode = normalizeAgentMode(String(modesObj.currentModeId));
    }
  }

  if (!state.currentMode) {
    state.currentMode = 'interactive';
  }

  return state;
}

export function normalizeAgentMode(raw?: string): 'interactive' | 'plan' {
  if (!raw) return 'interactive';
  const lower = raw.toLowerCase();
  return lower === 'plan' || lower.endsWith('#plan') ? 'plan' : 'interactive';
}

export function resolveAcpModeValue(cfg: SessionConfigState, mode: 'interactive' | 'plan'): string {
  if (mode === 'plan') {
    const match = cfg.modes.find(
      (m) => m.value.toLowerCase() === 'plan' || m.value.toLowerCase().endsWith('#plan') || m.name.toLowerCase() === 'plan'
    );
    return match?.value || 'https://agentclientprotocol.com/protocol/session-modes#plan';
  }
  const match = cfg.modes.find(
    (m) =>
      m.value.toLowerCase().endsWith('#agent') ||
      m.value.toLowerCase() === 'agent' ||
      m.value.toLowerCase() === 'interactive' ||
      m.name.toLowerCase() === 'agent' ||
      m.name.toLowerCase() === 'interactive'
  );
  return match?.value || 'https://agentclientprotocol.com/protocol/session-modes#agent';
}

export class AcpClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private buffer = '';
  private pending = new Map<
    number | string,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout | null }
  >();
  private options: AcpClientOptions;
  private _connected = false;

  constructor(options: AcpClientOptions = {}) {
    super();
    this.options = options;
  }

  get isConnected(): boolean {
    return this._connected && this.child !== null && !this.child.killed;
  }

  async start(): Promise<AcpInitializeResult> {
    if (this.child && !this.child.killed) {
      this.stop();
    }

    const command = this.options.copilotCommand || 'copilot';
    const args = ['--acp'];
    if (this.options.additionalMcpConfigJson) {
      args.push('--additional-mcp-config', this.options.additionalMcpConfigJson);
    }

    const env = {
      ...process.env,
      ...(this.options.extraEnv || {})
    };

    this.child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env
    });

    this.buffer = '';

    this.child.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const msg = parseJsonRpcLine(line);
        if (msg) {
          this.handleMessage(msg);
        }
      }
    });

    this.child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        this.emit('stderr', text);
      }
    });

    this.child.on('error', (err) => {
      this._connected = false;
      this.rejectAllPending(err);
      this.emit('exit', { code: -1, error: err.message });
    });

    this.child.on('close', (code) => {
      this._connected = false;
      this.rejectAllPending(new Error(`Copilot CLI terminato (codice ${code ?? 'unknown'})`));
      this.emit('exit', { code });
    });

    const initResult = (await this.sendRequest(
      'initialize',
      {
        protocolVersion: 1,
        clientInfo: { name: 'CopilotDesktop', version: this.options.clientVersion || '1.0.0' },
        clientCapabilities: {
          elicitation: { form: {} },
          _meta: {
            'github.com/copilot': {
              interactive: true,
              events: ['assistant.turn_start', 'assistant.idle', 'session.idle']
            }
          }
        }
      },
      20000
    )) as AcpInitializeResult;

    this._connected = true;
    return initResult;
  }

  stop(): void {
    this._connected = false;
    this.rejectAllPending(new Error('Connessione ACP chiusa'));
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        // ignore
      }
      this.child = null;
    }
  }

  sendRequest<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs = 600000): Promise<T> {
    if (!this.child || this.child.killed) {
      return Promise.reject(new Error('Processo Copilot CLI non attivo'));
    }

    const id = this.nextId++;
    const payload: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      ...(params !== undefined ? { params } : {})
    };

    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new Error(`Timeout richiesta ACP: ${method}`));
            }, timeoutMs)
          : null;

      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        timer
      });

      this.writeLine(payload);
    });
  }

  sendNotification(method: string, params?: Record<string, unknown>): void {
    if (!this.child || this.child.killed) return;
    const payload: JsonRpcNotification = {
      jsonrpc: '2.0',
      method,
      ...(params !== undefined ? { params } : {})
    };
    this.writeLine(payload);
  }

  sendResponse(id: number | string, result: unknown): void {
    if (!this.child || this.child.killed) return;
    const payload: JsonRpcResponse = {
      jsonrpc: '2.0',
      id,
      result
    };
    this.writeLine(payload);
  }

  sendErrorResponse(id: number | string, code: number, message: string): void {
    if (!this.child || this.child.killed) return;
    const payload: JsonRpcResponse = {
      jsonrpc: '2.0',
      id,
      error: { code, message }
    };
    this.writeLine(payload);
  }

  private writeLine(obj: unknown): void {
    if (!this.child || this.child.killed) return;
    this.child.stdin.write(JSON.stringify(obj) + '\n', 'utf8');
  }

  private handleMessage(msg: JsonRpcMessage): void {
    // Response to our request
    if ('id' in msg && !('method' in msg)) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      if (pending.timer) clearTimeout(pending.timer);
      this.pending.delete(msg.id);
      if (msg.error) {
        const err = new Error(msg.error.message || 'Errore ACP') as Error & { code?: number };
        err.code = msg.error.code;
        pending.reject(err);
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // Incoming server request (has both id and method)
    if ('id' in msg && 'method' in msg) {
      this.emit('request', msg as JsonRpcRequest);
      return;
    }

    // Notification (has method, no id)
    if ('method' in msg) {
      this.emit('notification', msg as JsonRpcNotification);
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [, p] of this.pending) {
      if (p.timer) clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }
}

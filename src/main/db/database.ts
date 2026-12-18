import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import type {
  AgentMode,
  AppSettings,
  ArtifactItem,
  ArtifactType,
  AttachmentItem,
  ChatMessage,
  ChatSession,
  MemoryCategory,
  MemoryItem,
  MemorySource,
  MessageSegment,
  PermissionMode,
  ToolCallItem
} from '../../shared/types';

const VALID_MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'profile',
  'preference',
  'project',
  'workflow',
  'general'
]);

function normalizeMemoryCategory(cat?: string): MemoryCategory {
  if (cat && VALID_MEMORY_CATEGORIES.has(cat as MemoryCategory)) {
    return cat as MemoryCategory;
  }
  return 'general';
}

function normalizeMemoryContent(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function memoryFingerprint(content: string): string {
  return content
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export class DatabaseService {
  private db!: SqlJsDatabase;
  private dbPath: string;
  private defaultOutputDir: string;

  constructor(dbPath: string, defaultOutputDir: string) {
    this.dbPath = dbPath;
    this.defaultOutputDir = defaultOutputDir;
  }

  async init(): Promise<void> {
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(this.defaultOutputDir, { recursive: true });

    const wasmPath = this.resolveWasmPath();
    const SQL = await initSqlJs({
      locateFile: () => wasmPath
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      this.db = new SQL.Database();
    }

    this.migrate();
    this.persist();
  }

  private resolveWasmPath(): string {
    const candidates = [
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return require.resolve('sql.js/dist/sql-wasm.wasm');
  }

  private migrate(): void {
    this.db.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        copilot_session_id TEXT,
        workspace_path TEXT,
        permission_mode TEXT NOT NULL DEFAULT 'auto',
        model TEXT,
        reasoning_effort TEXT,
        agent_mode TEXT NOT NULL DEFAULT 'interactive',
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        thinking TEXT,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        tool_calls_json TEXT NOT NULL DEFAULT '[]',
        segments_json TEXT NOT NULL DEFAULT '[]',
        model TEXT,
        duration_ms INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL,
        message_id TEXT,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        mime_type TEXT NOT NULL,
        metadata_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        source TEXT NOT NULL DEFAULT 'auto',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memories_updated_at ON memories(updated_at DESC);

      CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON messages(chat_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_artifacts_chat_id ON artifacts(chat_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_chats_updated ON chats(pinned DESC, updated_at DESC);
    `);

    // Backwards-compatible migrations for existing databases
    const cols = this.queryAll('PRAGMA table_info(messages)');
    const hasSegments = cols.some((c) => String(c.name) === 'segments_json');
    if (!hasSegments) {
      this.db.run("ALTER TABLE messages ADD COLUMN segments_json TEXT NOT NULL DEFAULT '[]'");
    }
    const hasDurationMs = cols.some((c) => String(c.name) === 'duration_ms');
    if (!hasDurationMs) {
      this.db.run('ALTER TABLE messages ADD COLUMN duration_ms INTEGER');
    }

    // Remove any leftover empty chats (0 messages) so the sidebar stays clean
    this.db.run('DELETE FROM chats WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = chats.id)');
  }

  private persist(): void {
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  private queryAll(sql: string, params: SqlValue[] = []): Record<string, SqlValue>[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: Record<string, SqlValue>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  private queryOne(sql: string, params: SqlValue[] = []): Record<string, SqlValue> | null {
    const rows = this.queryAll(sql, params);
    return rows[0] ?? null;
  }

  private exec(sql: string, params: SqlValue[] = []): void {
    const stmt = this.db.prepare(sql);
    stmt.run(params);
    stmt.free();
    this.persist();
  }

  getSettings(): AppSettings {
    const rows = this.queryAll('SELECT key, value FROM settings');
    const map = new Map<string, string>();
    for (const r of rows) {
      map.set(String(r.key), String(r.value));
    }
    let hiddenModels: string[] = [];
    const rawHidden = map.get('hiddenModels');
    if (rawHidden) {
      try {
        const parsed = JSON.parse(rawHidden);
        if (Array.isArray(parsed)) {
          hiddenModels = parsed.map((v) => String(v)).filter(Boolean);
        }
      } catch {
        hiddenModels = [];
      }
    }
    return {
      theme: (map.get('theme') as AppSettings['theme']) || 'light',
      defaultOutputDir: map.get('defaultOutputDir') || this.defaultOutputDir,
      defaultPermissionMode: (map.get('defaultPermissionMode') as PermissionMode) || 'auto',
      defaultModel: map.get('defaultModel') || undefined,
      hiddenModels,
      memoryEnabled: map.get('memoryEnabled') !== 'false'
    };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    for (const [k, v] of entries) {
      const serialized = Array.isArray(v) || (typeof v === 'object' && v !== null) ? JSON.stringify(v) : String(v);
      const stmt = this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      stmt.run([k, serialized]);
      stmt.free();
    }
    this.persist();
    return this.getSettings();
  }

  listChats(searchQuery?: string): ChatSession[] {
    const q = searchQuery?.trim();
    let rows: Record<string, SqlValue>[];
    if (q) {
      const like = `%${q}%`;
      rows = this.queryAll(
        `SELECT DISTINCT c.*,
          (SELECT m.content FROM messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_msg
         FROM chats c
         INNER JOIN messages m ON m.chat_id = c.id
         WHERE c.title LIKE ? OR m.content LIKE ?
         ORDER BY c.pinned DESC, c.updated_at DESC`,
        [like, like]
      );
    } else {
      rows = this.queryAll(
        `SELECT c.*,
          (SELECT m.content FROM messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_msg
         FROM chats c
         WHERE EXISTS (SELECT 1 FROM messages m2 WHERE m2.chat_id = c.id)
         ORDER BY c.pinned DESC, c.updated_at DESC`
      );
    }
    return rows.map((r) => this.mapChatRow(r));
  }

  getChatById(chatId: string): ChatSession | null {
    const row = this.queryOne('SELECT * FROM chats WHERE id = ?', [chatId]);
    return row ? this.mapChatRow(row) : null;
  }

  createChat(options?: {
    title?: string;
    workspacePath?: string | null;
    permissionMode?: PermissionMode;
    model?: string | null;
    reasoningEffort?: string | null;
    agentMode?: AgentMode;
  }): ChatSession {
    const settings = this.getSettings();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = options?.title || 'Nuova conversazione';
    const permissionMode = options?.permissionMode || settings.defaultPermissionMode;
    const model = options?.model ?? settings.defaultModel ?? null;
    const agentMode = options?.agentMode || 'interactive';

    this.exec(
      `INSERT INTO chats (id, title, copilot_session_id, workspace_path, permission_mode, model, reasoning_effort, agent_mode, pinned, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [id, title, options?.workspacePath ?? null, permissionMode, model, options?.reasoningEffort ?? null, agentMode, now, now]
    );

    return this.getChatById(id)!;
  }

  updateChat(
    chatId: string,
    patch: Partial<
      Pick<
        ChatSession,
        'title' | 'copilotSessionId' | 'workspacePath' | 'permissionMode' | 'model' | 'reasoningEffort' | 'agentMode' | 'pinned'
      >
    >
  ): ChatSession {
    const sets: string[] = [];
    const params: SqlValue[] = [];

    if (patch.title !== undefined) {
      sets.push('title = ?');
      params.push(patch.title);
    }
    if (patch.copilotSessionId !== undefined) {
      sets.push('copilot_session_id = ?');
      params.push(patch.copilotSessionId ?? null);
    }
    if (patch.workspacePath !== undefined) {
      sets.push('workspace_path = ?');
      params.push(patch.workspacePath ?? null);
    }
    if (patch.permissionMode !== undefined) {
      sets.push('permission_mode = ?');
      params.push(patch.permissionMode);
    }
    if (patch.model !== undefined) {
      sets.push('model = ?');
      params.push(patch.model ?? null);
    }
    if (patch.reasoningEffort !== undefined) {
      sets.push('reasoning_effort = ?');
      params.push(patch.reasoningEffort ?? null);
    }
    if (patch.agentMode !== undefined) {
      sets.push('agent_mode = ?');
      params.push(patch.agentMode);
    }
    if (patch.pinned !== undefined) {
      sets.push('pinned = ?');
      params.push(patch.pinned ? 1 : 0);
    }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(chatId);
      this.exec(`UPDATE chats SET ${sets.join(', ')} WHERE id = ?`, params);
    }

    const updated = this.getChatById(chatId);
    if (!updated) throw new Error(`Chat ${chatId} not found`);
    return updated;
  }

  deleteChat(chatId: string): void {
    this.exec('DELETE FROM chats WHERE id = ?', [chatId]);
  }

  getMessages(chatId: string): ChatMessage[] {
    const rows = this.queryAll('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC', [chatId]);
    const artifacts = this.getArtifactsByChat(chatId);
    const byMsg = new Map<string, ArtifactItem[]>();
    for (const a of artifacts) {
      if (a.messageId) {
        const list = byMsg.get(a.messageId) || [];
        list.push(a);
        byMsg.set(a.messageId, list);
      }
    }

    return rows.map((r) => ({
      id: String(r.id),
      chatId: String(r.chat_id),
      role: String(r.role) as ChatMessage['role'],
      content: String(r.content ?? ''),
      thinking: r.thinking ? String(r.thinking) : undefined,
      attachments: this.safeParseJson<AttachmentItem[]>(String(r.attachments_json || '[]'), []),
      toolCalls: this.safeParseJson<ToolCallItem[]>(String(r.tool_calls_json || '[]'), []),
      segments: this.safeParseJson<MessageSegment[]>(String(r.segments_json || '[]'), []),
      artifacts: byMsg.get(String(r.id)) || [],
      model: r.model ? String(r.model) : undefined,
      durationMs: typeof r.duration_ms === 'number' ? r.duration_ms : undefined,
      createdAt: String(r.created_at)
    }));
  }

  addMessage(msg: {
    id?: string;
    chatId: string;
    role: ChatMessage['role'];
    content: string;
    thinking?: string;
    attachments?: AttachmentItem[];
    toolCalls?: ToolCallItem[];
    segments?: MessageSegment[];
    model?: string;
  }): ChatMessage {
    const id = msg.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const attachments = msg.attachments || [];
    const toolCalls = msg.toolCalls || [];
    const segments = msg.segments || [];

    const stmt1 = this.db.prepare(
      `INSERT INTO messages (id, chat_id, role, content, thinking, attachments_json, tool_calls_json, segments_json, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    stmt1.run([
      id,
      msg.chatId,
      msg.role,
      msg.content,
      msg.thinking ?? null,
      JSON.stringify(attachments),
      JSON.stringify(toolCalls),
      JSON.stringify(segments),
      msg.model ?? null,
      now
    ]);
    stmt1.free();

    const stmt2 = this.db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?');
    stmt2.run([now, msg.chatId]);
    stmt2.free();

    this.persist();

    return {
      id,
      chatId: msg.chatId,
      role: msg.role,
      content: msg.content,
      thinking: msg.thinking,
      attachments,
      toolCalls,
      segments,
      artifacts: [],
      model: msg.model,
      createdAt: now
    };
  }

  updateMessage(
    messageId: string,
    patch: {
      content?: string;
      thinking?: string;
      toolCalls?: ToolCallItem[];
      segments?: MessageSegment[];
      model?: string;
      durationMs?: number;
    }
  ): void {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.content !== undefined) {
      sets.push('content = ?');
      params.push(patch.content);
    }
    if (patch.thinking !== undefined) {
      sets.push('thinking = ?');
      params.push(patch.thinking);
    }
    if (patch.toolCalls !== undefined) {
      sets.push('tool_calls_json = ?');
      params.push(JSON.stringify(patch.toolCalls));
    }
    if (patch.segments !== undefined) {
      sets.push('segments_json = ?');
      params.push(JSON.stringify(patch.segments));
    }
    if (patch.model !== undefined) {
      sets.push('model = ?');
      params.push(patch.model);
    }
    if (patch.durationMs !== undefined) {
      sets.push('duration_ms = ?');
      params.push(Math.max(0, Math.round(patch.durationMs)));
    }
    if (sets.length === 0) return;
    params.push(messageId);
    this.exec(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  getArtifactsByChat(chatId: string): ArtifactItem[] {
    const rows = this.queryAll('SELECT * FROM artifacts WHERE chat_id = ? ORDER BY created_at ASC', [chatId]);
    return rows.map((r) => this.mapArtifactRow(r));
  }

  getArtifactById(artifactId: string): ArtifactItem | null {
    const row = this.queryOne('SELECT * FROM artifacts WHERE id = ?', [artifactId]);
    return row ? this.mapArtifactRow(row) : null;
  }

  addArtifact(input: {
    chatId: string;
    messageId?: string;
    type: ArtifactType;
    title: string;
    fileName: string;
    filePath: string;
    fileSize: number;
    mimeType: string;
    metadata?: Record<string, unknown>;
  }): ArtifactItem {
    const existing = this.queryOne('SELECT id FROM artifacts WHERE chat_id = ? AND LOWER(file_path) = LOWER(?)', [
      input.chatId,
      input.filePath
    ]);
    const now = new Date().toISOString();
    if (existing) {
      const id = String(existing.id);
      this.exec(
        `UPDATE artifacts SET title = ?, file_name = ?, file_size = ?, metadata_json = ?, message_id = COALESCE(?, message_id), created_at = ? WHERE id = ?`,
        [
          input.title,
          input.fileName,
          input.fileSize,
          input.metadata ? JSON.stringify(input.metadata) : null,
          input.messageId ?? null,
          now,
          id
        ]
      );
      return this.getArtifactById(id)!;
    }

    const id = crypto.randomUUID();
    this.exec(
      `INSERT INTO artifacts (id, chat_id, message_id, type, title, file_name, file_path, file_size, mime_type, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.chatId,
        input.messageId ?? null,
        input.type,
        input.title,
        input.fileName,
        input.filePath,
        input.fileSize,
        input.mimeType,
        input.metadata ? JSON.stringify(input.metadata) : null,
        now
      ]
    );
    return this.getArtifactById(id)!;
  }

  // --- Local App Memories ---

  listMemories(): MemoryItem[] {
    const rows = this.queryAll('SELECT * FROM memories ORDER BY updated_at DESC, created_at DESC');
    return rows.map((r) => this.mapMemoryRow(r));
  }

  getMemoryById(id: string): MemoryItem | null {
    const row = this.queryOne('SELECT * FROM memories WHERE id = ?', [id]);
    return row ? this.mapMemoryRow(row) : null;
  }

  addMemory(input: { content: string; category?: MemoryCategory; source?: MemorySource }): MemoryItem {
    const cleaned = normalizeMemoryContent(input.content || '');
    if (!cleaned) {
      throw new Error('Il contenuto del ricordo non può essere vuoto');
    }
    const category = normalizeMemoryCategory(input.category);
    const source: MemorySource = input.source === 'manual' ? 'manual' : 'auto';
    const now = new Date().toISOString();

    // Deduplicate near-identical memories by normalized fingerprint
    const fp = memoryFingerprint(cleaned);
    const existing = this.listMemories().find((m) => memoryFingerprint(m.content) === fp);
    if (existing) {
      this.exec('UPDATE memories SET content = ?, category = ?, source = ?, updated_at = ? WHERE id = ?', [
        cleaned,
        category,
        source,
        now,
        existing.id
      ]);
      return this.getMemoryById(existing.id)!;
    }

    const id = crypto.randomUUID();
    this.exec(
      `INSERT INTO memories (id, content, category, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, cleaned, category, source, now, now]
    );
    return this.getMemoryById(id)!;
  }

  updateMemory(id: string, patch: { content?: string; category?: MemoryCategory }): MemoryItem {
    const current = this.getMemoryById(id);
    if (!current) {
      throw new Error('Ricordo non trovato');
    }
    const nextContent = patch.content !== undefined ? normalizeMemoryContent(patch.content) : current.content;
    if (!nextContent) {
      throw new Error('Il contenuto del ricordo non può essere vuoto');
    }
    const nextCategory =
      patch.category !== undefined ? normalizeMemoryCategory(patch.category) : current.category;
    const now = new Date().toISOString();

    this.exec('UPDATE memories SET content = ?, category = ?, updated_at = ? WHERE id = ?', [
      nextContent,
      nextCategory,
      now,
      id
    ]);
    return this.getMemoryById(id)!;
  }

  deleteMemory(id: string): void {
    this.exec('DELETE FROM memories WHERE id = ?', [id]);
  }

  clearMemories(): void {
    this.exec('DELETE FROM memories');
  }

  exportChatAsMarkdown(chatId: string): string {
    const chat = this.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');
    const messages = this.getMessages(chatId);
    const lines: string[] = [
      `# ${chat.title}`,
      '',
      `- **Creata il**: ${new Date(chat.createdAt).toLocaleString('it-IT')}`,
      chat.model ? `- **Modello**: ${chat.model}` : '',
      chat.workspacePath ? `- **Workspace**: \`${chat.workspacePath}\`` : '',
      '',
      '---',
      ''
    ].filter((l) => l !== '');

    for (const msg of messages) {
      const header = msg.role === 'user' ? '## Utente' : '## Copilot';
      lines.push(header, '', msg.content, '');
      if (msg.artifacts.length > 0) {
        lines.push('**Documenti generati:**');
        for (const a of msg.artifacts) {
          lines.push(`- [${a.fileName}](${a.filePath}) (${a.type.toUpperCase()})`);
        }
        lines.push('');
      }
      lines.push('---', '');
    }
    return lines.join('\n');
  }

  close(): void {
    if (this.db) {
      this.persist();
      this.db.close();
    }
  }

  private mapMemoryRow(r: Record<string, SqlValue>): MemoryItem {
    return {
      id: String(r.id),
      content: String(r.content),
      category: normalizeMemoryCategory(String(r.category || 'general')),
      source: String(r.source) === 'manual' ? 'manual' : 'auto',
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  }

  private mapChatRow(r: Record<string, SqlValue>): ChatSession {
    return {
      id: String(r.id),
      title: String(r.title),
      copilotSessionId: r.copilot_session_id ? String(r.copilot_session_id) : null,
      workspacePath: r.workspace_path ? String(r.workspace_path) : null,
      permissionMode: (String(r.permission_mode) as PermissionMode) || 'auto',
      model: r.model ? String(r.model) : null,
      reasoningEffort: r.reasoning_effort ? String(r.reasoning_effort) : null,
      agentMode: (String(r.agent_mode) as AgentMode) || 'interactive',
      pinned: Number(r.pinned) === 1,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      lastMessagePreview: r.last_msg ? String(r.last_msg).slice(0, 120) : undefined
    };
  }

  private mapArtifactRow(r: Record<string, SqlValue>): ArtifactItem {
    return {
      id: String(r.id),
      chatId: String(r.chat_id),
      messageId: r.message_id ? String(r.message_id) : undefined,
      type: String(r.type) as ArtifactType,
      title: String(r.title),
      fileName: String(r.file_name),
      filePath: String(r.file_path),
      fileSize: Number(r.file_size || 0),
      mimeType: String(r.mime_type),
      metadata: r.metadata_json ? this.safeParseJson<Record<string, unknown>>(String(r.metadata_json), {}) : undefined,
      createdAt: String(r.created_at)
    };
  }

  private safeParseJson<T>(raw: string, fallback: T): T {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}

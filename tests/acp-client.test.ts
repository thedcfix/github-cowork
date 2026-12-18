import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, afterEach } from 'vitest';
import { AcpClient, parseJsonRpcLine, extractSessionConfig, resolveAcpModeValue } from '../src/main/copilot/acp-client';
import { DatabaseService } from '../src/main/db/database';
import { buildMessageTimeline } from '../src/shared/tool-grouping';
import { formatExecutionDuration } from '../src/shared/format-duration';
import type { ChatMessage } from '../src/shared/types';

describe('ACP Client helpers', () => {
  it('parses valid JSON-RPC 2.0 lines and ignores noise', () => {
    expect(parseJsonRpcLine('')).toBeNull();
    expect(parseJsonRpcLine('not json')).toBeNull();
    expect(parseJsonRpcLine('{"foo":1}')).toBeNull();

    const parsed = parseJsonRpcLine('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}');
    expect(parsed).toEqual({ jsonrpc: '2.0', id: 1, result: { ok: true } });
  });

  it('formats execution durations in hours, minutes, and seconds omitting zero hours/minutes', () => {
    expect(formatExecutionDuration(0)).toBe('0s');
    expect(formatExecutionDuration(420)).toBe('0s');
    expect(formatExecutionDuration(12_600)).toBe('13s');
    expect(formatExecutionDuration(60_000)).toBe('1m 0s');
    expect(formatExecutionDuration(195_000)).toBe('3m 15s');
    expect(formatExecutionDuration(3_600_000)).toBe('1h 0s');
    expect(formatExecutionDuration(3_605_000)).toBe('1h 5s');
    expect(formatExecutionDuration(5_025_000)).toBe('1h 23m 45s');
  });

  it('supports unlimited duration (timeoutMs = 0) for long-running session/prompt requests', async () => {
    const client = new AcpClient();
    const written: string[] = [];
    // Attach a minimal mock child process to exercise sendRequest without spawning CLI
    (client as unknown as { child: { killed: boolean; stdin: { write: (s: string) => void } } }).child = {
      killed: false,
      stdin: { write: (s: string) => written.push(s) }
    };

    const reqPromise = client.sendRequest<{ done: boolean }>('session/prompt', { sessionId: 's1' }, 0);
    const pendingMap = (client as unknown as { pending: Map<number, { timer: NodeJS.Timeout | null }> }).pending;
    expect(pendingMap.size).toBe(1);
    expect(pendingMap.get(1)?.timer).toBeNull();

    // Deliver response via internal handler
    (client as unknown as { handleMessage: (m: unknown) => void }).handleMessage({
      jsonrpc: '2.0',
      id: 1,
      result: { done: true }
    });
    await expect(reqPromise).resolves.toEqual({ done: true });
    expect(pendingMap.size).toBe(0);
    expect(written).toHaveLength(1);
  });

  it('extracts models, reasoning effort, and modes from ACP configOptions', () => {
    const cfg = extractSessionConfig({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'claude-sonnet-5',
          options: [
            {
              name: 'Anthropic',
              options: [
                { value: 'claude-sonnet-5', name: 'Claude Sonnet 5' },
                { value: 'claude-haiku-4.5', name: 'Claude Haiku 4.5' }
              ]
            },
            { value: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' }
          ]
        },
        {
          id: 'reasoning_effort',
          name: 'Reasoning Effort',
          category: 'thought_level',
          currentValue: 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' }
          ]
        },
        {
          id: 'mode',
          name: 'Mode',
          category: 'mode',
          currentValue: 'interactive',
          options: [
            { value: 'interactive', name: 'Interactive' },
            { value: 'plan', name: 'Plan' }
          ]
        }
      ]
    });

    expect(cfg.currentModel).toBe('claude-sonnet-5');
    expect(cfg.models).toHaveLength(3);
    expect(cfg.models[0].group).toBe('Anthropic');
    expect(cfg.currentReasoningEffort).toBe('medium');
    expect(cfg.reasoningEfforts).toHaveLength(3);
    expect(cfg.currentMode).toBe('interactive');
    expect(cfg.modes).toHaveLength(2);
  });

  it('falls back to legacy models/modes fields when configOptions is absent', () => {
    const cfg = extractSessionConfig({
      models: {
        currentModelId: 'gpt-5',
        availableModels: [{ modelId: 'gpt-5', name: 'GPT-5' }]
      },
      modes: {
        currentModeId: 'plan',
        availableModes: [{ id: 'plan', name: 'Plan' }]
      }
    });
    expect(cfg.currentModel).toBe('gpt-5');
    expect(cfg.models[0].value).toBe('gpt-5');
    expect(cfg.currentMode).toBe('plan');
  });

  it('deduplicates repeated model values such as duplicate Auto entries from Copilot CLI', () => {
    const cfg = extractSessionConfig({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          currentValue: 'auto',
          options: [
            { value: 'auto', name: 'Auto', description: 'Let Copilot pick the best model' },
            { value: 'auto', name: 'Auto', description: 'Auto' },
            { value: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5', description: 'Versatile · Medium cost' }
          ]
        }
      ]
    });

    expect(cfg.models).toHaveLength(2);
    expect(cfg.models[0]).toEqual({
      value: 'auto',
      name: 'Auto',
      description: 'Let Copilot pick the best model',
      group: undefined
    });
    expect(cfg.models[1].value).toBe('claude-sonnet-5.5');
  });

  it('normalizes ACP session mode URIs and resolves interactive/plan back to exact ACP URIs', () => {
    const cfg = extractSessionConfig({
      configOptions: [
        {
          id: 'mode',
          name: 'Mode',
          category: 'mode',
          currentValue: 'https://agentclientprotocol.com/protocol/session-modes#agent',
          options: [
            { value: 'https://agentclientprotocol.com/protocol/session-modes#agent', name: 'Agent' },
            { value: 'https://agentclientprotocol.com/protocol/session-modes#plan', name: 'Plan' }
          ]
        }
      ]
    });

    expect(cfg.currentMode).toBe('interactive');
    expect(resolveAcpModeValue(cfg, 'plan')).toBe('https://agentclientprotocol.com/protocol/session-modes#plan');
    expect(resolveAcpModeValue(cfg, 'interactive')).toBe('https://agentclientprotocol.com/protocol/session-modes#agent');
  });
});

describe('DatabaseService persistence', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const d of tmpDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('persists chats, messages, search, artifacts, and Markdown export across restarts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-desktop-db-'));
    tmpDirs.push(dir);
    const dbPath = path.join(dir, 'test.sqlite');
    const outDir = path.join(dir, 'docs');

    const db = new DatabaseService(dbPath, outDir);
    await db.init();

    const chat = db.createChat({ title: 'Budget Q4', permissionMode: 'auto' });
    // Empty chats without messages must not appear in sidebar listings
    expect(db.listChats()).toHaveLength(0);

    const userMsg = db.addMessage({ chatId: chat.id, role: 'user', content: 'Prepara il budget trimestrale' });
    expect(db.listChats()).toHaveLength(1);
    const botMsg = db.addMessage({ chatId: chat.id, role: 'assistant', content: 'Ecco il file Excel pronto.' });
    db.addArtifact({
      chatId: chat.id,
      messageId: botMsg.id,
      type: 'excel',
      title: 'Budget Q4',
      fileName: 'Budget_Q4.xlsx',
      filePath: path.join(outDir, 'Budget_Q4.xlsx'),
      fileSize: 12345,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    db.addArtifact({
      chatId: chat.id,
      messageId: botMsg.id,
      type: 'file',
      title: 'Export CSV',
      fileName: 'dati.csv',
      filePath: path.join(outDir, 'dati.csv'),
      fileSize: 512,
      mimeType: 'text/csv'
    });
    db.addArtifact({
      chatId: chat.id,
      messageId: botMsg.id,
      type: 'image',
      title: 'Copertina',
      fileName: 'cover.png',
      filePath: path.join(outDir, 'cover.png'),
      fileSize: 8192,
      mimeType: 'image/png'
    });
    db.updateChat(chat.id, { pinned: true, copilotSessionId: 'sess-123' });

    expect(db.listChats('trimestrale')).toHaveLength(1);
    const md = db.exportChatAsMarkdown(chat.id);
    expect(md).toContain('# Budget Q4');
    expect(md).toContain('Budget_Q4.xlsx');
    expect(userMsg.role).toBe('user');
    db.close();

    // Reopen from disk to confirm durability
    const db2 = new DatabaseService(dbPath, outDir);
    await db2.init();
    const loaded = db2.getChatById(chat.id);
    expect(loaded?.pinned).toBe(true);
    expect(loaded?.copilotSessionId).toBe('sess-123');
    expect(db2.getMessages(chat.id)).toHaveLength(2);
    expect(db2.getArtifactsByChat(chat.id)).toHaveLength(3);
    expect(db2.getArtifactsByChat(chat.id).map((a) => a.type)).toEqual(expect.arrayContaining(['excel', 'file', 'image']));
    db2.close();
  });
});

describe('Message timeline & semantic tool grouping', () => {
  it('interleaves step narrations, categorized tool steps, and final response cleanly', () => {
    const msg: ChatMessage = {
      id: 'm1',
      chatId: 'c1',
      role: 'assistant',
      content: 'Verifico le notizie.\n\nSto creando il PDF.\n\nEcco il report pronto.',
      attachments: [],
      artifacts: [],
      createdAt: new Date().toISOString(),
      toolCalls: [
        { id: 't1', name: 'web_search', title: 'Ricerca GenAI news', status: 'completed', startedAt: '' },
        { id: 't2', name: 'web_search', title: 'Ricerca lanci modelli', status: 'completed', startedAt: '' },
        { id: 't3', name: 'web_fetch', title: 'Leggi blog Google', status: 'completed', startedAt: '' },
        { id: 't4', name: 'create_pdf_document', title: 'Crea GenAI_Brief.pdf', status: 'completed', startedAt: '' }
      ],
      segments: [
        { id: 's1', type: 'text', text: 'Verifico le notizie.' },
        { id: 's2', type: 'tool', toolCallId: 't1' },
        { id: 's3', type: 'tool', toolCallId: 't2' },
        { id: 's4', type: 'tool', toolCallId: 't3' },
        { id: 's5', type: 'text', text: 'Sto creando il PDF.' },
        { id: 's6', type: 'tool', toolCallId: 't4' },
        { id: 's7', type: 'text', text: 'Ecco il report pronto.' }
      ]
    };

    const timeline = buildMessageTimeline(msg);
    expect(timeline.map((b) => b.kind)).toEqual([
      'step_text',
      'tool_step',
      'step_text',
      'tool_step',
      'final_text'
    ]);

    const firstStep = timeline[1];
    expect(firstStep.kind).toBe('tool_step');
    if (firstStep.kind === 'tool_step') {
      expect(firstStep.groups.map((g) => g.category)).toEqual(['search', 'fetch']);
      expect(firstStep.groups[0].items).toHaveLength(2);
      expect(firstStep.groups[1].items).toHaveLength(1);
    }

    const secondStep = timeline[3];
    expect(secondStep.kind).toBe('tool_step');
    if (secondStep.kind === 'tool_step') {
      expect(secondStep.groups.map((g) => g.category)).toEqual(['docgen']);
    }
  });

  it('places mid-turn steering segments chronologically and treats prior text as step_text', () => {
    const msg: ChatMessage = {
      id: 'm2',
      chatId: 'c1',
      role: 'assistant',
      content: 'Sto preparando un grafico a linee. Ok, passo al grafico a barre.',
      attachments: [],
      artifacts: [],
      createdAt: new Date().toISOString(),
      toolCalls: [],
      segments: [
        { id: 's1', type: 'text', text: 'Sto preparando un grafico a linee.' },
        { id: 'st1', type: 'steering', text: 'Usa invece un grafico a barre', createdAt: new Date().toISOString() },
        { id: 's2', type: 'text', text: 'Ok, passo al grafico a barre.' }
      ]
    };

    const timeline = buildMessageTimeline(msg);
    expect(timeline.map((b) => b.kind)).toEqual(['step_text', 'steering', 'final_text']);
    expect(timeline[1].kind === 'steering' && timeline[1].text).toBe('Usa invece un grafico a barre');
  });
});

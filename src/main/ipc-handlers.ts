import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import { IPC_CHANNELS } from '../shared/ipc';
import type {
  ArtifactPreviewData,
  AttachmentItem,
  ExcelPreviewCell,
  ExcelPreviewSheet,
  PptxPreviewSlide
} from '../shared/types';
import type { DatabaseService } from './db/database';
import type { CopilotSessionManager } from './copilot/session-manager';
import { parsePptxToPreviewSlides } from './pptx-preview-reader';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

function guessMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv'
  };
  return map[ext] || 'application/octet-stream';
}

function buildAttachmentFromPath(filePath: string): AttachmentItem | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) return null;
  const ext = path.extname(filePath).toLowerCase();
  const isImage = IMAGE_EXTS.has(ext);
  const mimeType = guessMimeType(filePath);
  let previewDataUrl: string | undefined;
  if (isImage && stat.size <= 8 * 1024 * 1024) {
    try {
      const b64 = fs.readFileSync(filePath).toString('base64');
      previewDataUrl = `data:${mimeType};base64,${b64}`;
    } catch {
      // ignore
    }
  }
  return {
    id: crypto.randomUUID(),
    name: path.basename(filePath),
    path: filePath,
    mimeType,
    size: stat.size,
    isImage,
    previewDataUrl
  };
}

function formatExcelCellValue(cell: ExcelJS.Cell): { value: string; formula?: string } {
  const raw = cell.value;
  if (raw === null || raw === undefined) return { value: '' };

  if (typeof raw === 'object' && 'formula' in raw) {
    const formulaVal = raw as ExcelJS.CellFormulaValue;
    const res = formulaVal.result;
    let display = '';
    if (res !== undefined && res !== null) {
      display = typeof res === 'number' ? formatNumWithFmt(res, cell.numFmt) : String(res);
    } else {
      display = `=${formulaVal.formula}`;
    }
    return { value: display, formula: `=${formulaVal.formula}` };
  }

  if (raw instanceof Date) {
    return { value: raw.toLocaleDateString('it-IT') };
  }

  if (typeof raw === 'number') {
    return { value: formatNumWithFmt(raw, cell.numFmt) };
  }

  if (typeof raw === 'object' && 'richText' in raw) {
    const rt = raw as ExcelJS.CellRichTextValue;
    return { value: rt.richText.map((r) => r.text).join('') };
  }

  return { value: String(raw) };
}

function formatNumWithFmt(num: number, numFmt?: string): string {
  if (!numFmt) return num.toLocaleString('it-IT', { maximumFractionDigits: 2 });
  if (numFmt.includes('%')) {
    return `${(num * 100).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  }
  if (numFmt.includes('€')) {
    return `€ ${num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (numFmt.includes('$')) {
    return `$ ${num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (numFmt.includes('.00')) {
    return num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

export function registerIpcHandlers(options: {
  db: DatabaseService;
  sessionManager: CopilotSessionManager;
  getMainWindow: () => BrowserWindow | null;
}): void {
  const { db, sessionManager, getMainWindow } = options;

  const sendToRenderer = (channel: string, payload: unknown): void => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };

  sessionManager.on('status-changed', (status) => sendToRenderer(IPC_CHANNELS.COPILOT_STATUS_CHANGED, status));
  sessionManager.on('stream-event', (evt) => sendToRenderer(IPC_CHANNELS.CHAT_STREAM_EVENT, evt));
  sessionManager.on('permission-request', (req) => sendToRenderer(IPC_CHANNELS.CHAT_PERMISSION_REQUEST, req));
  sessionManager.on('elicitation-request', (req) => sendToRenderer(IPC_CHANNELS.CHAT_ELICITATION_REQUEST, req));

  // --- Copilot ---
  ipcMain.handle(IPC_CHANNELS.COPILOT_GET_STATUS, () => sessionManager.getStatus());
  ipcMain.handle(IPC_CHANNELS.COPILOT_RECONNECT, () => sessionManager.initialize());
  ipcMain.handle(IPC_CHANNELS.COPILOT_LAUNCH_LOGIN, () => {
    sessionManager.launchLoginTerminal();
  });
  ipcMain.handle(IPC_CHANNELS.COPILOT_GET_CONFIG, (_e, chatId?: string, modelOverride?: string) =>
    sessionManager.resolveConfigForChat(chatId, modelOverride)
  );

  // --- Chats ---
  ipcMain.handle(IPC_CHANNELS.CHATS_LIST, (_e, searchQuery?: string) => db.listChats(searchQuery));
  ipcMain.handle(IPC_CHANNELS.CHATS_GET, (_e, chatId: string) => {
    const chat = db.getChatById(chatId);
    if (!chat) return null;
    const liveStream = sessionManager.getActiveStreamSnapshot(chatId);
    const messages = db.getMessages(chatId).map((m) =>
      liveStream && m.id === liveStream.messageId
        ? {
            ...m,
            content: liveStream.content,
            thinking: liveStream.thinking,
            toolCalls: liveStream.toolCalls,
            segments: liveStream.segments
          }
        : m
    );
    return {
      chat,
      messages,
      artifacts: db.getArtifactsByChat(chatId),
      queuedMessages: sessionManager.getQueuedMessages(chatId)
    };
  });
  ipcMain.handle(IPC_CHANNELS.CHATS_CREATE, (_e, opts) => db.createChat(opts));
  ipcMain.handle(IPC_CHANNELS.CHATS_UPDATE, (_e, chatId: string, patch) => db.updateChat(chatId, patch));
  ipcMain.handle(IPC_CHANNELS.CHATS_DELETE, (_e, chatId: string) => {
    db.deleteChat(chatId);
  });
  ipcMain.handle(IPC_CHANNELS.CHATS_EXPORT_MD, async (_e, chatId: string) => {
    const chat = db.getChatById(chatId);
    if (!chat) throw new Error('Chat non trovata');
    const md = db.exportChatAsMarkdown(chatId);
    const safeName = chat.title.replace(/[<>:"/\\|?*]/g, '').trim().slice(0, 60) || 'conversazione';
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Esporta conversazione in Markdown',
      defaultPath: `${safeName}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });
    if (res.canceled || !res.filePath) return {};
    fs.writeFileSync(res.filePath, md, 'utf8');
    return { savedPath: res.filePath };
  });

  // --- Messaging ---
  ipcMain.handle(IPC_CHANNELS.CHAT_SEND_MESSAGE, (_e, payload) => sessionManager.sendMessage(payload));
  ipcMain.handle(IPC_CHANNELS.CHAT_STEER_MESSAGE, (_e, payload) => sessionManager.steerMessage(payload));
  ipcMain.handle(IPC_CHANNELS.CHAT_ENQUEUE_MESSAGE, (_e, payload) => sessionManager.enqueueMessage(payload));
  ipcMain.handle(
    IPC_CHANNELS.CHAT_REMOVE_QUEUED,
    (_e, payload: { chatId: string; queueId: string }) =>
      sessionManager.removeQueuedMessage(payload.chatId, payload.queueId)
  );
  ipcMain.handle(
    IPC_CHANNELS.CHAT_PROMOTE_QUEUED,
    (_e, payload: { chatId: string; queueId: string }) =>
      sessionManager.promoteQueuedMessage(payload.chatId, payload.queueId)
  );
  ipcMain.handle(IPC_CHANNELS.CHAT_CANCEL, (_e, chatId: string) => sessionManager.cancelGeneration(chatId));
  ipcMain.handle(IPC_CHANNELS.CHAT_SET_CONFIG, (_e, payload: { chatId: string; configId: string; value: string }) =>
    sessionManager.setChatConfig(payload.chatId, payload.configId, payload.value)
  );

  // --- Permissions & Elicitation ---
  ipcMain.handle(
    IPC_CHANNELS.CHAT_PERMISSION_RESPOND,
    (_e, payload: { requestId: string; optionId: string | null; rememberForChat?: boolean }) => {
      sessionManager.respondPermission(payload.requestId, payload.optionId, payload.rememberForChat);
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.CHAT_ELICITATION_RESPOND,
    (_e, payload: { requestId: string; action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }) => {
      sessionManager.respondElicitation(payload.requestId, payload.action, payload.content);
    }
  );

  // --- Artifacts & Previews ---
  ipcMain.handle(IPC_CHANNELS.ARTIFACT_GET_PREVIEW, async (_e, artifactId: string): Promise<ArtifactPreviewData> => {
    const artifact = db.getArtifactById(artifactId);
    if (!artifact) throw new Error('Documento non trovato');
    if (!fs.existsSync(artifact.filePath)) {
      throw new Error(`Il file non esiste più su disco: ${artifact.filePath}`);
    }

    if (artifact.type === 'pdf') {
      const buf = fs.readFileSync(artifact.filePath);
      return { type: 'pdf', dataBase64: buf.toString('base64'), filePath: artifact.filePath };
    }

    if (artifact.type === 'image') {
      const buf = fs.readFileSync(artifact.filePath);
      const mime = artifact.mimeType || guessMimeType(artifact.filePath);
      return { type: 'image', dataUrl: `data:${mime};base64,${buf.toString('base64')}`, filePath: artifact.filePath };
    }

    if (artifact.type === 'word') {
      const result = await mammoth.convertToHtml({ path: artifact.filePath });
      return { type: 'word', html: result.value, filePath: artifact.filePath };
    }

    if (artifact.type === 'excel') {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(artifact.filePath);
      const sheets: ExcelPreviewSheet[] = [];
      wb.eachSheet((ws) => {
        const rows: ExcelPreviewCell[][] = [];
        const maxCols = Math.min(ws.columnCount || 1, 25);
        const maxRows = Math.min(ws.rowCount || 1, 200);
        for (let r = 1; r <= maxRows; r++) {
          const row = ws.getRow(r);
          const cells: ExcelPreviewCell[] = [];
          let hasAny = false;
          for (let c = 1; c <= maxCols; c++) {
            const cell = row.getCell(c);
            const { value, formula } = formatExcelCellValue(cell);
            if (value) hasAny = true;
            const isBold = Boolean(cell.font?.bold);
            const fill = cell.fill as ExcelJS.FillPattern | undefined;
            const fg = fill?.fgColor?.argb;
            const isHeader = Boolean(isBold && fg && fg !== 'FFFFFFFF' && fg !== 'FFF1F5F9' && fg !== 'FFF8FAFC');
            const hAlign = cell.alignment?.horizontal;
            const align = hAlign === 'right' || hAlign === 'center' ? hAlign : 'left';
            cells.push({ value, formula, isBold, isHeader, align });
          }
          if (hasAny) rows.push(cells);
        }
        sheets.push({ name: ws.name, rows });
      });
      return { type: 'excel', sheets, filePath: artifact.filePath };
    }

    if (artifact.type === 'powerpoint') {
      const cachedSlides = artifact.metadata?.slidesPreview as PptxPreviewSlide[] | undefined;
      if (cachedSlides && cachedSlides.length > 0) {
        return {
          type: 'powerpoint',
          slides: cachedSlides,
          filePath: artifact.filePath
        };
      }
      const parsedSlides = await parsePptxToPreviewSlides(artifact.filePath).catch(() => []);
      return {
        type: 'powerpoint',
        slides: parsedSlides,
        filePath: artifact.filePath
      };
    }

    // Generic file output (any extension: HTML live preview, text/code preview if UTF-8, otherwise binary card)
    const stat = fs.statSync(artifact.filePath);
    const ext = path.extname(artifact.filePath).toLowerCase();
    const mime = artifact.mimeType || guessMimeType(artifact.filePath);
    if (ext === '.html' || ext === '.htm') {
      const html = fs.readFileSync(artifact.filePath, 'utf8');
      return { type: 'html', html, filePath: artifact.filePath };
    }
    const textExts = new Set([
      '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.xml', '.yaml', '.yml', '.log', '.ini', '.env',
      '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.html', '.htm', '.css', '.scss', '.sql', '.sh', '.ps1',
      '.bat', '.cmd', '.java', '.cs', '.go', '.rs', '.c', '.cpp', '.h', '.hpp', '.rb', '.php', '.swift', '.kt', '.toml',
      '.cfg', '.conf', '.ics', '.eml', '.rtf'
    ]);
    if (textExts.has(ext) || stat.size < 512 * 1024) {
      const raw = fs.readFileSync(artifact.filePath);
      if (!raw.subarray(0, Math.min(raw.length, 4096)).includes(0)) {
        return {
          type: 'text',
          content: raw.toString('utf8').slice(0, 160_000),
          language: ext.replace('.', '') || 'text',
          filePath: artifact.filePath
        };
      }
    }
    return {
      type: 'binary',
      fileName: artifact.fileName || path.basename(artifact.filePath),
      fileSize: stat.size,
      mimeType: mime,
      filePath: artifact.filePath
    };
  });

  ipcMain.handle(IPC_CHANNELS.FILE_GET_PREVIEW, async (_e, filePath: string): Promise<ArtifactPreviewData> => {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Il file non esiste più su disco: ${filePath}`);
    }
    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime = guessMimeType(filePath);

    if (ext === '.pdf') {
      const buf = fs.readFileSync(filePath);
      return { type: 'pdf', dataBase64: buf.toString('base64'), filePath };
    }
    if (ext === '.docx') {
      const result = await mammoth.convertToHtml({ path: filePath });
      return { type: 'word', html: result.value, filePath };
    }
    if (ext === '.xlsx') {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(filePath);
      const sheets: ExcelPreviewSheet[] = [];
      wb.eachSheet((ws) => {
        const rows: ExcelPreviewCell[][] = [];
        const maxCols = Math.min(ws.columnCount || 1, 25);
        const maxRows = Math.min(ws.rowCount || 1, 200);
        for (let r = 1; r <= maxRows; r++) {
          const row = ws.getRow(r);
          const cells: ExcelPreviewCell[] = [];
          let hasAny = false;
          for (let c = 1; c <= maxCols; c++) {
            const cell = row.getCell(c);
            const { value, formula } = formatExcelCellValue(cell);
            if (value) hasAny = true;
            const isBold = Boolean(cell.font?.bold);
            const fill = cell.fill as ExcelJS.FillPattern | undefined;
            const fg = fill?.fgColor?.argb;
            const isHeader = Boolean(isBold && fg && fg !== 'FFFFFFFF' && fg !== 'FFF1F5F9' && fg !== 'FFF8FAFC');
            const hAlign = cell.alignment?.horizontal;
            const align = hAlign === 'right' || hAlign === 'center' ? hAlign : 'left';
            cells.push({ value, formula, isBold, isHeader, align });
          }
          if (hasAny) rows.push(cells);
        }
        sheets.push({ name: ws.name, rows });
      });
      return { type: 'excel', sheets, filePath };
    }
    if (ext === '.pptx') {
      const parsedSlides = await parsePptxToPreviewSlides(filePath).catch(() => []);
      return { type: 'powerpoint', slides: parsedSlides, filePath };
    }
    if (ext === '.html' || ext === '.htm') {
      const html = fs.readFileSync(filePath, 'utf8');
      return { type: 'html', html, filePath };
    }
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) {
      const buf = fs.readFileSync(filePath);
      return { type: 'image', dataUrl: `data:${mime};base64,${buf.toString('base64')}`, filePath };
    }
    const textExts = new Set([
      '.txt', '.md', '.csv', '.json', '.xml', '.yaml', '.yml', '.log', '.ini', '.env',
      '.ts', '.tsx', '.js', '.jsx', '.py', '.html', '.css', '.sql', '.sh', '.ps1', '.bat', '.java', '.cs', '.go', '.rs'
    ]);
    if (textExts.has(ext) || stat.size < 256 * 1024) {
      const raw = fs.readFileSync(filePath);
      // Check for NUL bytes to avoid rendering binary files as garbled text
      if (!raw.subarray(0, Math.min(raw.length, 4096)).includes(0)) {
        return {
          type: 'text',
          content: raw.toString('utf8').slice(0, 120_000),
          language: ext.replace('.', '') || 'text',
          filePath
        };
      }
    }
    return {
      type: 'binary',
      fileName: path.basename(filePath),
      fileSize: stat.size,
      mimeType: mime,
      filePath
    };
  });

  ipcMain.handle(IPC_CHANNELS.ARTIFACT_OPEN_EXTERNAL, async (_e, filePath: string) => {
    await shell.openPath(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.ARTIFACT_SHOW_IN_FOLDER, (_e, filePath: string) => {
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.ARTIFACT_SAVE_AS, async (_e, filePath: string, defaultName: string) => {
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Salva documento con nome',
      defaultPath: defaultName
    });
    if (res.canceled || !res.filePath) return {};
    fs.copyFileSync(filePath, res.filePath);
    return { savedPath: res.filePath };
  });

  // --- Dialogs ---
  ipcMain.handle(IPC_CHANNELS.DIALOG_PICK_WORKSPACE, async () => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Seleziona cartella di lavoro (Workspace)',
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.DIALOG_PICK_FILES, async () => {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Allega file o immagini',
      properties: ['openFile', 'multiSelections']
    });
    if (res.canceled) return [];
    return res.filePaths.map(buildAttachmentFromPath).filter((x): x is AttachmentItem => x !== null);
  });

  ipcMain.handle(IPC_CHANNELS.DIALOG_PREPARE_FILE, (_e, filePath: string) => buildAttachmentFromPath(filePath));

  // --- Settings ---
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => db.getSettings());
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_e, patch) => {
    const updated = db.updateSettings(patch);
    if (process.platform === 'win32' && patch?.theme) {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        const isDark =
          updated.theme === 'dark' || (updated.theme === 'system' && nativeTheme.shouldUseDarkColors);
        win.setTitleBarOverlay({
          color: '#00000000',
          symbolColor: isDark ? '#B5B3AC' : '#5C5952',
          height: 46
        });
      }
    }
    return updated;
  });

  // --- Local App Memories ---
  const emitMemoriesChanged = () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.MEMORIES_CHANGED, db.listMemories());
    }
  };

  ipcMain.handle(IPC_CHANNELS.MEMORIES_LIST, () => db.listMemories());
  ipcMain.handle(IPC_CHANNELS.MEMORIES_ADD, (_e, payload: { content: string; category?: import('../shared/types').MemoryCategory }) => {
    const created = db.addMemory({
      content: payload.content,
      category: payload.category,
      source: 'manual'
    });
    emitMemoriesChanged();
    return created;
  });
  ipcMain.handle(
    IPC_CHANNELS.MEMORIES_UPDATE,
    (_e, payload: { id: string; content: string; category?: import('../shared/types').MemoryCategory }) => {
      const updated = db.updateMemory(payload.id, {
        content: payload.content,
        category: payload.category
      });
      emitMemoriesChanged();
      return updated;
    }
  );
  ipcMain.handle(IPC_CHANNELS.MEMORIES_DELETE, (_e, id: string) => {
    db.deleteMemory(id);
    emitMemoriesChanged();
  });
  ipcMain.handle(IPC_CHANNELS.MEMORIES_CLEAR, () => {
    db.clearMemories();
    emitMemoriesChanged();
  });
}

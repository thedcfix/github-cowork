import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, nativeTheme, shell } from 'electron';
import { DatabaseService } from './db/database';
import { ElectronPdfBridge } from './pdf/pdf-renderer';
import { CopilotSessionManager } from './copilot/session-manager';
import { registerIpcHandlers } from './ipc-handlers';
import { IPC_CHANNELS } from '../shared/ipc';
import type { MemoryCategory } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
let db: DatabaseService | null = null;
let pdfBridge: ElectronPdfBridge | null = null;
let sessionManager: CopilotSessionManager | null = null;

function resolveMcpScriptPath(): string {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'out', 'main', 'docgen-mcp.js');
  if (app.isPackaged && fs.existsSync(unpacked)) {
    return unpacked;
  }
  return path.join(__dirname, 'docgen-mcp.js');
}

function createWindow(): void {
  const savedTheme = db?.getSettings().theme || 'light';
  const isDark = savedTheme === 'dark' || (savedTheme === 'system' && nativeTheme.shouldUseDarkColors);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 620,
    title: 'Copilot Desktop',
    backgroundColor: isDark ? '#262624' : '#FAF9F5',
    autoHideMenuBar: true,
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: isDark ? '#B5B3AC' : '#5C5952',
            height: 46
          }
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Never allow the Electron app window to navigate away to local files or external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && url.startsWith(devUrl)) {
      return;
    }
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  const defaultOutputDir = path.join(app.getPath('documents'), 'Copilot Desktop');
  const dbPath = path.join(userDataDir, 'copilot-desktop.sqlite');

  db = new DatabaseService(dbPath, defaultOutputDir);
  await db.init();

  pdfBridge = new ElectronPdfBridge();
  pdfBridge.setMemoryHandler((req) => {
    const activeDb = db!;
    const notifyMemoriesChanged = () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.MEMORIES_CHANGED, activeDb.listMemories());
      }
    };

    if (!activeDb.getSettings().memoryEnabled) {
      return {
        enabled: false,
        error: 'La memoria locale è attualmente disattivata nelle impostazioni di Copilot Desktop.'
      };
    }

    if (req.action === 'list') {
      return { enabled: true, memories: activeDb.listMemories() };
    }
    if (req.action === 'save') {
      const memory = activeDb.addMemory({
        content: req.content,
        category: req.category as MemoryCategory | undefined,
        source: 'auto'
      });
      notifyMemoriesChanged();
      return { enabled: true, memory };
    }
    if (req.action === 'update') {
      const memory = activeDb.updateMemory(req.id, {
        content: req.content,
        category: req.category as MemoryCategory | undefined
      });
      notifyMemoriesChanged();
      return { enabled: true, memory };
    }
    if (req.action === 'delete') {
      activeDb.deleteMemory(req.id);
      notifyMemoriesChanged();
      return { enabled: true, deleted: true, id: req.id };
    }
    throw new Error('Azione memoria non valida');
  });
  await pdfBridge.start();

  sessionManager = new CopilotSessionManager({
    db,
    mcpServerScriptPath: resolveMcpScriptPath(),
    pdfBridgeUrl: pdfBridge.url,
    pdfBridgeToken: pdfBridge.authToken
  });

  registerIpcHandlers({
    db,
    sessionManager,
    getMainWindow: () => mainWindow
  });

  createWindow();

  // Initialize Copilot CLI ACP connection in background so the UI opens instantly
  sessionManager.initialize().catch(() => {});

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  sessionManager?.shutdown();
  pdfBridge?.stop();
  db?.close();
});

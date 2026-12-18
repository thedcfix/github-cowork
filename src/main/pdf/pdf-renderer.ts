import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { BrowserWindow } from 'electron';

export type MemoryBridgeRequest =
  | { action: 'list' }
  | { action: 'save'; content: string; category?: string }
  | { action: 'update'; id: string; content?: string; category?: string }
  | { action: 'delete'; id: string };

export type MemoryBridgeHandler = (req: MemoryBridgeRequest) => Promise<unknown> | unknown;

export class ElectronPdfBridge {
  private server: http.Server | null = null;
  private token = crypto.randomBytes(32).toString('hex');
  private port = 0;
  private memoryHandler: MemoryBridgeHandler | null = null;

  get url(): string {
    return `http://127.0.0.1:${this.port}/render-pdf`;
  }

  get memoryUrl(): string {
    return `http://127.0.0.1:${this.port}/memory`;
  }

  get authToken(): string {
    return this.token;
  }

  setMemoryHandler(handler: MemoryBridgeHandler): void {
    this.memoryHandler = handler;
  }

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        if (req.method !== 'POST' || (req.url !== '/render-pdf' && req.url !== '/memory')) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        if (req.headers['x-bridge-token'] !== this.token) {
          res.writeHead(401);
          res.end('Unauthorized');
          return;
        }

        let body = '';
        req.on('data', (chunk) => {
          body += chunk.toString('utf8');
        });
        req.on('end', async () => {
          try {
            if (req.url === '/memory') {
              if (!this.memoryHandler) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Memory handler non configurato' }));
                return;
              }
              const payload = JSON.parse(body || '{}') as MemoryBridgeRequest;
              const result = await this.memoryHandler(payload);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
              return;
            }

            const payload = JSON.parse(body) as {
              html: string;
              landscape?: boolean;
              pageSize?: 'A4' | 'Letter';
              headerText?: string;
              footerText?: string;
            };
            const pdfBuffer = await this.renderHtmlToPdf(payload);
            res.writeHead(200, {
              'Content-Type': 'application/pdf',
              'Content-Length': pdfBuffer.length
            });
            res.end(pdfBuffer);
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
        });
      });

      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }

  private async renderHtmlToPdf(options: {
    html: string;
    landscape?: boolean;
    pageSize?: 'A4' | 'Letter';
    headerText?: string;
    footerText?: string;
  }): Promise<Buffer> {
    const win = new BrowserWindow({
      show: false,
      width: 1024,
      height: 1400,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false
      }
    });

    const tmpHtmlPath = path.join(os.tmpdir(), `copilot-pdf-${crypto.randomUUID()}.html`);
    try {
      fs.writeFileSync(tmpHtmlPath, options.html, 'utf8');
      await win.loadFile(tmpHtmlPath);

      const pdf = await win.webContents.printToPDF({
        printBackground: true,
        landscape: Boolean(options.landscape),
        pageSize: options.pageSize || 'A4',
        margins: { top: 0.65, bottom: 0.65, left: 0.6, right: 0.6 },
        displayHeaderFooter: Boolean(options.headerText || options.footerText),
        headerTemplate: options.headerText
          ? `<div style="font-size:8px;color:#64748B;width:100%;padding:0 40px;text-align:right;font-family:Segoe UI,sans-serif;">${options.headerText}</div>`
          : '<span></span>',
        footerTemplate: `<div style="font-size:8px;color:#64748B;width:100%;padding:0 40px;display:flex;justify-content:space-between;font-family:Segoe UI,sans-serif;"><span>${options.footerText || ''}</span><span>Pagina <span class="pageNumber"></span> di <span class="totalPages"></span></span></div>`
      });
      return Buffer.from(pdf);
    } finally {
      if (!win.isDestroyed()) {
        win.destroy();
      }
      try {
        if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath);
      } catch {
        // ignore temp cleanup errors
      }
    }
  }
}

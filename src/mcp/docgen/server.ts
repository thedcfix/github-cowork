import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { generateWordDocument, type WordBlock } from './word-builder';
import { generateExcelWorkbook } from './excel-builder';
import { generatePowerPointDeck } from './pptx-builder';
import { generatePdfDocument, type PdfBlock } from './pdf-builder';

const DEFAULT_OUTPUT_DIR =
  process.env.DOCGEN_OUTPUT_DIR || path.join(os.homedir(), 'Documents', 'Copilot Desktop');

const themeSchema = z
  .enum(['executive_navy', 'warm_editorial', 'modern_slate', 'forest_minimal'])
  .optional()
  .describe('Tema grafico coerente: executive_navy (aziendale), warm_editorial (editoriale caldo), modern_slate (tech moderno), forest_minimal (pulito).');

const wordBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('heading'), level: z.union([z.literal(1), z.literal(2), z.literal(3)]), text: z.string() }),
  z.object({ type: z.literal('paragraph'), text: z.string() }),
  z.object({ type: z.literal('bullets'), items: z.array(z.string()).min(1) }),
  z.object({ type: z.literal('numbered'), items: z.array(z.string()).min(1) }),
  z.object({
    type: z.literal('callout'),
    title: z.string().optional(),
    text: z.string(),
    variant: z.enum(['info', 'warning', 'success']).optional()
  }),
  z.object({
    type: z.literal('table'),
    headers: z.array(z.string()).min(1),
    rows: z.array(z.array(z.string())),
    caption: z.string().optional()
  }),
  z.object({
    type: z.literal('kpi_grid'),
    items: z.array(z.object({ label: z.string(), value: z.string(), delta: z.string().optional() })).min(1).max(4)
  }),
  z.object({ type: z.literal('divider') }),
  z.object({ type: z.literal('page_break') })
]);

const pdfBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('heading'), level: z.union([z.literal(1), z.literal(2), z.literal(3)]), text: z.string() }),
  z.object({ type: z.literal('paragraph'), text: z.string() }),
  z.object({ type: z.literal('bullets'), items: z.array(z.string()).min(1) }),
  z.object({ type: z.literal('numbered'), items: z.array(z.string()).min(1) }),
  z.object({
    type: z.literal('callout'),
    title: z.string().optional(),
    text: z.string(),
    variant: z.enum(['info', 'warning', 'success']).optional()
  }),
  z.object({
    type: z.literal('table'),
    headers: z.array(z.string()).min(1),
    rows: z.array(z.array(z.string())),
    caption: z.string().optional()
  }),
  z.object({
    type: z.literal('kpi_grid'),
    items: z.array(z.object({ label: z.string(), value: z.string(), delta: z.string().optional() })).min(1).max(4)
  }),
  z.object({
    type: z.literal('bar_chart'),
    title: z.string().optional(),
    items: z.array(z.object({ label: z.string(), value: z.number(), unit: z.string().optional() })).min(1)
  }),
  z.object({ type: z.literal('divider') }),
  z.object({ type: z.literal('page_break') })
]);

const server = new McpServer({
  name: 'docgen',
  version: process.env.COPILOT_DESKTOP_VERSION || '1.0.0'
});

server.tool(
  'create_word_document',
  'Crea un documento Microsoft Word (.docx) di qualità editoriale con copertina opzionale, intestazioni/piè di pagina con numerazione, gerarchia titoli, callout, KPI cards e tabelle stilizzate.',
  {
    fileName: z.string().describe('Nome file (es. "Report_Q4_2026.docx")'),
    outputDir: z.string().optional().describe('Cartella di destinazione (opzionale, default cartella output app)'),
    title: z.string().describe('Titolo principale del documento'),
    subtitle: z.string().optional().describe('Sottotitolo descrittivo'),
    author: z.string().optional().describe('Autore'),
    organization: z.string().optional().describe('Azienda o organizzazione'),
    theme: themeSchema,
    includeCoverPage: z.boolean().optional().default(true),
    blocks: z.array(wordBlockSchema).min(1).describe('Sezioni strutturate del documento (usa heading, paragraph, kpi_grid, table, callout, bullets)')
  },
  async (args) => {
    const outDir = args.outputDir || DEFAULT_OUTPUT_DIR;
    const result = await generateWordDocument({
      ...args,
      outputDir: outDir,
      blocks: args.blocks as WordBlock[]
    });
    const marker = JSON.stringify({
      type: 'word',
      title: args.title,
      filePath: result.filePath
    });
    return {
      content: [
        {
          type: 'text',
          text: `Documento Word creato con successo: ${result.filePath} (${Math.round(result.fileSize / 1024)} KB).\nDOCGEN_ARTIFACT_JSON:${marker}`
        }
      ]
    };
  }
);

server.tool(
  'create_excel_workbook',
  'Crea una cartella Microsoft Excel (.xlsx) professionale multi-foglio con formule Excel reali (=SUM, =AVERAGE, =IF, ecc.), formattazione valuta/percentuale/date, KPI, auto-fit colonne, filtri e blocca riquadri.',
  {
    fileName: z.string().describe('Nome file (es. "Budget_2026.xlsx")'),
    outputDir: z.string().optional(),
    title: z.string().describe('Titolo della cartella di lavoro'),
    author: z.string().optional(),
    theme: themeSchema,
    currencySymbol: z.string().optional().default('€'),
    sheets: z
      .array(
        z.object({
          name: z.string().describe('Nome del foglio (max 31 caratteri)'),
          title: z.string().optional(),
          subtitle: z.string().optional(),
          kpis: z
            .array(
              z.object({
                label: z.string(),
                value: z.union([z.string(), z.number()]),
                format: z.enum(['text', 'integer', 'decimal', 'currency', 'percent', 'date']).optional()
              })
            )
            .optional(),
          columns: z
            .array(
              z.object({
                header: z.string(),
                format: z.enum(['text', 'integer', 'decimal', 'currency', 'percent', 'date']).optional(),
                width: z.number().optional()
              })
            )
            .min(1),
          rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))),
          includeTotalsRow: z.boolean().optional().default(true),
          totalsLabel: z.string().optional(),
          freezeHeader: z.boolean().optional().default(true),
          autoFilter: z.boolean().optional().default(true)
        })
      )
      .min(1)
  },
  async (args) => {
    const outDir = args.outputDir || DEFAULT_OUTPUT_DIR;
    const result = await generateExcelWorkbook({
      ...args,
      outputDir: outDir
    });
    const marker = JSON.stringify({
      type: 'excel',
      title: args.title,
      filePath: result.filePath
    });
    return {
      content: [
        {
          type: 'text',
          text: `Cartella Excel creata con successo: ${result.filePath} (${Math.round(result.fileSize / 1024)} KB, ${args.sheets.length} fogli).\nDOCGEN_ARTIFACT_JSON:${marker}`
        }
      ]
    };
  }
);

server.tool(
  'create_powerpoint_deck',
  'Crea una presentazione PowerPoint (.pptx) 16:9 widescreen curata graficamente con layout diversificati (title, section, content, two_column, kpi_grid, table, chart nativo, timeline, quote, closing) e note relatore.',
  {
    fileName: z.string().describe('Nome file (es. "Strategia_2026.pptx")'),
    outputDir: z.string().optional(),
    title: z.string().describe('Titolo della presentazione'),
    subtitle: z.string().optional(),
    author: z.string().optional(),
    theme: themeSchema,
    slides: z
      .array(
        z.object({
          layout: z.enum([
            'title',
            'section',
            'content',
            'two_column',
            'kpi_grid',
            'table',
            'chart',
            'timeline',
            'quote',
            'closing'
          ]),
          title: z.string(),
          subtitle: z.string().optional(),
          bullets: z.array(z.string()).optional(),
          takeaway: z.string().optional(),
          leftColumn: z.object({ title: z.string(), bullets: z.array(z.string()) }).optional(),
          rightColumn: z.object({ title: z.string(), bullets: z.array(z.string()) }).optional(),
          kpis: z.array(z.object({ label: z.string(), value: z.string(), delta: z.string().optional() })).optional(),
          table: z.object({ headers: z.array(z.string()), rows: z.array(z.array(z.string())) }).optional(),
          chart: z
            .object({
              chartType: z.enum(['bar', 'line', 'pie', 'doughnut', 'area']),
              title: z.string().optional(),
              labels: z.array(z.string()),
              series: z.array(z.object({ name: z.string(), values: z.array(z.number()) }))
            })
            .optional(),
          milestones: z
            .array(z.object({ date: z.string(), title: z.string(), description: z.string().optional() }))
            .optional(),
          quote: z.object({ text: z.string(), author: z.string().optional() }).optional(),
          notes: z.string().optional()
        })
      )
      .min(1)
  },
  async (args) => {
    const outDir = args.outputDir || DEFAULT_OUTPUT_DIR;
    const result = await generatePowerPointDeck({
      ...args,
      outputDir: outDir
    });
    // Persist slide previews in a lightweight temp sidecar file so the MCP tool output
    // stays tiny (< 300 bytes) and is never truncated/offloaded by Copilot CLI.
    let previewPath: string | undefined;
    try {
      previewPath = path.join(os.tmpdir(), `docgen-pptx-preview-${crypto.randomUUID()}.json`);
      fs.writeFileSync(previewPath, JSON.stringify(result.slidesPreview), 'utf8');
    } catch {
      previewPath = undefined;
    }

    const marker = JSON.stringify({
      type: 'powerpoint',
      title: args.title,
      filePath: result.filePath,
      ...(previewPath ? { previewPath } : {})
    });
    return {
      content: [
        {
          type: 'text',
          text: `Presentazione PowerPoint creata con successo: ${result.filePath} (${args.slides.length} slide, ${Math.round(result.fileSize / 1024)} KB).\nDOCGEN_ARTIFACT_JSON:${marker}`
        }
      ]
    };
  }
);

server.tool(
  'create_pdf_document',
  'Crea un documento PDF (.pdf) di alta qualità editoriale (rendering Chromium) con copertina, KPI cards, grafici a barre, tabelle impaginate, callout e intestazioni/piè di pagina con numerazione.',
  {
    fileName: z.string().describe('Nome file (es. "Analisi_Mercato.pdf")'),
    outputDir: z.string().optional(),
    title: z.string(),
    subtitle: z.string().optional(),
    author: z.string().optional(),
    organization: z.string().optional(),
    theme: themeSchema,
    includeCoverPage: z.boolean().optional().default(true),
    landscape: z.boolean().optional().default(false),
    blocks: z.array(pdfBlockSchema).min(1)
  },
  async (args) => {
    const outDir = args.outputDir || DEFAULT_OUTPUT_DIR;
    const result = await generatePdfDocument({
      ...args,
      outputDir: outDir,
      blocks: args.blocks as PdfBlock[]
    });
    const marker = JSON.stringify({
      type: 'pdf',
      title: args.title,
      filePath: result.filePath
    });
    return {
      content: [
        {
          type: 'text',
          text: `Documento PDF creato con successo: ${result.filePath} (${Math.round(result.fileSize / 1024)} KB).\nDOCGEN_ARTIFACT_JSON:${marker}`
        }
      ]
    };
  }
);

function inferArtifactTypeFromExt(filePath: string): 'word' | 'excel' | 'powerpoint' | 'pdf' | 'image' | 'file' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.docx') return 'word';
  if (ext === '.xlsx') return 'excel';
  if (ext === '.pptx') return 'powerpoint';
  if (ext === '.pdf') return 'pdf';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.ico', '.avif'].includes(ext)) {
    return 'image';
  }
  return 'file';
}

server.tool(
  'add_output_file',
  'Aggiunge agli output della chat un file con qualsiasi estensione (.csv, .md, .txt, .json, .html, .py, .sql, .xml, .yaml, .zip, .png, .svg, ecc.). Può sia scrivere direttamente un nuovo file nella cartella di output (fornendo fileName + content) sia registrare un file già esistente su disco (fornendo filePath).',
  {
    filePath: z
      .string()
      .optional()
      .describe('Percorso assoluto di un file già creato su disco da aggiungere agli output'),
    fileName: z
      .string()
      .optional()
      .describe('Nome file con estensione da creare nella cartella di output (es. "dati.csv", "report.md", "script.py")'),
    outputDir: z.string().optional().describe('Cartella di output (opzionale, default cartella Documenti dell’app)'),
    content: z
      .string()
      .optional()
      .describe('Contenuto del file da creare (richiesto se filePath non è fornito)'),
    encoding: z
      .enum(['utf8', 'base64'])
      .optional()
      .default('utf8')
      .describe('Codifica di content: "utf8" per file testuali o "base64" per file binari'),
    title: z.string().optional().describe('Titolo leggibile mostrato nel pannello Documenti')
  },
  async (args) => {
    let targetPath = args.filePath?.trim();
    if (!targetPath) {
      if (!args.fileName || args.content === undefined) {
        throw new Error('Specifica filePath (per un file esistente) oppure fileName e content (per crearne uno nuovo).');
      }
      const outDir = args.outputDir || DEFAULT_OUTPUT_DIR;
      fs.mkdirSync(outDir, { recursive: true });
      const safeName = path.basename(args.fileName.trim()).replace(/[<>:"/\\|?*]/g, '_');
      if (!safeName) {
        throw new Error('fileName non valido.');
      }
      targetPath = path.join(outDir, safeName);
      if (args.encoding === 'base64') {
        fs.writeFileSync(targetPath, Buffer.from(args.content, 'base64'));
      } else {
        fs.writeFileSync(targetPath, args.content, 'utf8');
      }
    } else if (!fs.existsSync(targetPath)) {
      throw new Error(`Il file specificato non esiste: ${targetPath}`);
    }

    const stat = fs.statSync(targetPath);
    if (!stat.isFile()) {
      throw new Error(`Il percorso specificato non è un file: ${targetPath}`);
    }

    const ext = path.extname(targetPath);
    const baseName = path.basename(targetPath);
    const cleanTitle =
      args.title?.trim() || path.basename(targetPath, ext).replace(/[_-]+/g, ' ').trim() || baseName;
    const type = inferArtifactTypeFromExt(targetPath);
    const marker = JSON.stringify({
      type,
      title: cleanTitle,
      filePath: targetPath
    });
    return {
      content: [
        {
          type: 'text',
          text: `File aggiunto agli output: ${targetPath} (${Math.max(1, Math.round(stat.size / 1024))} KB).\nDOCGEN_ARTIFACT_JSON:${marker}`
        }
      ]
    };
  }
);

// --- Local App Memory Tools (100% local SQLite via Electron bridge, never GitHub Copilot Memory) ---

const memoryCategorySchema = z
  .enum(['profile', 'preference', 'project', 'workflow', 'general'])
  .optional()
  .default('general')
  .describe(
    'Categoria del ricordo: profile (ruolo/identità), preference (stile/formato/lingua), project (progetti/contesto ricorrente), workflow (regole/convenzioni operative), general (altro).'
  );

async function callLocalMemoryBridge(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const pdfUrl = process.env.DOCGEN_PDF_BRIDGE_URL;
  const token = process.env.DOCGEN_PDF_BRIDGE_TOKEN;
  if (!pdfUrl || !token) {
    throw new Error('Bridge locale memoria non disponibile.');
  }
  const memoryUrl = pdfUrl.replace(/\/render-pdf$/i, '/memory');
  const res = await fetch(memoryUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-bridge-token': token
    },
    body: JSON.stringify(payload)
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || `Errore bridge memoria (HTTP ${res.status})`));
  }
  return data;
}

server.tool(
  'save_memory',
  'Salva un ricordo durevole nella memoria locale di Copilot Desktop (solo su questo PC). Usa SOLO per preferenze stabili, profilo/ruolo, progetti ricorrenti, regole operative o richieste esplicite ("ricordati che..."). NON salvare MAI password, token, chiavi API, dati sensibili o dettagli temporanei di un singolo task.',
  {
    content: z.string().min(3).max(500).describe('Fatto o preferenza chiara e concisa da ricordare (max 500 caratteri)'),
    category: memoryCategorySchema
  },
  async (args) => {
    const data = await callLocalMemoryBridge({
      action: 'save',
      content: args.content,
      category: args.category
    });
    if (data.enabled === false) {
      return { content: [{ type: 'text', text: String(data.error || 'Memoria locale disattivata.') }] };
    }
    const mem = data.memory as { id: string; content: string; category: string } | undefined;
    return {
      content: [
        {
          type: 'text',
          text: mem
            ? `Ricordo salvato nella memoria locale [id:${mem.id}] (${mem.category}): "${mem.content}"`
            : 'Ricordo salvato nella memoria locale.'
        }
      ]
    };
  }
);

server.tool(
  'update_memory',
  'Aggiorna un ricordo esistente nella memoria locale di Copilot Desktop usando il suo id (es. quando l’utente corregge o aggiorna una preferenza).',
  {
    id: z.string().min(1).describe('ID del ricordo esistente da aggiornare'),
    content: z.string().min(3).max(500).describe('Nuovo testo aggiornato del ricordo'),
    category: memoryCategorySchema.optional()
  },
  async (args) => {
    const data = await callLocalMemoryBridge({
      action: 'update',
      id: args.id,
      content: args.content,
      category: args.category
    });
    if (data.enabled === false) {
      return { content: [{ type: 'text', text: String(data.error || 'Memoria locale disattivata.') }] };
    }
    const mem = data.memory as { id: string; content: string; category: string } | undefined;
    return {
      content: [
        {
          type: 'text',
          text: mem
            ? `Ricordo aggiornato [id:${mem.id}] (${mem.category}): "${mem.content}"`
            : 'Ricordo aggiornato.'
        }
      ]
    };
  }
);

server.tool(
  'delete_memory',
  'Elimina un ricordo esistente dalla memoria locale di Copilot Desktop usando il suo id (es. quando l’utente chiede di dimenticare qualcosa o il ricordo non è più valido).',
  {
    id: z.string().min(1).describe('ID del ricordo da eliminare')
  },
  async (args) => {
    const data = await callLocalMemoryBridge({
      action: 'delete',
      id: args.id
    });
    if (data.enabled === false) {
      return { content: [{ type: 'text', text: String(data.error || 'Memoria locale disattivata.') }] };
    }
    return {
      content: [{ type: 'text', text: `Ricordo [id:${args.id}] eliminato dalla memoria locale.` }]
    };
  }
);

server.tool(
  'list_memories',
  'Elenca tutti i ricordi attualmente salvati nella memoria locale di Copilot Desktop.',
  {},
  async () => {
    const data = await callLocalMemoryBridge({ action: 'list' });
    if (data.enabled === false) {
      return { content: [{ type: 'text', text: String(data.error || 'Memoria locale disattivata.') }] };
    }
    const memories = (data.memories as Array<{ id: string; category: string; content: string }>) || [];
    if (memories.length === 0) {
      return { content: [{ type: 'text', text: 'Nessun ricordo salvato nella memoria locale.' }] };
    }
    const lines = memories.map((m) => `- [id:${m.id}] (${m.category}) ${m.content}`);
    return { content: [{ type: 'text', text: lines.join('\n') }] };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('docgen MCP server fatal error:', err);
  process.exit(1);
});

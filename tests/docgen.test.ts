import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, afterAll } from 'vitest';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import { generateWordDocument } from '../src/mcp/docgen/word-builder';
import { generateExcelWorkbook } from '../src/mcp/docgen/excel-builder';
import { generatePowerPointDeck } from '../src/mcp/docgen/pptx-builder';
import { buildPdfHtml, generatePdfDocument } from '../src/mcp/docgen/pdf-builder';
import { parsePptxToPreviewSlides } from '../src/main/pptx-preview-reader';
import {
  getArtifactPriority,
  isCompanionIntermediateHtml,
  pickPreferredArtifact
} from '../src/shared/artifact-priority';
import type { ArtifactItem } from '../src/shared/types';

const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-docgen-test-'));

afterAll(() => {
  fs.rmSync(tmpOut, { recursive: true, force: true });
});

describe('Document Generation Suite', () => {
  it('generates a valid, styled Word (.docx) document readable by mammoth', async () => {
    const res = await generateWordDocument({
      fileName: 'Piano_Strategico.docx',
      outputDir: tmpOut,
      title: 'Piano Strategico 2026',
      subtitle: 'Sintesi esecutiva e roadmap operativa',
      author: 'Team Direzione',
      organization: 'Acme Italia',
      theme: 'executive_navy',
      includeCoverPage: true,
      blocks: [
        { type: 'heading', level: 1, text: 'Sintesi Esecutiva' },
        { type: 'paragraph', text: 'Il piano definisce **obiettivi chiari** e *misurabili* per il 2026.' },
        {
          type: 'kpi_grid',
          items: [
            { label: 'Ricavi Target', value: '€ 4,2M', delta: '+24% YoY' },
            { label: 'EBITDA', value: '28%', delta: '+3,5 pp' }
          ]
        },
        {
          type: 'callout',
          title: 'Priorità Q1',
          text: 'Accelerare adozione clienti enterprise.',
          variant: 'success'
        },
        {
          type: 'table',
          caption: 'Obiettivi per trimestre',
          headers: ['Trimestre', 'Ricavi', 'Nuovi Clienti'],
          rows: [
            ['Q1 2026', '€ 900.000', '18'],
            ['Q2 2026', '€ 1.050.000', '22']
          ]
        }
      ]
    });

    expect(fs.existsSync(res.filePath)).toBe(true);
    expect(res.fileSize).toBeGreaterThan(5000);
    const buf = fs.readFileSync(res.filePath);
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');

    const parsed = await mammoth.extractRawText({ path: res.filePath });
    expect(parsed.value).toContain('Piano Strategico 2026');
    expect(parsed.value).toContain('Sintesi Esecutiva');
    expect(parsed.value).toContain('€ 4,2M');
  });

  it('generates a multi-sheet Excel (.xlsx) workbook with real formulas and totals', async () => {
    const res = await generateExcelWorkbook({
      fileName: 'Budget_2026.xlsx',
      outputDir: tmpOut,
      title: 'Budget Aziendale 2026',
      theme: 'modern_slate',
      currencySymbol: '€',
      sheets: [
        {
          name: 'Riepilogo',
          subtitle: 'Valori in Euro',
          kpis: [{ label: 'Ricavi Totali', value: '=SUM(B8:B9)', format: 'currency' }],
          columns: [
            { header: 'Area', format: 'text' },
            { header: 'Ricavi', format: 'currency' },
            { header: 'Costi', format: 'currency' },
            { header: 'Margine', format: 'currency' }
          ],
          rows: [
            ['Cloud', 500000, 220000, '=B8-C8'],
            ['Servizi', 350000, 180000, '=B9-C9']
          ],
          includeTotalsRow: true
        },
        {
          name: 'Note',
          columns: [{ header: 'Voce', format: 'text' }, { header: 'Dettaglio', format: 'text' }],
          rows: [['Assunzioni', 'Crescita organica stimata del 18%']],
          includeTotalsRow: false
        }
      ]
    });

    expect(fs.existsSync(res.filePath)).toBe(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(res.filePath);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Riepilogo', 'Note']);

    const ws = wb.getWorksheet('Riepilogo')!;
    let foundSumFormula = false;
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value && typeof cell.value === 'object' && 'formula' in cell.value) {
          if (String((cell.value as ExcelJS.CellFormulaValue).formula).startsWith('SUM(')) {
            foundSumFormula = true;
          }
        }
      });
    });
    expect(foundSumFormula).toBe(true);
  });

  it('generates a 16:9 PowerPoint (.pptx) deck with diverse layouts and slide previews', async () => {
    const res = await generatePowerPointDeck({
      fileName: 'Lancio_Prodotto.pptx',
      outputDir: tmpOut,
      title: 'Lancio Prodotto AI 2026',
      subtitle: 'Piano commerciale e tecnologico',
      author: 'Product Team',
      theme: 'warm_editorial',
      slides: [
        { layout: 'title', title: 'Lancio Prodotto AI 2026', subtitle: 'Strategia Go-To-Market' },
        {
          layout: 'kpi_grid',
          title: 'Metriche Chiave',
          kpis: [
            { label: 'Utenti Beta', value: '12.500', delta: '+42%' },
            { label: 'NPS', value: '68', delta: 'Top quartile' }
          ],
          notes: 'Sottolineare il forte passaparola organico.'
        },
        {
          layout: 'two_column',
          title: 'Confronto Approcci',
          leftColumn: { title: 'Stato Attuale', bullets: ['Processi manuali', 'Tempi lunghi'] },
          rightColumn: { title: 'Con AI', bullets: ['Automazione end-to-end', 'Qualità costante'] }
        },
        {
          layout: 'chart',
          title: 'Crescita Trimestrale',
          chart: {
            chartType: 'bar',
            labels: ['Q1', 'Q2', 'Q3', 'Q4'],
            series: [{ name: 'ARR (k€)', values: [120, 210, 340, 520] }]
          }
        },
        {
          layout: 'timeline',
          title: 'Roadmap',
          milestones: [
            { date: 'Q1', title: 'Beta Privata', description: '50 clienti pilota' },
            { date: 'Q2', title: 'GA Release', description: 'Lancio pubblico EMEA' }
          ]
        },
        { layout: 'closing', title: 'Grazie', subtitle: 'Domande e prossimi passi' }
      ]
    });

    expect(fs.existsSync(res.filePath)).toBe(true);
    expect(res.fileSize).toBeGreaterThan(20000);
    expect(res.slidesPreview).toHaveLength(6);
    expect(res.slidesPreview[1].notes).toContain('passaparola');
    const buf = fs.readFileSync(res.filePath);
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');

    // Also verify native OOXML .pptx reader (used when no sidecar slidesPreview metadata exists)
    const parsedFromDisk = await parsePptxToPreviewSlides(res.filePath);
    expect(parsedFromDisk).toHaveLength(6);
    expect(parsedFromDisk[0].html).toContain('Lancio Prodotto AI 2026');
    expect(parsedFromDisk[1].html).toContain('12.500');
    expect(parsedFromDisk[1].notes).toContain('passaparola');
    // Slide 4 (index 3) contains a native OOXML bar chart rendered to inline SVG
    expect(parsedFromDisk[3].html).toContain('<svg');
    expect(parsedFromDisk[3].html).toContain('Q1');
    expect(parsedFromDisk[3].html).toContain('Q4');
    expect(parsedFromDisk[3].html).not.toContain('##');
    // Paragraph containers explicitly set font-size so small text never inherits a 16px line-box strut
    expect(parsedFromDisk[1].html).toMatch(/<div style="font-size:\d+(?:\.\d+)?px;text-align:/);
  });

  it('generates editorial PDF HTML and valid PDF binary output', async () => {
    const input = {
      fileName: 'Analisi_Mercato.pdf',
      outputDir: tmpOut,
      title: 'Analisi di Mercato 2026',
      subtitle: 'Trend e opportunità nel settore SaaS',
      author: 'Research Team',
      organization: 'Acme Italia',
      theme: 'forest_minimal' as const,
      includeCoverPage: true,
      blocks: [
        { type: 'heading' as const, level: 1 as const, text: 'Panoramica' },
        { type: 'paragraph' as const, text: 'Il mercato cresce con un **CAGR del 22%**.' },
        {
          type: 'bar_chart' as const,
          title: 'Quota per segmento',
          items: [
            { label: 'Enterprise', value: 58, unit: '%' },
            { label: 'PMI', value: 42, unit: '%' }
          ]
        }
      ]
    };

    const html = buildPdfHtml(input);
    expect(html).toContain('Analisi di Mercato 2026');
    expect(html).toContain('Enterprise');

    const res = await generatePdfDocument(input);
    expect(fs.existsSync(res.filePath)).toBe(true);
    const header = fs.readFileSync(res.filePath).subarray(0, 5).toString('utf8');
    expect(header).toBe('%PDF-');
  });

  it('prioritizes user-requested document format and filters companion intermediate HTML', () => {
    const prompt = 'Crea un report startup innovativa in formato PDF';
    const pdfArt: ArtifactItem = {
      id: '1',
      chatId: 'c1',
      messageId: 'm1',
      type: 'pdf',
      title: 'report startup',
      fileName: 'report_startup.pdf',
      filePath: 'C:\\out\\report_startup.pdf',
      fileSize: 12000,
      mimeType: 'application/pdf',
      createdAt: '2026-12-12T18:00:00Z'
    };
    const htmlArt: ArtifactItem = {
      id: '2',
      chatId: 'c1',
      messageId: 'm1',
      type: 'file',
      title: 'report startup',
      fileName: 'report_startup.html',
      filePath: 'C:\\out\\report_startup.html',
      fileSize: 8000,
      mimeType: 'text/html',
      createdAt: '2026-12-12T18:00:01Z'
    };

    expect(getArtifactPriority(pdfArt, prompt)).toBeGreaterThan(getArtifactPriority(htmlArt, prompt));
    expect(pickPreferredArtifact([pdfArt, htmlArt], prompt)?.id).toBe('1');
    expect(isCompanionIntermediateHtml('report_startup.html', ['report_startup.pdf'], prompt)).toBe(true);
    expect(
      isCompanionIntermediateHtml('report_startup.html', ['report_startup.pdf'], 'Crea sia un PDF che una pagina HTML')
    ).toBe(false);
  });
});

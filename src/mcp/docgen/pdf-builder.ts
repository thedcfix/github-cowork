import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { getTheme, sanitizeFileName, type DocTheme } from './themes';

export type PdfBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'numbered'; items: string[] }
  | { type: 'callout'; title?: string; text: string; variant?: 'info' | 'warning' | 'success' }
  | { type: 'table'; headers: string[]; rows: string[][]; caption?: string }
  | { type: 'kpi_grid'; items: Array<{ label: string; value: string; delta?: string }> }
  | { type: 'bar_chart'; title?: string; items: Array<{ label: string; value: number; unit?: string }> }
  | { type: 'divider' }
  | { type: 'page_break' };

export interface PdfDocumentInput {
  fileName: string;
  outputDir: string;
  title: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  date?: string;
  theme?: string;
  includeCoverPage?: boolean;
  landscape?: boolean;
  blocks: PdfBlock[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineHtml(text: string): string {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

export function buildPdfHtml(input: PdfDocumentInput): string {
  const theme = getTheme(input.theme);
  const dateStr = input.date || new Date().toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' });

  const renderBlock = (block: PdfBlock): string => {
    switch (block.type) {
      case 'heading':
        return `<h${block.level} class="h${block.level}">${escapeHtml(block.text)}</h${block.level}>`;
      case 'paragraph':
        return `<p class="para">${formatInlineHtml(block.text)}</p>`;
      case 'bullets':
        return `<ul class="list">${block.items.map((i) => `<li>${formatInlineHtml(i)}</li>`).join('')}</ul>`;
      case 'numbered':
        return `<ol class="list">${block.items.map((i) => `<li>${formatInlineHtml(i)}</li>`).join('')}</ol>`;
      case 'callout': {
        const barColor =
          block.variant === 'warning' ? '#D97706' : block.variant === 'success' ? '#059669' : `#${theme.secondary}`;
        return `<div class="callout" style="border-left-color:${barColor};">
          ${block.title ? `<div class="callout-title">${escapeHtml(block.title)}</div>` : ''}
          <div>${formatInlineHtml(block.text)}</div>
        </div>`;
      }
      case 'table': {
        const ths = block.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
        const trs = block.rows
          .map(
            (r) =>
              `<tr>${block.headers
                .map((_, idx) => {
                  const val = String(r[idx] ?? '');
                  const isNum = /^[\s€$£%+\-0-9.,]+$/.test(val.trim()) && /\d/.test(val);
                  return `<td class="${isNum ? 'num' : ''}">${formatInlineHtml(val)}</td>`;
                })
                .join('')}</tr>`
          )
          .join('');
        return `<div class="table-wrap">
          ${block.caption ? `<div class="table-caption">${escapeHtml(block.caption)}</div>` : ''}
          <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
        </div>`;
      }
      case 'kpi_grid':
        return `<div class="kpi-grid">${block.items
          .map(
            (k) => `<div class="kpi-card">
              <div class="kpi-label">${escapeHtml(k.label)}</div>
              <div class="kpi-value">${escapeHtml(k.value)}</div>
              ${k.delta ? `<div class="kpi-delta">${escapeHtml(k.delta)}</div>` : ''}
            </div>`
          )
          .join('')}</div>`;
      case 'bar_chart': {
        const maxVal = Math.max(1, ...block.items.map((i) => i.value));
        const bars = block.items
          .map((item, idx) => {
            const pct = Math.max(2, Math.round((item.value / maxVal) * 100));
            const color = theme.chartPalette[idx % theme.chartPalette.length];
            return `<div class="bar-row">
              <div class="bar-label">${escapeHtml(item.label)}</div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:#${color};"></div></div>
              <div class="bar-val">${item.value}${item.unit ? ` ${escapeHtml(item.unit)}` : ''}</div>
            </div>`;
          })
          .join('');
        return `<div class="chart-box">
          ${block.title ? `<div class="chart-title">${escapeHtml(block.title)}</div>` : ''}
          ${bars}
        </div>`;
      }
      case 'divider':
        return '<hr class="divider" />';
      case 'page_break':
        return '<div class="page-break"></div>';
    }
  };

  const coverHtml =
    input.includeCoverPage !== false
      ? `<section class="cover">
          <div>
            ${input.organization ? `<div class="cover-org">${escapeHtml(input.organization)}</div>` : ''}
            <div class="cover-bar"></div>
            <h1 class="cover-title">${escapeHtml(input.title)}</h1>
            ${input.subtitle ? `<p class="cover-sub">${escapeHtml(input.subtitle)}</p>` : ''}
          </div>
          <div class="cover-meta">
            ${input.author ? `<div><span>Autore</span><strong>${escapeHtml(input.author)}</strong></div>` : ''}
            <div><span>Data</span><strong>${escapeHtml(dateStr)}</strong></div>
          </div>
        </section>`
      : `<header class="doc-header">
          <h1>${escapeHtml(input.title)}</h1>
          ${input.subtitle ? `<p>${escapeHtml(input.subtitle)}</p>` : ''}
        </header>`;

  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 ${input.landscape ? 'landscape' : 'portrait'}; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "${theme.fontBody}", "Segoe UI", system-ui, sans-serif;
    font-size: 10.5pt;
    line-height: 1.6;
    color: #${theme.textDark};
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .cover {
    min-height: 248mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 28mm 10mm 16mm 10mm;
    page-break-after: always;
  }
  .cover-org {
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #${theme.secondary};
    margin-bottom: 14px;
  }
  .cover-bar {
    width: 72px;
    height: 6px;
    background: #${theme.accent};
    border-radius: 3px;
    margin-bottom: 24px;
  }
  .cover-title {
    font-family: "${theme.fontHeading}", Georgia, serif;
    font-size: 32pt;
    line-height: 1.15;
    color: #${theme.primary};
    margin: 0 0 16px 0;
  }
  .cover-sub {
    font-size: 14pt;
    color: #${theme.textMuted};
    margin: 0;
    max-width: 85%;
  }
  .cover-meta {
    background: #${theme.surfaceTint};
    border-left: 5px solid #${theme.primary};
    padding: 16px 20px;
    border-radius: 6px;
    display: flex;
    gap: 40px;
  }
  .cover-meta span { display: block; font-size: 8.5pt; text-transform: uppercase; color: #${theme.textMuted}; letter-spacing: 0.08em; }
  .cover-meta strong { font-size: 11pt; color: #${theme.textDark}; }
  .doc-header { border-bottom: 2px solid #${theme.primary}; padding-bottom: 12px; margin-bottom: 22px; }
  .doc-header h1 { font-family: "${theme.fontHeading}", Georgia, serif; font-size: 22pt; color: #${theme.primary}; margin: 0 0 4px 0; }
  .doc-header p { margin: 0; color: #${theme.textMuted}; font-size: 11pt; }
  .h1 {
    font-family: "${theme.fontHeading}", Georgia, serif;
    font-size: 16pt;
    color: #${theme.primary};
    border-bottom: 1.5px solid #${theme.border};
    padding-bottom: 5px;
    margin: 24px 0 10px 0;
    break-after: avoid;
  }
  .h2 { font-size: 12.5pt; color: #${theme.secondary}; margin: 18px 0 8px 0; break-after: avoid; }
  .h3 { font-size: 11pt; color: #${theme.textDark}; margin: 14px 0 6px 0; break-after: avoid; }
  .para { margin: 0 0 10px 0; }
  .list { margin: 0 0 12px 0; padding-left: 20px; }
  .list li { margin-bottom: 5px; }
  .callout {
    background: #${theme.surfaceTint};
    border-left: 4px solid #${theme.secondary};
    padding: 12px 16px;
    border-radius: 0 6px 6px 0;
    margin: 14px 0;
    break-inside: avoid;
  }
  .callout-title { font-weight: 700; color: #${theme.primary}; margin-bottom: 4px; }
  .kpi-grid { display: flex; gap: 12px; margin: 14px 0 18px 0; break-inside: avoid; }
  .kpi-card {
    flex: 1;
    background: #${theme.surfaceTint};
    border: 1px solid #${theme.border};
    border-top: 3px solid #${theme.secondary};
    border-radius: 6px;
    padding: 12px 14px;
  }
  .kpi-label { font-size: 8pt; font-weight: 700; text-transform: uppercase; color: #${theme.textMuted}; letter-spacing: 0.05em; }
  .kpi-value { font-size: 18pt; font-weight: 700; color: #${theme.primary}; margin: 4px 0 2px 0; }
  .kpi-delta { font-size: 8.5pt; color: #${theme.secondary}; font-weight: 600; }
  .table-wrap { margin: 14px 0 18px 0; break-inside: avoid; }
  .table-caption { font-size: 9pt; font-style: italic; color: #${theme.textMuted}; margin-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th {
    background: #${theme.primary};
    color: #FFFFFF;
    text-align: left;
    padding: 8px 10px;
    font-weight: 600;
    border-bottom: 2px solid #${theme.accent};
  }
  td { padding: 7px 10px; border-bottom: 1px solid #${theme.border}; }
  tbody tr:nth-child(even) { background: #${theme.zebraRow}; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .chart-box {
    background: #${theme.surfaceTint};
    border: 1px solid #${theme.border};
    border-radius: 6px;
    padding: 14px 16px;
    margin: 14px 0 18px 0;
    break-inside: avoid;
  }
  .chart-title { font-weight: 700; color: #${theme.primary}; margin-bottom: 10px; font-size: 10.5pt; }
  .bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 7px; font-size: 9.5pt; }
  .bar-label { width: 130px; text-align: right; color: #${theme.textMuted}; }
  .bar-track { flex: 1; height: 14px; background: #FFFFFF; border-radius: 4px; overflow: hidden; border: 1px solid #${theme.border}; }
  .bar-fill { height: 100%; border-radius: 3px; }
  .bar-val { width: 65px; font-weight: 600; color: #${theme.primary}; }
  .divider { border: 0; border-top: 1px solid #${theme.border}; margin: 16px 0; }
  .page-break { page-break-before: always; }
</style>
</head>
<body>
  ${coverHtml}
  <main>
    ${input.blocks.map(renderBlock).join('\n')}
  </main>
</body>
</html>`;
}

async function generatePdfFallbackWithPdfKit(input: PdfDocumentInput, filePath: string, theme: DocTheme): Promise<void> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: input.landscape ? 'landscape' : 'portrait',
      margin: 54,
      info: { Title: input.title, Author: input.author || 'Copilot Desktop' }
    });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    doc.fillColor(`#${theme.primary}`).font('Helvetica-Bold').fontSize(24).text(input.title);
    if (input.subtitle) {
      doc.moveDown(0.3).fillColor(`#${theme.textMuted}`).font('Helvetica').fontSize(12).text(input.subtitle);
    }
    doc
      .moveDown(0.6)
      .strokeColor(`#${theme.accent}`)
      .lineWidth(2)
      .moveTo(doc.x, doc.y)
      .lineTo(doc.page.width - 54, doc.y)
      .stroke();
    doc.moveDown(1);

    for (const block of input.blocks) {
      switch (block.type) {
        case 'heading':
          doc
            .moveDown(0.6)
            .fillColor(`#${block.level === 1 ? theme.primary : theme.secondary}`)
            .font('Helvetica-Bold')
            .fontSize(block.level === 1 ? 16 : block.level === 2 ? 13 : 11)
            .text(block.text)
            .moveDown(0.3);
          break;
        case 'paragraph':
          doc
            .fillColor(`#${theme.textDark}`)
            .font('Helvetica')
            .fontSize(10.5)
            .text(block.text.replace(/\*\*/g, ''), { lineGap: 3 })
            .moveDown(0.5);
          break;
        case 'bullets':
        case 'numbered':
          block.items.forEach((item, idx) => {
            const prefix = block.type === 'numbered' ? `${idx + 1}. ` : '• ';
            doc
              .fillColor(`#${theme.textDark}`)
              .font('Helvetica')
              .fontSize(10.5)
              .text(`${prefix}${item.replace(/\*\*/g, '')}`, { indent: 14, lineGap: 2 });
          });
          doc.moveDown(0.5);
          break;
        case 'callout':
          doc
            .fillColor(`#${theme.primary}`)
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .text(block.title || 'Nota')
            .fillColor(`#${theme.textDark}`)
            .font('Helvetica')
            .text(block.text.replace(/\*\*/g, ''), { indent: 10 })
            .moveDown(0.6);
          break;
        case 'table':
          doc
            .fillColor(`#${theme.primary}`)
            .font('Helvetica-Bold')
            .fontSize(9.5)
            .text(block.headers.join('  |  '));
          doc.fillColor(`#${theme.textDark}`).font('Helvetica').fontSize(9.5);
          for (const row of block.rows) {
            doc.text(row.join('  |  '));
          }
          doc.moveDown(0.6);
          break;
        case 'kpi_grid':
          doc
            .fillColor(`#${theme.primary}`)
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .text(block.items.map((k) => `${k.label}: ${k.value}${k.delta ? ` (${k.delta})` : ''}`).join('   ·   '))
            .moveDown(0.6);
          break;
        case 'bar_chart':
          if (block.title) {
            doc.fillColor(`#${theme.primary}`).font('Helvetica-Bold').fontSize(10.5).text(block.title);
          }
          for (const item of block.items) {
            doc
              .fillColor(`#${theme.textDark}`)
              .font('Helvetica')
              .fontSize(9.5)
              .text(`${item.label}: ${item.value}${item.unit ? ` ${item.unit}` : ''}`);
          }
          doc.moveDown(0.6);
          break;
        case 'page_break':
          doc.addPage();
          break;
        case 'divider':
          doc.moveDown(0.4);
          break;
      }
    }

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

export async function generatePdfDocument(
  input: PdfDocumentInput,
  bridge?: { url?: string; token?: string }
): Promise<{ filePath: string; fileSize: number }> {
  const theme = getTheme(input.theme);
  fs.mkdirSync(input.outputDir, { recursive: true });
  const fileName = sanitizeFileName(input.fileName, '.pdf');
  const filePath = path.join(input.outputDir, fileName);

  const html = buildPdfHtml(input);
  const bridgeUrl = bridge?.url || process.env.DOCGEN_PDF_BRIDGE_URL;
  const bridgeToken = bridge?.token || process.env.DOCGEN_PDF_BRIDGE_TOKEN;

  if (bridgeUrl && bridgeToken) {
    try {
      const response = await fetch(bridgeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bridge-Token': bridgeToken
        },
        body: JSON.stringify({
          html,
          landscape: Boolean(input.landscape),
          pageSize: 'A4',
          headerText: input.title,
          footerText: input.organization || input.author || ''
        })
      });
      if (response.ok) {
        const arrayBuf = await response.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        fs.writeFileSync(filePath, buf);
        return { filePath, fileSize: buf.length };
      }
    } catch {
      // Fallback to PDFKit below
    }
  }

  await generatePdfFallbackWithPdfKit(input, filePath, theme);
  const stat = fs.statSync(filePath);
  return { filePath, fileSize: stat.size };
}

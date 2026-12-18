import fs from 'fs';
import path from 'path';
import PptxGenJS from 'pptxgenjs';
import { getTheme, sanitizeFileName, type DocTheme } from './themes';
import type { PptxPreviewSlide } from '../../shared/types';

export interface PptxSlideSpec {
  layout:
    | 'title'
    | 'section'
    | 'content'
    | 'two_column'
    | 'kpi_grid'
    | 'table'
    | 'chart'
    | 'timeline'
    | 'quote'
    | 'closing';
  title: string;
  subtitle?: string;
  bullets?: string[];
  takeaway?: string;
  leftColumn?: { title: string; bullets: string[] };
  rightColumn?: { title: string; bullets: string[] };
  kpis?: Array<{ label: string; value: string; delta?: string }>;
  table?: { headers: string[]; rows: string[][] };
  chart?: {
    chartType: 'bar' | 'line' | 'pie' | 'doughnut' | 'area';
    title?: string;
    labels: string[];
    series: Array<{ name: string; values: number[] }>;
  };
  milestones?: Array<{ date: string; title: string; description?: string }>;
  quote?: { text: string; author?: string };
  notes?: string;
}

export interface PptxDeckInput {
  fileName: string;
  outputDir: string;
  title: string;
  subtitle?: string;
  author?: string;
  theme?: string;
  slides: PptxSlideSpec[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function addChrome(slide: PptxGenJS.Slide, deckTitle: string, slideNum: number, totalSlides: number, theme: DocTheme): void {
  // Subtle top accent line
  slide.addShape('rect', {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.08,
    fill: { color: theme.primary }
  });
  // Footer separator + title + page number
  slide.addShape('line', {
    x: 0.6,
    y: 7.02,
    w: 12.133,
    h: 0,
    line: { color: theme.border, width: 0.75 }
  });
  slide.addText(deckTitle, {
    x: 0.6,
    y: 7.08,
    w: 9.5,
    h: 0.3,
    fontFace: theme.fontBody,
    fontSize: 9,
    color: theme.textMuted
  });
  slide.addText(`${slideNum} / ${totalSlides}`, {
    x: 11.2,
    y: 7.08,
    w: 1.533,
    h: 0.3,
    align: 'right',
    fontFace: theme.fontBody,
    fontSize: 9,
    bold: true,
    color: theme.textMuted
  });
}

function renderSlidePreviewHtml(spec: PptxSlideSpec, index: number, total: number, deckTitle: string, theme: DocTheme): string {
  const isDarkHero = spec.layout === 'title' || spec.layout === 'section' || spec.layout === 'closing';
  const bg = isDarkHero ? `#${theme.primary}` : '#FFFFFF';
  const fg = isDarkHero ? '#FFFFFF' : `#${theme.textDark}`;

  let bodyHtml = '';
  if (spec.layout === 'title' || spec.layout === 'section' || spec.layout === 'closing') {
    bodyHtml = `
      <div style="display:flex;flex-direction:column;justify-content:center;height:100%;padding:0 8%;">
        <div style="width:64px;height:5px;background:#${theme.accent};margin-bottom:20px;border-radius:3px;"></div>
        <h1 style="font-size:28px;font-weight:700;margin:0 0 12px 0;color:#fff;line-height:1.2;">${escapeHtml(spec.title)}</h1>
        ${spec.subtitle ? `<p style="font-size:15px;color:rgba(255,255,255,0.82);margin:0;">${escapeHtml(spec.subtitle)}</p>` : ''}
      </div>`;
  } else if (spec.layout === 'kpi_grid' && spec.kpis?.length) {
    const cards = spec.kpis
      .map(
        (k) => `
      <div style="flex:1;background:#${theme.surfaceTint};border-top:4px solid #${theme.secondary};border-radius:8px;padding:16px;border-left:1px solid #${theme.border};border-right:1px solid #${theme.border};border-bottom:1px solid #${theme.border};">
        <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#${theme.textMuted};margin-bottom:8px;">${escapeHtml(k.label)}</div>
        <div style="font-size:24px;font-weight:700;color:#${theme.primary};margin-bottom:4px;">${escapeHtml(k.value)}</div>
        ${k.delta ? `<div style="font-size:11px;color:#${theme.secondary};font-weight:600;">${escapeHtml(k.delta)}</div>` : ''}
      </div>`
      )
      .join('');
    bodyHtml = `<div style="display:flex;gap:14px;margin-top:20px;">${cards}</div>`;
  } else if (spec.layout === 'two_column') {
    const renderCol = (col?: { title: string; bullets: string[] }) =>
      col
        ? `<div style="flex:1;background:#${theme.surfaceTint};border-radius:8px;padding:16px;border:1px solid #${theme.border};">
            <div style="font-size:14px;font-weight:700;color:#${theme.primary};margin-bottom:10px;">${escapeHtml(col.title)}</div>
            <ul style="margin:0;padding-left:18px;font-size:12px;line-height:1.6;">${col.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
          </div>`
        : '';
    bodyHtml = `<div style="display:flex;gap:16px;margin-top:14px;">${renderCol(spec.leftColumn)}${renderCol(spec.rightColumn)}</div>`;
  } else if (spec.layout === 'table' && spec.table) {
    const ths = spec.table.headers
      .map((h) => `<th style="background:#${theme.primary};color:#fff;padding:7px 10px;text-align:left;font-size:11px;">${escapeHtml(h)}</th>`)
      .join('');
    const trs = spec.table.rows
      .map(
        (r, i) =>
          `<tr style="background:${i % 2 === 1 ? `#${theme.zebraRow}` : '#fff'};">${r
            .map((c) => `<td style="padding:6px 10px;border-bottom:1px solid #${theme.border};font-size:11px;">${escapeHtml(c)}</td>`)
            .join('')}</tr>`
      )
      .join('');
    bodyHtml = `<table style="width:100%;border-collapse:collapse;margin-top:14px;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  } else if (spec.layout === 'timeline' && spec.milestones?.length) {
    const nodes = spec.milestones
      .map(
        (m) => `
      <div style="flex:1;padding:10px;border-top:3px solid #${theme.accent};background:#${theme.surfaceTint};border-radius:6px;">
        <div style="font-size:10px;font-weight:700;color:#${theme.secondary};">${escapeHtml(m.date)}</div>
        <div style="font-size:12px;font-weight:700;color:#${theme.primary};margin:4px 0;">${escapeHtml(m.title)}</div>
        ${m.description ? `<div style="font-size:10px;color:#${theme.textMuted};">${escapeHtml(m.description)}</div>` : ''}
      </div>`
      )
      .join('');
    bodyHtml = `<div style="display:flex;gap:10px;margin-top:24px;">${nodes}</div>`;
  } else if (spec.layout === 'chart' && spec.chart) {
    const maxVal = Math.max(1, ...spec.chart.series.flatMap((s) => s.values));
    const bars = spec.chart.labels
      .map((lbl, i) => {
        const val = spec.chart!.series[0]?.values[i] ?? 0;
        const pct = Math.round((val / maxVal) * 100);
        return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:11px;">
          <div style="width:100px;text-align:right;color:#${theme.textMuted};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(lbl)}</div>
          <div style="flex:1;background:#${theme.surfaceTint};height:18px;border-radius:4px;overflow:hidden;">
            <div style="width:${pct}%;background:#${theme.secondary};height:100%;"></div>
          </div>
          <div style="width:46px;font-weight:600;color:#${theme.primary};">${val}</div>
        </div>`;
      })
      .join('');
    bodyHtml = `<div style="margin-top:16px;">${bars}</div>`;
  } else if (spec.layout === 'quote' && spec.quote) {
    bodyHtml = `<div style="display:flex;flex-direction:column;justify-content:center;padding:24px 36px;border-left:5px solid #${theme.accent};background:#${theme.surfaceTint};border-radius:6px;margin-top:24px;">
      <div style="font-size:17px;font-style:italic;color:#${theme.primary};line-height:1.5;">“${escapeHtml(spec.quote.text)}”</div>
      ${spec.quote.author ? `<div style="margin-top:12px;font-size:12px;font-weight:700;color:#${theme.textMuted};">— ${escapeHtml(spec.quote.author)}</div>` : ''}
    </div>`;
  } else {
    const bullets = (spec.bullets || []).map((b) => `<li style="margin-bottom:6px;">${escapeHtml(b)}</li>`).join('');
    bodyHtml = `
      <div style="display:flex;gap:18px;margin-top:14px;">
        <ul style="flex:2;margin:0;padding-left:20px;font-size:13px;line-height:1.55;">${bullets}</ul>
        ${
          spec.takeaway
            ? `<div style="flex:1;background:#${theme.surfaceTint};border-left:4px solid #${theme.accent};padding:14px;border-radius:6px;font-size:12px;color:#${theme.primary};"><strong>Sintesi</strong><div style="margin-top:6px;">${escapeHtml(spec.takeaway)}</div></div>`
            : ''
        }
      </div>`;
  }

  return `<div style="width:100%;height:100%;background:${bg};color:${fg};font-family:Segoe UI,system-ui,sans-serif;position:relative;box-sizing:border-box;${isDarkHero ? '' : 'padding:22px 28px 34px 28px;border-top:4px solid #' + theme.primary + ';'}">
    ${
      isDarkHero
        ? bodyHtml
        : `<div style="font-size:19px;font-weight:700;color:#${theme.primary};margin-bottom:2px;">${escapeHtml(spec.title)}</div>
           ${spec.subtitle ? `<div style="font-size:12px;color:#${theme.textMuted};">${escapeHtml(spec.subtitle)}</div>` : ''}
           ${bodyHtml}
           <div style="position:absolute;bottom:10px;left:28px;right:28px;display:flex;justify-content:space-between;font-size:9px;color:#${theme.textMuted};border-top:1px solid #${theme.border};padding-top:5px;">
             <span>${escapeHtml(deckTitle)}</span><span>${index + 1} / ${total}</span>
           </div>`
    }
  </div>`;
}

export async function generatePowerPointDeck(input: PptxDeckInput): Promise<{
  filePath: string;
  fileSize: number;
  slidesPreview: PptxPreviewSlide[];
}> {
  const theme = getTheme(input.theme);
  fs.mkdirSync(input.outputDir, { recursive: true });
  const fileName = sanitizeFileName(input.fileName, '.pptx');
  const filePath = path.join(input.outputDir, fileName);

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.author = input.author || 'Copilot Desktop';
  pptx.title = input.title;
  pptx.subject = input.subtitle || input.title;

  const totalSlides = input.slides.length;
  const slidesPreview: PptxPreviewSlide[] = [];

  input.slides.forEach((spec, idx) => {
    const slide = pptx.addSlide();
    const slideNum = idx + 1;

    if (spec.notes) {
      slide.addNotes(spec.notes);
    }

    if (spec.layout === 'title' || spec.layout === 'section' || spec.layout === 'closing') {
      slide.background = { color: theme.primary };
      // Decorative geometric accent on right
      slide.addShape('rect', {
        x: 12.6,
        y: 0,
        w: 0.733,
        h: 7.5,
        fill: { color: theme.secondary }
      });
      slide.addShape('rect', {
        x: 0.9,
        y: 2.0,
        w: 1.4,
        h: 0.09,
        fill: { color: theme.accent }
      });
      slide.addText(spec.title, {
        x: 0.9,
        y: 2.3,
        w: 10.8,
        h: 1.8,
        fontFace: theme.fontHeading,
        fontSize: spec.layout === 'title' ? 40 : 34,
        bold: true,
        color: theme.white,
        valign: 'top'
      });
      if (spec.subtitle) {
        slide.addText(spec.subtitle, {
          x: 0.9,
          y: 4.3,
          w: 10.2,
          h: 1.0,
          fontFace: theme.fontBody,
          fontSize: 18,
          color: 'E2E8F0',
          valign: 'top'
        });
      }
      if (spec.layout === 'title' && (input.author || true)) {
        const meta = [input.author, new Date().toLocaleDateString('it-IT')].filter(Boolean).join('  ·  ');
        slide.addText(meta, {
          x: 0.9,
          y: 6.6,
          w: 10.0,
          h: 0.4,
          fontFace: theme.fontBody,
          fontSize: 11,
          color: 'CBD5E1'
        });
      }
    } else {
      slide.background = { color: theme.white };
      addChrome(slide, input.title, slideNum, totalSlides, theme);

      // Standard slide header
      slide.addText(spec.title, {
        x: 0.6,
        y: 0.35,
        w: 12.133,
        h: 0.6,
        fontFace: theme.fontHeading,
        fontSize: 26,
        bold: true,
        color: theme.primary
      });
      if (spec.subtitle) {
        slide.addText(spec.subtitle, {
          x: 0.6,
          y: 0.95,
          w: 12.133,
          h: 0.38,
          fontFace: theme.fontBody,
          fontSize: 13,
          color: theme.textMuted
        });
      }

      const contentTop = spec.subtitle ? 1.5 : 1.2;

      switch (spec.layout) {
        case 'content': {
          const hasTakeaway = Boolean(spec.takeaway);
          const bulletW = hasTakeaway ? 8.1 : 12.1;
          const bulletItems = (spec.bullets || []).map((b) => ({
            text: b,
            options: { bullet: { code: '2022' }, paraSpaceAfter: 10, color: theme.textDark }
          }));
          if (bulletItems.length > 0) {
            slide.addText(bulletItems, {
              x: 0.6,
              y: contentTop,
              w: bulletW,
              h: 5.2,
              fontFace: theme.fontBody,
              fontSize: 15,
              valign: 'top'
            });
          }
          if (spec.takeaway) {
            slide.addShape('roundRect', {
              x: 9.0,
              y: contentTop,
              w: 3.733,
              h: 4.8,
              fill: { color: theme.surfaceTint },
              line: { color: theme.border, width: 1 },
              rectRadius: 0.1
            });
            slide.addShape('rect', {
              x: 9.0,
              y: contentTop,
              w: 0.1,
              h: 4.8,
              fill: { color: theme.accent }
            });
            slide.addText('PUNTO CHIAVE', {
              x: 9.3,
              y: contentTop + 0.25,
              w: 3.2,
              h: 0.35,
              fontFace: theme.fontHeading,
              fontSize: 11,
              bold: true,
              color: theme.secondary
            });
            slide.addText(spec.takeaway, {
              x: 9.3,
              y: contentTop + 0.7,
              w: 3.2,
              h: 3.8,
              fontFace: theme.fontBody,
              fontSize: 14,
              color: theme.textDark,
              valign: 'top'
            });
          }
          break;
        }

        case 'two_column': {
          const cols = [
            { data: spec.leftColumn, x: 0.6 },
            { data: spec.rightColumn, x: 6.86 }
          ];
          for (const col of cols) {
            if (!col.data) continue;
            slide.addShape('roundRect', {
              x: col.x,
              y: contentTop,
              w: 5.87,
              h: 5.15,
              fill: { color: theme.surfaceTint },
              line: { color: theme.border, width: 1 },
              rectRadius: 0.1
            });
            slide.addText(col.data.title, {
              x: col.x + 0.28,
              y: contentTop + 0.22,
              w: 5.3,
              h: 0.45,
              fontFace: theme.fontHeading,
              fontSize: 17,
              bold: true,
              color: theme.primary
            });
            const items = col.data.bullets.map((b) => ({
              text: b,
              options: { bullet: { code: '2022' }, paraSpaceAfter: 8, color: theme.textDark }
            }));
            slide.addText(items, {
              x: col.x + 0.28,
              y: contentTop + 0.8,
              w: 5.3,
              h: 4.1,
              fontFace: theme.fontBody,
              fontSize: 14,
              valign: 'top'
            });
          }
          break;
        }

        case 'kpi_grid': {
          const kpis = (spec.kpis || []).slice(0, 4);
          const count = Math.max(kpis.length, 1);
          const gap = 0.35;
          const cardW = (12.133 - gap * (count - 1)) / count;

          kpis.forEach((kpi, kIdx) => {
            const x = 0.6 + kIdx * (cardW + gap);
            slide.addShape('roundRect', {
              x,
              y: contentTop + 0.3,
              w: cardW,
              h: 3.6,
              fill: { color: theme.surfaceTint },
              line: { color: theme.border, width: 1 },
              rectRadius: 0.12
            });
            slide.addShape('rect', {
              x,
              y: contentTop + 0.3,
              w: cardW,
              h: 0.1,
              fill: { color: theme.secondary }
            });
            slide.addText(kpi.label.toUpperCase(), {
              x: x + 0.25,
              y: contentTop + 0.65,
              w: cardW - 0.5,
              h: 0.5,
              fontFace: theme.fontBody,
              fontSize: 11,
              bold: true,
              color: theme.textMuted
            });
            slide.addText(kpi.value, {
              x: x + 0.25,
              y: contentTop + 1.35,
              w: cardW - 0.5,
              h: 1.1,
              fontFace: theme.fontHeading,
              fontSize: 34,
              bold: true,
              color: theme.primary
            });
            if (kpi.delta) {
              slide.addText(kpi.delta, {
                x: x + 0.25,
                y: contentTop + 2.6,
                w: cardW - 0.5,
                h: 0.6,
                fontFace: theme.fontBody,
                fontSize: 13,
                bold: true,
                color: theme.secondary
              });
            }
          });
          break;
        }

        case 'table': {
          if (spec.table) {
            const tableRows: PptxGenJS.TableRow[] = [
              spec.table.headers.map((h) => ({
                text: h,
                options: {
                  bold: true,
                  color: theme.white,
                  fill: { color: theme.primary },
                  fontFace: theme.fontHeading,
                  fontSize: 12,
                  margin: [6, 8, 6, 8] as [number, number, number, number]
                }
              })),
              ...spec.table.rows.map((r, rIdx) =>
                r.map((c) => ({
                  text: c,
                  options: {
                    color: theme.textDark,
                    fill: { color: rIdx % 2 === 1 ? theme.zebraRow : theme.white },
                    fontFace: theme.fontBody,
                    fontSize: 11,
                    margin: [5, 8, 5, 8] as [number, number, number, number]
                  }
                }))
              )
            ];
            slide.addTable(tableRows, {
              x: 0.6,
              y: contentTop,
              w: 12.133,
              border: { type: 'solid', pt: 0.75, color: theme.border },
              autoPage: false
            });
          }
          break;
        }

        case 'chart': {
          if (spec.chart) {
            const chartTypeMap: Record<string, PptxGenJS.CHART_NAME> = {
              bar: pptx.ChartType.bar,
              line: pptx.ChartType.line,
              pie: pptx.ChartType.pie,
              doughnut: pptx.ChartType.doughnut,
              area: pptx.ChartType.area
            };
            const data = spec.chart.series.map((s) => ({
              name: s.name,
              labels: spec.chart!.labels,
              values: s.values
            }));
            slide.addChart(chartTypeMap[spec.chart.chartType] || pptx.ChartType.bar, data, {
              x: 0.6,
              y: contentTop,
              w: spec.takeaway ? 8.3 : 12.133,
              h: 5.1,
              chartColors: theme.chartPalette,
              showLegend: spec.chart.series.length > 1 || spec.chart.chartType === 'pie' || spec.chart.chartType === 'doughnut',
              legendPos: 'b',
              showValue: true,
              dataLabelFontSize: 10,
              title: spec.chart.title,
              showTitle: Boolean(spec.chart.title)
            });
            if (spec.takeaway) {
              slide.addShape('roundRect', {
                x: 9.2,
                y: contentTop,
                w: 3.533,
                h: 5.1,
                fill: { color: theme.surfaceTint },
                line: { color: theme.border, width: 1 },
                rectRadius: 0.1
              });
              slide.addText('ANALISI', {
                x: 9.45,
                y: contentTop + 0.25,
                w: 3.0,
                h: 0.35,
                fontFace: theme.fontHeading,
                fontSize: 11,
                bold: true,
                color: theme.secondary
              });
              slide.addText(spec.takeaway, {
                x: 9.45,
                y: contentTop + 0.7,
                w: 3.0,
                h: 4.1,
                fontFace: theme.fontBody,
                fontSize: 13,
                color: theme.textDark,
                valign: 'top'
              });
            }
          }
          break;
        }

        case 'timeline': {
          const milestones = (spec.milestones || []).slice(0, 5);
          const count = Math.max(milestones.length, 1);
          const gap = 0.25;
          const cardW = (12.133 - gap * (count - 1)) / count;

          // Connecting horizontal bar
          slide.addShape('rect', {
            x: 0.6,
            y: contentTop + 0.55,
            w: 12.133,
            h: 0.06,
            fill: { color: theme.border }
          });

          milestones.forEach((m, mIdx) => {
            const x = 0.6 + mIdx * (cardW + gap);
            slide.addShape('ellipse', {
              x: x + cardW / 2 - 0.18,
              y: contentTop + 0.4,
              w: 0.36,
              h: 0.36,
              fill: { color: theme.accent }
            });
            slide.addShape('roundRect', {
              x,
              y: contentTop + 1.05,
              w: cardW,
              h: 3.8,
              fill: { color: theme.surfaceTint },
              line: { color: theme.border, width: 1 },
              rectRadius: 0.1
            });
            slide.addText(m.date, {
              x: x + 0.16,
              y: contentTop + 1.2,
              w: cardW - 0.32,
              h: 0.35,
              fontFace: theme.fontBody,
              fontSize: 11,
              bold: true,
              color: theme.secondary
            });
            slide.addText(m.title, {
              x: x + 0.16,
              y: contentTop + 1.6,
              w: cardW - 0.32,
              h: 0.65,
              fontFace: theme.fontHeading,
              fontSize: 14,
              bold: true,
              color: theme.primary
            });
            if (m.description) {
              slide.addText(m.description, {
                x: x + 0.16,
                y: contentTop + 2.35,
                w: cardW - 0.32,
                h: 2.2,
                fontFace: theme.fontBody,
                fontSize: 11.5,
                color: theme.textMuted,
                valign: 'top'
              });
            }
          });
          break;
        }

        case 'quote': {
          if (spec.quote) {
            slide.addShape('roundRect', {
              x: 1.0,
              y: contentTop + 0.6,
              w: 11.333,
              h: 3.6,
              fill: { color: theme.surfaceTint },
              line: { color: theme.border, width: 1 },
              rectRadius: 0.12
            });
            slide.addShape('rect', {
              x: 1.0,
              y: contentTop + 0.6,
              w: 0.14,
              h: 3.6,
              fill: { color: theme.accent }
            });
            slide.addText(`“${spec.quote.text}”`, {
              x: 1.5,
              y: contentTop + 0.95,
              w: 10.4,
              h: 2.2,
              fontFace: theme.fontHeading,
              fontSize: 22,
              italic: true,
              color: theme.primary,
              valign: 'middle'
            });
            if (spec.quote.author) {
              slide.addText(`— ${spec.quote.author}`, {
                x: 1.5,
                y: contentTop + 3.35,
                w: 10.4,
                h: 0.5,
                fontFace: theme.fontBody,
                fontSize: 14,
                bold: true,
                color: theme.textMuted
              });
            }
          }
          break;
        }
      }
    }

    slidesPreview.push({
      index: idx,
      title: spec.title,
      subtitle: spec.subtitle,
      layout: spec.layout,
      html: renderSlidePreviewHtml(spec, idx, totalSlides, input.title, theme),
      notes: spec.notes
    });
  });

  await pptx.writeFile({ fileName: filePath });
  const stat = fs.statSync(filePath);
  return { filePath, fileSize: stat.size, slidesPreview };
}

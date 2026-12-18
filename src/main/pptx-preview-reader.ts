import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import type { PptxPreviewSlide } from '@shared/types';

const SLIDE_W = 720;
const SLIDE_H = 405;
const DEFAULT_CX = 12192000; // 13.333 in (16:9 widescreen)
const DEFAULT_CY = 6858000;  // 7.5 in
const EMU_PER_PT = 12700;

interface ThemeColors {
  [key: string]: string;
}

interface RelMap {
  [rId: string]: string;
}

interface TransformBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)')`);
  const m = tag.match(re);
  return m ? (m[1] ?? m[2]) : undefined;
}

/**
 * Extracts all balanced occurrences of <tagName ...>...</tagName> (handling nesting of same tag).
 */
function extractTagBlocks(xml: string, tagName: string): string[] {
  const results: string[] = [];
  const openRe = new RegExp(`<${tagName}(?:\\s[^>]*)?>`, 'g');
  const closeToken = `</${tagName}>`;
  let match: RegExpExecArray | null;

  while ((match = openRe.exec(xml)) !== null) {
    const startIdx = match.index;
    const openTag = match[0];
    if (openTag.endsWith('/>')) {
      results.push(openTag);
      continue;
    }

    let depth = 1;
    let cursor = startIdx + openTag.length;
    const nextTokenRe = new RegExp(`<(\\/?)${tagName}(?:\\s[^>]*)?>`, 'g');
    nextTokenRe.lastIndex = cursor;

    let innerMatch: RegExpExecArray | null;
    while (depth > 0 && (innerMatch = nextTokenRe.exec(xml)) !== null) {
      if (innerMatch[1] === '/') {
        depth--;
        if (depth === 0) {
          const endIdx = innerMatch.index + innerMatch[0].length;
          results.push(xml.slice(startIdx, endIdx));
          openRe.lastIndex = endIdx;
          break;
        }
      } else if (!innerMatch[0].endsWith('/>')) {
        depth++;
      }
    }

    if (depth > 0) {
      const fallbackEnd = xml.indexOf(closeToken, cursor);
      if (fallbackEnd !== -1) {
        const endIdx = fallbackEnd + closeToken.length;
        results.push(xml.slice(startIdx, endIdx));
        openRe.lastIndex = endIdx;
      }
    }
  }
  return results;
}

function extractFirstBlock(xml: string, tagName: string): string | null {
  const blocks = extractTagBlocks(xml, tagName);
  return blocks[0] ?? null;
}

function parseRels(xml: string): RelMap {
  const map: RelMap = {};
  const re = /<Relationship\s+[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const id = getAttr(m[0], 'Id');
    const target = getAttr(m[0], 'Target');
    if (id && target) {
      map[id] = target;
    }
  }
  return map;
}

function resolveZipTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  return path.posix.normalize(path.posix.join(baseDir, target));
}

function parseThemeColors(themeXml: string): ThemeColors {
  const colors: ThemeColors = {
    dk1: '#111827',
    lt1: '#FFFFFF',
    dk2: '#1F2937',
    lt2: '#F3F4F6',
    accent1: '#2563EB',
    accent2: '#D97757',
    accent3: '#10B981',
    accent4: '#F59E0B',
    accent5: '#6366F1',
    accent6: '#EC4899',
    tx1: '#111827',
    bg1: '#FFFFFF',
    tx2: '#374151',
    bg2: '#F9FAFB'
  };

  const clrScheme = extractFirstBlock(themeXml, 'a:clrScheme');
  if (!clrScheme) return colors;

  const keys = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
  for (const key of keys) {
    const block = extractFirstBlock(clrScheme, `a:${key}`);
    if (!block) continue;
    const srgb = block.match(/<a:srgbClr\s+[^>]*val=["']([0-9A-Fa-f]{6})["']/);
    const sys = block.match(/<a:sysClr\s+[^>]*lastClr=["']([0-9A-Fa-f]{6})["']/);
    const hex = srgb?.[1] || sys?.[1];
    if (hex) {
      colors[key] = `#${hex}`;
    }
  }
  colors.tx1 = colors.dk1;
  colors.bg1 = colors.lt1;
  colors.tx2 = colors.dk2;
  colors.bg2 = colors.lt2;
  return colors;
}

function applyAlpha(hex: string, alphaFrac?: number): string {
  if (alphaFrac === undefined || alphaFrac >= 0.995) return hex;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alphaFrac)).toFixed(2)})`;
}

function parseColorFromBlock(block: string, theme: ThemeColors): string | null {
  const srgbMatch = block.match(/<a:srgbClr\s+[^>]*>/);
  let hex: string | null = null;
  let colorNode = '';

  if (srgbMatch) {
    const val = getAttr(srgbMatch[0], 'val');
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
      hex = `#${val}`;
      colorNode = extractFirstBlock(block, 'a:srgbClr') || srgbMatch[0];
    }
  } else {
    const schemeMatch = block.match(/<a:schemeClr\s+[^>]*>/);
    if (schemeMatch) {
      const val = getAttr(schemeMatch[0], 'val');
      if (val && theme[val]) {
        hex = theme[val];
        colorNode = extractFirstBlock(block, 'a:schemeClr') || schemeMatch[0];
      }
    }
  }

  if (!hex) return null;

  const alphaMatch = colorNode.match(/<a:alpha\s+[^>]*val=["'](\d+)["']/);
  const alphaFrac = alphaMatch ? parseInt(alphaMatch[1], 10) / 100000 : undefined;
  return applyAlpha(hex, alphaFrac);
}

function parseDirectFillCss(containerXml: string, theme: ThemeColors): string | null {
  if (!containerXml || /<a:noFill\s*\/>/.test(containerXml)) return null;

  const solid = extractFirstBlock(containerXml, 'a:solidFill');
  if (solid) {
    return parseColorFromBlock(solid, theme);
  }

  const grad = extractFirstBlock(containerXml, 'a:gradFill');
  if (grad) {
    const gsBlocks = extractTagBlocks(grad, 'a:gs');
    const stops: { pos: number; color: string }[] = [];
    for (const gs of gsBlocks) {
      const posAttr = getAttr(gs.match(/<a:gs[^>]*>/)?.[0] || '', 'pos');
      const pos = posAttr ? Math.round(parseInt(posAttr, 10) / 1000) : 0;
      const color = parseColorFromBlock(gs, theme);
      if (color) stops.push({ pos, color });
    }
    if (stops.length >= 2) {
      stops.sort((a, b) => a.pos - b.pos);
      const linMatch = grad.match(/<a:lin\s+[^>]*>/);
      const angAttr = linMatch ? getAttr(linMatch[0], 'ang') : undefined;
      const deg = angAttr ? Math.round(parseInt(angAttr, 10) / 60000) + 90 : 135;
      return `linear-gradient(${deg}deg, ${stops.map((s) => `${s.color} ${s.pos}%`).join(', ')})`;
    }
    if (stops.length === 1) return stops[0].color;
  }

  return null;
}

function parseFillCss(containerXml: string, theme: ThemeColors): string | null {
  // Strip <a:ln> so shape fill never accidentally reads border line color
  const withoutLn = containerXml.replace(/<a:ln(?:\s[^>]*)?>[\s\S]*?<\/a:ln>/g, '');
  return parseDirectFillCss(withoutLn, theme);
}

function parseDashArray(lnXml: string): string | undefined {
  const dashTag = lnXml.match(/<a:prstDash\s+[^>]*>/)?.[0];
  if (!dashTag) return undefined;
  const val = getAttr(dashTag, 'val') || '';
  if (val === 'dot' || val === 'sysDot') return '2,3';
  if (val === 'dash' || val === 'sysDash') return '6,4';
  if (val === 'lgDash') return '10,4';
  if (val === 'dashDot' || val === 'sysDashDot') return '6,3,2,3';
  if (val === 'lgDashDot') return '10,3,2,3';
  return undefined;
}

function parseBorderCss(spPrXml: string, theme: ThemeColors, scaleY: number): string | null {
  const ln = extractFirstBlock(spPrXml, 'a:ln');
  if (!ln || /<a:noFill\s*\/>/.test(ln)) return null;
  const color = parseDirectFillCss(ln, theme);
  if (!color) return null;
  const lnTag = ln.match(/<a:ln[^>]*>/)?.[0] || '';
  const wAttr = getAttr(lnTag, 'w');
  const px = wAttr ? Math.max(0.75, parseInt(wAttr, 10) * scaleY) : 1;
  const dash = parseDashArray(ln);
  const style = dash ? (dash.startsWith('2,') ? 'dotted' : 'dashed') : 'solid';
  return `${px.toFixed(1)}px ${style} ${color}`;
}

function parseXfrmTransformCss(xml: string): string {
  const xfrm = extractFirstBlock(xml, 'a:xfrm') || extractFirstBlock(xml, 'p:xfrm');
  if (!xfrm) return '';
  const openTag = xfrm.match(/<(?:a|p):xfrm[^>]*>/)?.[0] || '';
  const parts: string[] = [];
  const rotAttr = getAttr(openTag, 'rot');
  if (rotAttr) {
    const deg = parseInt(rotAttr, 10) / 60000;
    if (Number.isFinite(deg) && Math.abs(deg) > 0.1) {
      parts.push(`rotate(${deg.toFixed(1)}deg)`);
    }
  }
  if (getAttr(openTag, 'flipH') === '1') parts.push('scaleX(-1)');
  if (getAttr(openTag, 'flipV') === '1') parts.push('scaleY(-1)');
  return parts.length > 0 ? `transform:${parts.join(' ')}` : '';
}

function parseXfrm(xml: string, scaleX: number, scaleY: number): TransformBox | null {
  const xfrm = extractFirstBlock(xml, 'a:xfrm') || extractFirstBlock(xml, 'p:xfrm');
  if (!xfrm) return null;
  const offTag = xfrm.match(/<a:off\s+[^>]*>/)?.[0];
  const extTag = xfrm.match(/<a:ext\s+[^>]*>/)?.[0];
  if (!offTag || !extTag) return null;

  const x = parseInt(getAttr(offTag, 'x') || '0', 10) * scaleX;
  const y = parseInt(getAttr(offTag, 'y') || '0', 10) * scaleY;
  const w = parseInt(getAttr(extTag, 'cx') || '0', 10) * scaleX;
  const h = parseInt(getAttr(extTag, 'cy') || '0', 10) * scaleY;
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

function guessImageMime(zipPath: string): string {
  const ext = path.posix.extname(zipPath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.bmp') return 'image/bmp';
  return 'image/png';
}

function isDarkHex(colorCss: string | null): boolean {
  if (!colorCss) return false;
  const m = colorCss.match(/#([0-9A-Fa-f]{6})/);
  if (!m) return false;
  const hex = m[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

function renderTextBody(
  txBodyXml: string,
  theme: ThemeColors,
  scaleX: number,
  scaleY: number,
  fallbackColor: string,
  extractedTexts: string[],
  options?: { compact?: boolean }
): string {
  const compact = Boolean(options?.compact);
  const bodyPrTag = txBodyXml.match(/<a:bodyPr[^>]*>/)?.[0] || '';
  const anchor = getAttr(bodyPrTag, 'anchor');
  const justify = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';

  const lIns = getAttr(bodyPrTag, 'lIns');
  const rIns = getAttr(bodyPrTag, 'rIns');
  const tIns = getAttr(bodyPrTag, 'tIns');
  const bIns = getAttr(bodyPrTag, 'bIns');
  const padL = lIns !== undefined ? Math.max(0, parseInt(lIns, 10) * scaleX) : compact ? 2 : 3;
  const padR = rIns !== undefined ? Math.max(0, parseInt(rIns, 10) * scaleX) : compact ? 2 : 3;
  const padT = tIns !== undefined ? Math.max(0, parseInt(tIns, 10) * scaleY) : compact ? 0 : 1;
  const padB = bIns !== undefined ? Math.max(0, parseInt(bIns, 10) * scaleY) : compact ? 0 : 1;

  const paragraphs = extractTagBlocks(txBodyXml, 'a:p');
  if (paragraphs.length === 0) return '';

  const pHtmlParts: string[] = [];
  let autoNumCounter = 1;

  for (const pXml of paragraphs) {
    const pPr = extractFirstBlock(pXml, 'a:pPr') || '';
    const pPrTag = pPr.match(/<a:pPr[^>]*>/)?.[0] || '';
    const algn = getAttr(pPrTag, 'algn');
    const textAlign =
      algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left';

    const lvlAttr = getAttr(pPrTag, 'lvl');
    const lvl = lvlAttr ? parseInt(lvlAttr, 10) : 0;
    const indentPx = lvl * 12;

    const spcAftBlock = extractFirstBlock(pPr, 'a:spcAft') || '';
    const spcAftPts = spcAftBlock.match(/<a:spcPts\s+[^>]*val="(\d+)"/)?.[1];
    const marginBottomPx = spcAftPts
      ? Math.min(8, (parseInt(spcAftPts, 10) / 100) * EMU_PER_PT * scaleY)
      : compact
        ? 0
        : 0.5;

    const buCharMatch = pPr.match(/<a:buChar\s+[^>]*char=["']([^"']*)["']/);
    const hasAutoNum = /<a:buAutoNum/.test(pPr);
    const hasBuNone = /<a:buNone/.test(pPr);

    const defRPr = extractFirstBlock(pPr, 'a:defRPr') || '';
    // Collect runs, fields, and soft line breaks in document order
    const tokenRe = /<a:(r|fld|br)(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:\1>)/g;
    const orderedTokens: string[] = [];
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(pXml)) !== null) {
      orderedTokens.push(tm[0]);
    }

    if (orderedTokens.length === 0) {
      if (!compact) pHtmlParts.push('<div style="height:3px;font-size:0;line-height:0;"></div>');
      continue;
    }

    let bulletPrefix = '';
    if (!hasBuNone) {
      if (buCharMatch) {
        bulletPrefix = `${escapeHtml(decodeXmlEntities(buCharMatch[1]))} `;
      } else if (hasAutoNum) {
        bulletPrefix = `${autoNumCounter++}. `;
      }
    }

    const runSpans: string[] = [];
    let pPlainText = '';
    let pMaxFontPx = 0;

    for (const rXml of orderedTokens) {
      if (/^<a:br[\s/>]/.test(rXml)) {
        runSpans.push('<br />');
        continue;
      }
      const tMatch = rXml.match(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/);
      if (!tMatch) continue;
      const rawText = decodeXmlEntities(tMatch[1]);
      if (!rawText) continue;
      pPlainText += rawText;

      const rPr = extractFirstBlock(rXml, 'a:rPr') || defRPr;
      const rPrTag = rPr.match(/<a:(?:rPr|defRPr)[^>]*>/)?.[0] || '';

      const szAttr = getAttr(rPrTag, 'sz');
      const pt = szAttr ? parseInt(szAttr, 10) / 100 : 14;
      const fontPx = Math.max(4, pt * EMU_PER_PT * scaleY);
      if (fontPx > pMaxFontPx) pMaxFontPx = fontPx;

      const isBold = getAttr(rPrTag, 'b') === '1' || getAttr(rPrTag, 'b') === 'true';
      const isItalic = getAttr(rPrTag, 'i') === '1' || getAttr(rPrTag, 'i') === 'true';
      const isUnderline = getAttr(rPrTag, 'u') && getAttr(rPrTag, 'u') !== 'none';

      const color = parseFillCss(rPr, theme) || fallbackColor;
      const latinTag = rPr.match(/<a:latin\s+[^>]*>/)?.[0];
      const typeface = latinTag ? getAttr(latinTag, 'typeface') : undefined;
      const fontFamily =
        typeface && !typeface.startsWith('+')
          ? `'${typeface.replace(/'/g, '')}', system-ui, -apple-system, sans-serif`
          : `system-ui, -apple-system, 'Segoe UI', sans-serif`;

      const style = [
        `font-size:${fontPx.toFixed(2)}px`,
        `color:${color}`,
        `font-family:${fontFamily}`,
        isBold ? 'font-weight:700' : 'font-weight:400',
        isItalic ? 'font-style:italic' : '',
        isUnderline ? 'text-decoration:underline' : ''
      ]
        .filter(Boolean)
        .join(';');

      runSpans.push(`<span style="${style}">${escapeHtml(rawText)}</span>`);
    }

    if (pPlainText.trim()) {
      extractedTexts.push(pPlainText.trim());
    }

    if (runSpans.length > 0) {
      const pFontPx = pMaxFontPx > 0 ? pMaxFontPx : Math.max(4, 14 * EMU_PER_PT * scaleY);
      const bulletHtml = bulletPrefix
        ? `<span style="font-size:${pFontPx.toFixed(2)}px;color:${fallbackColor};opacity:0.85;margin-right:2px;">${bulletPrefix}</span>`
        : '';
      const lineHeight = compact ? '1.12' : '1.15';
      pHtmlParts.push(
        `<div style="font-size:${pFontPx.toFixed(2)}px;text-align:${textAlign};padding-left:${indentPx}px;line-height:${lineHeight};margin-bottom:${marginBottomPx.toFixed(1)}px;word-break:break-word;">${bulletHtml}${runSpans.join('')}</div>`
      );
    }
  }

  if (pHtmlParts.length === 0) return '';

  return `<div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:${justify};padding:${padT.toFixed(1)}px ${padR.toFixed(1)}px ${padB.toFixed(1)}px ${padL.toFixed(1)}px;box-sizing:border-box;overflow:visible;">${pHtmlParts.join('')}</div>`;
}

function renderTable(
  graphicXml: string,
  box: TransformBox,
  theme: ThemeColors,
  scaleX: number,
  scaleY: number,
  fallbackColor: string,
  extractedTexts: string[]
): string {
  const tbl = extractFirstBlock(graphicXml, 'a:tbl');
  if (!tbl) return '';
  const rows = extractTagBlocks(tbl, 'a:tr');
  if (rows.length === 0) return '';

  // Honor OOXML column widths (<a:tblGrid><a:gridCol w="..."/></a:tblGrid>)
  const tblGrid = extractFirstBlock(tbl, 'a:tblGrid') || '';
  const gridCols: number[] = [];
  const colRe = /<a:gridCol\s+[^>]*>/g;
  let cm: RegExpExecArray | null;
  while ((cm = colRe.exec(tblGrid)) !== null) {
    const w = parseInt(getAttr(cm[0], 'w') || '0', 10);
    if (w > 0) gridCols.push(w);
  }
  const totalGridW = gridCols.reduce((a, b) => a + b, 0);
  const colgroupHtml =
    totalGridW > 0
      ? `<colgroup>${gridCols
          .map((w) => `<col style="width:${((w / totalGridW) * 100).toFixed(2)}%;" />`)
          .join('')}</colgroup>`
      : '';

  const trParts: string[] = [];
  for (const rowXml of rows) {
    const rowOpen = rowXml.match(/<a:tr[^>]*>/)?.[0] || '';
    const rowHAttr = getAttr(rowOpen, 'h');
    const rowHPx = rowHAttr ? Math.max(10, parseInt(rowHAttr, 10) * scaleY) : 0;

    const cells = extractTagBlocks(rowXml, 'a:tc');
    const tdParts: string[] = [];
    for (const cellXml of cells) {
      const cellOpen = cellXml.match(/<a:tc[^>]*>/)?.[0] || '';
      if (getAttr(cellOpen, 'hMerge') === '1' || getAttr(cellOpen, 'vMerge') === '1') {
        continue;
      }
      const gridSpan = parseInt(getAttr(cellOpen, 'gridSpan') || '1', 10);
      const rowSpan = parseInt(getAttr(cellOpen, 'rowSpan') || '1', 10);
      const spanAttrs = [
        gridSpan > 1 ? `colspan="${gridSpan}"` : '',
        rowSpan > 1 ? `rowspan="${rowSpan}"` : ''
      ]
        .filter(Boolean)
        .join(' ');

      const tcPr = extractFirstBlock(cellXml, 'a:tcPr') || '';
      const tcPrTag = tcPr.match(/<a:tcPr[^>]*>/)?.[0] || '';
      const vAnchor = getAttr(tcPrTag, 'anchor');
      const vAlign = vAnchor === 't' ? 'top' : vAnchor === 'b' ? 'bottom' : 'middle';

      const marL = getAttr(tcPrTag, 'marL');
      const marR = getAttr(tcPrTag, 'marR');
      const marT = getAttr(tcPrTag, 'marT');
      const marB = getAttr(tcPrTag, 'marB');
      const padL = marL !== undefined ? Math.max(0, parseInt(marL, 10) * scaleX) : 2;
      const padR = marR !== undefined ? Math.max(0, parseInt(marR, 10) * scaleX) : 2;
      const padT = marT !== undefined ? Math.max(0, parseInt(marT, 10) * scaleY) : 0.5;
      const padB = marB !== undefined ? Math.max(0, parseInt(marB, 10) * scaleY) : 0.5;

      const bg = parseFillCss(tcPr, theme);
      const cellFallback = bg ? (isDarkHex(bg) ? '#FFFFFF' : '#111827') : fallbackColor;
      const txBody = extractFirstBlock(cellXml, 'a:txBody') || '';
      const inner = renderTextBody(txBody, theme, scaleX, scaleY, cellFallback, extractedTexts, {
        compact: true
      });
      tdParts.push(
        `<td ${spanAttrs} style="border:1px solid rgba(148,163,184,0.28);padding:${padT.toFixed(1)}px ${padR.toFixed(1)}px ${padB.toFixed(1)}px ${padL.toFixed(1)}px;vertical-align:${vAlign};${bg ? `background:${bg};` : ''}">${inner}</td>`
      );
    }
    trParts.push(`<tr${rowHPx > 0 ? ` style="height:${rowHPx.toFixed(1)}px;"` : ''}>${tdParts.join('')}</tr>`);
  }

  return `<div style="position:absolute;left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;min-height:${box.h.toFixed(1)}px;overflow:visible;box-sizing:border-box;"><table style="width:100%;height:100%;border-collapse:collapse;table-layout:fixed;">${colgroupHtml}${trParts.join('')}</table></div>`;
}

interface ParsedChartSeries {
  name: string;
  color: string;
  lineWidth: number;
  dashArray?: string;
  noLine: boolean;
  markerSymbol: string;
  markerFill: string;
  markerStroke: string;
  values: (number | null)[];
  xValues?: (number | null)[];
  showVal: boolean;
  decimals: number;
  labelPositions: Map<number, string>;
}

function ensureHexColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('#') || trimmed.startsWith('rgb') || trimmed.startsWith('hsl')) {
    return trimmed.replace(/^#+/, '#');
  }
  return `#${trimmed}`;
}

function getValAttr(xml: string, tagName: string): string | undefined {
  const m = xml.match(new RegExp(`<${tagName}\\s+[^>]*val="([^"]*)"[^>]*/?>`));
  return m ? decodeXmlEntities(m[1]) : undefined;
}

function parseIndexedStrings(blockXml: string): Map<number, string> {
  const map = new Map<number, string>();
  const pts = extractTagBlocks(blockXml, 'c:pt');
  for (const pt of pts) {
    const open = pt.match(/<c:pt\s+[^>]*>/)?.[0] || '';
    const idx = parseInt(getAttr(open, 'idx') || '-1', 10);
    const vMatch = pt.match(/<c:v>([\s\S]*?)<\/c:v>/);
    if (idx >= 0 && vMatch) {
      map.set(idx, decodeXmlEntities(vMatch[1]));
    }
  }
  return map;
}

function formatChartVal(val: number, decimals: number): string {
  if (!Number.isFinite(val)) return '';
  if (decimals >= 0) return val.toFixed(decimals);
  return Math.abs(val) >= 100 ? Math.round(val).toString() : Number(val.toFixed(1)).toString();
}

function parseDecimalsFromFmt(fmt?: string): number {
  if (!fmt) return -1;
  const m = fmt.match(/\.([0#]+)/);
  if (m) return m[1].length;
  if (/^0+$/.test(fmt.trim())) return 0;
  return -1;
}

function renderMarkerSvg(symbol: string, cx: number, cy: number, r: number, fill: string, stroke: string): string {
  if (symbol === 'none') return '';
  if (symbol === 'diamond') {
    const d = r * 1.25;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + d).toFixed(1)} ${(cx - d).toFixed(1)},${cy.toFixed(1)}`;
    return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
  }
  if (symbol === 'square') {
    return `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
  }
  if (symbol === 'triangle') {
    const d = r * 1.2;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d).toFixed(1)},${(cy + d * 0.85).toFixed(1)} ${(cx - d).toFixed(1)},${(cy + d * 0.85).toFixed(1)}`;
    return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
  }
  return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
}

async function renderChart(
  graphicXml: string,
  box: TransformBox,
  zip: JSZip,
  slideRels: RelMap,
  slideDir: string,
  theme: ThemeColors,
  slideIsDark: boolean,
  extractedTexts: string[]
): Promise<string> {
  const chartTag = graphicXml.match(/<c:chart\s+[^>]*>/)?.[0];
  if (!chartTag) return '';
  const rId = getAttr(chartTag, 'r:id');
  if (!rId || !slideRels[rId]) return '';

  const chartPath = resolveZipTarget(slideDir, slideRels[rId]);
  const chartFile = zip.file(chartPath);
  if (!chartFile) return '';
  const chartXml = await chartFile.async('string');

  const plotArea = extractFirstBlock(chartXml, 'c:plotArea');
  if (!plotArea) return '';

  const lineBlock = extractFirstBlock(plotArea, 'c:lineChart');
  const barBlock = extractFirstBlock(plotArea, 'c:barChart');
  const areaBlock = extractFirstBlock(plotArea, 'c:areaChart');
  const scatterBlock = extractFirstBlock(plotArea, 'c:scatterChart');
  const radarBlock = extractFirstBlock(plotArea, 'c:radarChart');
  const pieBlock = extractFirstBlock(plotArea, 'c:pieChart') || extractFirstBlock(plotArea, 'c:doughnutChart');
  const isDoughnut = Boolean(extractFirstBlock(plotArea, 'c:doughnutChart'));

  const chartType: 'line' | 'bar' | 'area' | 'pie' | 'scatter' | 'radar' | null = lineBlock
    ? 'line'
    : barBlock
      ? 'bar'
      : areaBlock
        ? 'area'
        : scatterBlock
          ? 'scatter'
          : radarBlock
            ? 'radar'
            : pieBlock
              ? 'pie'
              : null;
  const chartBody = lineBlock || barBlock || areaBlock || scatterBlock || radarBlock || pieBlock;
  if (!chartType || !chartBody) return '';

  const defaultPalette = [
    ensureHexColor(theme.accent1, '#0F766E'),
    ensureHexColor(theme.accent2, '#2563EB'),
    ensureHexColor(theme.accent3, '#D97706'),
    ensureHexColor(theme.accent4, '#7C3AED'),
    ensureHexColor(theme.accent5, '#DC2626'),
    ensureHexColor(theme.accent6, '#0891B2')
  ];

  // Extract categories and series
  const serBlocks = extractTagBlocks(chartBody, 'c:ser');
  if (serBlocks.length === 0) return '';

  let catCount = 0;
  const catMap = new Map<number, string>();
  const seriesList: ParsedChartSeries[] = [];

  for (let sIdx = 0; sIdx < serBlocks.length; sIdx++) {
    const ser = serBlocks[sIdx];
    const txBlock = extractFirstBlock(ser, 'c:tx') || '';
    const txVal = txBlock.match(/<c:v>([\s\S]*?)<\/c:v>/)?.[1];
    const serName = txVal ? decodeXmlEntities(txVal) : `Serie ${sIdx + 1}`;
    if (serName) extractedTexts.push(serName);

    const catBlock = extractFirstBlock(ser, 'c:cat') || '';
    const ptCountAttr = getValAttr(catBlock, 'c:ptCount');
    if (ptCountAttr) catCount = Math.max(catCount, parseInt(ptCountAttr, 10) || 0);
    const localCats = parseIndexedStrings(catBlock);
    for (const [k, v] of localCats) {
      if (!catMap.has(k)) catMap.set(k, v);
      catCount = Math.max(catCount, k + 1);
    }

    const valBlock = extractFirstBlock(ser, 'c:val') || extractFirstBlock(ser, 'c:yVal') || '';
    const xValBlock = extractFirstBlock(ser, 'c:xVal') || '';
    const valPtCount = parseInt(getValAttr(valBlock, 'c:ptCount') || '0', 10);
    if (valPtCount > catCount) catCount = valPtCount;
    const rawVals = parseIndexedStrings(valBlock);
    const rawXVals = xValBlock ? parseIndexedStrings(xValBlock) : new Map<number, string>();
    for (const k of rawVals.keys()) {
      catCount = Math.max(catCount, k + 1);
    }

    // Series color & line width from <c:spPr> (use parseDirectFillCss on <a:ln> so it isn't stripped!)
    const serSpPr = extractFirstBlock(ser, 'c:spPr') || '';
    const lnBlock = extractFirstBlock(serSpPr, 'a:ln') || '';
    const noLine = Boolean(lnBlock && /<a:noFill\s*\/>/.test(lnBlock));
    const lnOpen = lnBlock.match(/<a:ln[^>]*>/)?.[0] || '';
    const lnWEmu = parseInt(getAttr(lnOpen, 'w') || '0', 10);
    const lineWidth = lnWEmu > 0 ? Math.max(1.2, Math.min(4.5, (lnWEmu / EMU_PER_PT) * 0.85)) : 2.2;
    const dashArray = parseDashArray(lnBlock);
    const serColor = ensureHexColor(
      parseDirectFillCss(lnBlock, theme) || parseFillCss(serSpPr, theme) || undefined,
      defaultPalette[sIdx % defaultPalette.length]
    );

    // Marker config
    const markerBlock = extractFirstBlock(ser, 'c:marker') || '';
    const markerSymbol =
      getValAttr(markerBlock, 'c:symbol') || (chartType === 'line' || chartType === 'scatter' ? 'circle' : 'none');
    const markerSpPr = extractFirstBlock(markerBlock, 'c:spPr') || '';
    const markerLn = extractFirstBlock(markerSpPr, 'a:ln') || '';
    const markerFill = ensureHexColor(parseFillCss(markerSpPr, theme) || undefined, serColor);
    const markerStroke = ensureHexColor(parseDirectFillCss(markerLn, theme) || undefined, '#FFFFFF');

    // Data labels
    const dLblsBlock = extractFirstBlock(ser, 'c:dLbls') || extractFirstBlock(chartBody, 'c:dLbls') || '';
    const showVal = getValAttr(dLblsBlock, 'c:showVal') === '1';
    const dLblFmtTag = dLblsBlock.match(/<c:numFmt\s+[^>]*>/)?.[0] || '';
    const decimals = parseDecimalsFromFmt(getAttr(dLblFmtTag, 'formatCode'));
    const labelPositions = new Map<number, string>();
    for (const dLbl of extractTagBlocks(dLblsBlock, 'c:dLbl')) {
      const idxStr = getValAttr(dLbl, 'c:idx');
      const pos = getValAttr(dLbl, 'c:dLblPos');
      if (idxStr !== undefined && pos) {
        labelPositions.set(parseInt(idxStr, 10), pos);
      }
    }

    const values: (number | null)[] = [];
    const xValues: (number | null)[] = [];
    const maxLen = Math.max(catCount, valPtCount);
    for (let i = 0; i < maxLen; i++) {
      const s = rawVals.get(i);
      const n = s !== undefined ? parseFloat(s) : NaN;
      values.push(Number.isFinite(n) ? n : null);
      if (xValBlock) {
        const xs = rawXVals.get(i);
        const xn = xs !== undefined ? parseFloat(xs) : NaN;
        xValues.push(Number.isFinite(xn) ? xn : null);
      }
    }

    seriesList.push({
      name: serName,
      color: serColor,
      lineWidth,
      dashArray,
      noLine,
      markerSymbol,
      markerFill,
      markerStroke,
      values,
      xValues: xValBlock ? xValues : undefined,
      showVal,
      decimals,
      labelPositions
    });
  }

  // Normalize all series lengths to catCount
  const categories: string[] = [];
  for (let i = 0; i < catCount; i++) {
    categories.push(catMap.get(i) ?? String(i + 1));
  }
  for (const s of seriesList) {
    while (s.values.length < catCount) s.values.push(null);
  }

  const w = Math.max(40, box.w);
  const h = Math.max(40, box.h);
  const axisTextColor = slideIsDark ? '#CBD5E1' : '#64748B';
  const catTextColor = slideIsDark ? '#F1F5F9' : '#0F172A';
  const gridColor = slideIsDark ? 'rgba(148,163,184,0.22)' : '#E2E8F0';
  const axisLineColor = slideIsDark ? 'rgba(148,163,184,0.4)' : '#CBD5E1';

  // Optional chart title
  const titleBlock = extractFirstBlock(chartXml, 'c:title');
  const autoTitleDeleted = getValAttr(chartXml, 'c:autoTitleDeleted') === '1';
  let chartTitle = '';
  if (titleBlock && !autoTitleDeleted) {
    const tMatches = [...titleBlock.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)];
    chartTitle = tMatches.map((m) => decodeXmlEntities(m[1])).join('').trim();
  }

  // Optional legend
  const hasLegend = Boolean(extractFirstBlock(chartXml, 'c:legend'));

  const svgParts: string[] = [];
  const titleOffset = chartTitle ? 18 : 0;
  const legendOffset = hasLegend ? 16 : 0;

  if (chartTitle) {
    svgParts.push(
      `<text x="${(w / 2).toFixed(1)}" y="13" text-anchor="middle" font-size="10" font-weight="700" fill="${catTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(chartTitle)}</text>`
    );
  }

  if (chartType === 'pie') {
    const s0 = seriesList[0];
    const nums = s0.values.map((v) => (v && v > 0 ? v : 0));
    const total = nums.reduce((a, b) => a + b, 0) || 1;
    const cx = w / 2;
    const cy = titleOffset + (h - titleOffset - legendOffset) / 2;
    const radius = Math.max(12, Math.min(w, h - titleOffset - legendOffset) * 0.38);
    let angle = -Math.PI / 2;
    for (let i = 0; i < nums.length; i++) {
      const frac = nums[i] / total;
      if (frac <= 0) continue;
      const nextAngle = angle + frac * Math.PI * 2;
      const x1 = cx + radius * Math.cos(angle);
      const y1 = cy + radius * Math.sin(angle);
      const x2 = cx + radius * Math.cos(nextAngle);
      const y2 = cy + radius * Math.sin(nextAngle);
      const largeArc = frac > 0.5 ? 1 : 0;
      const sliceColor = defaultPalette[i % defaultPalette.length];
      svgParts.push(
        `<path d="M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${sliceColor}" stroke="#FFFFFF" stroke-width="1" />`
      );
      angle = nextAngle;
    }
    if (isDoughnut) {
      svgParts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(radius * 0.52).toFixed(1)}" fill="${slideIsDark ? '#0F172A' : '#FFFFFF'}" />`
      );
    }
  } else if (chartType === 'radar') {
    const cx = w / 2;
    const cy = titleOffset + (h - titleOffset - legendOffset) / 2;
    const radius = Math.max(16, Math.min(w, h - titleOffset - legendOffset) * 0.34);
    const allNums = seriesList.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const maxVal = allNums.length > 0 ? Math.max(...allNums, 1) : 100;
    const n = Math.max(3, catCount);
    for (let ring = 1; ring <= 4; ring++) {
      const r = (radius * ring) / 4;
      const ringPts: string[] = [];
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        ringPts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
      }
      svgParts.push(`<polygon points="${ringPts.join(' ')}" fill="none" stroke="${gridColor}" stroke-width="0.7" />`);
    }
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const lx = cx + (radius + 11) * Math.cos(ang);
      const ly = cy + (radius + 11) * Math.sin(ang) + 2.5;
      svgParts.push(
        `<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx + radius * Math.cos(ang)).toFixed(1)}" y2="${(cy + radius * Math.sin(ang)).toFixed(1)}" stroke="${gridColor}" stroke-width="0.6" />`
      );
      if (categories[i]) {
        svgParts.push(
          `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="7.5" fill="${catTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(categories[i].slice(0, 12))}</text>`
        );
      }
    }
    for (const s of seriesList) {
      const polyPts: string[] = [];
      for (let i = 0; i < n; i++) {
        const v = Math.max(0, s.values[i] ?? 0);
        const r = (v / maxVal) * radius;
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        polyPts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
      }
      svgParts.push(
        `<polygon points="${polyPts.join(' ')}" fill="${s.color}" fill-opacity="0.18" stroke="${s.color}" stroke-width="${s.lineWidth.toFixed(1)}" />`
      );
    }
  } else if (chartType === 'scatter') {
    const padLeft = 30;
    const padRight = 14;
    const padTop = 14 + titleOffset;
    const padBottom = 22 + legendOffset;
    const plotW = Math.max(20, w - padLeft - padRight);
    const plotH = Math.max(20, h - padTop - padBottom);
    const allX = seriesList.flatMap((s) => (s.xValues || []).filter((v): v is number => v !== null));
    const allY = seriesList.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const xMin = allX.length ? Math.min(...allX) : 0;
    const xMax = allX.length && Math.max(...allX) > xMin ? Math.max(...allX) : xMin + 10;
    const yMin = allY.length ? Math.min(...allY) : 0;
    const yMax = allY.length && Math.max(...allY) > yMin ? Math.max(...allY) : yMin + 10;
    const xToPx = (v: number) => padLeft + ((v - xMin) / (xMax - xMin)) * plotW;
    const yToPx = (v: number) => padTop + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const baseY = padTop + plotH;
    svgParts.push(
      `<line x1="${padLeft.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${(padLeft + plotW).toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="${axisLineColor}" stroke-width="0.9" />`
    );
    svgParts.push(
      `<line x1="${padLeft.toFixed(1)}" y1="${padTop.toFixed(1)}" x2="${padLeft.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="${axisLineColor}" stroke-width="0.9" />`
    );
    for (const s of seriesList) {
      const pts: Array<{ x: number; y: number; v: number; idx: number }> = [];
      for (let i = 0; i < s.values.length; i++) {
        const yv = s.values[i];
        const xv = s.xValues?.[i] ?? i + 1;
        if (yv !== null && xv !== null) {
          pts.push({ x: xToPx(xv), y: yToPx(yv), v: yv, idx: i });
        }
      }
      if (!s.noLine && pts.length >= 2) {
        const dashAttr = s.dashArray ? ` stroke-dasharray="${s.dashArray}"` : '';
        svgParts.push(
          `<polyline points="${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.lineWidth.toFixed(1)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
      for (const p of pts) {
        svgParts.push(renderMarkerSvg(s.markerSymbol, p.x, p.y, 3.5, s.markerFill, s.markerStroke));
      }
    }
  } else {
    // Axis scaling from <c:valAx>
    const valAx = extractFirstBlock(plotArea, 'c:valAx') || '';
    const scaling = extractFirstBlock(valAx, 'c:scaling') || '';
    const xmlMin = parseFloat(getValAttr(scaling, 'c:min') || '');
    const xmlMax = parseFloat(getValAttr(scaling, 'c:max') || '');
    const xmlMajorUnit = parseFloat(getValAttr(valAx, 'c:majorUnit') || '');
    const valAxHidden = getValAttr(valAx, 'c:delete') === '1';

    const allNums = seriesList.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const dataMin = allNums.length > 0 ? Math.min(...allNums) : 0;
    const dataMax = allNums.length > 0 ? Math.max(...allNums) : 100;

    let yMin = Number.isFinite(xmlMin) ? xmlMin : chartType === 'bar' ? Math.min(0, dataMin) : Math.floor(dataMin * 0.9);
    let yMax = Number.isFinite(xmlMax) ? xmlMax : Math.ceil(dataMax * 1.08);
    if (yMax <= yMin) yMax = yMin + 10;

    const isHorizontalBar = chartType === 'bar' && getValAttr(chartBody, 'c:barDir') === 'bar';

    const padLeft = valAxHidden ? 12 : isHorizontalBar ? 64 : 30;
    const padRight = 14;
    const padTop = 14 + titleOffset;
    const padBottom = 22 + legendOffset;
    const plotW = Math.max(20, w - padLeft - padRight);
    const plotH = Math.max(20, h - padTop - padBottom);

    if (isHorizontalBar) {
      const rowH = plotH / Math.max(1, catCount);
      const barH = Math.max(4, (rowH * 0.72) / Math.max(1, seriesList.length));
      for (let i = 0; i < catCount; i++) {
        const yBase = padTop + i * rowH + rowH * 0.14;
        svgParts.push(
          `<text x="${(padLeft - 5).toFixed(1)}" y="${(padTop + i * rowH + rowH / 2 + 3).toFixed(1)}" text-anchor="end" font-size="8" font-weight="600" fill="${catTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(categories[i].slice(0, 14))}</text>`
        );
        seriesList.forEach((s, sIdx) => {
          const v = s.values[i];
          if (v === null) return;
          const bw = Math.max(1, ((v - yMin) / (yMax - yMin)) * plotW);
          const by = yBase + sIdx * barH;
          svgParts.push(
            `<rect x="${padLeft.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, barH - 1.5).toFixed(1)}" rx="2" fill="${s.color}" />`
          );
          if (s.showVal) {
            svgParts.push(
              `<text x="${(padLeft + bw + 3).toFixed(1)}" y="${(by + barH / 2 + 2.5).toFixed(1)}" font-size="7.5" font-weight="700" fill="${s.color}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(formatChartVal(v, s.decimals))}</text>`
            );
          }
        });
      }
    } else {
      // Y-axis gridlines & tick labels
      const step = Number.isFinite(xmlMajorUnit) && xmlMajorUnit > 0 ? xmlMajorUnit : (yMax - yMin) / 4;
      const ticks: number[] = [];
      for (let v = yMin; v <= yMax + step * 0.01 && ticks.length < 16; v += step) {
        ticks.push(v);
      }
      if (ticks.length === 0) ticks.push(yMin, yMax);

      const yToPx = (val: number) => padTop + plotH - ((val - yMin) / (yMax - yMin)) * plotH;

      for (const tv of ticks) {
        const py = yToPx(tv);
        if (py < padTop - 2 || py > padTop + plotH + 2) continue;
        svgParts.push(
          `<line x1="${padLeft.toFixed(1)}" y1="${py.toFixed(1)}" x2="${(padLeft + plotW).toFixed(1)}" y2="${py.toFixed(1)}" stroke="${gridColor}" stroke-width="0.75" />`
        );
        if (!valAxHidden) {
          svgParts.push(
            `<text x="${(padLeft - 5).toFixed(1)}" y="${(py + 2.8).toFixed(1)}" text-anchor="end" font-size="8" fill="${axisTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(Math.round(tv).toString())}</text>`
          );
        }
      }

      // X-axis baseline & category labels
      const baseY = padTop + plotH;
      svgParts.push(
        `<line x1="${padLeft.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${(padLeft + plotW).toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="${axisLineColor}" stroke-width="0.9" />`
      );

      const colW = plotW / Math.max(1, catCount);
      const xForCat = (idx: number) => padLeft + (idx + 0.5) * colW;

      for (let i = 0; i < catCount; i++) {
        const cx = xForCat(i);
        svgParts.push(
          `<text x="${cx.toFixed(1)}" y="${(baseY + 12).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="600" fill="${catTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(categories[i])}</text>`
        );
      }

      if (chartType === 'bar') {
        const groupW = colW * 0.72;
        const barW = Math.max(4, groupW / Math.max(1, seriesList.length));
        for (let i = 0; i < catCount; i++) {
          const xStart = padLeft + i * colW + (colW - groupW) / 2;
          seriesList.forEach((s, sIdx) => {
            const v = s.values[i];
            if (v === null) return;
            const py = yToPx(v);
            const bh = Math.max(1, baseY - py);
            const bx = xStart + sIdx * barW;
            svgParts.push(
              `<rect x="${bx.toFixed(1)}" y="${py.toFixed(1)}" width="${Math.max(2, barW - 1.5).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${s.color}" />`
            );
            if (s.showVal) {
              svgParts.push(
                `<text x="${(bx + barW / 2).toFixed(1)}" y="${(py - 3).toFixed(1)}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${s.color}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(formatChartVal(v, s.decimals))}</text>`
              );
            }
          });
        }
      } else {
        // Line or Area chart
        for (const s of seriesList) {
          // Build contiguous polyline segments (gaps on null)
          const segments: Array<Array<{ x: number; y: number; v: number; idx: number }>> = [];
          let current: Array<{ x: number; y: number; v: number; idx: number }> = [];
          for (let i = 0; i < catCount; i++) {
            const v = s.values[i];
            if (v === null) {
              if (current.length > 0) {
                segments.push(current);
                current = [];
              }
            } else {
              current.push({ x: xForCat(i), y: yToPx(v), v, idx: i });
            }
          }
          if (current.length > 0) segments.push(current);

          for (const seg of segments) {
            if (chartType === 'area' && seg.length >= 2) {
              const areaPts = [
                `${seg[0].x.toFixed(1)},${baseY.toFixed(1)}`,
                ...seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
                `${seg[seg.length - 1].x.toFixed(1)},${baseY.toFixed(1)}`
              ].join(' ');
              svgParts.push(`<polygon points="${areaPts}" fill="${s.color}" fill-opacity="0.18" />`);
            }
            if (!s.noLine && seg.length >= 2) {
              const pts = seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              const dashAttr = s.dashArray ? ` stroke-dasharray="${s.dashArray}"` : '';
              svgParts.push(
                `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="${s.lineWidth.toFixed(1)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`
              );
            }
            for (const p of seg) {
              svgParts.push(renderMarkerSvg(s.markerSymbol, p.x, p.y, 3.6, s.markerFill, s.markerStroke));
              if (s.showVal) {
                const pos = s.labelPositions.get(p.idx) || 't';
                const dy = pos === 'b' ? 12.5 : -7;
                svgParts.push(
                  `<text x="${p.x.toFixed(1)}" y="${(p.y + dy).toFixed(1)}" text-anchor="middle" font-size="8.2" font-weight="700" fill="${s.color}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(formatChartVal(p.v, s.decimals))}</text>`
                );
              }
            }
          }
        }
      }
    }
  }

  if (hasLegend && seriesList.length > 0) {
    const legY = h - 5;
    const itemW = Math.min(110, (w - 16) / seriesList.length);
    const startX = (w - itemW * seriesList.length) / 2;
    seriesList.forEach((s, idx) => {
      const lx = startX + idx * itemW;
      svgParts.push(`<rect x="${lx.toFixed(1)}" y="${(legY - 6).toFixed(1)}" width="7" height="7" rx="1.5" fill="${s.color}" />`);
      svgParts.push(
        `<text x="${(lx + 10).toFixed(1)}" y="${legY.toFixed(1)}" font-size="7.5" fill="${catTextColor}" font-family="Segoe UI,system-ui,sans-serif">${escapeHtml(s.name.slice(0, 16))}</text>`
      );
    });
  }

  return `<div style="position:absolute;left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;overflow:visible;box-sizing:border-box;"><svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}">${svgParts.join('')}</svg></div>`;
}

async function renderElements(
  treeXml: string,
  zip: JSZip,
  slideRels: RelMap,
  slideDir: string,
  theme: ThemeColors,
  scaleX: number,
  scaleY: number,
  slideIsDark: boolean,
  extractedTexts: string[]
): Promise<string[]> {
  const htmlParts: string[] = [];

  // Iterate child elements in document z-order by scanning top-level p:sp, p:cxnSp, p:pic, p:graphicFrame, p:grpSp
  const tokenRe = /<p:(sp|cxnSp|pic|graphicFrame|grpSp)(?:\s[^>]*)?>/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(treeXml)) !== null) {
    const kind = match[1];
    const startIdx = match.index;
    const tagName = `p:${kind}`;
    const remaining = treeXml.slice(startIdx);
    const block = extractFirstBlock(remaining, tagName);
    if (!block) continue;
    tokenRe.lastIndex = startIdx + block.length;

    if (kind === 'sp' || kind === 'cxnSp') {
      const spPr = extractFirstBlock(block, 'p:spPr') || '';
      const box = parseXfrm(spPr, scaleX, scaleY);
      if (!box) continue;

      const fill = parseFillCss(spPr, theme);
      const border = parseBorderCss(spPr, theme, scaleY);
      const geomTag = spPr.match(/<a:prstGeom\s+[^>]*>/)?.[0] || '';
      const prst = getAttr(geomTag, 'prst') || '';

      if (
        kind === 'cxnSp' ||
        prst === 'line' ||
        prst === 'straightConnector1' ||
        prst === 'bentConnector3' ||
        prst === 'curvedConnector3'
      ) {
        const lnBlock = extractFirstBlock(spPr, 'a:ln') || '';
        const strokeColor = parseDirectFillCss(lnBlock, theme) || '#94A3B8';
        const wAttr = lnBlock.match(/<a:ln\s+[^>]*>/)?.[0];
        const strokeW = Math.max(1, (parseInt(getAttr(wAttr || '', 'w') || '12700', 10) || 12700) * scaleY);
        const dash = parseDashArray(lnBlock);
        const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
        const svgW = Math.max(2, box.w);
        const svgH = Math.max(2, box.h);
        const y1 = box.h < 2 ? svgH / 2 : 0;
        const y2 = box.h < 2 ? svgH / 2 : svgH;
        const xfrmCss = parseXfrmTransformCss(spPr);
        htmlParts.push(
          `<svg style="position:absolute;left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;overflow:visible;${xfrmCss}" width="${svgW.toFixed(1)}" height="${svgH.toFixed(1)}"><line x1="0" y1="${y1.toFixed(1)}" x2="${svgW.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${strokeColor}" stroke-width="${strokeW.toFixed(1)}"${dashAttr} /></svg>`
        );
        continue;
      }

      let shapeCss = '';
      if (prst === 'ellipse') {
        shapeCss = 'border-radius:50%;';
      } else if (
        prst === 'roundRect' ||
        prst === 'round1Rect' ||
        prst === 'round2SameRect' ||
        prst === 'round2DiagRect' ||
        prst === 'wedgeRoundRectCallout'
      ) {
        shapeCss = `border-radius:${Math.min(14, Math.max(4, Math.min(box.w, box.h) * 0.14)).toFixed(1)}px;`;
      } else if (prst === 'diamond') {
        shapeCss = 'clip-path:polygon(50% 0%,100% 50%,50% 100%,0% 50%);';
      } else if (prst === 'triangle') {
        shapeCss = 'clip-path:polygon(50% 0%,100% 100%,0% 100%);';
      } else if (prst === 'rtTriangle') {
        shapeCss = 'clip-path:polygon(0% 0%,100% 100%,0% 100%);';
      } else if (prst === 'parallelogram') {
        shapeCss = 'clip-path:polygon(15% 0%,100% 0%,85% 100%,0% 100%);';
      } else if (prst === 'trapezoid') {
        shapeCss = 'clip-path:polygon(15% 0%,85% 0%,100% 100%,0% 100%);';
      } else if (prst === 'pentagon' || prst === 'homePlate') {
        shapeCss = 'clip-path:polygon(0% 0%,82% 0%,100% 50%,82% 100%,0% 100%);';
      } else if (prst === 'chevron') {
        shapeCss = 'clip-path:polygon(0% 0%,82% 0%,100% 50%,82% 100%,0% 100%,18% 50%);';
      } else if (prst === 'hexagon') {
        shapeCss = 'clip-path:polygon(18% 0%,82% 0%,100% 50%,82% 100%,18% 100%,0% 50%);';
      } else if (prst === 'rightArrow') {
        shapeCss = 'clip-path:polygon(0% 25%,65% 25%,65% 0%,100% 50%,65% 100%,65% 75%,0% 75%);';
      } else if (prst === 'leftArrow') {
        shapeCss = 'clip-path:polygon(35% 0%,35% 25%,100% 25%,100% 75%,35% 75%,35% 100%,0% 50%);';
      } else if (prst === 'upArrow') {
        shapeCss = 'clip-path:polygon(50% 0%,100% 35%,75% 35%,75% 100%,25% 100%,25% 35%,0% 35%);';
      } else if (prst === 'downArrow') {
        shapeCss = 'clip-path:polygon(25% 0%,75% 0%,75% 65%,100% 65%,50% 100%,0% 65%,25% 65%);';
      } else if (prst === 'plus') {
        shapeCss =
          'clip-path:polygon(35% 0%,65% 0%,65% 35%,100% 35%,100% 65%,65% 65%,65% 100%,35% 100%,35% 65%,0% 65%,0% 35%,35% 35%);';
      }

      const hasShadow = /<a:outerShdw/.test(spPr);
      const xfrmCss = parseXfrmTransformCss(spPr);

      const shapeIsDark = fill ? isDarkHex(fill) : slideIsDark;
      const fallbackTextColor = shapeIsDark ? '#F8FAFC' : '#111827';
      const txBody = extractFirstBlock(block, 'p:txBody');
      const textHtml = txBody
        ? renderTextBody(txBody, theme, scaleX, scaleY, fallbackTextColor, extractedTexts)
        : '';

      if (!fill && !border && !textHtml) continue;

      const style = [
        'position:absolute',
        `left:${box.x.toFixed(1)}px`,
        `top:${box.y.toFixed(1)}px`,
        `width:${box.w.toFixed(1)}px`,
        `height:${box.h.toFixed(1)}px`,
        'box-sizing:border-box',
        'overflow:visible',
        fill ? `background:${fill}` : '',
        border ? `border:${border}` : '',
        hasShadow ? 'box-shadow:0 2px 6px rgba(15,23,42,0.08)' : '',
        xfrmCss,
        shapeCss
      ]
        .filter(Boolean)
        .join(';');

      htmlParts.push(`<div style="${style}">${textHtml}</div>`);
    } else if (kind === 'pic') {
      const spPr = extractFirstBlock(block, 'p:spPr') || '';
      const box = parseXfrm(spPr, scaleX, scaleY);
      if (!box) continue;

      const blipTag = block.match(/<a:blip\s+[^>]*>/)?.[0];
      const rId = blipTag ? getAttr(blipTag, 'r:embed') : undefined;
      if (!rId || !slideRels[rId]) continue;

      const mediaPath = resolveZipTarget(slideDir, slideRels[rId]);
      const mediaFile = zip.file(mediaPath);
      if (!mediaFile) continue;

      const b64 = await mediaFile.async('base64');
      const mime = guessImageMime(mediaPath);
      htmlParts.push(
        `<img src="data:${mime};base64,${b64}" alt="" style="position:absolute;left:${box.x.toFixed(1)}px;top:${box.y.toFixed(1)}px;width:${box.w.toFixed(1)}px;height:${box.h.toFixed(1)}px;object-fit:contain;" />`
      );
    } else if (kind === 'graphicFrame') {
      const box = parseXfrm(block, scaleX, scaleY);
      if (!box) continue;
      const fallbackColor = slideIsDark ? '#F8FAFC' : '#111827';
      const tblHtml = renderTable(block, box, theme, scaleX, scaleY, fallbackColor, extractedTexts);
      if (tblHtml) {
        htmlParts.push(tblHtml);
      } else {
        const chartHtml = await renderChart(
          block,
          box,
          zip,
          slideRels,
          slideDir,
          theme,
          slideIsDark,
          extractedTexts
        );
        if (chartHtml) htmlParts.push(chartHtml);
      }
    } else if (kind === 'grpSp') {
      const grpSpPr = extractFirstBlock(block, 'p:grpSpPr') || '';
      const xfrm = extractFirstBlock(grpSpPr, 'a:xfrm') || '';
      const offTag = xfrm.match(/<a:off\s+[^>]*>/)?.[0];
      const extTag = xfrm.match(/<a:ext\s+[^>]*>/)?.[0];
      const chOffTag = xfrm.match(/<a:chOff\s+[^>]*>/)?.[0];
      const chExtTag = xfrm.match(/<a:chExt\s+[^>]*>/)?.[0];

      const gx = offTag ? parseInt(getAttr(offTag, 'x') || '0', 10) * scaleX : 0;
      const gy = offTag ? parseInt(getAttr(offTag, 'y') || '0', 10) * scaleY : 0;
      const gw = extTag ? parseInt(getAttr(extTag, 'cx') || '0', 10) * scaleX : 0;
      const gh = extTag ? parseInt(getAttr(extTag, 'cy') || '0', 10) * scaleY : 0;
      const chX = chOffTag ? parseInt(getAttr(chOffTag, 'x') || '0', 10) : 0;
      const chY = chOffTag ? parseInt(getAttr(chOffTag, 'y') || '0', 10) : 0;
      const chW = chExtTag ? parseInt(getAttr(chExtTag, 'cx') || '0', 10) : 0;
      const chH = chExtTag ? parseInt(getAttr(chExtTag, 'cy') || '0', 10) : 0;

      const innerXml = block.slice(block.indexOf('>') + 1, block.lastIndexOf('</p:grpSp>'));
      const subScaleX = chW > 0 && gw > 0 ? gw / chW : scaleX;
      const subScaleY = chH > 0 && gh > 0 ? gh / chH : scaleY;

      const children = await renderElements(
        innerXml,
        zip,
        slideRels,
        slideDir,
        theme,
        subScaleX,
        subScaleY,
        slideIsDark,
        extractedTexts
      );
      if (children.length > 0) {
        const offsetX = gx - chX * subScaleX;
        const offsetY = gy - chY * subScaleY;
        htmlParts.push(
          `<div style="position:absolute;left:${offsetX.toFixed(1)}px;top:${offsetY.toFixed(1)}px;">${children.join('')}</div>`
        );
      }
    }
  }

  return htmlParts;
}

/**
 * Reads any standard OOXML .pptx file directly from disk and builds 720x405 HTML preview slides.
 */
export async function parsePptxToPreviewSlides(filePath: string): Promise<PptxPreviewSlide[]> {
  if (!fs.existsSync(filePath)) return [];

  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);

  // 1. Parse theme colors if present
  let theme: ThemeColors = parseThemeColors('');
  const themeFile = zip.file('ppt/theme/theme1.xml');
  if (themeFile) {
    theme = parseThemeColors(await themeFile.async('text'));
  }

  // 2. Determine slide dimensions and presentation order
  let slideCx = DEFAULT_CX;
  let slideCy = DEFAULT_CY;
  const orderedSlidePaths: string[] = [];

  const presFile = zip.file('ppt/presentation.xml');
  const presRelsFile = zip.file('ppt/_rels/presentation.xml.rels');
  if (presFile) {
    const presXml = await presFile.async('text');
    const sldSzTag = presXml.match(/<p:sldSz\s+[^>]*>/)?.[0];
    if (sldSzTag) {
      const cx = parseInt(getAttr(sldSzTag, 'cx') || '0', 10);
      const cy = parseInt(getAttr(sldSzTag, 'cy') || '0', 10);
      if (cx > 0 && cy > 0) {
        slideCx = cx;
        slideCy = cy;
      }
    }

    if (presRelsFile) {
      const presRels = parseRels(await presRelsFile.async('text'));
      const sldIdRe = /<p:sldId\s+[^>]*>/g;
      let m: RegExpExecArray | null;
      while ((m = sldIdRe.exec(presXml)) !== null) {
        const rId = getAttr(m[0], 'r:id');
        if (rId && presRels[rId]) {
          const resolved = resolveZipTarget('ppt', presRels[rId]);
          if (zip.file(resolved)) {
            orderedSlidePaths.push(resolved);
          }
        }
      }
    }
  }

  // Fallback to numeric sorting of ppt/slides/slideN.xml
  if (orderedSlidePaths.length === 0) {
    const slideFiles = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
        return na - nb;
      });
    orderedSlidePaths.push(...slideFiles);
  }

  if (orderedSlidePaths.length === 0) return [];

  const scaleX = SLIDE_W / slideCx;
  const scaleY = SLIDE_H / slideCy;
  const slides: PptxPreviewSlide[] = [];

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const slideFile = zip.file(slidePath);
    if (!slideFile) continue;

    const slideXml = await slideFile.async('text');
    const slideDir = path.posix.dirname(slidePath);
    const slideName = path.posix.basename(slidePath);
    const relsPath = path.posix.join(slideDir, '_rels', `${slideName}.rels`);
    const relsFile = zip.file(relsPath);
    const slideRels: RelMap = relsFile ? parseRels(await relsFile.async('text')) : {};

    // Slide background
    const bgBlock = extractFirstBlock(slideXml, 'p:bg');
    const bgCss = (bgBlock ? parseFillCss(bgBlock, theme) : null) || '#FFFFFF';
    const slideIsDark = isDarkHex(bgCss);

    const spTree = extractFirstBlock(slideXml, 'p:spTree') || '';
    const extractedTexts: string[] = [];
    const elementsHtml = await renderElements(
      spTree,
      zip,
      slideRels,
      slideDir,
      theme,
      scaleX,
      scaleY,
      slideIsDark,
      extractedTexts
    );

    // Extract speaker notes if linked
    let notes: string | undefined;
    const notesTarget = Object.values(slideRels).find((t) => /notesSlide\d+\.xml/i.test(t));
    if (notesTarget) {
      const notesPath = resolveZipTarget(slideDir, notesTarget);
      const notesFile = zip.file(notesPath);
      if (notesFile) {
        const notesXml = await notesFile.async('text');
        const tMatches = Array.from(notesXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g))
          .map((m) => decodeXmlEntities(m[1]).trim())
          .filter((t) => t && !/^\d+$/.test(t));
        if (tMatches.length > 0) {
          notes = tMatches.join(' ');
        }
      }
    }

    const html = `<div style="position:relative;width:${SLIDE_W}px;height:${SLIDE_H}px;overflow:hidden;background:${bgCss};font-size:0;line-height:1;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">${elementsHtml.join('')}</div>`;

    slides.push({
      index: i + 1,
      title: extractedTexts[0] || `Slide ${i + 1}`,
      subtitle: extractedTexts[1],
      layout: 'pptx',
      html,
      notes
    });
  }

  return slides;
}

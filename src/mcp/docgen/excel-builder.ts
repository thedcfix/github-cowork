import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { getTheme, sanitizeFileName } from './themes';

export type ExcelColumnFormat = 'text' | 'integer' | 'decimal' | 'currency' | 'percent' | 'date';

export interface ExcelColumnSpec {
  header: string;
  format?: ExcelColumnFormat;
  width?: number;
}

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  kpis?: Array<{ label: string; value: string | number; format?: ExcelColumnFormat }>;
  columns: ExcelColumnSpec[];
  rows: Array<Array<string | number | boolean | null>>;
  includeTotalsRow?: boolean;
  totalsLabel?: string;
  freezeHeader?: boolean;
  autoFilter?: boolean;
}

export interface ExcelWorkbookInput {
  fileName: string;
  outputDir: string;
  title: string;
  author?: string;
  theme?: string;
  currencySymbol?: string;
  sheets: ExcelSheetSpec[];
}

function getNumFmt(format: ExcelColumnFormat | undefined, currencySymbol: string): string | undefined {
  switch (format) {
    case 'currency':
      return `"${currencySymbol}" #,##0.00;-"${currencySymbol}" #,##0.00;"-"`;
    case 'percent':
      return '0.0%';
    case 'integer':
      return '#,##0';
    case 'decimal':
      return '#,##0.00';
    case 'date':
      return 'dd/mm/yyyy';
    default:
      return undefined;
  }
}

function columnIndexToLetter(colIdx1Based: number): string {
  let col = colIdx1Based;
  let letter = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
}

export async function generateExcelWorkbook(input: ExcelWorkbookInput): Promise<{ filePath: string; fileSize: number }> {
  const theme = getTheme(input.theme);
  const currency = input.currencySymbol || '€';
  fs.mkdirSync(input.outputDir, { recursive: true });
  const fileName = sanitizeFileName(input.fileName, '.xlsx');
  const filePath = path.join(input.outputDir, fileName);

  const wb = new ExcelJS.Workbook();
  wb.creator = input.author || 'Copilot Desktop';
  wb.created = new Date();
  wb.modified = new Date();

  for (const sheetSpec of input.sheets) {
    const safeName = sheetSpec.name.replace(/[\\/*?:[\]]/g, '').trim().slice(0, 31) || 'Foglio';
    const ws = wb.addWorksheet(safeName, {
      properties: { tabColor: { argb: `FF${theme.primary}` } },
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
    });

    const colCount = Math.max(sheetSpec.columns.length, 1);
    let currentRow = 1;

    // Title Banner
    const sheetTitle = sheetSpec.title || input.title;
    ws.mergeCells(currentRow, 1, currentRow, colCount);
    const titleCell = ws.getCell(currentRow, 1);
    titleCell.value = sheetTitle;
    titleCell.font = { name: theme.fontHeading, size: 15, bold: true, color: { argb: `FF${theme.white}` } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.primary}` } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(currentRow).height = 32;
    currentRow++;

    // Subtitle / timestamp
    if (sheetSpec.subtitle) {
      ws.mergeCells(currentRow, 1, currentRow, colCount);
      const subCell = ws.getCell(currentRow, 1);
      subCell.value = sheetSpec.subtitle;
      subCell.font = { name: theme.fontBody, size: 10, italic: true, color: { argb: `FF${theme.textMuted}` } };
      subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.surfaceTint}` } };
      subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      ws.getRow(currentRow).height = 22;
      currentRow++;
    }

    // Optional KPI strip
    if (sheetSpec.kpis && sheetSpec.kpis.length > 0) {
      currentRow++; // blank spacer
      const labelRow = ws.getRow(currentRow);
      const valRow = ws.getRow(currentRow + 1);
      labelRow.height = 18;
      valRow.height = 26;

      sheetSpec.kpis.forEach((kpi, idx) => {
        const c = idx + 1;
        const lc = labelRow.getCell(c);
        lc.value = kpi.label.toUpperCase();
        lc.font = { name: theme.fontBody, size: 9, bold: true, color: { argb: `FF${theme.textMuted}` } };
        lc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.surfaceTint}` } };
        lc.border = {
          top: { style: 'medium', color: { argb: `FF${theme.secondary}` } },
          left: { style: 'thin', color: { argb: `FF${theme.border}` } },
          right: { style: 'thin', color: { argb: `FF${theme.border}` } }
        };

        const vc = valRow.getCell(c);
        if (typeof kpi.value === 'string' && kpi.value.trim().startsWith('=')) {
          vc.value = { formula: kpi.value.trim().slice(1) };
        } else {
          vc.value = kpi.value;
        }
        vc.font = { name: theme.fontHeading, size: 13, bold: true, color: { argb: `FF${theme.primary}` } };
        vc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.surfaceTint}` } };
        const fmt = getNumFmt(kpi.format, currency);
        if (fmt) vc.numFmt = fmt;
        vc.border = {
          bottom: { style: 'thin', color: { argb: `FF${theme.border}` } },
          left: { style: 'thin', color: { argb: `FF${theme.border}` } },
          right: { style: 'thin', color: { argb: `FF${theme.border}` } }
        };
      });
      currentRow += 2;
    }

    currentRow++; // spacer before table

    // Table Header
    const headerRowIndex = currentRow;
    const headerRow = ws.getRow(headerRowIndex);
    headerRow.height = 26;
    sheetSpec.columns.forEach((col, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = col.header;
      cell.font = { name: theme.fontHeading, size: 10, bold: true, color: { argb: `FF${theme.white}` } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.secondary}` } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.format && col.format !== 'text' ? 'right' : 'left',
        wrapText: true
      };
      cell.border = {
        bottom: { style: 'medium', color: { argb: `FF${theme.accent}` } }
      };
    });
    currentRow++;

    // Data Rows
    const dataStartRow = currentRow;
    const maxLengths = sheetSpec.columns.map((c) => c.header.length + 4);

    sheetSpec.rows.forEach((rowData, rIdx) => {
      const row = ws.getRow(currentRow);
      row.height = 21;
      const isZebra = rIdx % 2 === 1;

      sheetSpec.columns.forEach((col, cIdx) => {
        const raw = rowData[cIdx] ?? '';
        const cell = row.getCell(cIdx + 1);

        if (typeof raw === 'string' && raw.trim().startsWith('=')) {
          cell.value = { formula: raw.trim().slice(1) };
        } else {
          cell.value = raw;
        }

        cell.font = { name: theme.fontBody, size: 10, color: { argb: `FF${theme.textDark}` } };
        if (isZebra) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.zebraRow}` } };
        }

        const numFmt = getNumFmt(col.format, currency);
        if (numFmt) {
          cell.numFmt = numFmt;
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: typeof raw === 'number' ? 'right' : 'left' };
        }

        cell.border = {
          bottom: { style: 'thin', color: { argb: `FF${theme.border}` } }
        };

        const displayLen = String(raw).startsWith('=') ? 14 : String(raw).length + 3;
        if (displayLen > maxLengths[cIdx]) {
          maxLengths[cIdx] = displayLen;
        }
      });

      currentRow++;
    });

    const dataEndRow = currentRow - 1;

    // Optional Totals Row with real Excel SUM formulas
    if (sheetSpec.includeTotalsRow && dataEndRow >= dataStartRow) {
      const totalRow = ws.getRow(currentRow);
      totalRow.height = 24;
      sheetSpec.columns.forEach((col, cIdx) => {
        const cell = totalRow.getCell(cIdx + 1);
        const colLetter = columnIndexToLetter(cIdx + 1);
        if (cIdx === 0) {
          cell.value = sheetSpec.totalsLabel || 'Totale';
        } else if (col.format === 'currency' || col.format === 'integer' || col.format === 'decimal') {
          cell.value = { formula: `SUM(${colLetter}${dataStartRow}:${colLetter}${dataEndRow})` };
        } else if (col.format === 'percent') {
          cell.value = { formula: `AVERAGE(${colLetter}${dataStartRow}:${colLetter}${dataEndRow})` };
        }
        cell.font = { name: theme.fontHeading, size: 10, bold: true, color: { argb: `FF${theme.primary}` } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${theme.surfaceTint}` } };
        const numFmt = getNumFmt(col.format, currency);
        if (numFmt) cell.numFmt = numFmt;
        cell.alignment = { vertical: 'middle', horizontal: cIdx === 0 ? 'left' : 'right' };
        cell.border = {
          top: { style: 'medium', color: { argb: `FF${theme.primary}` } },
          bottom: { style: 'double', color: { argb: `FF${theme.primary}` } }
        };
      });
    }

    // Column auto-fit
    sheetSpec.columns.forEach((col, cIdx) => {
      const width = col.width || Math.min(46, Math.max(13, maxLengths[cIdx] + 2));
      ws.getColumn(cIdx + 1).width = width;
    });

    // Freeze panes & AutoFilter
    if (sheetSpec.freezeHeader !== false) {
      ws.views = [{ state: 'frozen', ySplit: headerRowIndex }];
    }
    if (sheetSpec.autoFilter !== false && dataEndRow >= dataStartRow) {
      ws.autoFilter = {
        from: { row: headerRowIndex, column: 1 },
        to: { row: dataEndRow, column: colCount }
      };
    }
  }

  await wb.xlsx.writeFile(filePath);
  const stat = fs.statSync(filePath);
  return { filePath, fileSize: stat.size };
}

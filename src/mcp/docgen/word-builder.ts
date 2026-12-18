import fs from 'fs';
import path from 'path';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from 'docx';
import { getTheme, sanitizeFileName, type DocTheme } from './themes';

export type WordBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'numbered'; items: string[] }
  | { type: 'callout'; title?: string; text: string; variant?: 'info' | 'warning' | 'success' }
  | { type: 'table'; headers: string[]; rows: string[][]; caption?: string }
  | { type: 'kpi_grid'; items: Array<{ label: string; value: string; delta?: string }> }
  | { type: 'divider' }
  | { type: 'page_break' };

export interface WordDocumentInput {
  fileName: string;
  outputDir: string;
  title: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  date?: string;
  theme?: string;
  includeCoverPage?: boolean;
  blocks: WordBlock[];
}

function parseInlineRuns(text: string, theme: DocTheme, sizeHalfPt = 21): TextRun[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens
    .filter((t) => t.length > 0)
    .map((token) => {
      if (token.startsWith('**') && token.endsWith('**')) {
        return new TextRun({
          text: token.slice(2, -2),
          bold: true,
          font: theme.fontBody,
          size: sizeHalfPt,
          color: theme.textDark
        });
      }
      if (token.startsWith('*') && token.endsWith('*')) {
        return new TextRun({
          text: token.slice(1, -1),
          italics: true,
          font: theme.fontBody,
          size: sizeHalfPt,
          color: theme.textDark
        });
      }
      return new TextRun({
        text: token,
        font: theme.fontBody,
        size: sizeHalfPt,
        color: theme.textDark
      });
    });
}

function buildCoverChildren(input: WordDocumentInput, theme: DocTheme): (Paragraph | Table)[] {
  const dateStr = input.date || new Date().toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' });
  const children: (Paragraph | Table)[] = [];

  if (input.organization) {
    children.push(
      new Paragraph({
        spacing: { before: 600, after: 200 },
        children: [
          new TextRun({
            text: input.organization.toUpperCase(),
            bold: true,
            font: theme.fontHeading,
            size: 20,
            color: theme.secondary
          })
        ]
      })
    );
  } else {
    children.push(new Paragraph({ spacing: { before: 1200 } }));
  }

  // Accent bar
  children.push(
    new Paragraph({
      spacing: { before: 200, after: 360 },
      border: {
        bottom: { color: theme.accent, space: 1, style: BorderStyle.SINGLE, size: 24 }
      },
      children: [new TextRun({ text: ' ' })]
    })
  );

  // Main title
  children.push(
    new Paragraph({
      spacing: { before: 300, after: 240 },
      children: [
        new TextRun({
          text: input.title,
          bold: true,
          font: theme.fontHeading,
          size: 56,
          color: theme.primary
        })
      ]
    })
  );

  if (input.subtitle) {
    children.push(
      new Paragraph({
        spacing: { after: 600 },
        children: [
          new TextRun({
            text: input.subtitle,
            font: theme.fontBody,
            size: 28,
            color: theme.textMuted
          })
        ]
      })
    );
  }

  // Metadata card at bottom of cover
  const coverCellShading = { fill: theme.surfaceTint, type: ShadingType.CLEAR };
  const metaRows: TableRow[] = [];
  if (input.author) {
    metaRows.push(
      new TableRow({
        children: [
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            shading: coverCellShading,
            borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [new Paragraph({ children: [new TextRun({ text: 'Autore', bold: true, color: theme.textMuted, size: 20, font: theme.fontBody })] })]
          }),
          new TableCell({
            width: { size: 75, type: WidthType.PERCENTAGE },
            shading: coverCellShading,
            borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [new Paragraph({ children: [new TextRun({ text: input.author, color: theme.textDark, size: 20, font: theme.fontBody })] })]
          })
        ]
      })
    );
  }
  metaRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 25, type: WidthType.PERCENTAGE },
          shading: coverCellShading,
          borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({ children: [new TextRun({ text: 'Data', bold: true, color: theme.textMuted, size: 20, font: theme.fontBody })] })]
        }),
        new TableCell({
          width: { size: 75, type: WidthType.PERCENTAGE },
          shading: coverCellShading,
          borders: { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({ children: [new TextRun({ text: dateStr, color: theme.textDark, size: 20, font: theme.fontBody })] })]
        })
      ]
    })
  );

  children.push(
    new Paragraph({ spacing: { before: 1400 } }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: theme.border },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: theme.border },
        left: { style: BorderStyle.SINGLE, size: 18, color: theme.primary },
        right: { style: BorderStyle.NONE }
      },
      rows: metaRows
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  return children;
}

function buildTable(headers: string[], rows: string[][], theme: DocTheme): Table {
  const colWidth = Math.floor(100 / Math.max(headers.length, 1));
  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (h) =>
        new TableCell({
          width: { size: colWidth, type: WidthType.PERCENTAGE },
          shading: { fill: theme.primary, type: ShadingType.CLEAR },
          margins: { top: 110, bottom: 110, left: 140, right: 140 },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: theme.primary },
            bottom: { style: BorderStyle.SINGLE, size: 6, color: theme.accent },
            left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE }
          },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  color: theme.white,
                  font: theme.fontHeading,
                  size: 19
                })
              ]
            })
          ]
        })
    )
  });

  const bodyRows = rows.map((row, rowIdx) => {
    const isZebra = rowIdx % 2 === 1;
    return new TableRow({
      cantSplit: true,
      children: headers.map((_, colIdx) => {
        const cellText = String(row[colIdx] ?? '');
        const isNumeric = /^[\s€$£%+\-0-9.,]+$/.test(cellText.trim()) && /\d/.test(cellText);
        return new TableCell({
          width: { size: colWidth, type: WidthType.PERCENTAGE },
          shading: isZebra ? { fill: theme.zebraRow, type: ShadingType.CLEAR } : undefined,
          margins: { top: 90, bottom: 90, left: 140, right: 140 },
          borders: {
            top: { style: BorderStyle.NONE },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: theme.border },
            left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE }
          },
          children: [
            new Paragraph({
              alignment: isNumeric ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: parseInlineRuns(cellText, theme, 19)
            })
          ]
        });
      })
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows]
  });
}

function buildKpiGrid(items: Array<{ label: string; value: string; delta?: string }>, theme: DocTheme): Table {
  const count = Math.max(items.length, 1);
  const colWidth = Math.floor(100 / count);

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: items.map(
          (kpi) =>
            new TableCell({
              width: { size: colWidth, type: WidthType.PERCENTAGE },
              shading: { fill: theme.surfaceTint, type: ShadingType.CLEAR },
              margins: { top: 140, bottom: 140, left: 160, right: 160 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 12, color: theme.secondary },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: theme.border },
                left: { style: BorderStyle.SINGLE, size: 4, color: theme.border },
                right: { style: BorderStyle.SINGLE, size: 4, color: theme.border }
              },
              children: [
                new Paragraph({
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: kpi.label.toUpperCase(),
                      bold: true,
                      size: 16,
                      color: theme.textMuted,
                      font: theme.fontBody
                    })
                  ]
                }),
                new Paragraph({
                  spacing: { after: kpi.delta ? 40 : 0 },
                  children: [
                    new TextRun({
                      text: kpi.value,
                      bold: true,
                      size: 36,
                      color: theme.primary,
                      font: theme.fontHeading
                    })
                  ]
                }),
                ...(kpi.delta
                  ? [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: kpi.delta,
                            size: 17,
                            color: theme.secondary,
                            font: theme.fontBody
                          })
                        ]
                      })
                    ]
                  : [])
              ]
            })
        )
      })
    ]
  });
}

function buildCallout(
  block: Extract<WordBlock, { type: 'callout' }>,
  theme: DocTheme
): Table {
  const barColor =
    block.variant === 'warning' ? 'D97706' : block.variant === 'success' ? '059669' : theme.secondary;

  const cellChildren: Paragraph[] = [];
  if (block.title) {
    cellChildren.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({
            text: block.title,
            bold: true,
            size: 21,
            color: theme.primary,
            font: theme.fontHeading
          })
        ]
      })
    );
  }
  cellChildren.push(
    new Paragraph({
      spacing: { line: 280 },
      children: parseInlineRuns(block.text, theme, 20)
    })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { fill: theme.surfaceTint, type: ShadingType.CLEAR },
            margins: { top: 140, bottom: 140, left: 200, right: 180 },
            borders: {
              top: { style: BorderStyle.NONE },
              bottom: { style: BorderStyle.NONE },
              right: { style: BorderStyle.NONE },
              left: { style: BorderStyle.SINGLE, size: 24, color: barColor }
            },
            children: cellChildren
          })
        ]
      })
    ]
  });
}

export async function generateWordDocument(input: WordDocumentInput): Promise<{ filePath: string; fileSize: number }> {
  const theme = getTheme(input.theme);
  fs.mkdirSync(input.outputDir, { recursive: true });
  const fileName = sanitizeFileName(input.fileName, '.docx');
  const filePath = path.join(input.outputDir, fileName);

  const children: (Paragraph | Table)[] = [];

  if (input.includeCoverPage !== false) {
    children.push(...buildCoverChildren(input, theme));
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: input.title,
            bold: true,
            font: theme.fontHeading,
            size: 44,
            color: theme.primary
          })
        ]
      })
    );
    if (input.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 280 },
          children: [
            new TextRun({
              text: input.subtitle,
              font: theme.fontBody,
              size: 24,
              color: theme.textMuted
            })
          ]
        })
      );
    }
  }

  for (const block of input.blocks) {
    switch (block.type) {
      case 'heading': {
        const sizes = { 1: 32, 2: 26, 3: 22 };
        const levels = {
          1: HeadingLevel.HEADING_1,
          2: HeadingLevel.HEADING_2,
          3: HeadingLevel.HEADING_3
        };
        children.push(
          new Paragraph({
            heading: levels[block.level],
            keepNext: true,
            spacing: { before: block.level === 1 ? 360 : 240, after: 120 },
            border:
              block.level === 1
                ? { bottom: { color: theme.border, space: 4, style: BorderStyle.SINGLE, size: 6 } }
                : undefined,
            children: [
              new TextRun({
                text: block.text,
                bold: true,
                font: theme.fontHeading,
                size: sizes[block.level],
                color: block.level === 1 ? theme.primary : block.level === 2 ? theme.secondary : theme.textDark
              })
            ]
          })
        );
        break;
      }
      case 'paragraph': {
        children.push(
          new Paragraph({
            spacing: { after: 160, line: 300 },
            children: parseInlineRuns(block.text, theme, 21)
          })
        );
        break;
      }
      case 'bullets': {
        for (const item of block.items) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 80, line: 280 },
              children: parseInlineRuns(item, theme, 21)
            })
          );
        }
        children.push(new Paragraph({ spacing: { after: 80 } }));
        break;
      }
      case 'numbered': {
        block.items.forEach((item, idx) => {
          children.push(
            new Paragraph({
              indent: { left: 360, hanging: 240 },
              spacing: { after: 80, line: 280 },
              children: [
                new TextRun({
                  text: `${idx + 1}. `,
                  bold: true,
                  color: theme.secondary,
                  font: theme.fontBody,
                  size: 21
                }),
                ...parseInlineRuns(item, theme, 21)
              ]
            })
          );
        });
        children.push(new Paragraph({ spacing: { after: 80 } }));
        break;
      }
      case 'callout': {
        children.push(buildCallout(block, theme), new Paragraph({ spacing: { after: 160 } }));
        break;
      }
      case 'table': {
        if (block.caption) {
          children.push(
            new Paragraph({
              keepNext: true,
              spacing: { before: 120, after: 80 },
              children: [
                new TextRun({
                  text: block.caption,
                  bold: true,
                  italics: true,
                  size: 19,
                  color: theme.textMuted,
                  font: theme.fontBody
                })
              ]
            })
          );
        }
        children.push(buildTable(block.headers, block.rows, theme), new Paragraph({ spacing: { after: 180 } }));
        break;
      }
      case 'kpi_grid': {
        children.push(buildKpiGrid(block.items, theme), new Paragraph({ spacing: { after: 180 } }));
        break;
      }
      case 'divider': {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 160 },
            border: { bottom: { color: theme.border, space: 1, style: BorderStyle.SINGLE, size: 6 } },
            children: [new TextRun({ text: '' })]
          })
        );
        break;
      }
      case 'page_break': {
        children.push(new Paragraph({ children: [new PageBreak()] }));
        break;
      }
    }
  }

  const doc = new Document({
    creator: input.author || 'Copilot Desktop',
    title: input.title,
    description: input.subtitle || input.title,
    sections: [
      {
        properties: {
          titlePage: input.includeCoverPage !== false,
          page: {
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } // 2cm
          }
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { bottom: { color: theme.border, space: 4, style: BorderStyle.SINGLE, size: 4 } },
                children: [
                  new TextRun({
                    text: input.title,
                    font: theme.fontBody,
                    size: 17,
                    color: theme.textMuted
                  })
                ]
              })
            ]
          })
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { top: { color: theme.border, space: 4, style: BorderStyle.SINGLE, size: 4 } },
                children: [
                  new TextRun({
                    text: `${input.organization ? `${input.organization}  ·  ` : ''}Pagina `,
                    font: theme.fontBody,
                    size: 17,
                    color: theme.textMuted
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], font: theme.fontBody, size: 17, color: theme.textMuted }),
                  new TextRun({ text: ' di ', font: theme.fontBody, size: 17, color: theme.textMuted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: theme.fontBody, size: 17, color: theme.textMuted })
                ]
              })
            ]
          })
        },
        children
      }
    ]
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(filePath, buffer);
  return { filePath, fileSize: buffer.length };
}

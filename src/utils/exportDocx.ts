import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  AcademicYear,
  DocumentBlock,
  KopDokumenConfig,
  Madrasah,
  PaperSize,
  Teacher,
  TemplateDesignStyle,
} from '../types/database';
import {
  dataUrlToUint8Array,
  getPngDimensions,
  type AttendanceCardExportItem,
} from './barcodeAttendance';
import { htmlToDocumentBlocks } from './documentBlocks';
import { dedupeClassText } from './format';
import { resolveImageUrlToPngDataUrl } from './imageUpload';
import {
  buildKopAddressLine,
  buildKopContactLine,
  buildKopIdentityLine,
  normalizeKopConfig,
} from './kopDokumen';

export interface ExportDocumentInput {
  title: string;
  subtitle?: string;
  periodLabel?: string;
  blocks?: DocumentBlock[];
  htmlBody?: string;
  attendanceCards?: AttendanceCardExportItem[];
  madrasah?: Madrasah | null;
  teacher?: Teacher | null;
  academicYear?: AcademicYear | null;
  includeKop?: boolean;
  paperSize?: PaperSize;
  designStyle?: TemplateDesignStyle;
  kopConfig?: KopDokumenConfig | null;
  logoLeftDataUrl?: string | null;
  logoRightDataUrl?: string | null;
}

interface ThemePalette {
  fontFamily: string;
  accentHex: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  borderHex: string;
  subTextHex: string;
}

const STYLE_PALETTES: Record<TemplateDesignStyle, ThemePalette> = {
  Formal: {
    fontFamily: 'Times New Roman',
    accentHex: '0F172A',
    tableHeaderBg: 'F1F5F9',
    tableHeaderText: '0F172A',
    borderHex: '475569',
    subTextHex: '334155',
  },
  Minimalis: {
    fontFamily: 'Calibri',
    accentHex: '1E293B',
    tableHeaderBg: 'F8FAFC',
    tableHeaderText: '1E293B',
    borderHex: 'CBD5E1',
    subTextHex: '475569',
  },
  Modern: {
    fontFamily: 'Calibri',
    accentHex: '0F766E',
    tableHeaderBg: 'ECFEFF',
    tableHeaderText: '134E4A',
    borderHex: '99F6E4',
    subTextHex: '334155',
  },
  Madrasah: {
    fontFamily: 'Times New Roman',
    accentHex: '0F764A',
    tableHeaderBg: 'ECFDF5',
    tableHeaderText: '064E3B',
    borderHex: '64748B',
    subTextHex: '334155',
  },
};

function getPageDimensionsTwips(paperSize: PaperSize = 'A4'): { width: number; height: number } {
  // 1 mm = 56.6929 twips
  if (paperSize === 'F4') return { width: 12190, height: 18710 }; // 215 x 330 mm
  if (paperSize === 'Letter') return { width: 12240, height: 15840 }; // 8.5 x 11 in
  return { width: 11906, height: 16838 }; // A4: 210 x 297 mm
}

function mapAlignment(align?: 'left' | 'center' | 'right' | 'justify') {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  if (align === 'justify') return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}

export function buildDocxDocument(input: ExportDocumentInput): Document {
  const style: TemplateDesignStyle = input.designStyle || 'Madrasah';
  const palette = STYLE_PALETTES[style];
  const includeKop = input.includeKop !== false;
  const pageDims = getPageDimensionsTwips(input.paperSize || 'A4');

  const resolvedBlocks =
    input.blocks && input.blocks.length > 0
      ? input.blocks
      : input.htmlBody
      ? htmlToDocumentBlocks(input.htmlBody)
      : [];

  const children: Array<Paragraph | Table> = [];

  // 1. Kop Surat Madrasah (Logo Kiri, Teks Instansi, Logo Kanan)
  if (includeKop && input.madrasah) {
    const m = input.madrasah;
    const cfg = normalizeKopConfig(input.kopConfig);
    const identityLine = cfg.tampilkan_nsm_npsn ? buildKopIdentityLine(m) : '';
    const addrLine = buildKopAddressLine(m);
    const contactLine = cfg.tampilkan_kontak ? buildKopContactLine(m) : '';

    const logoBoxPx =
      cfg.ukuran_logo === 'kecil' ? 44 : cfg.ukuran_logo === 'besar' ? 72 : 58;

    const buildLogoParagraph = (rawDataUrl: string | null | undefined): Paragraph | null => {
      if (!rawDataUrl || !/^data:image\/png;base64,/i.test(rawDataUrl.trim())) {
        return null;
      }
      try {
        const bytes = dataUrlToUint8Array(rawDataUrl.trim());
        const dims = getPngDimensions(bytes);
        const scale = Math.min(logoBoxPx / Math.max(dims.width, 1), logoBoxPx / Math.max(dims.height, 1));
        return new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              type: 'png',
              data: bytes,
              transformation: {
                width: Math.max(18, Math.round(dims.width * scale)),
                height: Math.max(18, Math.round(dims.height * scale)),
              },
            }),
          ],
        });
      } catch {
        return null;
      }
    };

    const leftLogoPara = cfg.tampilkan_logo_kiri
      ? buildLogoParagraph(input.logoLeftDataUrl ?? m.logo_url)
      : null;
    const rightLogoPara = cfg.tampilkan_logo_kanan
      ? buildLogoParagraph(input.logoRightDataUrl ?? m.logo_kanan_url)
      : null;

    const kopCenterParagraphs: Paragraph[] = [];

    if (cfg.baris_atas_1) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: cfg.baris_atas_1.toUpperCase(),
              bold: true,
              size: 19,
              font: palette.fontFamily,
              color: '1E293B',
            }),
          ],
        })
      );
    }

    if (cfg.baris_atas_2) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: cfg.baris_atas_2.toUpperCase(),
              bold: true,
              size: 20,
              font: palette.fontFamily,
              color: '1E293B',
            }),
          ],
        })
      );
    }

    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 30 },
        children: [
          new TextRun({
            text: (m.nama_madrasah || 'MADRASAH IBTIDAIYAH').toUpperCase(),
            bold: true,
            size: 28,
            font: palette.fontFamily,
            color: palette.accentHex,
          }),
        ],
      })
    );

    if (cfg.sub_judul) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: cfg.sub_judul,
              bold: true,
              size: 18,
              font: palette.fontFamily,
              color: palette.subTextHex,
            }),
          ],
        })
      );
    }

    if (identityLine) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: identityLine,
              bold: true,
              size: 19,
              font: palette.fontFamily,
              color: '1E293B',
            }),
          ],
        })
      );
    }

    if (addrLine) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: addrLine,
              size: 18,
              font: palette.fontFamily,
              color: palette.subTextHex,
            }),
          ],
        })
      );
    }

    if (contactLine) {
      kopCenterParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: contactLine,
              size: 18,
              font: palette.fontFamily,
              color: palette.subTextHex,
            }),
          ],
        })
      );
    }

    const kopBottomBorder =
      cfg.gaya_garis === 'tunggal'
        ? { style: BorderStyle.SINGLE, size: 6, color: palette.accentHex }
        : cfg.gaya_garis === 'tebal'
        ? { style: BorderStyle.SINGLE, size: 18, color: palette.accentHex }
        : { style: BorderStyle.DOUBLE, size: 12, color: palette.accentHex };

    if (leftLogoPara || rightLogoPara) {
      const noBorderSide = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const kopCellBorders = {
        top: noBorderSide,
        left: noBorderSide,
        right: noBorderSide,
        bottom: kopBottomBorder,
      };

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          borders: {
            top: noBorderSide,
            left: noBorderSide,
            right: noBorderSide,
            bottom: kopBottomBorder,
            insideHorizontal: noBorderSide,
            insideVertical: noBorderSide,
          },
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 15, type: WidthType.PERCENTAGE },
                  borders: kopCellBorders,
                  margins: { top: 20, bottom: 100, left: 20, right: 40 },
                  children: [leftLogoPara ?? new Paragraph({ text: '' })],
                }),
                new TableCell({
                  width: { size: 70, type: WidthType.PERCENTAGE },
                  borders: kopCellBorders,
                  margins: { top: 20, bottom: 100, left: 40, right: 40 },
                  children: kopCenterParagraphs,
                }),
                new TableCell({
                  width: { size: 15, type: WidthType.PERCENTAGE },
                  borders: kopCellBorders,
                  margins: { top: 20, bottom: 100, left: 40, right: 20 },
                  children: [rightLogoPara ?? new Paragraph({ text: '' })],
                }),
              ],
            }),
          ],
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 }, text: '' }));
    } else {
      children.push(...kopCenterParagraphs);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 20, after: 160 },
          border: {
            bottom: kopBottomBorder,
          },
          children: [],
        })
      );
    }
  }

  // 2. Document Title & Subtitle
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 80, after: 60 },
      children: [
        new TextRun({
          text: dedupeClassText(input.title || 'DOKUMEN PERANGKAT AJAR').toUpperCase(),
          bold: true,
          size: 26,
          font: palette.fontFamily,
          color: '0F172A',
        }),
      ],
    })
  );

  const subText = dedupeClassText(
    [
      input.subtitle,
      input.periodLabel ??
        (input.academicYear
          ? `Tahun Pelajaran ${input.academicYear.tahun_pelajaran} (${input.academicYear.semester})`
          : ''),
    ]
      .filter(Boolean)
      .join(' · ')
  );

  if (subText) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [
          new TextRun({
            text: subText,
            size: 20,
            font: palette.fontFamily,
            color: palette.subTextHex,
          }),
        ],
      })
    );
  }

  // 3. Structured Content Blocks (or Attendance Cards Grid)
  if (input.attendanceCards && input.attendanceCards.length > 0) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: 'Gunting kartu absensi berikut dan laminating untuk digunakan pada pemindai QR/Barcode di ruang kelas atau gerbang madrasah.',
            size: 19,
            italics: true,
            font: palette.fontFamily,
            color: palette.subTextHex,
          }),
        ],
      })
    );

    const noInnerBorders = {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    };

    const cardBorder = {
      top: { style: BorderStyle.SINGLE, size: 8, color: '0F764A' },
      bottom: { style: BorderStyle.SINGLE, size: 8, color: '0F764A' },
      left: { style: BorderStyle.SINGLE, size: 8, color: '0F764A' },
      right: { style: BorderStyle.SINGLE, size: 8, color: '0F764A' },
    };

    const buildCardCell = (card: AttendanceCardExportItem | null): TableCell => {
      if (!card) {
        return new TableCell({
          width: { size: 31, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          },
          children: [new Paragraph({ text: '' })],
        });
      }

      const cellChildren: Array<Paragraph | Table> = [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          shading: {
            type: ShadingType.CLEAR,
            fill: 'ECFDF5',
            color: 'auto',
          },
          children: [
            new TextRun({
              text: (card.madrasahName || 'MADRASAH IBTIDAIYAH').toUpperCase(),
              bold: true,
              size: 16,
              font: palette.fontFamily,
              color: '0F764A',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 120 },
          shading: {
            type: ShadingType.CLEAR,
            fill: 'ECFDF5',
            color: 'auto',
          },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'A7F3D0' },
          },
          children: [
            new TextRun({
              text: 'KARTU ABSENSI PESERTA DIDIK',
              bold: true,
              size: 13,
              font: palette.fontFamily,
              color: '475569',
            }),
          ],
        }),
      ];

      if (card.qrDataUrl) {
        try {
          const qrBytes = dataUrlToUint8Array(card.qrDataUrl);
          cellChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 40, after: 100 },
              children: [
                new ImageRun({
                  type: 'png',
                  data: qrBytes,
                  transformation: { width: 88, height: 88 },
                }),
              ],
            })
          );
        } catch {
          // ignore invalid image
        }
      }

      cellChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 30 },
          children: [
            new TextRun({
              text: card.studentName,
              bold: true,
              size: 19,
              font: palette.fontFamily,
              color: '0F172A',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: card.classLabel,
              size: 16,
              font: palette.fontFamily,
              color: '334155',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 30 },
          children: [
            new TextRun({
              text: card.nisLabel,
              size: 15,
              font: palette.fontFamily,
              color: '64748B',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: card.code,
              bold: true,
              size: 16,
              font: 'Courier New',
              color: '0F764A',
            }),
          ],
        })
      );

      if (card.barcodeDataUrl) {
        try {
          const barBytes = dataUrlToUint8Array(card.barcodeDataUrl);
          const dims = getPngDimensions(barBytes);
          const scale = Math.min(142 / dims.width, 38 / dims.height);
          cellChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 80, after: 0 },
              border: {
                top: { style: BorderStyle.DASHED, size: 4, color: 'CBD5E1' },
              },
              children: [
                new ImageRun({
                  type: 'png',
                  data: barBytes,
                  transformation: {
                    width: Math.max(70, Math.round(dims.width * scale)),
                    height: Math.max(22, Math.round(dims.height * scale)),
                  },
                }),
              ],
            })
          );
        } catch {
          // ignore barcode image error
        }
      }

      return new TableCell({
        width: { size: 31, type: WidthType.PERCENTAGE },
        borders: cardBorder,
        margins: { top: 100, bottom: 100, left: 100, right: 100 },
        children: cellChildren,
      });
    };

    const gridRows: TableRow[] = [];
    for (let i = 0; i < input.attendanceCards.length; i += 3) {
      const card1 = input.attendanceCards[i] ?? null;
      const card2 = input.attendanceCards[i + 1] ?? null;
      const card3 = input.attendanceCards[i + 2] ?? null;

      gridRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            buildCardCell(card1),
            new TableCell({
              width: { size: 3, type: WidthType.PERCENTAGE },
              borders: noInnerBorders,
              children: [new Paragraph({ text: '' })],
            }),
            buildCardCell(card2),
            new TableCell({
              width: { size: 4, type: WidthType.PERCENTAGE },
              borders: noInnerBorders,
              children: [new Paragraph({ text: '' })],
            }),
            buildCardCell(card3),
          ],
        })
      );

      if (i + 3 < input.attendanceCards.length) {
        gridRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                columnSpan: 5,
                borders: noInnerBorders,
                margins: { top: 60, bottom: 60, left: 0, right: 0 },
                children: [new Paragraph({ spacing: { after: 0 }, text: '' })],
              }),
            ],
          })
        );
      }
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        borders: noInnerBorders,
        rows: gridRows,
      })
    );
  } else for (const block of resolvedBlocks) {
    if (block.type === 'heading') {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          alignment: mapAlignment(block.formatting?.align),
          spacing: { before: 200, after: 80 },
          border:
            style === 'Minimalis'
              ? undefined
              : {
                  bottom: {
                    style: BorderStyle.SINGLE,
                    size: 4,
                    color: 'CBD5E1',
                  },
                },
          children: [
            new TextRun({
              text: dedupeClassText(block.title || 'Bagian Dokumen'),
              bold: true,
              size: 23,
              font: palette.fontFamily,
              color: palette.accentHex,
            }),
          ],
        })
      );
    } else if (block.type === 'paragraph') {
      const lines = dedupeClassText(block.text || '—').split('\n');
      for (const line of lines) {
        children.push(
          new Paragraph({
            alignment: mapAlignment(block.formatting?.align),
            spacing: { after: 80, line: 300 },
            children: [
              new TextRun({
                text: line.trim() ? line : ' ',
                bold: Boolean(block.formatting?.bold),
                italics: Boolean(block.formatting?.italic),
                size: 22,
                font: palette.fontFamily,
                color: '0F172A',
              }),
            ],
          })
        );
      }
    } else if (block.type === 'list') {
      if (block.title) {
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 60 },
            children: [
              new TextRun({
                text: dedupeClassText(block.title),
                bold: true,
                size: 22,
                font: palette.fontFamily,
                color: '0F172A',
              }),
            ],
          })
        );
      }
      const items = (block.items || []).filter((it) => it.trim().length > 0);
      for (const item of items) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            alignment: mapAlignment(block.formatting?.align),
            spacing: { after: 60, line: 280 },
            children: [
              new TextRun({
                text: dedupeClassText(item),
                bold: Boolean(block.formatting?.bold),
                italics: Boolean(block.formatting?.italic),
                size: 21,
                font: palette.fontFamily,
                color: '0F172A',
              }),
            ],
          })
        );
      }
    } else if (block.type === 'table') {
      if (block.title) {
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 60 },
            children: [
              new TextRun({
                text: dedupeClassText(block.title),
                bold: true,
                size: 22,
                font: palette.fontFamily,
                color: palette.accentHex,
              }),
            ],
          })
        );
      }

      const headers = Array.isArray(block.headers) ? block.headers : [];
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const colCount = Math.max(
        headers.length,
        rows.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0),
        1
      );
      const colWidthPct = Math.floor(100 / colCount);
      const tableRows: TableRow[] = [];

      if (headers.length > 0) {
        tableRows.push(
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: Array.from({ length: colCount }).map((_, idx) => {
              return new TableCell({
                width: { size: colWidthPct, type: WidthType.PERCENTAGE },
                shading: {
                  type: ShadingType.CLEAR,
                  fill: palette.tableHeaderBg,
                  color: 'auto',
                },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: dedupeClassText(headers[idx] ?? ''),
                        bold: true,
                        size: 20,
                        font: palette.fontFamily,
                        color: palette.tableHeaderText,
                      }),
                    ],
                  }),
                ],
              });
            }),
          })
        );
      }

      for (const row of rows) {
        const safeRow = Array.isArray(row) ? row : [];
        tableRows.push(
          new TableRow({
            cantSplit: true,
            children: Array.from({ length: colCount }).map((_, idx) => {
              const cellLines = dedupeClassText(String(safeRow[idx] ?? '')).split('\n');
              return new TableCell({
                width: { size: colWidthPct, type: WidthType.PERCENTAGE },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: cellLines.map(
                  (line) =>
                    new Paragraph({
                      spacing: { after: 20 },
                      children: [
                        new TextRun({
                          text: line,
                          size: 20,
                          font: palette.fontFamily,
                          color: '0F172A',
                        }),
                      ],
                    })
                ),
              });
            }),
          })
        );
      }

      if (tableRows.length > 0) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            layout: TableLayoutType.FIXED,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
              left: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
              right: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
              insideVertical: { style: BorderStyle.SINGLE, size: 4, color: palette.borderHex },
            },
            rows: tableRows,
          })
        );
        children.push(new Paragraph({ spacing: { after: 100 }, text: '' }));
      }
    }
  }

  // 4. Dual Signature Block
  if (includeKop && (input.madrasah || input.teacher)) {
    const city = input.madrasah?.kabupaten_kota || 'Madrasah';
    const dateLabel = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    const noBorders = {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    };

    children.push(new Paragraph({ spacing: { before: 260 }, text: '' }));
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        borders: noBorders,
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                borders: noBorders,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: 'Mengetahui,', size: 21, font: palette.fontFamily })],
                  }),
                  new Paragraph({
                    spacing: { after: 720 },
                    children: [new TextRun({ text: 'Kepala Madrasah', size: 21, font: palette.fontFamily })],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: input.madrasah?.nama_kepala_madrasah || '........................................',
                        bold: true,
                        underline: {},
                        size: 21,
                        font: palette.fontFamily,
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `NIP. ${input.madrasah?.nip_kepala_madrasah || '—'}`,
                        size: 19,
                        font: palette.fontFamily,
                        color: palette.subTextHex,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                borders: noBorders,
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `${city}, ${dateLabel}`,
                        size: 21,
                        font: palette.fontFamily,
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 720 },
                    children: [
                      new TextRun({
                        text: input.teacher?.jabatan?.trim() || 'Guru Kelas / Mata Pelajaran',
                        size: 21,
                        font: palette.fontFamily,
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: input.teacher?.nama_lengkap || '........................................',
                        bold: true,
                        underline: {},
                        size: 21,
                        font: palette.fontFamily,
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: input.teacher?.nip?.trim()
                          ? `NIP. ${input.teacher.nip.trim()}`
                          : input.teacher?.nuptk?.trim()
                          ? `NUPTK. ${input.teacher.nuptk.trim()}`
                          : 'NIP. -',
                        size: 19,
                        font: palette.fontFamily,
                        color: palette.subTextHex,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  }

  const headerText = [
    input.madrasah?.nama_madrasah || 'SIPENA MI',
    input.title || 'Perangkat Ajar',
  ]
    .filter(Boolean)
    .join(' — ');

  return new Document({
    creator: 'SIPENA MI',
    title: input.title,
    description: input.subtitle || 'Perangkat Ajar Madrasah Ibtidaiyah',
    sections: [
      {
        properties: {
          page: {
            size: {
              width: pageDims.width,
              height: pageDims.height,
            },
            margin: {
              top: 1020, // ~18mm
              right: 1020,
              bottom: 1020,
              left: 1020,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: headerText.slice(0, 90),
                    size: 16,
                    italics: true,
                    font: palette.fontFamily,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'SIPENA MI · Halaman ',
                    size: 16,
                    font: palette.fontFamily,
                    color: '64748B',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    font: palette.fontFamily,
                    color: '64748B',
                  }),
                  new TextRun({
                    text: ' dari ',
                    size: 16,
                    font: palette.fontFamily,
                    color: '64748B',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    font: palette.fontFamily,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
}

async function withResolvedKopLogos(input: ExportDocumentInput): Promise<ExportDocumentInput> {
  if (input.includeKop === false || !input.madrasah || typeof window === 'undefined') {
    return input;
  }
  const cfg = normalizeKopConfig(input.kopConfig);
  const [leftPng, rightPng] = await Promise.all([
    cfg.tampilkan_logo_kiri && !input.logoLeftDataUrl && input.madrasah.logo_url
      ? resolveImageUrlToPngDataUrl(input.madrasah.logo_url)
      : Promise.resolve(input.logoLeftDataUrl ?? null),
    cfg.tampilkan_logo_kanan && !input.logoRightDataUrl && input.madrasah.logo_kanan_url
      ? resolveImageUrlToPngDataUrl(input.madrasah.logo_kanan_url)
      : Promise.resolve(input.logoRightDataUrl ?? null),
  ]);
  return {
    ...input,
    logoLeftDataUrl: leftPng,
    logoRightDataUrl: rightPng,
  };
}

export async function generateDocxBlob(input: ExportDocumentInput): Promise<Blob> {
  const prepared = await withResolvedKopLogos(input);
  const document = buildDocxDocument(prepared);
  return Packer.toBlob(document);
}

export async function generateDocxBuffer(input: ExportDocumentInput): Promise<Uint8Array> {
  const prepared = await withResolvedKopLogos(input);
  const document = buildDocxDocument(prepared);
  return Packer.toBuffer(document);
}

export async function downloadDocxFile(input: ExportDocumentInput): Promise<void> {
  const blob = await generateDocxBlob(input);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeName =
    (input.title || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'perangkat-ajar-sipena-mi';
  link.download = `${safeName}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

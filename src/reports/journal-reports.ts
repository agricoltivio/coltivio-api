import PDFDocument from "pdfkit";
import sharp from "sharp";
import { TFunction } from "i18next";
import { captureException } from "@sentry/node";
import { CombinedJournalEntry, CombinedJournalFilter, JournalEntryType, journalApi } from "../journal/journal";
import { RlsDb } from "../db/db";
import { precipitationApi, PrecipitationMonthlyTotal } from "../weather/precipitation";
import { animalJournalStorage, farmJournalStorage, plotJournalStorage } from "../supabase/supabase";

const PAGE_MARGIN = 50;
const COLORS = { text: "#1f2d30", muted: "#6b7b7e", accent: "#2a5159", rule: "#d5dcdd" };

// Images: at most this many next to each other, this high, with this gap (pt)
const IMAGES_PER_ROW = 3;
const IMAGE_ROW_HEIGHT = 170;
const IMAGE_GAP = 8;
// Longest side of an image in the PDF (px): sharp enough for A4, keeps the file small
const IMAGE_MAX_PIXELS = 1400;
const IMAGE_DOWNLOAD_CONCURRENCY = 6;

const STORAGE_BY_TYPE: Record<JournalEntryType, typeof farmJournalStorage> = {
  farm: farmJournalStorage,
  plot: plotJournalStorage,
  animal: animalJournalStorage,
};

type ReportImage = { data: Buffer; width: number; height: number };

// Collects the PDF stream into one buffer
function renderPdf(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: PAGE_MARGIN, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    draw(doc);
    doc.end();
  });
}

/**
 * Downloads an image and makes it fit for the PDF: upright (EXIF rotation applied), at most
 * IMAGE_MAX_PIXELS on its longest side, as JPEG (pdfkit only embeds JPEG and PNG). Null when it can't
 * be read (e.g. a HEIC sharp can't decode), the entry is then shown without it.
 */
async function loadReportImage(type: JournalEntryType, storagePath: string): Promise<ReportImage | null> {
  try {
    const { data, error } = await STORAGE_BY_TYPE[type].download(storagePath);
    if (error || !data) throw new Error(`Download failed: ${error?.message}`);
    const { data: jpeg, info } = await sharp(Buffer.from(await data.arrayBuffer()))
      .rotate()
      .resize({ width: IMAGE_MAX_PIXELS, height: IMAGE_MAX_PIXELS, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 78 })
      .toBuffer({ resolveWithObject: true });
    return { data: jpeg, width: info.width, height: info.height };
  } catch (error) {
    captureException(error, { extra: { storagePath } });
    return null;
  }
}

// Runs the loaders with a limited number at a time
async function loadAll<T>(loaders: (() => Promise<T>)[], concurrency: number): Promise<T[]> {
  const results: T[] = new Array(loaders.length);
  let next = 0;
  async function worker() {
    while (next < loaders.length) {
      const index = next++;
      results[index] = await loaders[index]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, loaders.length) }, worker));
  return results;
}

/**
 * Splits images into rows: as many as fit next to each other at the row height (at most
 * IMAGES_PER_ROW), a row that is still too wide is scaled down. Portrait and landscape images keep
 * their proportions.
 */
export function layoutImageRows(
  images: { width: number; height: number }[],
  contentWidth: number
): { index: number; width: number; height: number }[][] {
  const rows: { index: number; width: number; height: number }[][] = [];
  let row: number[] = [];
  const rowWidthAt = (indices: number[], height: number) =>
    indices.reduce((sum, index) => sum + (images[index].width / images[index].height) * height, 0) +
    IMAGE_GAP * (indices.length - 1);

  function closeRow() {
    if (row.length === 0) return;
    const fullWidth = rowWidthAt(row, IMAGE_ROW_HEIGHT);
    const height = fullWidth > contentWidth ? IMAGE_ROW_HEIGHT * (contentWidth / fullWidth) : IMAGE_ROW_HEIGHT;
    rows.push(row.map((index) => ({ index, width: (images[index].width / images[index].height) * height, height })));
    row = [];
  }

  images.forEach((_image, index) => {
    const candidate = [...row, index];
    if (row.length >= IMAGES_PER_ROW || (row.length > 0 && rowWidthAt(candidate, IMAGE_ROW_HEIGHT) > contentWidth)) {
      closeRow();
    }
    row.push(index);
  });
  closeRow();
  return rows;
}

export function journalReportsApi(rlsDb: RlsDb, t: TFunction, locale: string = "de") {
  const journal = journalApi(rlsDb);
  const precipitation = precipitationApi(rlsDb);

  // Monthly precipitation totals as a table with a total per year, after the entries
  function drawPrecipitationTable(
    doc: PDFKit.PDFDocument,
    monthlyTotals: PrecipitationMonthlyTotal[],
    importStations: string[],
    contentWidth: number
  ) {
    const rowHeight = 18;
    const tableHeight = (monthlyTotals.length + 4) * rowHeight;
    if (doc.y + Math.min(tableHeight, 200) > doc.page.height - PAGE_MARGIN) doc.addPage();
    doc.moveDown(1);
    doc
      .fillColor(COLORS.accent)
      .font("Helvetica-Bold")
      .fontSize(14)
      .text(t("journal_report.precipitation.title"), PAGE_MARGIN);
    doc.moveDown(0.5);
    if (monthlyTotals.length === 0) {
      doc.fillColor(COLORS.text).font("Helvetica").fontSize(10).text(t("journal_report.precipitation.no_data"));
      return;
    }
    const amountX = PAGE_MARGIN + contentWidth - 120;
    const drawRow = (label: string, amount: string, bold: boolean) => {
      if (doc.y + rowHeight > doc.page.height - PAGE_MARGIN) doc.addPage();
      const y = doc.y;
      doc
        .fillColor(COLORS.text)
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(10)
        .text(label, PAGE_MARGIN, y, { width: amountX - PAGE_MARGIN, lineBreak: false });
      doc.text(amount, amountX, y, { width: 120, align: "right", lineBreak: false });
      doc
        .moveTo(PAGE_MARGIN, y + rowHeight - 4)
        .lineTo(PAGE_MARGIN + contentWidth, y + rowHeight - 4)
        .strokeColor(COLORS.rule)
        .lineWidth(0.5)
        .stroke();
      doc.y = y + rowHeight;
    };
    const formatMm = (amountMm: number) =>
      `${amountMm.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm`;
    const years = [...new Set(monthlyTotals.map((total) => total.year))];
    for (const year of years) {
      const ofYear = monthlyTotals.filter((total) => total.year === year);
      for (const total of ofYear) {
        const monthLabel = new Date(Date.UTC(total.year, total.month - 1, 1)).toLocaleDateString(locale, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        });
        drawRow(monthLabel, formatMm(total.amountMm), false);
      }
      drawRow(
        `${t("journal_report.precipitation.total")} ${year}`,
        formatMm(ofYear.reduce((sum, total) => sum + total.amountMm, 0)),
        true
      );
    }
    if (importStations.length > 0) {
      doc.moveDown(0.5);
      doc
        .fillColor(COLORS.muted)
        .font("Helvetica")
        .fontSize(8)
        .text(
          t("journal_report.precipitation.source_meteoswiss", { stations: importStations.join(", ") }),
          PAGE_MARGIN
        );
    }
  }

  function formatDate(date: Date, options: Intl.DateTimeFormatOptions) {
    // stored dates are midnight UTC
    return date.toLocaleDateString(locale, { ...options, timeZone: "UTC" });
  }

  // What an entry belongs to: the farm, a plot, or an animal with its ear tag
  function entryOrigin(entry: CombinedJournalEntry): string {
    if (entry.type === "plot") return `${t("journal_report.types.plot")} ${entry.plotName ?? ""}`.trim();
    if (entry.type === "animal") {
      const earTag = entry.earTagNumber ? ` (${entry.earTagNumber})` : "";
      return `${t("journal_report.types.animal")} ${entry.animalName ?? ""}${earTag}`.trim();
    }
    return t("journal_report.types.farm");
  }

  return {
    /**
     * The journal entries of a period as a PDF, oldest first, grouped by month. Per entry: title, date and
     * what it belongs to as subtitle, the images (optional) and the whole text.
     * `filter.types` must already be limited to the journals the caller can read.
     */
    async generateReportBuffer(
      filter: CombinedJournalFilter & { fromDate: Date; toDate: Date },
      options: { includeImages: boolean; includePrecipitation: boolean }
    ): Promise<{ buffer: Buffer; fileName: string }> {
      const entries = (await journal.listEntries(filter, null, null)).reverse();
      const { includeImages, includePrecipitation } = options;

      // Precipitation: monthly totals, and the MeteoSwiss stations the values came from
      const [monthlyTotals, measurements] = includePrecipitation
        ? await Promise.all([
            precipitation.monthlyTotals(filter.fromDate, filter.toDate),
            precipitation.listMeasurements(filter.fromDate, filter.toDate),
          ])
        : [[], []];
      const importStations = [
        ...new Set(measurements.flatMap((measurement) => (measurement.stationAbbr ? [measurement.stationAbbr] : []))),
      ];

      // All images up front, downloaded a few at a time (the PDF is drawn synchronously)
      const imagesByEntry = new Map<string, ReportImage[]>();
      if (includeImages) {
        const pathsByEntry = await journal.listImagePaths(entries);
        const loaders = entries.flatMap((entry) =>
          (pathsByEntry.get(entry.id) ?? []).map((path) => async () => ({
            entryId: entry.id,
            image: await loadReportImage(entry.type, path),
          }))
        );
        for (const { entryId, image } of await loadAll(loaders, IMAGE_DOWNLOAD_CONCURRENCY)) {
          if (image) imagesByEntry.set(entryId, [...(imagesByEntry.get(entryId) ?? []), image]);
        }
      }

      const fromLabel = formatDate(filter.fromDate, { day: "2-digit", month: "2-digit", year: "numeric" });
      const toLabel = formatDate(filter.toDate, { day: "2-digit", month: "2-digit", year: "numeric" });

      const buffer = await renderPdf((doc) => {
        const contentWidth = doc.page.width - PAGE_MARGIN * 2;
        const pageBottom = () => doc.page.height - PAGE_MARGIN;

        doc
          .fillColor(COLORS.accent)
          .font("Helvetica-Bold")
          .fontSize(20)
          .text(t("journal_report.title", { fromDate: fromLabel, toDate: toLabel }));
        doc.moveDown(0.2);
        doc
          .fillColor(COLORS.muted)
          .font("Helvetica")
          .fontSize(10)
          .text(t("journal_report.entry_count", { count: entries.length }));
        doc.moveDown(1);

        if (entries.length === 0) {
          doc.fillColor(COLORS.text).fontSize(11).text(t("journal_report.no_entries"));
        }

        let currentMonth = "";
        for (const entry of entries) {
          const images = imagesByEntry.get(entry.id) ?? [];
          // Keep a month heading and the start of an entry (title, subtitle, first image row) together
          const entryStartHeight = 60 + (images.length > 0 ? IMAGE_ROW_HEIGHT + IMAGE_GAP : 0);

          const month = formatDate(entry.date, { month: "long", year: "numeric" });
          if (month !== currentMonth) {
            currentMonth = month;
            if (doc.y + 40 + entryStartHeight > pageBottom()) doc.addPage();
            doc.moveDown(0.6);
            doc.fillColor(COLORS.accent).font("Helvetica-Bold").fontSize(14).text(month, PAGE_MARGIN);
            const ruleY = doc.y + 2;
            doc
              .moveTo(PAGE_MARGIN, ruleY)
              .lineTo(PAGE_MARGIN + contentWidth, ruleY)
              .strokeColor(COLORS.rule)
              .lineWidth(0.5)
              .stroke();
            doc.moveDown(0.8);
          } else if (doc.y + entryStartHeight > pageBottom()) {
            doc.addPage();
          }

          // Title, then date and what it belongs to as subtitle
          doc.fillColor(COLORS.text).font("Helvetica-Bold").fontSize(12).text(entry.title, PAGE_MARGIN);
          doc
            .fillColor(COLORS.muted)
            .font("Helvetica")
            .fontSize(9)
            .text(
              `${formatDate(entry.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${entryOrigin(entry)}`
            );
          doc.moveDown(0.5);

          // Images in rows, each row centered
          for (const row of layoutImageRows(images, contentWidth)) {
            const rowHeight = row[0].height;
            if (doc.y + rowHeight > pageBottom()) doc.addPage();
            const rowWidth = row.reduce((sum, cell) => sum + cell.width, 0) + IMAGE_GAP * (row.length - 1);
            let x = PAGE_MARGIN + (contentWidth - rowWidth) / 2;
            const y = doc.y;
            for (const cell of row) {
              doc.image(images[cell.index].data, x, y, { width: cell.width, height: cell.height });
              x += cell.width + IMAGE_GAP;
            }
            doc.y = y + rowHeight + IMAGE_GAP;
          }

          if (entry.content) {
            doc.moveDown(0.2);
            doc
              .fillColor(COLORS.text)
              .font("Helvetica")
              .fontSize(10)
              .text(entry.content, PAGE_MARGIN, doc.y, { width: contentWidth, paragraphGap: 3, lineGap: 1.5 });
          }
          doc.moveDown(1.4);
        }

        if (includePrecipitation) {
          drawPrecipitationTable(doc, monthlyTotals, importStations, contentWidth);
        }

        // Page numbers in the footer
        const range = doc.bufferedPageRange();
        for (let pageIndex = range.start; pageIndex < range.start + range.count; pageIndex++) {
          doc.switchToPage(pageIndex);
          // the footer lies in the bottom margin, without this pdfkit would start a new page
          const bottomMargin = doc.page.margins.bottom;
          doc.page.margins.bottom = 0;
          doc
            .fillColor(COLORS.muted)
            .font("Helvetica")
            .fontSize(8)
            .text(
              t("journal_report.page", { page: pageIndex + 1, total: range.count }),
              PAGE_MARGIN,
              doc.page.height - PAGE_MARGIN + 15,
              { align: "right", width: contentWidth, lineBreak: false }
            );
          doc.page.margins.bottom = bottomMargin;
        }
      });

      const fileName = `${t("journal_report.file_name", { fromDate: fromLabel, toDate: toLabel })}.pdf`;
      return { buffer, fileName };
    },
  };
}

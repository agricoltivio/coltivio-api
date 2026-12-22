import ExcelJS from "exceljs";
import createHttpError from "http-errors";
import { TFunction } from "i18next";
import JSZip from "jszip";

const SPREADSHEET_MAIN_NS_PREFIX = /xmlns:(\w+)="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/;
// Excel OOXML worksheet limits (XFD = column 16,384; max 1,048,576 rows)
const MAX_EXCEL_COLUMNS = 16_384;
const MAX_EXCEL_ROWS = 1_048_576;

// The TVD export since October 2026 is written with a prefixed namespace (<x:row>) and without
// row/cell references, both of which ExcelJS cannot read.
function stripSpreadsheetNamespacePrefix(xml: string): string {
  const prefix = xml.match(SPREADSHEET_MAIN_NS_PREFIX)?.[1];
  if (!prefix) {
    return xml;
  }
  return xml.replace(new RegExp(`<(/?)${prefix}:`, "g"), "<$1").replace(`xmlns:${prefix}=`, "xmlns=");
}

function columnLetters(columnNumber: number): string {
  if (!Number.isSafeInteger(columnNumber) || columnNumber < 1 || columnNumber > MAX_EXCEL_COLUMNS) {
    throw new Error(`Excel column index out of range: ${columnNumber}`);
  }
  let letters = "";
  let n = columnNumber;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function columnNumber(letters: string): number {
  if (letters.length === 0 || letters.length > 3) {
    throw new Error(`Excel column reference length out of range: ${letters.length}`);
  }
  let acc = 0;
  for (let i = 0; i < letters.length; i++) {
    acc = acc * 26 + letters.charCodeAt(i) - 64;
  }
  if (!Number.isSafeInteger(acc) || acc < 1 || acc > MAX_EXCEL_COLUMNS) {
    throw new Error(`Excel column index out of range: ${letters}`);
  }
  return acc;
}

function isTagNameBoundary(ch: string | undefined): boolean {
  return ch === undefined || ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === ">" || ch === "/";
}

function addMissingCellReferencesInRow(content: string, rowNumber: number): string {
  let cellColumn = 0;
  let pos = 0;
  let out = "";

  while (pos < content.length) {
    const start = content.indexOf("<c", pos);
    if (start === -1) {
      out += content.slice(pos);
      break;
    }
    if (!isTagNameBoundary(content[start + 2])) {
      out += content.slice(pos, start + 2);
      pos = start + 2;
      continue;
    }
    const end = content.indexOf(">", start + 2);
    if (end === -1) {
      out += content.slice(pos);
      break;
    }

    out += content.slice(pos, start);
    const selfClose = content[end - 1] === "/" ? "/" : "";
    const cellAttrs = content.slice(start + 2, selfClose ? end - 1 : end);
    const explicitRef = cellAttrs.match(/\br="([A-Z]+)(\d+)"/);
    if (explicitRef) {
      cellColumn = columnNumber(explicitRef[1]);
      out += `<c${cellAttrs}${selfClose}>`;
    } else {
      cellColumn += 1;
      out += `<c r="${columnLetters(cellColumn)}${rowNumber}"${cellAttrs}${selfClose}>`;
    }
    pos = end + 1;
  }

  return out;
}

// Fills in missing r attributes in linear time, assuming rows and cells without one follow their predecessor.
function addMissingCellReferences(xml: string): string {
  let rowNumber = 0;
  let pos = 0;
  let out = "";

  while (pos < xml.length) {
    const start = xml.indexOf("<row", pos);
    if (start === -1) {
      out += xml.slice(pos);
      break;
    }
    if (!isTagNameBoundary(xml[start + 4])) {
      out += xml.slice(pos, start + 4);
      pos = start + 4;
      continue;
    }
    const openEnd = xml.indexOf(">", start + 4);
    if (openEnd === -1) {
      out += xml.slice(pos);
      break;
    }

    out += xml.slice(pos, start);
    const isSelfClosing = xml[openEnd - 1] === "/";
    const rowAttrs = xml.slice(start + 4, isSelfClosing ? openEnd - 1 : openEnd);
    const explicitRow = rowAttrs.match(/\br="(\d+)"/);
    if (explicitRow) {
      if (explicitRow[1].length > 7) {
        throw new Error(`Excel row index length out of range: ${explicitRow[1].length}`);
      }
      const parsedRow = Number(explicitRow[1]);
      if (!Number.isSafeInteger(parsedRow) || parsedRow < 1 || parsedRow > MAX_EXCEL_ROWS) {
        throw new Error(`Excel row index out of range: ${explicitRow[1]}`);
      }
      rowNumber = parsedRow;
    } else {
      rowNumber += 1;
      if (rowNumber > MAX_EXCEL_ROWS) {
        throw new Error(`Excel row index out of range: ${rowNumber}`);
      }
    }
    const attrs = explicitRow ? rowAttrs : ` r="${rowNumber}"${rowAttrs}`;

    if (isSelfClosing) {
      out += `<row${attrs}/>`;
      pos = openEnd + 1;
      continue;
    }

    const closeStart = xml.indexOf("</row>", openEnd + 1);
    if (closeStart === -1) {
      out += xml.slice(start);
      break;
    }
    const content = xml.slice(openEnd + 1, closeStart);
    const cells = addMissingCellReferencesInRow(content, rowNumber);
    out += `<row${attrs}>${cells}</row>`;
    pos = closeStart + "</row>".length;
  }

  return out;
}

async function normalizeXlsx(fileBuffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(fileBuffer);
  for (const name of Object.keys(zip.files)) {
    if (!name.endsWith(".xml")) {
      continue;
    }
    const original = await zip.file(name)!.async("string");
    let xml = stripSpreadsheetNamespacePrefix(original);
    if (name.startsWith("xl/worksheets/")) {
      xml = addMissingCellReferences(xml);
    }
    if (xml !== original) {
      zip.file(name, xml);
    }
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

// Loads the first worksheet of an uploaded TVD export, or throws a localized 400 if the file can't be read.
export async function loadImportWorksheet(fileBuffer: Buffer, t: TFunction): Promise<ExcelJS.Worksheet> {
  let worksheet: ExcelJS.Worksheet | undefined;
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await normalizeXlsx(fileBuffer)) as unknown as ExcelJS.Buffer);
    worksheet = workbook.worksheets[0];
  } catch (error) {
    console.error("[animals-import] Could not read Excel file", error);
  }
  if (!worksheet) {
    throw createHttpError(400, t("animal_import.error_file_unreadable"));
  }
  return worksheet;
}

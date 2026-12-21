import { describe, it, expect, beforeAll } from "@jest/globals";
import ExcelJS from "exceljs";
import i18next, { TFunction } from "i18next";
import JSZip from "jszip";
import de from "../../resources/locales/de.json";
import { loadImportWorksheet } from "./import-workbook";

let t: TFunction;

beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({
    resources: { de: { translation: de } },
    lng: "de",
    fallbackLng: "de",
  });
  t = instance.t;
});

async function buildWorkbookWithSheetXml(sheetXml: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Sheet1").addRow(["placeholder"]);
  const baseBuf = Buffer.from(await wb.xlsx.writeBuffer());
  const zip = await JSZip.loadAsync(baseBuf);
  zip.file("xl/worksheets/sheet1.xml", sheetXml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("loadImportWorksheet", () => {
  it("normalizes TVD-style prefixed namespaces and missing row/cell references", async () => {
    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      "<x:sheetData>" +
      '<x:row><x:c t="inlineStr"><x:is><x:t>EarTag</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c></x:row>' +
      '<x:row><x:c t="inlineStr"><x:is><x:t>CH123</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>Bella</x:t></x:is></x:c></x:row>' +
      "</x:sheetData></x:worksheet>";
    const buf = await buildWorkbookWithSheetXml(sheetXml);

    const ws = await loadImportWorksheet(buf, t);
    expect(ws.getCell("A1").value).toBe("EarTag");
    expect(ws.getCell("B1").value).toBe("Name");
    expect(ws.getCell("A2").value).toBe("CH123");
    expect(ws.getCell("B2").value).toBe("Bella");
  });

  it("rejects overflowing column references (220x Z) immediately with HTTP 400 instead of hanging", async () => {
    const bigCol = "Z".repeat(220);
    const zip = new JSZip();
    zip.file(
      "xl/worksheets/sheet1.xml",
      `<worksheet><sheetData><row><c r="${bigCol}1"/><c/></row></sheetData></worksheet>`
    );
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

    const start = Date.now();
    await expect(loadImportWorksheet(buf, t)).rejects.toMatchObject({ status: 400 });
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("rejects out-of-range column (XFE) and row numbers with HTTP 400", async () => {
    const badColZip = new JSZip();
    badColZip.file(
      "xl/worksheets/sheet1.xml",
      '<worksheet><sheetData><row><c r="XFE1"/><c/></row></sheetData></worksheet>'
    );
    const badColBuf = await badColZip.generateAsync({ type: "nodebuffer" });
    await expect(loadImportWorksheet(badColBuf, t)).rejects.toMatchObject({ status: 400 });

    const badRowZip = new JSZip();
    badRowZip.file(
      "xl/worksheets/sheet1.xml",
      '<worksheet><sheetData><row r="99999999"><c/></row></sheetData></worksheet>'
    );
    const badRowBuf = await badRowZip.generateAsync({ type: "nodebuffer" });
    await expect(loadImportWorksheet(badRowBuf, t)).rejects.toMatchObject({ status: 400 });
  });

  it("handles many unclosed <row tags in linear time without regex backtracking", async () => {
    const unclosed = "<row a='1'>".repeat(20_000);
    const zip = new JSZip();
    zip.file("xl/worksheets/sheet1.xml", `<worksheet><sheetData>${unclosed}</sheetData></worksheet>`);
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

    const start = Date.now();
    await expect(loadImportWorksheet(buf, t)).rejects.toMatchObject({ status: 400 });
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

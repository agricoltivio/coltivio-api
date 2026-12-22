import { describe, it, expect } from "@jest/globals";
import JSZip from "jszip";
import { parseShapefileZip } from "./plot-shapefile-import";

function buildLv95Header(totalBytes: number): Buffer {
  const buf = Buffer.alloc(totalBytes);
  buf.writeInt32BE(9994, 0);
  buf.writeInt32BE(totalBytes / 2, 24);
  buf.writeInt32LE(1000, 28);
  buf.writeInt32LE(5, 32);
  buf.writeDoubleLE(2_600_000, 36);
  buf.writeDoubleLE(1_200_000, 44);
  buf.writeDoubleLE(2_600_100, 52);
  buf.writeDoubleLE(1_200_100, 60);
  return buf;
}

function buildValidOnePolygonShp(): Buffer {
  const buf = buildLv95Header(100 + 8 + 128);
  buf.writeInt32BE(1, 100);
  buf.writeInt32BE(64, 104); // 128 bytes
  buf.writeInt32LE(5, 108); // polygon
  buf.writeInt32LE(1, 108 + 36); // 1 part
  buf.writeInt32LE(5, 108 + 40); // 5 points
  buf.writeInt32LE(0, 108 + 44); // part 0 start
  const pts = [
    [2_600_000, 1_200_000],
    [2_600_100, 1_200_000],
    [2_600_100, 1_200_100],
    [2_600_000, 1_200_100],
    [2_600_000, 1_200_000],
  ];
  pts.forEach(([x, y], idx) => {
    buf.writeDoubleLE(x, 108 + 48 + idx * 16);
    buf.writeDoubleLE(y, 108 + 48 + idx * 16 + 8);
  });
  return buf;
}

function buildDbf(numRecords: number, headerLen = 33, recordLen = 1, fileSize?: number): Buffer {
  const buf = Buffer.alloc(fileSize ?? Math.max(headerLen + numRecords * recordLen, 64));
  buf[0] = 0x03;
  buf.writeUInt32LE(numRecords, 4);
  buf.writeUInt16LE(headerLen, 8);
  buf.writeUInt16LE(recordLen, 10);
  if (headerLen > 32 && 32 < buf.length) buf[32] = 0x0d;
  return buf;
}

async function zipShpDbf(shp: Buffer, dbf: Buffer): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("test.shp", shp);
  zip.file("test.dbf", dbf);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("parseShapefileZip header bounds", () => {
  it("parses a valid LV95 single-polygon shapefile", async () => {
    const parsed = await parseShapefileZip(await zipShpDbf(buildValidOnePolygonShp(), buildDbf(1)));
    expect(parsed.srid).toBe(2056);
    expect(parsed.features).toHaveLength(1);
    expect(parsed.features[0].rings[0]).toHaveLength(5);
  });

  it("rejects negative SHP record contentLength (-4 words) immediately with HTTP 400 instead of looping forever", async () => {
    const shp = buildLv95Header(112);
    shp.writeInt32BE(1, 100);
    shp.writeInt32BE(-4, 104); // -8 bytes -> previously offset = contentStart - 8 = offset
    shp.writeInt32LE(0, 108);

    const start = Date.now();
    await expect(parseShapefileZip(await zipShpDbf(shp, buildDbf(1)))).rejects.toMatchObject({ status: 400 });
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("rejects SHP polygon records whose part/point counts exceed record bounds with HTTP 400", async () => {
    const shp = buildValidOnePolygonShp();
    shp.writeInt32LE(5000, 108 + 40); // claims 5000 points inside a 128-byte record
    await expect(parseShapefileZip(await zipShpDbf(shp, buildDbf(1)))).rejects.toMatchObject({ status: 400 });
  });

  it("rejects DBF claiming 50,000,000 records in a 64-byte file immediately with HTTP 400", async () => {
    const shp = buildLv95Header(100);
    const dbf = buildDbf(50_000_000, 33, 1, 64);

    const start = Date.now();
    await expect(parseShapefileZip(await zipShpDbf(shp, dbf))).rejects.toMatchObject({ status: 400 });
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("rejects DBF with headerLength exceeding file size or zero recordLength with HTTP 400", async () => {
    const shp = buildLv95Header(100);
    await expect(parseShapefileZip(await zipShpDbf(shp, buildDbf(0, 9999, 1, 64)))).rejects.toMatchObject({
      status: 400,
    });
    await expect(parseShapefileZip(await zipShpDbf(shp, buildDbf(1, 33, 0, 64)))).rejects.toMatchObject({
      status: 400,
    });
  });
});

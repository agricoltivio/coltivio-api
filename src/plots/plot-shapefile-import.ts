import createHttpError from "http-errors";
import JSZip from "jszip";

// A feature as read from the shapefile: polygon rings in the source CRS plus the raw DBF attributes.
// Rings are kept as plain linework; PostGIS (ST_BuildArea) later assembles outer rings and holes.
export type ShapefileFeature = {
  rings: number[][][];
  properties: Record<string, string>;
};

export type ParsedShapefile = {
  srid: number;
  format: ShapefileFormat;
  features: ShapefileFeature[];
};

// Machine readable, the web app translates the code. value carries the offending attribute.
export type ShapefileParseError = {
  code: "invalid_usage_code" | "invalid_size" | "missing_geometry" | "invalid_geometry";
  value?: string;
};

export type ShapefilePlotFields = {
  externalId: string | null;
  name: string;
  localId: string | null;
  usage: number | null;
  usageName: string | null;
  // in m², null if the file has no usable size (falls back to computed area)
  size: number | null;
  cuttingDate: Date | null;
  municipality: string | null;
  parseErrors: ShapefileParseError[];
  // true if the name or usage could not be read from the file and a default was used
  usedDefaults: boolean;
};

export type ShapefileFormat = {
  name: string;
  // shown to the user, e.g. the cantonal system the export comes from
  label: string;
  // true if the format does not read any attributes, only the geometries
  geometryOnly: boolean;
  matches: (fieldNames: string[]) => boolean;
  // defaultName is used when the file has no usable name/parcel number for the feature
  toPlotFields: (properties: Record<string, string>, defaultName: string) => ShapefilePlotFields;
};

// "Übrige Dauerwiesen (ohne Weiden)", used when the file has no usage code
export const DEFAULT_USAGE_CODE = 613;

function emptyToNull(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// Parses an area given in Aren (1 a = 100 m²) to m².
function parseAres(value: string | null, parseErrors: ShapefileParseError[]): number | null {
  if (value === null) return null;
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) {
    parseErrors.push({ code: "invalid_size", value });
    return null;
  }
  return Math.round(parsed * 100);
}

function parseUsageCode(value: string | null, parseErrors: ShapefileParseError[]): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    parseErrors.push({ code: "invalid_usage_code", value });
    return null;
  }
  return parsed;
}

// LAWIS / LAWISplus "Geometriedaten exportieren", file betriebsansicht-kul.zip (one row per Kultur).
// Same export in all LAWIS cantons, verified with GR and ZH files.
const kulPolyFormat: ShapefileFormat = {
  name: "kul_poly",
  label: "LAWIS",
  geometryOnly: false,
  matches: (fieldNames) => ["AVParz", "LNFCode", "FlaeLN"].every((field) => fieldNames.includes(field)),
  toPlotFields: (properties, defaultName) => {
    const parseErrors: ShapefileParseError[] = [];
    const externalId = emptyToNull(properties.Ident);
    const localId = emptyToNull(properties.AVParz);

    const parsedUsage = parseUsageCode(emptyToNull(properties.LNFCode), parseErrors);

    // FlaeLN holds the area inside the LN, FlaeALN the area outside it (codes 09xx). Only one is set.
    const size =
      parseAres(emptyToNull(properties.FlaeLN), parseErrors) ?? parseAres(emptyToNull(properties.FlaeALN), parseErrors);

    return {
      externalId,
      name: localId ?? defaultName,
      localId,
      usage: parsedUsage ?? DEFAULT_USAGE_CODE,
      usageName: emptyToNull(properties.Nutzung),
      size,
      cuttingDate: null,
      municipality: emptyToNull(properties.Gemeinde),
      parseErrors,
      usedDefaults: localId === null || parsedUsage === null,
    };
  },
};

function lowerCaseKeys(properties: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(properties).map(([key, value]) => [key.toLowerCase(), value]));
}

// Acorda "Consultation > Export données géo" (GE, JU, NE, VD). Agridea documents the field names capitalised,
// their sample file has them in lower case, so case is ignored. The export has no cadastral parcel number,
// syncMissingLocalIds fills it in after the import.
const acordaFormat: ShapefileFormat = {
  name: "acorda",
  label: "Acorda",
  geometryOnly: false,
  matches: (fieldNames) => {
    const lowerCaseNames = fieldNames.map((field) => field.toLowerCase());
    return ["affectatio", "parcel_nam", "surface"].every((field) => lowerCaseNames.includes(field));
  },
  toPlotFields: (rawProperties, defaultName) => {
    const properties = lowerCaseKeys(rawProperties);
    const parseErrors: ShapefileParseError[] = [];
    const parcelName = emptyToNull(properties.parcel_nam);

    // code and French crop name in one field, e.g. "501 Blé"
    const [, usageCode, usageName] = emptyToNull(properties.affectatio)?.match(/^(\S+)\s*(.*)$/) ?? [];
    const parsedUsage = parseUsageCode(usageCode ?? null, parseErrors);

    return {
      externalId: emptyToNull(properties.id),
      name: parcelName ?? defaultName,
      localId: null,
      usage: parsedUsage ?? DEFAULT_USAGE_CODE,
      usageName: emptyToNull(usageName),
      size: parseAres(emptyToNull(properties.surface), parseErrors),
      cuttingDate: null,
      municipality: null,
      parseErrors,
      usedDefaults: parcelName === null || parsedUsage === null,
    };
  },
};

// Fallback for shapefiles with unknown (or no) attributes: only the geometry is imported,
// size is computed from the polygon.
const geometryOnlyFormat: ShapefileFormat = {
  name: "geometry_only",
  label: "",
  geometryOnly: true,
  matches: () => true,
  toPlotFields: (_properties, defaultName) => ({
    externalId: null,
    name: defaultName,
    localId: null,
    usage: DEFAULT_USAGE_CODE,
    usageName: null,
    size: null,
    cuttingDate: null,
    municipality: null,
    parseErrors: [],
    usedDefaults: true,
  }),
};

// Add further formats here when shapefiles with different property names show up.
// geometryOnlyFormat must stay last, it matches everything.
const shapefileFormats: ShapefileFormat[] = [kulPolyFormat, acordaFormat, geometryOnlyFormat];

const SHAPE_TYPE_NULL = 0;
const POLYGON_SHAPE_TYPES = [5, 15, 25]; // Polygon, PolygonZ, PolygonM (x/y layout is identical)
const MAX_SHAPES = 50_000;
const MAX_PARTS_PER_SHAPE = 10_000;
const MAX_POINTS_PER_SHAPE = 200_000;

function parseShp(buffer: Buffer): { rings: number[][][] }[] {
  const fileLengthWords = buffer.readInt32BE(24);
  if (fileLengthWords < 50) {
    throw createHttpError(400, "Shapefile header has an invalid file length");
  }
  const fileLengthInBytes = Math.min(fileLengthWords * 2, buffer.length);
  const records: { rings: number[][][] }[] = [];
  let offset = 100;
  while (offset + 8 <= fileLengthInBytes) {
    if (records.length >= MAX_SHAPES) {
      throw createHttpError(400, "Shapefile contains too many records");
    }
    const contentLengthWords = buffer.readInt32BE(offset + 4);
    const contentLengthInBytes = contentLengthWords * 2;
    const contentStart = offset + 8;
    // Every non-empty SHP record starts with a 4-byte shapeType (2 words); require positive length so offset advances.
    if (contentLengthWords < 2 || contentStart + contentLengthInBytes > fileLengthInBytes) {
      throw createHttpError(400, "Shapefile record length is invalid");
    }
    const shapeType = buffer.readInt32LE(contentStart);
    if (shapeType === SHAPE_TYPE_NULL) {
      records.push({ rings: [] });
    } else if (POLYGON_SHAPE_TYPES.includes(shapeType)) {
      if (contentLengthInBytes < 44) {
        throw createHttpError(400, "Shapefile polygon record is truncated");
      }
      const numberOfParts = buffer.readInt32LE(contentStart + 36);
      const numberOfPoints = buffer.readInt32LE(contentStart + 40);
      if (
        numberOfParts < 0 ||
        numberOfParts > MAX_PARTS_PER_SHAPE ||
        numberOfPoints < 0 ||
        numberOfPoints > MAX_POINTS_PER_SHAPE
      ) {
        throw createHttpError(400, "Shapefile polygon part or point count is invalid");
      }
      const requiredBytes = 44 + numberOfParts * 4 + numberOfPoints * 16;
      if (requiredBytes > contentLengthInBytes) {
        throw createHttpError(400, "Shapefile polygon geometry exceeds record bounds");
      }
      const partStartIndexes: number[] = [];
      for (let partIndex = 0; partIndex < numberOfParts; partIndex++) {
        const partStart = buffer.readInt32LE(contentStart + 44 + partIndex * 4);
        if (
          partStart < 0 ||
          partStart > numberOfPoints ||
          (partIndex > 0 && partStart < partStartIndexes[partIndex - 1])
        ) {
          throw createHttpError(400, "Shapefile polygon part index is out of bounds");
        }
        partStartIndexes.push(partStart);
      }
      const pointsStart = contentStart + 44 + numberOfParts * 4;
      const rings: number[][][] = [];
      for (let partIndex = 0; partIndex < numberOfParts; partIndex++) {
        const firstPoint = partStartIndexes[partIndex];
        const endPoint = partIndex + 1 < numberOfParts ? partStartIndexes[partIndex + 1] : numberOfPoints;
        const ring: number[][] = [];
        for (let pointIndex = firstPoint; pointIndex < endPoint; pointIndex++) {
          const pointOffset = pointsStart + pointIndex * 16;
          ring.push([buffer.readDoubleLE(pointOffset), buffer.readDoubleLE(pointOffset + 8)]);
        }
        rings.push(ring);
      }
      records.push({ rings });
    } else {
      throw createHttpError(400, `Unsupported shape type ${shapeType}, only polygons are supported`);
    }
    offset = contentStart + contentLengthInBytes;
  }
  return records;
}

function parseDbf(buffer: Buffer, encoding: string): { fieldNames: string[]; records: Record<string, string>[] } {
  const numberOfRecords = buffer.readUInt32LE(4);
  const headerLength = buffer.readUInt16LE(8);
  const recordLength = buffer.readUInt16LE(10);

  if (headerLength < 32 || headerLength > buffer.length) {
    throw createHttpError(400, "Shapefile DBF header length is invalid");
  }
  if (numberOfRecords > MAX_SHAPES) {
    throw createHttpError(400, "Shapefile DBF contains too many records");
  }
  if (numberOfRecords > 0 && (recordLength < 1 || headerLength + numberOfRecords * recordLength > buffer.length)) {
    throw createHttpError(400, "Shapefile DBF record length or count exceeds file size");
  }

  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    decoder = new TextDecoder("latin1");
  }

  const fields: { name: string; length: number }[] = [];
  let totalFieldBytes = 1; // deletion flag byte
  for (
    let descriptorOffset = 32;
    descriptorOffset + 32 <= headerLength && buffer[descriptorOffset] !== 0x0d;
    descriptorOffset += 32
  ) {
    const nameBytes = buffer.subarray(descriptorOffset, descriptorOffset + 11);
    const nullIndex = nameBytes.indexOf(0);
    const name = nameBytes.subarray(0, nullIndex === -1 ? 11 : nullIndex).toString("latin1");
    const length = buffer[descriptorOffset + 16];
    totalFieldBytes += length;
    fields.push({ name, length });
  }
  if (numberOfRecords > 0 && totalFieldBytes > recordLength) {
    throw createHttpError(400, "Shapefile DBF field descriptors exceed record length");
  }

  const records: Record<string, string>[] = [];
  for (let recordIndex = 0; recordIndex < numberOfRecords; recordIndex++) {
    const recordStart = headerLength + recordIndex * recordLength;
    // first byte is the deletion flag; deleted records still have a matching shape, so keep them aligned
    let fieldOffset = recordStart + 1;
    const record: Record<string, string> = {};
    for (const field of fields) {
      record[field.name] = decoder.decode(buffer.subarray(fieldOffset, fieldOffset + field.length)).trim();
      fieldOffset += field.length;
    }
    records.push(record);
  }
  return { fieldNames: fields.map((field) => field.name), records };
}

// Swiss coordinate systems are detected by their coordinate range, the .prj is not needed.
function detectSrid(buffer: Buffer): number {
  const minX = buffer.readDoubleLE(36);
  const minY = buffer.readDoubleLE(44);
  const maxX = buffer.readDoubleLE(52);
  const maxY = buffer.readDoubleLE(60);
  if (minX >= 2_400_000 && maxX <= 2_900_000 && minY >= 1_000_000 && maxY <= 1_350_000) return 2056; // LV95
  if (minX >= 400_000 && maxX <= 900_000 && minY >= 0 && maxY <= 350_000) return 21781; // LV03
  throw createHttpError(400, "Unsupported coordinate system, expected LV95 or LV03");
}

export async function parseShapefileZip(zipBuffer: Buffer): Promise<ParsedShapefile> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBuffer);
  } catch {
    throw createHttpError(400, "File is not a valid zip archive");
  }

  const entries = Object.values(zip.files).filter((entry) => !entry.dir && !entry.name.startsWith("__MACOSX/"));
  const shpEntries = entries.filter((entry) => entry.name.toLowerCase().endsWith(".shp"));
  if (shpEntries.length !== 1) {
    throw createHttpError(400, "Zip must contain exactly one .shp file");
  }
  // Files are found by extension only, file names don't matter. Only if there are several files with the
  // same extension, the one with the same base name as the .shp is taken.
  const basePath = shpEntries[0].name.slice(0, -4).toLowerCase();
  const findByExtension = (extension: string) => {
    const candidates = entries.filter((entry) => entry.name.toLowerCase().endsWith(extension));
    if (candidates.length === 1) return candidates[0];
    return candidates.find((entry) => entry.name.toLowerCase() === basePath + extension);
  };
  const dbfEntry = findByExtension(".dbf");
  if (!dbfEntry) {
    throw createHttpError(400, "Zip must contain a .dbf file");
  }
  const cpgEntry = findByExtension(".cpg");
  const encoding = cpgEntry ? (await cpgEntry.async("string")).trim().toLowerCase() : "latin1";

  const shpBuffer = await shpEntries[0].async("nodebuffer");
  const dbfBuffer = await dbfEntry.async("nodebuffer");
  if (shpBuffer.length < 100 || dbfBuffer.length < 32) {
    throw createHttpError(400, "Shapefile is incomplete");
  }

  const srid = detectSrid(shpBuffer);
  const shapes = parseShp(shpBuffer);
  const { fieldNames, records } = parseDbf(dbfBuffer, encoding);
  const format = shapefileFormats.find((candidate) => candidate.matches(fieldNames)) ?? geometryOnlyFormat;

  if (shapes.length !== records.length) {
    throw createHttpError(400, "Number of shapes and attribute records do not match");
  }

  return {
    srid,
    format,
    features: shapes.map((shape, index) => ({ rings: shape.rings, properties: records[index] })),
  };
}

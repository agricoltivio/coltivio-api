import { eq, getTableColumns, inArray, isNull, SQL, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import escapeRegExp from "lodash/escapeRegExp";
import {
  checkRotationDateOrder,
  CropRotation,
  DateRangeWithRecurrence,
  findActiveRotationOccurrence,
  rangesOverlap,
} from "../crop-rotations/crop-rotations";
import { TFunction } from "i18next";
import { RlsDb, Transaction } from "../db/db";
import { CodedError } from "../errors";
import {
  cropProtectionApplications,
  cropRotationYearlyRecurrences,
  cropRotations,
  farmIdColumnValue,
  fertilizerApplications,
  harvests,
  plots,
  tillages,
} from "../db/schema";
import { MultiPolygon } from "../geo/geojson";
import { getParcelsForEnvelopes } from "../geoadmin/geoadmin";
import { parseShapefileZip, ShapefileParseError, ShapefilePlotFields } from "./plot-shapefile-import";
import {
  findPresentOverlayExternalIds,
  insertPlotOverlays,
  isIgnoredUsage,
  isOverlayUsage,
  PlotOverlayInput,
} from "./plot-overlays";
import {
  createPlotsWithCrops,
  createRotationsForUsageCodes,
  findExistingCropsForUsageCodes,
  PlotWithCropInput,
} from "./create-plots-with-crops";
import { repairedMultiPolygon } from "./plot-geometry";
import { isKnownUsageCode } from "../crops/codeToCropsMapper";
import { todayUtcDay } from "../animals/animals";

export type SplitPlotInput = {
  geometry: MultiPolygon;
  name: string;
  size: number;
};

export type PlotCreateInput = Omit<
  typeof plots.$inferInsert,
  "id" | "farmId" | "geometry" | "archivedAt" | "legacyUsage"
> & {
  geometry: MultiPolygon;
  // Not stored on the plot: creating a plot with a usage code gives it a current-year rotation with the crop for that
  // code, the plot's usage code is then derived from that rotation. On update see updatePlot.
  usage?: number;
  // An explicit crop rotation for the new plot. Wins over `usage`.
  cropRotation?: PlotCreateCropRotationInput;
};
export type PlotCreateCropRotationInput = {
  cropId: string;
  fromDate: Date;
  toDate: Date;
  // undefined: the crop's default usage code
  usage?: number | null;
  sowingDate?: Date;
  recurrence?: { interval?: number; until?: Date };
};
export type PlotUpdateInput = Partial<Omit<PlotCreateInput, "archivedAt" | "cropRotation">> & { archived?: boolean };
export type Plot = Omit<typeof plots.$inferSelect, "geometry" | "legacyUsage"> & {
  geometry: MultiPolygon;
  currentCropRotation: CropRotation | null;
  // derived from the active crop rotation's usage code
  usage: number | null;
};
export type ShapefileImportCompleteness = "full" | "partial" | "geometries_only";
export type ShapefileImportPreviewRow = Omit<ShapefilePlotFields, "size" | "usedDefaults"> & {
  rowNumber: number;
  size: number;
  geometry: MultiPolygon | null;
  overlappingPlotIds: string[];
};
export type ShapefileImportOverlayRow = {
  rowNumber: number;
  externalId: string;
  name: string;
  localId: string | null;
  usage: number;
  usageName: string | null;
  size: number;
  geometry: MultiPolygon;
  alreadyPresent: boolean;
};
export type ShapefileImportPreview = {
  format: { name: string; label: string; geometryOnly: boolean };
  completeness: ShapefileImportCompleteness;
  rows: ShapefileImportPreviewRow[];
  overlays: ShapefileImportOverlayRow[];
};

// An import row conflicts with an existing plot if they share more than 1% of the smaller one. Borders
// digitised slightly differently by two sources leave slivers along shared edges (up to a few hundred m² on
// large plots), which are noise and not conflicts. The ratio needs no metric projection.
// Both sides are repaired first: an existing plot stored invalid (or an invalid row sent to the commit) makes
// ST_Intersection fail with a GEOS TopologyException, which would fail the whole import.
// The bounding box check on the raw geometries skips the repair for plots far away from the import (the bounding
// box of an invalid geometry is still well defined).
function overlapsSignificantly(existingGeometry: SQL, importGeometry: SQL): SQL {
  const existing = repairedMultiPolygon(existingGeometry);
  const imported = repairedMultiPolygon(importGeometry);
  return sql`${existingGeometry} && ${importGeometry}
    AND ST_Intersects(${existing}, ${imported})
    AND ST_Area(ST_Intersection(${existing}, ${imported}))
      > 0.01 * LEAST(ST_Area(${existing}), ST_Area(${imported}))`;
}

// Area in m² of the given geometry, in the Swiss projection like everywhere else
function areaSquareMeters(geometry: SQL): SQL<number> {
  return sql<number>`ST_Area(ST_Transform(${geometry}, 2056))`;
}

// Gaps between merged plots narrower than twice this are closed. Digitising gaps between neighbouring plots are
// centimetres; real features (ditches, paths, streams) are wider and must stay.
const MERGE_GAP_TOLERANCE_METERS = 0.25;

// Share of a plot a parcel has to cover to give the plot its number when syncing parcel numbers from geo.admin
const MIN_PARCEL_SHARE = 0.1;

// Strips narrower than twice this are removed from what remains of a plot after another plot was cut out of it.
// Boundaries of neighbouring plots and parcels differ by centimetres, so a cut leaves slivers along the shared
// border (seen: 73 slivers under 25 cm next to one real remaining piece over 1 m wide).
const CUT_SLIVER_TOLERANCE_METERS = 0.25;

// Plots are stored in EPSG:4326 and the slivers are removed in EPSG:2056. The roundtrip moves points by about a
// millimetre, so growing back by exactly the tolerance can end just inside the original edges. Growing back a bit
// further keeps the original edges after clipping (otherwise a cleaned neighbour can reach back into the cut plot).
const CUT_SLIVER_GROW_BACK_MARGIN_METERS = 0.01;

// Removes strips narrower than twice the tolerance (shrink, then grow back by the same distance) in the Swiss
// projection. Mitred joins keep the corners of the remaining parts sharp; growing back with them can overshoot the
// original outline a little at corners, so the result is clipped to the geometry it came from and never grows into
// the plot that was cut out.
function withoutSlivers(geometry: SQL): SQL {
  return sql`ST_Intersection(
    ${geometry},
    ST_Transform(
      ST_Buffer(
        ST_Buffer(ST_Transform(${geometry}, 2056), ${-CUT_SLIVER_TOLERANCE_METERS}, 'join=mitre'),
        ${CUT_SLIVER_TOLERANCE_METERS + CUT_SLIVER_GROW_BACK_MARGIN_METERS},
        'join=mitre'
      ),
      4326
    )
  )`;
}

// Cuts the given (already repaired) geometry out of all other active plots it overlaps, without the slivers the
// cut leaves along the border. The overlapping plots are repaired first, so a plot that was stored invalid does
// not block saving new ones.
// Plots that only share a border are left alone: cutting changes nothing there, but the repair would rewrite
// them (e.g. join the parts of an old merged plot) and replace their size.
async function cutOutOfOverlappingPlots(tx: Transaction, plotId: string, geometry: string) {
  // Each step is materialized, so every geometry operation runs once per overlapping plot (inlined, Postgres would
  // repeat them wherever a step's result is used more than once)
  await tx.execute(sql`
    with overlapping as materialized (
      select ${plots.id} as id, ${repairedMultiPolygon(sql`${plots.geometry}`)} as geometry
      from ${plots}
      where ${plots.id} <> ${plotId}
        and ${plots.archivedAt} is null
        and ST_Intersects(${plots.geometry}, ${geometry})
    ),
    remaining as materialized (
      select id, ST_Difference(geometry, ${geometry}) as geometry
      from overlapping
      where not ST_Touches(geometry, ${geometry})
    ),
    cleaned as materialized (
      select id, ${repairedMultiPolygon(withoutSlivers(sql`remaining.geometry`))} as geometry
      from remaining
    )
    update ${plots}
    set ${sql.identifier(plots.geometry.name)} = cleaned.geometry,
      ${sql.identifier(plots.size.name)} = ${areaSquareMeters(sql`cleaned.geometry`)}
    from cleaned
    where ${plots.id} = cleaned.id
  `);
}

// Copies the crop rotation covering today of a plot to other plots (split, merge), so they keep growing the same crop
// and keep its usage code. The copy starts at the current occurrence and keeps the recurrence. Returns false if the
// plot has no rotation covering today.
async function copyActiveRotation(tx: Transaction, fromPlotId: string, toPlotIds: string[]): Promise<boolean> {
  // Date-only columns: today as a day, else a rotation drops out on its last day once midnight has passed
  const today = todayUtcDay();
  const rotations = await tx.query.cropRotations.findMany({
    where: { plotId: fromPlotId },
    with: { recurrence: true, crop: { with: { family: true } } },
  });
  const activeOccurrence = findActiveRotationOccurrence(rotations, today);
  if (!activeOccurrence) return false;
  for (const toPlotId of toPlotIds) {
    const [copiedRotation] = await tx
      .insert(cropRotations)
      .values({
        ...farmIdColumnValue,
        plotId: toPlotId,
        cropId: activeOccurrence.cropId,
        sowingDate: activeOccurrence.sowingDate,
        fromDate: activeOccurrence.fromDate,
        toDate: activeOccurrence.toDate,
        usage: activeOccurrence.usage,
      })
      .returning({ id: cropRotations.id });
    if (activeOccurrence.recurrence) {
      await tx.insert(cropRotationYearlyRecurrences).values({
        ...farmIdColumnValue,
        cropRotationId: copiedRotation.id,
        interval: activeOccurrence.recurrence.interval,
        until: activeOccurrence.recurrence.until,
      });
    }
  }
  return true;
}

// The date range of a rotation created together with a plot, as the rotation checks take it
function explicitRotationRange(rotation: PlotCreateCropRotationInput): DateRangeWithRecurrence {
  return {
    fromDate: rotation.fromDate,
    toDate: rotation.toDate,
    recurrence: rotation.recurrence
      ? { interval: rotation.recurrence.interval ?? 1, until: rotation.recurrence.until ?? null }
      : null,
  };
}

export function plotsApi(rlsDb: RlsDb, t: TFunction) {
  return {
    // The farm's existing crop for a usage code (e.g. of a parcel from the registry), to preselect it when a plot is
    // created. Same lookup as for plots created with a usage code, but nothing is created: null without a match.
    async findCropIdForUsageCode(farmId: string, usage: number): Promise<string | null> {
      // a code outside the federal list would map to the farm's "unknown" crop: no suggestion for it
      if (!isKnownUsageCode(usage)) return null;
      return rlsDb.rls(async (tx) => {
        const { cropByCode } = await findExistingCropsForUsageCodes(tx, farmId, t, [usage]);
        return cropByCode.get(usage)?.id ?? null;
      });
    },

    async createPlot(farmId: string, plotInput: PlotCreateInput): Promise<Plot> {
      const [plotId] = await this.createPlots(farmId, [plotInput]);
      const plot = await this.getPlotById(plotId);
      return plot!;
    },

    // Creates all plots in a single transaction. Each new plot is cut out of the existing plots it overlaps.
    // A usage code (e.g. from the parcel registry) gives the plot a current-year rotation with the crop for that code.
    async createPlots(farmId: string, plotInputs: PlotCreateInput[]): Promise<string[]> {
      // needs no database: fails before anything is written
      for (const { cropRotation } of plotInputs) {
        if (cropRotation) checkRotationDateOrder(explicitRotationRange(cropRotation));
      }
      return rlsDb.rls(async (tx) => {
        const createdPlotIds: string[] = [];
        const usageCodeEntries: { plotId: string; usage: number }[] = [];
        const explicitRotations: { plotId: string; rotation: PlotCreateCropRotationInput }[] = [];
        for (const { usage, cropRotation, ...plotInput } of plotInputs) {
          const [plot] = await tx
            .insert(plots)
            .values({
              ...plotInput,
              ...farmIdColumnValue,
              geometry: repairedMultiPolygon(sql`ST_GeomFromGeoJSON(${JSON.stringify(plotInput.geometry)})`),
            })
            .returning({ id: plots.id, geom: plots.geometry, isEmpty: sql<boolean>`ST_IsEmpty(${plots.geometry})` });
          if (plot.isEmpty) {
            throw new CodedError("invalid_geometry", "Plot geometry has no area");
          }

          await cutOutOfOverlappingPlots(tx, plot.id, plot.geom);
          createdPlotIds.push(plot.id);
          if (cropRotation) explicitRotations.push({ plotId: plot.id, rotation: cropRotation });
          else if (usage !== undefined) usageCodeEntries.push({ plotId: plot.id, usage });
        }
        await createRotationsForUsageCodes(tx, farmId, t, usageCodeEntries);

        // Explicit rotations: the plot is new, so there is nothing to overlap with, only the date order to check
        for (const { plotId, rotation } of explicitRotations) {
          const { recurrence } = explicitRotationRange(rotation);
          // through RLS: a crop of another farm is not found
          const crop = await tx.query.crops.findFirst({
            where: { id: rotation.cropId },
            columns: { id: true, usage: true },
          });
          if (!crop) {
            throw new CodedError("crop_not_found", "Crop not found");
          }
          const [createdRotation] = await tx
            .insert(cropRotations)
            .values({
              plotId,
              cropId: rotation.cropId,
              fromDate: rotation.fromDate,
              toDate: rotation.toDate,
              sowingDate: rotation.sowingDate,
              usage: rotation.usage !== undefined ? rotation.usage : crop.usage,
              ...farmIdColumnValue,
            })
            .returning({ id: cropRotations.id });
          if (recurrence) {
            await tx.insert(cropRotationYearlyRecurrences).values({
              cropRotationId: createdRotation.id,
              ...farmIdColumnValue,
              ...recurrence,
            });
          }
        }
        return createdPlotIds;
      });
    },

    async previewShapefileImport(zipBuffer: Buffer): Promise<ShapefileImportPreview> {
      const { srid, format, features } = await parseShapefileZip(zipBuffer);
      return rlsDb.rls(async (tx) => {
        type ProcessedFeature = {
          rowNumber: number;
          fields: ShapefilePlotFields;
          parseErrors: ShapefileParseError[];
          geometry: MultiPolygon | null;
          area: number | null;
          geometryHash: string | null;
          overlappingPlotIds: string[];
        };
        const processed: ProcessedFeature[] = [];
        // set as soon as any row needed a default name or usage
        let anyRowUsedDefaults = false;
        for (const [index, feature] of features.entries()) {
          const rowNumber = index + 1;
          const fields = format.toPlotFields(feature.properties, `${t("plots.plot")} ${rowNumber}`);
          if (fields.usedDefaults) {
            anyRowUsedDefaults = true;
          }
          const parseErrors = [...fields.parseErrors];
          if (feature.rings.length === 0) {
            parseErrors.push({ code: "missing_geometry" });
            processed.push({
              rowNumber,
              fields,
              parseErrors,
              geometry: null,
              area: null,
              geometryHash: null,
              overlappingPlotIds: [],
            });
            continue;
          }

          // Same steps as "Fix geometries" + "Promote to multipart" in QGIS: assemble polygons (with holes)
          // from the rings, reproject to WGS84, make valid, keep only polygon parts and force a MultiPolygon.
          const ringsGeoJson = JSON.stringify({ type: "MultiLineString", coordinates: feature.rings });
          const [result] = await tx.execute<{
            geometry: MultiPolygon | null;
            area: number | null;
            geometry_hash: string | null;
            overlapping_plot_ids: string[];
          }>(sql`
            WITH import_geometry AS (
              SELECT ST_ForcePolygonCCW(ST_Multi(ST_CollectionExtract(ST_MakeValid(
                ST_Transform(ST_BuildArea(ST_SetSRID(ST_GeomFromGeoJSON(${ringsGeoJson}), ${srid}::int)), 4326),
                'method=structure'), 3))) AS geom
            )
            SELECT
              CASE WHEN ST_IsEmpty(import_geometry.geom) THEN NULL ELSE ST_AsGeoJSON(import_geometry.geom)::json END AS geometry,
              ST_Area(ST_Transform(import_geometry.geom, 2056)) AS area,
              CASE WHEN ST_IsEmpty(import_geometry.geom) THEN NULL ELSE md5(ST_AsBinary(import_geometry.geom)) END AS geometry_hash,
              COALESCE((
                SELECT json_agg(${plots.id})
                FROM ${plots}
                WHERE ${plots.archivedAt} IS NULL
                  AND ${overlapsSignificantly(sql`${plots.geometry}`, sql`import_geometry.geom`)}
              ), '[]'::json) AS overlapping_plot_ids
            FROM import_geometry
          `);

          if (!result?.geometry) {
            parseErrors.push({ code: "invalid_geometry" });
          }
          processed.push({
            rowNumber,
            fields,
            parseErrors,
            geometry: result?.geometry ?? null,
            area: result?.area ?? null,
            geometryHash: result?.geometry_hash ?? null,
            overlappingPlotIds: result?.overlapping_plot_ids ?? [],
          });
        }

        // Overlay elements (trees, Ackerschonstreifen) are stored apart from the plots. Rows without a
        // geometry stay in the plot list so the user sees the error.
        const isOverlayRow = (row: ProcessedFeature) => row.geometry !== null && isOverlayUsage(row.fields.usage);
        const importedRows = processed.filter((row) => !isIgnoredUsage(row.fields.usage));
        const plotRows = importedRows.filter((row) => !isOverlayRow(row));
        const overlayRows = importedRows.filter(isOverlayRow);

        // A parcel number that repeats in the file (several Kulturen on one parcel) gets the crop appended
        // to its name, e.g. "306 Winterweizen", so the plots can be told apart.
        const localIdCounts = new Map<string, number>();
        for (const row of plotRows) {
          if (row.fields.localId !== null) {
            localIdCounts.set(row.fields.localId, (localIdCounts.get(row.fields.localId) ?? 0) + 1);
          }
        }
        const nameFor = (row: ProcessedFeature) => {
          const { localId, name, usage, usageName } = row.fields;
          if (localId === null || name !== localId || (localIdCounts.get(localId) ?? 0) < 2) return name;
          const label =
            usage !== null && isKnownUsageCode(usage)
              ? // @ts-ignore the code list is not part of the typed keys, same cast as in codeToCropsMapper
                (t(`crops.codes.${usage}`) as string)
              : (usageName ?? String(row.rowNumber));
          return `${localId} ${label}`;
        };

        // without an id in the file, geometry plus usage identifies the overlay (one area can carry several tree types)
        const overlayExternalId = (row: ProcessedFeature) =>
          row.fields.externalId ?? `${row.geometryHash}:${row.fields.usage}`;
        const presentOverlayIds = await findPresentOverlayExternalIds(tx, overlayRows.map(overlayExternalId));

        let completeness: ShapefileImportCompleteness = "full";
        if (format.geometryOnly) {
          completeness = "geometries_only";
        } else if (anyRowUsedDefaults) {
          completeness = "partial";
        }
        return {
          format: { name: format.name, label: format.label, geometryOnly: format.geometryOnly },
          completeness,
          rows: plotRows.map((row) => ({
            rowNumber: row.rowNumber,
            externalId: row.fields.externalId,
            name: nameFor(row),
            localId: row.fields.localId,
            usage: row.fields.usage,
            usageName: row.fields.usageName,
            size: row.fields.size ?? Math.round(row.area ?? 0),
            cuttingDate: row.fields.cuttingDate,
            municipality: row.fields.municipality,
            geometry: row.geometry,
            overlappingPlotIds: row.overlappingPlotIds,
            parseErrors: row.parseErrors,
          })),
          overlays: overlayRows.map((row) => ({
            rowNumber: row.rowNumber,
            externalId: overlayExternalId(row),
            name: row.fields.name,
            localId: row.fields.localId,
            usage: row.fields.usage!,
            usageName: row.fields.usageName,
            size: row.fields.size ?? Math.round(row.area ?? 0),
            geometry: row.geometry!,
            alreadyPresent: presentOverlayIds.has(overlayExternalId(row)),
          })),
        };
      });
    },

    // Writes the rows the user selected in the import preview. Unlike manual plot creation, existing plots
    // are never cut: the whole import fails if a row overlaps one of them.
    async commitShapefileImport(
      farmId: string,
      source: string,
      rows: PlotWithCropInput[],
      overlays: PlotOverlayInput[]
    ): Promise<{ created: number; overlaysCreated: number; overlaysSkipped: number }> {
      const nonOverlayUsages = overlays.filter((overlay) => !isOverlayUsage(overlay.usage)).map((o) => o.usage);
      if (nonOverlayUsages.length > 0) {
        throw createHttpError(400, `Overlays with a usage code that is not an overlay: ${nonOverlayUsages.join(", ")}`);
      }
      return rlsDb.rls(async (tx) => {
        if (rows.length > 0) {
          // checked in the same transaction as the insert, the preview may be outdated
          const overlaps = await tx.execute<{ row_number: number; plot_id: string }>(sql`
            SELECT import_rows.row_number, ${plots.id} AS plot_id
            FROM json_array_elements(${JSON.stringify(rows.map((row) => row.geometry))}::json)
              WITH ORDINALITY AS import_rows(geometry, row_number)
            JOIN ${plots}
              ON ${plots.archivedAt} IS NULL
              AND ${overlapsSignificantly(sql`${plots.geometry}`, sql`ST_GeomFromGeoJSON(import_rows.geometry::text)`)}
            ORDER BY import_rows.row_number
          `);
          if (overlaps.length > 0) {
            const conflicts = overlaps.map((overlap) => `row ${overlap.row_number} overlaps plot ${overlap.plot_id}`);
            throw createHttpError(409, `Import overlaps existing plots: ${conflicts.join(", ")}`);
          }
        }
        const plotIds = await createPlotsWithCrops(tx, farmId, t, rows);
        const overlayResult = await insertPlotOverlays(tx, farmId, source, overlays);
        return {
          created: plotIds.length,
          overlaysCreated: overlayResult.created,
          overlaysSkipped: overlayResult.skipped,
        };
      });
    },

    async getPlotById(id: string): Promise<Plot | undefined> {
      return rlsDb.rls(async (tx) => {
        // Date-only columns: today as a day, else a rotation drops out on its last day once midnight has passed
        const today = todayUtcDay();
        const plot = await tx.query.plots.findFirst({
          where: { id },
          with: {
            cropRotations: {
              where: {
                fromDate: { lte: today },
                OR: [
                  { toDate: { gte: today } },
                  {
                    recurrence: {
                      OR: [{ until: { isNull: true } }, { until: { gte: today } }],
                    },
                  },
                ],
              },
              orderBy: { fromDate: "desc" },
              with: {
                crop: { with: { family: true } },
                recurrence: true,
              },
            },
          },
          extras: {
            geometry: (t) => sql<MultiPolygon>`ST_AsGeoJSON(${t.geometry})::json`.as("geometry"),
          },
        });
        if (plot) {
          const { cropRotations, legacyUsage: _legacyUsage, ...rest } = plot;
          const currentCropRotation = findActiveRotationOccurrence(cropRotations, today);
          return {
            ...rest,
            currentCropRotation,
            usage: currentCropRotation ? currentCropRotation.usage : null,
          };
        }
      });
    },

    async getPlotsForFarm(farmId: string, includeArchived: boolean = false): Promise<Plot[]> {
      return rlsDb.rls(async (tx) => {
        // Date-only columns: today as a day, else a rotation drops out on its last day once midnight has passed
        const today = todayUtcDay();
        const plots = await tx.query.plots.findMany({
          where: includeArchived ? { farmId } : { farmId, archivedAt: { isNull: true } },
          orderBy: (plots, { asc }) => [asc(plots.name), asc(plots.localId)],
          with: {
            cropRotations: {
              orderBy: { fromDate: "desc" },
              where: {
                fromDate: { lte: today },
                OR: [
                  { toDate: { gte: today } },
                  {
                    recurrence: {
                      OR: [{ until: { isNull: true } }, { until: { gte: today } }],
                    },
                  },
                ],
              },
              with: {
                crop: { with: { family: true } },
                recurrence: true,
              },
            },
          },
          extras: {
            geometry: (t) => sql<MultiPolygon>`ST_AsGeoJSON(${t.geometry})::json`.as("geometry"),
          },
        });
        return plots.map(({ cropRotations, legacyUsage: _legacyUsage, ...plot }) => {
          const currentCropRotation = findActiveRotationOccurrence(cropRotations, today);
          return {
            ...plot,
            currentCropRotation,
            usage: currentCropRotation ? currentCropRotation.usage : null,
          };
        });
      });
    },

    async updatePlot(id: string, data: PlotUpdateInput): Promise<Plot> {
      const { archived, usage, geometry, ...plotData } = data;
      const result = await rlsDb.rls(async (tx) => {
        const plotValues = {
          ...plotData,
          ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
          ...(geometry ? { geometry: repairedMultiPolygon(sql`ST_GeomFromGeoJSON(${JSON.stringify(geometry)})`) } : {}),
        };
        const plotColumns = {
          id: plots.id,
          geometry: plots.geometry,
          archivedAt: plots.archivedAt,
          farmId: plots.farmId,
          isEmpty: sql<boolean>`ST_IsEmpty(${plots.geometry})`,
        };
        // an update with only a usage code (older app versions) has no plot column to set. Input fields that aren't
        // plot columns (plotId, additionalUsages) are dropped by drizzle and don't count.
        const plotColumnNames = Object.keys(getTableColumns(plots));
        const hasPlotValues = Object.entries(plotValues).some(
          ([key, value]) => value !== undefined && plotColumnNames.includes(key)
        );
        const [plot] = hasPlotValues
          ? await tx.update(plots).set(plotValues).where(eq(plots.id, id)).returning(plotColumns)
          : await tx.select(plotColumns).from(plots).where(eq(plots.id, id));
        if (!plot) throw createHttpError(404, "Plot not found");

        // Older app versions still edit the usage code on the plot. It lives on the crop rotations now: it goes onto
        // the rotation covering today, or without one into a new current-year rotation like on plot create (only if
        // that doesn't overlap a rotation of the plot, otherwise the code is dropped as before).
        if (usage !== undefined) {
          // Date-only columns: today as a day, else a rotation drops out on its last day once midnight has passed
          const today = todayUtcDay();
          const plotRotations = await tx.query.cropRotations.findMany({
            where: { plotId: id },
            with: { recurrence: true, crop: { with: { family: true } } },
          });
          const activeOccurrence = findActiveRotationOccurrence(plotRotations, today);
          if (activeOccurrence) {
            if (activeOccurrence.usage !== usage) {
              await tx.update(cropRotations).set({ usage }).where(eq(cropRotations.id, activeOccurrence.id));
            }
          } else {
            const currentYear = today.getFullYear();
            // same range as createRotationsForUsageCodes creates
            const currentYearRange = {
              fromDate: new Date(Date.UTC(currentYear, 0, 1)),
              toDate: new Date(Date.UTC(currentYear, 11, 31)),
              recurrence: { interval: 1, until: null },
            };
            const overlapsExisting = plotRotations.some((rotation) =>
              rangesOverlap(
                { fromDate: rotation.fromDate, toDate: rotation.toDate, recurrence: rotation.recurrence },
                currentYearRange
              )
            );
            if (!overlapsExisting) {
              await createRotationsForUsageCodes(tx, plot.farmId, t, [{ plotId: id, usage }]);
            }
          }
        }

        if (data.geometry) {
          if (plot.isEmpty) {
            throw new CodedError("invalid_geometry", "Plot geometry has no area");
          }
          // Archived plots may overlap active ones, so they don't cut anything
          if (!plot.archivedAt) {
            await cutOutOfOverlappingPlots(tx, plot.id, plot.geometry);
          }
        }
        return plot;
      });
      const plot = await this.getPlotById(result.id);
      return plot!;
    },

    async deletePlot(id: string): Promise<void> {
      return rlsDb.rls(async (tx) => {
        await tx.delete(plots).where(eq(plots.id, id));
      });
    },

    async splitPlot(
      plotId: string,
      subPlots: SplitPlotInput[],
      options:
        | { strategy: "keep_reference"; originalPlotName?: string; archiveReference?: boolean }
        | { strategy: "delete_and_migrate"; migrateToIndex: number }
    ): Promise<Plot[]> {
      const createdIds = await rlsDb.rls(async (tx) => {
        const originalPlot = await tx.query.plots.findFirst({
          where: { id: plotId },
        });
        if (!originalPlot) throw new Error("Plot not found");

        const ids: string[] = [];

        // Create sub-plots
        for (const subPlot of subPlots) {
          const geometry = repairedMultiPolygon(sql`ST_GeomFromGeoJSON(${JSON.stringify(subPlot.geometry)})`);
          const [created] = await tx
            .insert(plots)
            .values({
              ...farmIdColumnValue,
              name: subPlot.name,
              size: subPlot.size,
              cuttingDate: originalPlot.cuttingDate,
              localId: originalPlot.localId,
              geometry,
            })
            .returning({ id: plots.id, isEmpty: sql<boolean>`ST_IsEmpty(${plots.geometry})` });
          if (created.isEmpty) {
            throw new CodedError("invalid_geometry", "Sub-plot geometry has no area");
          }
          ids.push(created.id);
        }

        // The sub-plots keep growing what the original plot grows (and so keep its usage code).
        // With delete_and_migrate the target sub-plot receives the original rotations instead.
        await copyActiveRotation(
          tx,
          plotId,
          options.strategy === "delete_and_migrate" ? ids.filter((_, index) => index !== options.migrateToIndex) : ids
        );

        if (options.strategy === "keep_reference") {
          // Original plot is kept as a reference only (for field calendar etc.) with no area.
          // All area goes to the sub-plots.
          await tx
            .update(plots)
            .set({
              geometry: sql<MultiPolygon>`ST_GeomFromGeoJSON(${JSON.stringify({ type: "MultiPolygon", coordinates: [] })})`,
              size: 0,
              ...(options.originalPlotName ? { name: options.originalPlotName } : {}),
              ...(options.archiveReference ? { archivedAt: new Date() } : {}),
            })
            .where(eq(plots.id, plotId));
        } else {
          // Migrate all historical references to the chosen sub-plot, then delete original
          const targetId = ids[options.migrateToIndex];
          if (!targetId) throw new Error("migrateToIndex out of bounds");

          const migrationTables = [
            cropRotations,
            tillages,
            cropProtectionApplications,
            harvests,
            fertilizerApplications,
          ] as const;
          for (const table of migrationTables) {
            await tx.update(table).set({ plotId: targetId }).where(eq(table.plotId, plotId));
          }

          await tx.delete(plots).where(eq(plots.id, plotId));
        }

        return ids;
      });

      // Fetch and return all created sub-plots
      const result: Plot[] = [];
      for (const id of createdIds) {
        const plot = await this.getPlotById(id);
        if (plot) result.push(plot);
      }
      return result;
    },

    async mergePlots(
      farmId: string,
      plotIds: string[],
      plotData: {
        name: string;
        localId?: string;
        // plot whose active crop rotation the merged plot takes over, defaults to the first plot
        primaryPlotId?: string;
        // only used if the primary plot has no active rotation: gives the merged plot a rotation for that code
        usage?: number;
        additionalUsages?: string;
        cuttingDate?: Date | null;
        additionalNotes?: string;
      },
      options: { strategy: "keep_reference"; archiveReference?: boolean } | { strategy: "delete_and_migrate" }
    ): Promise<Plot> {
      const newPlotId = await rlsDb.rls(async (tx) => {
        // Union of the source plots: adjacent plots become one polygon, plots that don't touch stay separate parts.
        // Collecting them instead would keep the shared edges, which makes the MultiPolygon invalid.
        // Neighbouring plots rarely share the exact same border, so the union keeps thin slivers (holes or notches)
        // where they don't quite touch. Growing the union and shrinking it back (in metres) closes those gaps.
        // Mitre joins keep the corners sharp; round joins would turn every inner corner into an arc of extra vertices
        // that also reaches into neighbouring plots.
        const unionGeometry = sql`(SELECT ST_Transform(ST_Buffer(ST_Buffer(ST_Transform(ST_Union(${repairedMultiPolygon(sql`${plots.geometry}`)}), 2056), ${MERGE_GAP_TOLERANCE_METERS}, 'join=mitre'), ${-MERGE_GAP_TOLERANCE_METERS}, 'join=mitre'), 4326) FROM ${plots} WHERE ${inArray(plots.id, plotIds)})`;
        const collectedGeometry = repairedMultiPolygon(unionGeometry);

        const [newPlot] = await tx
          .insert(plots)
          .values({
            ...farmIdColumnValue,
            name: plotData.name,
            localId: plotData.localId,
            cuttingDate: plotData.cuttingDate,
            size: areaSquareMeters(collectedGeometry),
            geometry: collectedGeometry,
          })
          .returning({ id: plots.id, geometry: plots.geometry, isEmpty: sql<boolean>`ST_IsEmpty(${plots.geometry})` });
        if (newPlot.isEmpty) {
          throw new CodedError("invalid_geometry", "Merged plot geometry has no area");
        }

        // The merged plot keeps growing what the primary plot grows (and so keeps its usage code). Older app versions
        // send the primary plot's usage code instead, used when the primary plot has no active rotation.
        const primaryPlotId =
          plotData.primaryPlotId && plotIds.includes(plotData.primaryPlotId) ? plotData.primaryPlotId : plotIds[0];
        const copied = await copyActiveRotation(tx, primaryPlotId, [newPlot.id]);
        if (!copied && plotData.usage !== undefined) {
          await createRotationsForUsageCodes(tx, farmId, t, [{ plotId: newPlot.id, usage: plotData.usage }]);
        }

        if (options.strategy === "delete_and_migrate") {
          // Migrate relation tables (excluding cropRotations) from source plots to new plot
          const migrationTables = [tillages, cropProtectionApplications, harvests, fertilizerApplications] as const;
          for (const table of migrationTables) {
            await tx.update(table).set({ plotId: newPlot.id }).where(inArray(table.plotId, plotIds));
          }

          // Delete source plots (cascade deletes their crop rotations)
          await tx.delete(plots).where(inArray(plots.id, plotIds));
        } else {
          // Set the source plots geometry and size to empty
          await tx
            .update(plots)
            .set({
              geometry: sql<MultiPolygon>`ST_GeomFromGeoJSON(${JSON.stringify({
                type: "MultiPolygon",
                coordinates: [],
              })})`,
              size: 0,
              ...(options.archiveReference ? { archivedAt: new Date() } : {}),
            })
            .where(inArray(plots.id, plotIds));
        }

        // Closing the gaps can grow the merged plot slightly into neighbouring plots; the source plots are
        // already empty or deleted at this point, so only other plots are cut
        await cutOutOfOverlappingPlots(tx, newPlot.id, newPlot.geometry);

        return newPlot.id;
      });

      const plot = await this.getPlotById(newPlotId);
      return plot!;
    },

    // The geo.admin requests run between two transactions, so no connection is held while they're waiting
    async syncMissingLocalIds(): Promise<void> {
      const plotGroups = await rlsDb.rls(async (tx) => {
        const clusters = await tx.$with("clusters").as(
          tx
            .select({
              farmId: plots.farmId,
              cluster: sql`UNNEST(ST_ClusterWithin(${plots.geometry}, 0.0005) over (partition by ${plots.farmId}))`.as(
                "cluster"
              ),
            })
            .from(plots)
            .where(isNull(plots.localId))
        );

        const envelopes = await tx.$with("envelopes").as(
          tx
            .select({
              farmId: clusters.farmId,
              box: sql`ST_Extent(${clusters.cluster})`.as("box"),
            })
            .from(clusters)
            .groupBy(clusters.farmId, clusters.cluster)
        );

        const selectEsriEnvelope = sql<string>` 
        ST_XMin(${envelopes.box})::TEXT || ',' ||
        ST_YMin(${envelopes.box})::TEXT || ',' ||
        ST_XMax(${envelopes.box})::TEXT || ',' ||
        ST_YMax(${envelopes.box})::TEXT
        `;
        return tx
          .with(clusters, envelopes)
          .select({ farmId: envelopes.farmId, envelope: selectEsriEnvelope })
          .from(envelopes);
      });
      if (plotGroups.length === 0) return;

      const geoAdminParcels = await getParcelsForEnvelopes(plotGroups.map((group) => group.envelope));
      // Only real-estate parcels: building rights (SelbstRecht.Baurecht) lie on top of them with their own number
      const realEstateParcels = geoAdminParcels
        .filter((parcel) => parcel.properties.realestate_type === "Liegenschaft" && parcel.properties.number)
        .map((parcel) => ({ number: parcel.properties.number, geometry: parcel.geometry }));
      if (realEstateParcels.length === 0) return;

      // Only generated names give way to the parcel number: "3" from farm creation, "Schlag 3" from a file
      // import. Names the farmer chose (e.g. from the Acorda export) are kept.
      const defaultNamePattern = `^(${escapeRegExp(t("plots.plot"))} )?[0-9]+$`;

      await rlsDb.rls(async (tx) => {
        // Each plot gets the number of the parcel it overlaps most. Fields often span several parcels, so
        // requiring the plot to lie inside one parcel would leave many of them without a number. A parcel
        // has to cover at least MIN_PARCEL_SHARE of the plot, so a neighbour touched by a digitizing offset
        // doesn't give its number when the plot's own parcel is missing from the results. Hand-drawn plots
        // can be self-intersecting, ST_MakeValid keeps them from failing the whole update.
        await tx.execute(sql`
          WITH parcels AS (
            SELECT
              parcel ->> 'number' AS number,
              ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(parcel ->> 'geometry'), 4326)) AS geometry
            FROM json_array_elements(${JSON.stringify(realEstateParcels)}::json) AS parcel
          ),
          missing_plots AS (
            SELECT ${plots.id} AS plot_id, ST_MakeValid(${plots.geometry}) AS geometry
            FROM ${plots}
            WHERE ${plots.localId} IS NULL
          ),
          parcel_overlaps AS (
            SELECT
              missing_plots.plot_id,
              parcels.number,
              ST_Area(ST_Intersection(parcels.geometry, missing_plots.geometry)) AS overlap_area,
              ST_Area(missing_plots.geometry) AS plot_area
            FROM missing_plots
            JOIN parcels ON ST_Intersects(parcels.geometry, missing_plots.geometry)
          ),
          best_parcels AS (
            SELECT DISTINCT ON (plot_id) plot_id, number
            FROM parcel_overlaps
            WHERE plot_area > 0 AND overlap_area / plot_area >= ${MIN_PARCEL_SHARE}
            ORDER BY plot_id, overlap_area DESC
          )
          UPDATE ${plots}
          SET local_id = best_parcels.number,
              name = CASE WHEN ${plots.name} ~ ${defaultNamePattern} THEN best_parcels.number ELSE ${plots.name} END
          FROM best_parcels
          WHERE ${plots.id} = best_parcels.plot_id
        `);
      });
    },
  };
}

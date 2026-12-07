import { z } from "zod";
import { and, count, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import { TFunction } from "i18next";
import { expandRecurrence, findActiveRotationOccurrence } from "../crop-rotations/crop-rotations";
import { RlsDb } from "../db/db";
import * as tables from "../db/schema";
import { MultiPolygon } from "../geo/geojson";

export type AnimalType = (typeof tables.animalType.enumValues)[number];
export type AnimalSex = (typeof tables.animalSex.enumValues)[number];

export interface DashboardStats {
  animals: {
    total: number;
    byType: { type: AnimalType; count: number }[];
    bySex: { sex: AnimalSex; count: number }[];
    bornThisYear: number;
    diedThisYear: number;
  };
  harvests: {
    totalKilos: number;
    byCrop: { cropName: string; conservationMethod: string | null; totalKilos: number }[];
    byPlot: { plotId: string; plotName: string; totalKilos: number; count: number }[];
  };
  fertilizerApplications: {
    totalCount: number;
    byFertilizer: { fertilizerName: string; type: "mineral" | "organic"; totalAmount: number; unit: string }[];
    byPlot: { plotId: string; plotName: string; count: number }[];
  };
  cropProtectionApplications: {
    totalCount: number;
    byProduct: { productName: string; totalAmount: number; unit: string }[];
    byPlot: { plotId: string; plotName: string; count: number }[];
  };
  plots: {
    total: number;
    totalAreaM2: number;
    byUsage: { usage: string; count: number; totalAreaM2: number }[];
  };
  cropRotations: {
    active: { cropName: string; category: string; plotCount: number; totalAreaM2: number }[];
  };
}

export const fieldEventTypeSchema = z.enum([
  "harvest",
  "fertilizerApplication",
  "cropProtectionApplication",
  "tillage",
  "sowing",
]);
export type FieldEventType = z.infer<typeof fieldEventTypeSchema>;

export interface FieldEvent {
  id: string;
  date: string;
  geometry: MultiPolygon;
  plotId: string;
  plotName: string;
  type: FieldEventType;
  action: string;
}

import { Crop } from "../crops/crops";

export type CropRotationWithCropAndRecurrence = typeof tables.cropRotations.$inferSelect & {
  crop: Crop;
  recurrence: typeof tables.cropRotationYearlyRecurrences.$inferSelect | null;
  plot: Pick<typeof tables.plots.$inferSelect, "size">;
};

// Expand recurrences and group active rotations by crop name + category.
// Cannot be done at DB level because recurrences shift the original fromDate/toDate forward by N years.
export function computeActiveCropRotations(
  rotations: CropRotationWithCropAndRecurrence[]
): { cropName: string; category: string; plotCount: number; totalAreaM2: number }[] {
  const today = new Date();
  const byCrop = new Map<string, { plotIds: Set<string>; totalAreaM2: number }>();

  for (const rotation of rotations) {
    const expanded = expandRecurrence(rotation, today, today);
    if (expanded.length === 0) continue;

    const key = `${rotation.crop.name}::${rotation.crop.category}`;
    if (!byCrop.has(key)) {
      byCrop.set(key, { plotIds: new Set(), totalAreaM2: 0 });
    }
    const entry = byCrop.get(key)!;
    // Only count each plot once per crop (a plot may appear multiple times if it has recurrences)
    if (!entry.plotIds.has(rotation.plotId)) {
      entry.plotIds.add(rotation.plotId);
      entry.totalAreaM2 += rotation.plot.size;
    }
  }

  return Array.from(byCrop.entries()).map(([key, { plotIds, totalAreaM2 }]) => {
    const [cropName, category] = key.split("::");
    return { cropName, category, plotCount: plotIds.size, totalAreaM2 };
  });
}

// Groups plots by their usage code, derived from the crop rotation covering today (the rotation's usage code,
// else the crop's default). Plots without an active rotation or code count as "unknown".
export function computePlotsByUsage(
  plots: { id: string; size: number }[],
  rotations: CropRotationWithCropAndRecurrence[]
): { usage: string; count: number; totalAreaM2: number }[] {
  const today = new Date();
  const rotationsByPlotId = new Map<string, CropRotationWithCropAndRecurrence[]>();
  for (const rotation of rotations) {
    rotationsByPlotId.set(rotation.plotId, [...(rotationsByPlotId.get(rotation.plotId) ?? []), rotation]);
  }
  const byUsage = new Map<string, { count: number; totalAreaM2: number }>();
  for (const plot of plots) {
    // same choice of the current rotation as the plot endpoints
    const activeRotation = findActiveRotationOccurrence(rotationsByPlotId.get(plot.id) ?? [], today);
    const usageCode = activeRotation ? (activeRotation.usage ?? activeRotation.crop.usage) : null;
    const usage = usageCode !== null ? String(usageCode) : "unknown";
    const entry = byUsage.get(usage) ?? { count: 0, totalAreaM2: 0 };
    entry.count++;
    entry.totalAreaM2 += plot.size;
    byUsage.set(usage, entry);
  }
  return Array.from(byUsage.entries()).map(([usage, entry]) => ({ usage, ...entry }));
}

// Keyed lookup for conservation method translations — "none" maps to null to signal omission
const CONSERVATION_METHOD_LABELS: Record<
  (typeof tables.conservationMethod.enumValues)[number],
  (t: TFunction) => string | null
> = {
  dried: (t) => t("harvests.labels.conservation_method.dried"),
  silage: (t) => t("harvests.labels.conservation_method.silage"),
  haylage: (t) => t("harvests.labels.conservation_method.haylage"),
  other: (t) => t("harvests.labels.conservation_method.other"),
  none: () => null,
};

// Keyed lookup so TypeScript sees each t() call with a specific literal key (no dynamic template cast needed)
const TILLAGE_ACTION_LABELS: Record<(typeof tables.tillageAction.enumValues)[number], (t: TFunction) => string> = {
  plowing: (t) => t("tillages.actions.plowing"),
  tilling: (t) => t("tillages.actions.tilling"),
  harrowing: (t) => t("tillages.actions.harrowing"),
  rolling: (t) => t("tillages.actions.rolling"),
  rotavating: (t) => t("tillages.actions.rotavating"),
  weed_harrowing: (t) => t("tillages.actions.weed_harrowing"),
  hoeing: (t) => t("tillages.actions.hoeing"),
  flame_weeding: (t) => t("tillages.actions.flame_weeding"),
  custom: (t) => t("tillages.actions.custom"),
};

export function dashboardApi(rlsDb: RlsDb, t: TFunction) {
  return {
    async getDashboardStats(farmId: string, year: number): Promise<DashboardStats> {
      const yearStart = new Date(year, 0, 1);
      const yearEnd = new Date(year, 11, 31);

      return rlsDb.rls(async (tx) => {
        // Run all independent DB queries in parallel
        const [
          animalsByType,
          animalsBySex,
          bornThisYear,
          diedThisYear,
          harvestsByCrop,
          harvestsByPlot,
          fertAppsByFertilizer,
          fertAppsByPlot,
          cropProtAppsByProduct,
          cropProtAppsByPlot,
          farmPlots,
          activeCropRotations,
        ] = await Promise.all([
          // Animals grouped by type
          tx
            .select({ type: tables.animals.type, count: count() })
            .from(tables.animals)
            .where(and(eq(tables.animals.farmId, farmId), eq(tables.animals.external, false)))
            .groupBy(tables.animals.type),

          // Animals grouped by sex
          tx
            .select({ sex: tables.animals.sex, count: count() })
            .from(tables.animals)
            .where(and(eq(tables.animals.farmId, farmId), eq(tables.animals.external, false)))
            .groupBy(tables.animals.sex),

          // Animals born this year
          tx
            .select({ count: count() })
            .from(tables.animals)
            .where(
              and(
                eq(tables.animals.farmId, farmId),
                eq(tables.animals.external, false),
                gte(tables.animals.dateOfBirth, yearStart),
                lte(tables.animals.dateOfBirth, yearEnd)
              )
            ),

          // Animals died this year
          tx
            .select({ count: count() })
            .from(tables.animals)
            .where(
              and(
                eq(tables.animals.farmId, farmId),
                eq(tables.animals.external, false),
                isNotNull(tables.animals.dateOfDeath),
                gte(tables.animals.dateOfDeath, yearStart),
                lte(tables.animals.dateOfDeath, yearEnd)
              )
            ),

          // Harvests aggregated by crop + conservation method
          tx
            .select({
              cropName: tables.crops.name,
              conservationMethod: tables.harvests.conservationMethod,
              totalKilos: sql<number>`COALESCE(SUM(${tables.harvests.numberOfUnits} * ${tables.harvests.kilosPerUnit}), 0)`,
            })
            .from(tables.harvests)
            .innerJoin(tables.crops, eq(tables.harvests.cropId, tables.crops.id))
            .where(
              and(
                eq(tables.harvests.farmId, farmId),
                gte(tables.harvests.date, yearStart),
                lte(tables.harvests.date, yearEnd)
              )
            )
            .groupBy(tables.crops.name, tables.harvests.conservationMethod),

          // Harvests aggregated by plot
          tx
            .select({
              plotId: tables.plots.id,
              plotName: tables.plots.name,
              totalKilos: sql<number>`COALESCE(SUM(${tables.harvests.numberOfUnits} * ${tables.harvests.kilosPerUnit}), 0)`,
              count: count(),
            })
            .from(tables.harvests)
            .innerJoin(tables.plots, eq(tables.harvests.plotId, tables.plots.id))
            .where(
              and(
                eq(tables.harvests.farmId, farmId),
                gte(tables.harvests.date, yearStart),
                lte(tables.harvests.date, yearEnd)
              )
            )
            .groupBy(tables.plots.id, tables.plots.name),

          // Fertilizer applications aggregated by fertilizer
          tx
            .select({
              fertilizerName: tables.fertilizers.name,
              type: tables.fertilizers.type,
              unit: tables.fertilizers.unit,
              totalAmount: sql<number>`COALESCE(SUM(${tables.fertilizerApplications.amountPerUnit} * ${tables.fertilizerApplications.numberOfUnits}), 0)`,
            })
            .from(tables.fertilizerApplications)
            .innerJoin(tables.fertilizers, eq(tables.fertilizerApplications.fertilizerId, tables.fertilizers.id))
            .where(
              and(
                eq(tables.fertilizerApplications.farmId, farmId),
                gte(tables.fertilizerApplications.date, yearStart),
                lte(tables.fertilizerApplications.date, yearEnd)
              )
            )
            .groupBy(tables.fertilizers.id, tables.fertilizers.name, tables.fertilizers.type, tables.fertilizers.unit),

          // Fertilizer applications aggregated by plot
          tx
            .select({
              plotId: tables.plots.id,
              plotName: tables.plots.name,
              count: count(),
            })
            .from(tables.fertilizerApplications)
            .innerJoin(tables.plots, eq(tables.fertilizerApplications.plotId, tables.plots.id))
            .where(
              and(
                eq(tables.fertilizerApplications.farmId, farmId),
                gte(tables.fertilizerApplications.date, yearStart),
                lte(tables.fertilizerApplications.date, yearEnd)
              )
            )
            .groupBy(tables.plots.id, tables.plots.name),

          // Crop protection applications aggregated by product
          // dateTime is a timestamp — use yearEnd + 1 day to capture the full last day
          tx
            .select({
              productName: tables.cropProtectionProducts.name,
              unit: tables.cropProtectionProducts.unit,
              totalAmount: sql<number>`COALESCE(SUM(${tables.cropProtectionApplications.amountPerUnit} * ${tables.cropProtectionApplications.numberOfUnits}), 0)`,
            })
            .from(tables.cropProtectionApplications)
            .innerJoin(
              tables.cropProtectionProducts,
              eq(tables.cropProtectionApplications.productId, tables.cropProtectionProducts.id)
            )
            .where(
              and(
                eq(tables.cropProtectionApplications.farmId, farmId),
                gte(tables.cropProtectionApplications.dateTime, yearStart),
                lte(tables.cropProtectionApplications.dateTime, new Date(year, 11, 31, 23, 59, 59))
              )
            )
            .groupBy(
              tables.cropProtectionProducts.id,
              tables.cropProtectionProducts.name,
              tables.cropProtectionProducts.unit
            ),

          // Crop protection applications aggregated by plot
          tx
            .select({
              plotId: tables.plots.id,
              plotName: tables.plots.name,
              count: count(),
            })
            .from(tables.cropProtectionApplications)
            .innerJoin(tables.plots, eq(tables.cropProtectionApplications.plotId, tables.plots.id))
            .where(
              and(
                eq(tables.cropProtectionApplications.farmId, farmId),
                gte(tables.cropProtectionApplications.dateTime, yearStart),
                lte(tables.cropProtectionApplications.dateTime, new Date(year, 11, 31, 23, 59, 59))
              )
            )
            .groupBy(tables.plots.id, tables.plots.name),

          // Plots, grouped by their derived usage code in memory
          tx
            .select({ id: tables.plots.id, size: tables.plots.size })
            .from(tables.plots)
            .where(eq(tables.plots.farmId, farmId)),

          // All rotations with recurrences — active ones are determined in-memory
          // via expandRecurrence, since recurrences cycle the original fromDate/toDate
          // and cannot be correctly filtered by a plain DB date comparison.
          tx.query.cropRotations.findMany({
            where: { farmId },
            with: {
              crop: { with: { family: true } },
              recurrence: true,
              plot: { columns: { size: true } },
            },
          }),
        ]);

        const totalAnimals = animalsByType.reduce((sum, row) => sum + row.count, 0);
        const totalKilos = harvestsByCrop.reduce((sum, row) => sum + Number(row.totalKilos), 0);
        const totalFertCount = fertAppsByPlot.reduce((sum, row) => sum + row.count, 0);
        const totalCropProtCount = cropProtAppsByPlot.reduce((sum, row) => sum + row.count, 0);
        const plotsByUsage = computePlotsByUsage(farmPlots, activeCropRotations);
        const totalPlots = farmPlots.length;
        const totalAreaM2 = farmPlots.reduce((sum, plot) => sum + plot.size, 0);

        return {
          animals: {
            total: totalAnimals,
            byType: animalsByType.map((r) => ({ type: r.type, count: r.count })),
            bySex: animalsBySex.map((r) => ({ sex: r.sex, count: r.count })),
            bornThisYear: bornThisYear[0]?.count ?? 0,
            diedThisYear: diedThisYear[0]?.count ?? 0,
          },
          harvests: {
            totalKilos,
            byCrop: harvestsByCrop.map((r) => ({
              cropName: r.cropName,
              conservationMethod: r.conservationMethod,
              totalKilos: Number(r.totalKilos),
            })),
            byPlot: harvestsByPlot.map((r) => ({
              plotId: r.plotId,
              plotName: r.plotName,
              totalKilos: Number(r.totalKilos),
              count: r.count,
            })),
          },
          fertilizerApplications: {
            totalCount: totalFertCount,
            byFertilizer: fertAppsByFertilizer.map((r) => ({
              fertilizerName: r.fertilizerName,
              type: r.type,
              totalAmount: Number(r.totalAmount),
              unit: r.unit,
            })),
            byPlot: fertAppsByPlot.map((r) => ({
              plotId: r.plotId,
              plotName: r.plotName,
              count: r.count,
            })),
          },
          cropProtectionApplications: {
            totalCount: totalCropProtCount,
            byProduct: cropProtAppsByProduct.map((r) => ({
              productName: r.productName,
              totalAmount: Number(r.totalAmount),
              unit: r.unit,
            })),
            byPlot: cropProtAppsByPlot.map((r) => ({
              plotId: r.plotId,
              plotName: r.plotName,
              count: r.count,
            })),
          },
          plots: {
            total: totalPlots,
            totalAreaM2,
            byUsage: plotsByUsage,
          },
          cropRotations: {
            active: computeActiveCropRotations(activeCropRotations),
          },
        };
      });
    },

    async getFieldEvents(farmId: string, fromDate: Date, toDate: Date, types: FieldEventType[]): Promise<FieldEvent[]> {
      const includedTypes = new Set(types);
      // For the timestamp cropProtectionApplications.dateTime, extend toDate to end-of-day
      const toDateEndOfDay = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59);
      return rlsDb.rls(async (tx) => {
        // Fetch all event types in parallel with their plot geometry
        const [harvests, fertilizerApplications, cropProtectionApplications, tillages, sowings] = await Promise.all([
          includedTypes.has("harvest")
            ? tx
                .select({
                  id: tables.harvests.id,
                  date: tables.harvests.date,
                  geometry: sql<MultiPolygon>`ST_AsGeoJSON(${tables.harvests.geometry})::json`,
                  plotId: tables.plots.id,
                  plotName: tables.plots.name,
                  cropName: tables.crops.name,
                  conservationMethod: tables.harvests.conservationMethod,
                })
                .from(tables.harvests)
                .innerJoin(tables.plots, eq(tables.harvests.plotId, tables.plots.id))
                .innerJoin(tables.crops, eq(tables.harvests.cropId, tables.crops.id))
                .where(
                  and(
                    eq(tables.harvests.farmId, farmId),
                    gte(tables.harvests.date, fromDate),
                    lte(tables.harvests.date, toDate)
                  )
                )
            : [],

          includedTypes.has("fertilizerApplication")
            ? tx
                .select({
                  id: tables.fertilizerApplications.id,
                  date: tables.fertilizerApplications.date,
                  geometry: sql<MultiPolygon>`ST_AsGeoJSON(${tables.fertilizerApplications.geometry})::json`,
                  plotId: tables.plots.id,
                  plotName: tables.plots.name,
                  fertilizerName: tables.fertilizers.name,
                })
                .from(tables.fertilizerApplications)
                .innerJoin(tables.plots, eq(tables.fertilizerApplications.plotId, tables.plots.id))
                .innerJoin(tables.fertilizers, eq(tables.fertilizerApplications.fertilizerId, tables.fertilizers.id))
                .where(
                  and(
                    eq(tables.fertilizerApplications.farmId, farmId),
                    gte(tables.fertilizerApplications.date, fromDate),
                    lte(tables.fertilizerApplications.date, toDate)
                  )
                )
            : [],

          includedTypes.has("cropProtectionApplication")
            ? tx
                .select({
                  id: tables.cropProtectionApplications.id,
                  dateTime: tables.cropProtectionApplications.dateTime,
                  geometry: sql<MultiPolygon>`ST_AsGeoJSON(${tables.cropProtectionApplications.geometry})::json`,
                  plotId: tables.plots.id,
                  plotName: tables.plots.name,
                  productName: tables.cropProtectionProducts.name,
                })
                .from(tables.cropProtectionApplications)
                .innerJoin(tables.plots, eq(tables.cropProtectionApplications.plotId, tables.plots.id))
                .innerJoin(
                  tables.cropProtectionProducts,
                  eq(tables.cropProtectionApplications.productId, tables.cropProtectionProducts.id)
                )
                .where(
                  and(
                    eq(tables.cropProtectionApplications.farmId, farmId),
                    gte(tables.cropProtectionApplications.dateTime, fromDate),
                    lte(tables.cropProtectionApplications.dateTime, toDateEndOfDay)
                  )
                )
            : [],

          includedTypes.has("tillage")
            ? tx
                .select({
                  id: tables.tillages.id,
                  date: tables.tillages.date,
                  geometry: sql<MultiPolygon>`ST_AsGeoJSON(${tables.tillages.geometry})::json`,
                  plotId: tables.plots.id,
                  plotName: tables.plots.name,
                  action: tables.tillages.action,
                  customAction: tables.tillages.customAction,
                })
                .from(tables.tillages)
                .innerJoin(tables.plots, eq(tables.tillages.plotId, tables.plots.id))
                .where(
                  and(
                    eq(tables.tillages.farmId, farmId),
                    gte(tables.tillages.date, fromDate),
                    lte(tables.tillages.date, toDate)
                  )
                )
            : [],

          includedTypes.has("sowing")
            ? tx
                .select({
                  id: tables.sowings.id,
                  date: tables.sowings.date,
                  geometry: sql<MultiPolygon>`ST_AsGeoJSON(${tables.sowings.geometry})::json`,
                  plotId: tables.plots.id,
                  plotName: tables.plots.name,
                  cropName: tables.crops.name,
                  seedName: tables.seeds.name,
                })
                .from(tables.sowings)
                .innerJoin(tables.plots, eq(tables.sowings.plotId, tables.plots.id))
                .innerJoin(tables.crops, eq(tables.sowings.cropId, tables.crops.id))
                .leftJoin(tables.seeds, eq(tables.sowings.seedId, tables.seeds.id))
                .where(
                  and(
                    eq(tables.sowings.farmId, farmId),
                    gte(tables.sowings.date, fromDate),
                    lte(tables.sowings.date, toDate)
                  )
                )
            : [],
        ]);

        const events: FieldEvent[] = [
          ...harvests.map((h) => ({
            id: h.id,
            date: h.date.toISOString().slice(0, 10),
            geometry: h.geometry,
            plotId: h.plotId,
            plotName: h.plotName,
            type: "harvest" as const,
            action: (() => {
              const translatedMethod = h.conservationMethod
                ? CONSERVATION_METHOD_LABELS[h.conservationMethod](t)
                : null;
              return translatedMethod
                ? t("field_events.harvest_with_method", { cropName: h.cropName, conservationMethod: translatedMethod })
                : t("field_events.harvest", { cropName: h.cropName });
            })(),
          })),

          ...fertilizerApplications.map((f) => ({
            id: f.id,
            date: f.date.toISOString().slice(0, 10),
            geometry: f.geometry,
            plotId: f.plotId,
            plotName: f.plotName,
            type: "fertilizerApplication" as const,
            action: t("field_events.fertilizer_application", {
              fertilizerName: f.fertilizerName,
            }),
          })),

          ...cropProtectionApplications.map((c) => ({
            id: c.id,
            date: c.dateTime.toISOString().slice(0, 10),
            geometry: c.geometry,
            plotId: c.plotId,
            plotName: c.plotName,
            type: "cropProtectionApplication" as const,
            action: t("field_events.crop_protection_application", {
              productName: c.productName,
            }),
          })),

          ...tillages.map((tl) => ({
            id: tl.id,
            date: tl.date.toISOString().slice(0, 10),
            geometry: tl.geometry,
            plotId: tl.plotId,
            plotName: tl.plotName,
            type: "tillage" as const,
            // Use customAction when action === 'custom', otherwise look up the translation by literal key
            action: tl.action === "custom" && tl.customAction ? tl.customAction : TILLAGE_ACTION_LABELS[tl.action](t),
          })),

          ...sowings.map((sowing) => ({
            id: sowing.id,
            date: sowing.date.toISOString().slice(0, 10),
            geometry: sowing.geometry,
            plotId: sowing.plotId,
            plotName: sowing.plotName,
            type: "sowing" as const,
            action: sowing.seedName
              ? t("field_events.sowing_with_seed", { cropName: sowing.cropName, seedName: sowing.seedName })
              : t("field_events.sowing", { cropName: sowing.cropName }),
          })),
        ];

        events.sort((a, b) => a.date.localeCompare(b.date));
        return events;
      });
    },
  };
}

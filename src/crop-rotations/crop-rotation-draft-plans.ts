import { eq } from "drizzle-orm";
import { Crop } from "../crops/crops";
import { RlsDb } from "../db/db";
import {
  cropRotationDraftPlanEntries,
  cropRotationDraftPlanPlots,
  cropRotationDraftPlans,
  farmIdColumnValue,
} from "../db/schema";
import {
  checkRotationDateOrder,
  cropDefaultUsageCodes,
  CropRotationsPlanInput,
  CropRotationWithRecurrenceResult,
} from "./crop-rotations";

export type DraftPlan = typeof cropRotationDraftPlans.$inferSelect;

type DraftPlanEntry = Omit<typeof cropRotationDraftPlanEntries.$inferSelect, "draftPlanPlotId" | "farmId"> & {
  crop: Crop;
};

export type DraftPlanPlot = Omit<typeof cropRotationDraftPlanPlots.$inferSelect, "farmId" | "draftPlanId"> & {
  rotations: CropRotationWithRecurrenceResult[];
};

export type DraftPlanWithPlots = DraftPlan & {
  plots: DraftPlanPlot[];
};

type RotationInput = {
  cropId: string;
  sowingDate?: Date;
  fromDate: Date;
  toDate: Date;
  recurrenceInterval?: number;
  recurrenceUntil?: Date;
  usage?: number | null;
};

type PlotInput = {
  plotId: string;
  rotations: RotationInput[];
};

// Draft entries keep the dates like real rotations, so applying the plan can't fail on them later
function checkDraftPlanDateOrder(plots: PlotInput[]): void {
  for (const plot of plots) {
    for (const rotation of plot.rotations) {
      checkRotationDateOrder({
        fromDate: rotation.fromDate,
        toDate: rotation.toDate,
        // Recurring only with an interval, like mapEntryToRotation (an end alone is ignored when applying)
        recurrence:
          rotation.recurrenceInterval != null
            ? { interval: rotation.recurrenceInterval, until: rotation.recurrenceUntil ?? null }
            : null,
      });
    }
  }
}

function mapEntryToRotation(entry: DraftPlanEntry): CropRotationWithRecurrenceResult {
  return {
    id: entry.id,
    farmId: "",
    plotId: "",
    cropId: entry.cropId,
    sowingDate: entry.sowingDate,
    fromDate: entry.fromDate,
    toDate: entry.toDate,
    usage: entry.usage,
    crop: entry.crop,
    recurrence:
      entry.recurrenceInterval != null
        ? {
            id: entry.id,
            interval: entry.recurrenceInterval,
            until: entry.recurrenceUntil ?? null,
          }
        : null,
  };
}

export function cropRotationDraftPlansApi(rlsDb: RlsDb) {
  return {
    async createDraftPlan(name: string, plots: PlotInput[]): Promise<DraftPlanWithPlots> {
      checkDraftPlanDateOrder(plots);
      return rlsDb.rls(async (tx) => {
        const [plan] = await tx
          .insert(cropRotationDraftPlans)
          .values({ ...farmIdColumnValue, name })
          .returning();

        for (const plotInput of plots) {
          const [plotRow] = await tx
            .insert(cropRotationDraftPlanPlots)
            .values({ ...farmIdColumnValue, draftPlanId: plan.id, plotId: plotInput.plotId })
            .returning();

          if (plotInput.rotations.length > 0) {
            const defaultUsageCodes = await cropDefaultUsageCodes(
              tx,
              plotInput.rotations.map((r) => r.cropId)
            );
            await tx.insert(cropRotationDraftPlanEntries).values(
              plotInput.rotations.map((r) => ({
                ...farmIdColumnValue,
                draftPlanPlotId: plotRow.id,
                cropId: r.cropId,
                sowingDate: r.sowingDate ?? null,
                fromDate: r.fromDate,
                toDate: r.toDate,
                recurrenceInterval: r.recurrenceInterval ?? null,
                recurrenceUntil: r.recurrenceUntil ?? null,
                usage: r.usage !== undefined ? r.usage : (defaultUsageCodes.get(r.cropId) ?? null),
              }))
            );
          }
        }

        const full = await tx.query.cropRotationDraftPlans.findFirst({
          where: { id: plan.id },
          with: { plots: { with: { entries: { with: { crop: { with: { family: true } } } } } } },
        });

        return mapPlanResult(full!);
      });
    },

    async listDraftPlans(): Promise<DraftPlan[]> {
      return rlsDb.rls(async (tx) => {
        return tx.query.cropRotationDraftPlans.findMany({
          orderBy: (t, { desc }) => [desc(t.updatedAt)],
        });
      });
    },

    async getDraftPlanById(id: string): Promise<DraftPlanWithPlots | null> {
      return rlsDb.rls(async (tx) => {
        const plan = await tx.query.cropRotationDraftPlans.findFirst({
          where: { id },
          with: { plots: { with: { entries: { with: { crop: { with: { family: true } } } } } } },
        });
        if (!plan) return null;
        return mapPlanResult(plan);
      });
    },

    async updateDraftPlan(id: string, data: { name?: string; plots?: PlotInput[] }): Promise<DraftPlanWithPlots> {
      if (data.plots) checkDraftPlanDateOrder(data.plots);
      return rlsDb.rls(async (tx) => {
        if (data.name !== undefined) {
          await tx.update(cropRotationDraftPlans).set({ name: data.name }).where(eq(cropRotationDraftPlans.id, id));
        }

        if (data.plots !== undefined) {
          // Delete all existing plots (cascades to entries)
          await tx.delete(cropRotationDraftPlanPlots).where(eq(cropRotationDraftPlanPlots.draftPlanId, id));

          for (const plotInput of data.plots) {
            const [plotRow] = await tx
              .insert(cropRotationDraftPlanPlots)
              .values({ ...farmIdColumnValue, draftPlanId: id, plotId: plotInput.plotId })
              .returning();

            if (plotInput.rotations.length > 0) {
              const defaultUsageCodes = await cropDefaultUsageCodes(
                tx,
                plotInput.rotations.map((r) => r.cropId)
              );
              await tx.insert(cropRotationDraftPlanEntries).values(
                plotInput.rotations.map((r) => ({
                  ...farmIdColumnValue,
                  draftPlanPlotId: plotRow.id,
                  cropId: r.cropId,
                  sowingDate: r.sowingDate ?? null,
                  fromDate: r.fromDate,
                  toDate: r.toDate,
                  recurrenceInterval: r.recurrenceInterval ?? null,
                  recurrenceUntil: r.recurrenceUntil ?? null,
                  usage: r.usage !== undefined ? r.usage : (defaultUsageCodes.get(r.cropId) ?? null),
                }))
              );
            }
          }
        }

        const full = await tx.query.cropRotationDraftPlans.findFirst({
          where: { id },
          with: { plots: { with: { entries: { with: { crop: { with: { family: true } } } } } } },
        });

        return mapPlanResult(full!);
      });
    },

    async deleteDraftPlan(id: string): Promise<void> {
      await rlsDb.rls(async (tx) => {
        await tx.delete(cropRotationDraftPlans).where(eq(cropRotationDraftPlans.id, id));
      });
    },

    async buildPlanInput(id: string): Promise<CropRotationsPlanInput | null> {
      const plan = await this.getDraftPlanById(id);
      if (!plan) return null;

      return {
        plots: plan.plots.map((p) => ({
          plotId: p.plotId,
          rotations: p.rotations.map((r) => ({
            cropId: r.cropId,
            sowingDate: r.sowingDate ?? undefined,
            fromDate: r.fromDate,
            toDate: r.toDate,
            // null stays null: applying must not turn a cleared code into the crop's default
            usage: r.usage,
            recurrence:
              r.recurrence != null
                ? { interval: r.recurrence.interval, until: r.recurrence.until ?? undefined }
                : undefined,
          })),
        })),
      };
    },
  };
}

type RawPlan = typeof cropRotationDraftPlans.$inferSelect & {
  plots: Array<
    typeof cropRotationDraftPlanPlots.$inferSelect & {
      entries: Array<typeof cropRotationDraftPlanEntries.$inferSelect & { crop: Crop }>;
    }
  >;
};

function mapPlanResult(plan: RawPlan): DraftPlanWithPlots {
  return {
    ...plan,
    plots: plan.plots.map((p) => ({
      id: p.id,
      plotId: p.plotId,
      rotations: p.entries.map(mapEntryToRotation),
    })),
  };
}

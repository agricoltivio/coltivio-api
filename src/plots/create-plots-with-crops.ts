import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { TFunction } from "i18next";
import { mapCodesToCrops, UNKNOWN_CROP_CODE } from "../crops/codeToCropsMapper";
import { Transaction } from "../db/db";
import { cropRotations, cropRotationYearlyRecurrences, crops, plots } from "../db/schema";
import { MultiPolygon } from "../geo/geojson";
import { repairedMultiPolygon } from "./plot-geometry";

export type PlotWithCropInput = {
  name: string;
  localId: string | null;
  usage: number | null;
  cuttingDate: Date | null;
  size: number;
  geometry: MultiPolygon;
};

// Creates plots the way farm creation does: a crop per usage code (reusing the farm's existing crops) and a
// current-year crop rotation with yearly recurrence per plot. The plot's usage code is derived from that rotation:
// it is stored on the rotation whenever the crop's default usage code differs. Shared by createFarm and the import.
export async function createPlotsWithCrops(
  tx: Transaction,
  farmId: string,
  t: TFunction,
  inputs: PlotWithCropInput[]
): Promise<string[]> {
  if (inputs.length === 0) return [];

  const createdPlots = await tx
    .insert(plots)
    .values(
      inputs.map((input) => ({
        farmId,
        name: input.name,
        localId: input.localId,
        cuttingDate: input.cuttingDate,
        size: input.size,
        geometry: repairedMultiPolygon(sql`ST_GeomFromGeoJSON(${JSON.stringify(input.geometry)})`),
      }))
    )
    .returning({ id: plots.id });

  const farmCrops = await tx
    .select({ id: crops.id, name: crops.name, usage: crops.usage })
    .from(crops)
    .where(eq(crops.farmId, farmId));
  const cropByCode = new Map<number, { id: string; usage: number | null }>();
  // a crop with this default usage code wins over a crop with the same name
  for (const crop of farmCrops) {
    if (crop.usage !== null) cropByCode.set(crop.usage, crop);
  }
  // next, a crop the farm already grows with this code on a rotation (e.g. a renamed Naturwiese, or one named in
  // another language), so the name lookup below doesn't create a duplicate. The most used crop per code wins.
  const rotationCodes = await tx
    .select({ cropId: cropRotations.cropId, usage: cropRotations.usage, rotationCount: count() })
    .from(cropRotations)
    .where(and(eq(cropRotations.farmId, farmId), isNotNull(cropRotations.usage)))
    .groupBy(cropRotations.cropId, cropRotations.usage)
    .orderBy(desc(count()));
  for (const rotationCode of rotationCodes) {
    const crop = farmCrops.find((farmCrop) => farmCrop.id === rotationCode.cropId);
    if (rotationCode.usage !== null && crop && !cropByCode.has(rotationCode.usage)) {
      cropByCode.set(rotationCode.usage, crop);
    }
  }

  const codes = inputs.map((input) => input.usage ?? UNKNOWN_CROP_CODE);
  const missingCodes = [...new Set(codes.filter((code) => !cropByCode.has(code)))];
  for (const mapped of mapCodesToCrops(missingCodes, t)) {
    const { codes: mappedCodes, ...cropInput } = mapped;
    // same crop name already on the farm (e.g. Naturwiese): reuse it, the rotations carry the codes
    const existing = farmCrops.find((crop) => crop.name === mapped.name);
    if (existing) {
      for (const code of mappedCodes) cropByCode.set(code, existing);
      continue;
    }
    const [created] = await tx
      .insert(crops)
      .values({ ...cropInput, farmId })
      .returning({ id: crops.id, name: crops.name, usage: crops.usage });
    farmCrops.push(created);
    for (const code of mappedCodes) cropByCode.set(code, created);
  }

  const currentYear = new Date().getFullYear();
  const fromDate = new Date(Date.UTC(currentYear, 0, 1));
  const toDate = new Date(Date.UTC(currentYear, 11, 31));
  const createdRotations = await tx
    .insert(cropRotations)
    .values(
      createdPlots.map((plot, index) => {
        // returning() keeps the order of the inserted values
        const usage = inputs[index].usage;
        const crop = cropByCode.get(usage ?? UNKNOWN_CROP_CODE)!;
        return {
          farmId,
          cropId: crop.id,
          fromDate,
          toDate,
          plotId: plot.id,
          usage: usage !== null && usage !== crop.usage ? usage : null,
        };
      })
    )
    .returning({ id: cropRotations.id });
  await tx.insert(cropRotationYearlyRecurrences).values(
    createdRotations.map((rotation) => ({
      farmId,
      cropRotationId: rotation.id,
      interval: 1,
    }))
  );

  return createdPlots.map((plot) => plot.id);
}

import cron from "node-cron";
import { isNotNull } from "drizzle-orm";
import { captureException } from "@sentry/node";
import { adminDrizzle } from "../db/db";
import { farms } from "../db/schema";
import { CRON_TIMEZONE } from "../tasks/task-due-cron";
import { findStation } from "./meteoswiss";
import { importPrecipitationValues, loadStationValues } from "./precipitation";

// MeteoSwiss corrects values for a few days afterwards, so the last days are imported again each time
const REIMPORT_DAYS = 7;

/** Imports the last days' precipitation of every station a farm imports from, one download per station. */
export async function runPrecipitationImport(now: Date = new Date()): Promise<void> {
  const farmsWithStation = await adminDrizzle
    .select({ id: farms.id, stationAbbr: farms.precipitationStationAbbr })
    .from(farms)
    .where(isNotNull(farms.precipitationStationAbbr));

  const farmIdsByStation = new Map<string, string[]>();
  for (const farm of farmsWithStation) {
    if (!farm.stationAbbr) continue;
    farmIdsByStation.set(farm.stationAbbr, [...(farmIdsByStation.get(farm.stationAbbr) ?? []), farm.id]);
  }

  const fromDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - REIMPORT_DAYS));
  for (const [stationAbbr, farmIds] of farmIdsByStation) {
    // One station failing (e.g. taken out of service) doesn't stop the others
    try {
      const station = await findStation(stationAbbr);
      if (!station) throw new Error(`MeteoSwiss station ${stationAbbr} not found`);
      const values = await loadStationValues(station, fromDate, { recentOnly: true });
      for (const farmId of farmIds) {
        await importPrecipitationValues({ admin: adminDrizzle }, farmId, stationAbbr, values);
      }
    } catch (err) {
      captureException(err, { extra: { stationAbbr } });
      console.error(`[precipitation-cron] Import for station ${stationAbbr} failed:`, err);
    }
  }
}

export function startPrecipitationImportCron(): void {
  // Daily at 14:00 Zurich time: MeteoSwiss publishes yesterday's values around noon
  cron.schedule(
    "0 14 * * *",
    async () => {
      try {
        await runPrecipitationImport();
      } catch (err) {
        captureException(err);
        console.error("[precipitation-cron] Precipitation import failed:", err);
      }
    },
    { timezone: CRON_TIMEZONE }
  );
}

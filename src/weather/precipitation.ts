import { and, asc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import { RlsDb } from "../db/db";
import { farms, precipitationMeasurements } from "../db/schema";
import { CodedError } from "../errors";
import {
  DailyPrecipitation,
  fetchDailyPrecipitation,
  findStation,
  listStations,
  MeteoSwissStation,
  nearestStations,
} from "./meteoswiss";

export type PrecipitationMeasurement = typeof precipitationMeasurements.$inferSelect;

export type PrecipitationMonthlyTotal = { year: number; month: number; amountMm: number };

const NEAREST_STATION_COUNT = 10;

// One decimal, like the MeteoSwiss values
function roundAmount(amountMm: number) {
  return Math.round(amountMm * 10) / 10;
}

/**
 * Stores imported MeteoSwiss values. A day with a manually entered value keeps it; imported days are
 * updated (MeteoSwiss corrects values after the fact). Runs without a user (cron), so on the admin
 * connection, limited to the given farm.
 */
export async function importPrecipitationValues(
  db: Pick<RlsDb, "admin">,
  farmId: string,
  stationAbbr: string,
  values: DailyPrecipitation[]
): Promise<void> {
  if (values.length === 0) return;
  await db.admin
    .insert(precipitationMeasurements)
    .values(
      values.map((value): typeof precipitationMeasurements.$inferInsert => ({
        farmId,
        date: value.date,
        amountMm: roundAmount(value.amountMm),
        source: "meteoswiss",
        stationAbbr,
      }))
    )
    .onConflictDoUpdate({
      target: [precipitationMeasurements.farmId, precipitationMeasurements.date],
      set: {
        amountMm: sql`excluded.amount_mm`,
        stationAbbr: sql`excluded.station_abbr`,
        updatedAt: new Date(),
      },
      setWhere: sql`${precipitationMeasurements.source} = 'meteoswiss'`,
    });
}

/**
 * The values of a station from `fromDate` on: this year's from "recent", earlier ones from "historical". The
 * historical file (from the first measurements on) is only downloaded when `fromDate` lies before this year.
 */
export async function loadStationValues(station: MeteoSwissStation, fromDate: Date): Promise<DailyPrecipitation[]> {
  const recent = await fetchDailyPrecipitation(station, "recent");
  const firstRecentDate = recent[0]?.date ?? new Date();
  const historical = fromDate < firstRecentDate ? await fetchDailyPrecipitation(station, "historical") : [];
  return [...historical.filter((value) => value.date < firstRecentDate), ...recent].filter(
    (value) => value.date >= fromDate
  );
}

export function precipitationApi(db: RlsDb) {
  async function listMeasurements(fromDate: Date, toDate: Date): Promise<PrecipitationMeasurement[]> {
    return db.rls((tx) =>
      tx
        .select()
        .from(precipitationMeasurements)
        .where(and(gte(precipitationMeasurements.date, fromDate), lte(precipitationMeasurements.date, toDate)))
        .orderBy(asc(precipitationMeasurements.date))
    );
  }

  async function monthlyTotals(fromDate: Date, toDate: Date): Promise<PrecipitationMonthlyTotal[]> {
    const rows = await db.rls((tx) =>
      tx
        .select({
          year: sql<number>`extract(year from ${precipitationMeasurements.date})::int`,
          month: sql<number>`extract(month from ${precipitationMeasurements.date})::int`,
          amountMm: sql<number>`sum(${precipitationMeasurements.amountMm})::float8`,
        })
        .from(precipitationMeasurements)
        .where(and(gte(precipitationMeasurements.date, fromDate), lte(precipitationMeasurements.date, toDate)))
        .groupBy(sql`1`, sql`2`)
        .orderBy(sql`1`, sql`2`)
    );
    return rows.map((row) => ({ ...row, amountMm: roundAmount(row.amountMm) }));
  }

  /** Enters the value of a day by hand; it replaces an imported value and is never overwritten by the import. */
  async function setManualValue(
    farmId: string,
    createdBy: string,
    input: { date: Date; amountMm: number; note?: string | null }
  ): Promise<PrecipitationMeasurement> {
    return db.rls(async (tx) => {
      const values: Pick<
        typeof precipitationMeasurements.$inferInsert,
        "amountMm" | "note" | "source" | "stationAbbr"
      > = {
        amountMm: roundAmount(input.amountMm),
        note: input.note ?? null,
        source: "manual",
        stationAbbr: null,
      };
      const [measurement] = await tx
        .insert(precipitationMeasurements)
        .values({ farmId, date: input.date, createdBy, ...values })
        .onConflictDoUpdate({
          target: [precipitationMeasurements.farmId, precipitationMeasurements.date],
          set: { ...values, createdBy, updatedAt: new Date() },
        })
        .returning();
      return measurement;
    });
  }

  /**
   * Deletes the value of a day. A value entered by hand can always be deleted (with the import on, the station's
   * value of that day comes back with the next import). An imported value only when it isn't from the farm's
   * current import station (import turned off or another station): the import would bring it back. Entering a
   * value by hand replaces it instead.
   */
  async function deleteValue(farmId: string, date: Date): Promise<void> {
    await db.rls(async (tx) => {
      const [measurement] = await tx
        .select({ source: precipitationMeasurements.source, stationAbbr: precipitationMeasurements.stationAbbr })
        .from(precipitationMeasurements)
        .where(eq(precipitationMeasurements.date, date));
      if (!measurement) return;
      if (measurement.source === "meteoswiss") {
        const [farm] = await tx
          .select({ stationAbbr: farms.precipitationStationAbbr })
          .from(farms)
          .where(eq(farms.id, farmId));
        if (farm?.stationAbbr && farm.stationAbbr === measurement.stationAbbr) {
          throw new CodedError(
            "imported_value",
            "The value is imported from the farm's weather station, the next import would bring it back"
          );
        }
      }
      await tx.delete(precipitationMeasurements).where(eq(precipitationMeasurements.date, date));
    });
  }

  /** The MeteoSwiss stations values of the period were imported from. */
  async function importStations(fromDate: Date, toDate: Date): Promise<string[]> {
    const rows = await db.rls((tx) =>
      tx
        .selectDistinct({ stationAbbr: precipitationMeasurements.stationAbbr })
        .from(precipitationMeasurements)
        .where(
          and(
            gte(precipitationMeasurements.date, fromDate),
            lte(precipitationMeasurements.date, toDate),
            isNotNull(precipitationMeasurements.stationAbbr)
          )
        )
    );
    return rows.flatMap((row) => (row.stationAbbr ? [row.stationAbbr] : []));
  }

  async function farmLocation(farmId: string): Promise<{ lat: number; lon: number } | null> {
    const [farm] = await db.rls((tx) =>
      tx
        .select({
          location: sql<{ coordinates: [number, number] } | null>`extensions.ST_AsGeoJSON(${farms.location})::json`,
        })
        .from(farms)
        .where(eq(farms.id, farmId))
    );
    if (!farm?.location) return null;
    const [lon, lat] = farm.location.coordinates;
    return { lat, lon };
  }

  /** The stations nearest to the farm, for choosing where the values come from. */
  async function nearestToFarm(farmId: string) {
    const location = await farmLocation(farmId);
    if (!location) throw new CodedError("farm_location_missing", "The farm has no location");
    return nearestStations(await listStations(), location.lat, location.lon, NEAREST_STATION_COUNT);
  }

  /** The farm's import station with its distance, null without import. */
  async function getStation(farmId: string) {
    const [farm] = await db.rls((tx) =>
      tx.select({ stationAbbr: farms.precipitationStationAbbr }).from(farms).where(eq(farms.id, farmId))
    );
    if (!farm?.stationAbbr) return null;
    const station = await findStation(farm.stationAbbr);
    if (!station) return null;
    const location = await farmLocation(farmId);
    const [withDistance] = location ? nearestStations([station], location.lat, location.lon, 1) : [];
    return withDistance ?? { ...station, distanceKm: null };
  }

  /**
   * Sets (or with null removes) the station the daily values are imported from. A new station brings in the
   * values of this and the previous year right away; already imported values stay when the import is turned off.
   */
  async function setStation(farmId: string, stationAbbr: string | null): Promise<void> {
    const station = stationAbbr ? await findStation(stationAbbr) : null;
    if (stationAbbr && !station) throw new CodedError("unknown_weather_station", `Unknown station ${stationAbbr}`);
    // Download first: if MeteoSwiss can't be reached, the station isn't saved half set up (without its history)
    const values = station
      ? await loadStationValues(station, new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1)))
      : [];
    // Members with field calendar write access may change it: the farms table itself is owner-only
    await db.admin.update(farms).set({ precipitationStationAbbr: stationAbbr }).where(eq(farms.id, farmId));
    if (station) await importPrecipitationValues(db, farmId, station.abbr, values);
  }

  return {
    listMeasurements,
    monthlyTotals,
    setManualValue,
    deleteValue,
    importStations,
    nearestToFarm,
    getStation,
    setStation,
  };
}

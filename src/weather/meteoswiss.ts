import axios from "axios";

// MeteoSwiss Open Government Data (free, source must be credited: "Quelle: MeteoSchweiz").
// https://opendatadocs.meteoswiss.ch/a-data-groundbased/a2-automatic-precipitation-stations
const DATA_BASE_URL = "https://data.geo.admin.ch";
// Both networks measure daily precipitation: the automatic precipitation stations and the weather stations
type MeteoSwissCollection = "ogd-smn-precip" | "ogd-smn";
const COLLECTIONS: MeteoSwissCollection[] = ["ogd-smn-precip", "ogd-smn"];

const STATION_LIST_TTL_MS = 24 * 60 * 60 * 1000;
const INCOMPLETE_LIST_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;

export type MeteoSwissStation = {
  // e.g. "ABE"
  abbr: string;
  name: string;
  canton: string;
  lat: number;
  lon: number;
  altitudeM: number | null;
  collection: MeteoSwissCollection;
};

export type DailyPrecipitation = {
  // midnight UTC of the day, like the date columns
  date: Date;
  amountMm: number;
};

// Parses the station metadata CSV ("station_abbr;station_name;...", latin1)
export function parseStationsCsv(text: string, collection: MeteoSwissCollection): MeteoSwissStation[] {
  const [headerLine, ...lines] = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = headerLine.split(";");
  const column = (name: string) => header.indexOf(name);
  const abbrIndex = column("station_abbr");
  const nameIndex = column("station_name");
  const cantonIndex = column("station_canton");
  const latIndex = column("station_coordinates_wgs84_lat");
  const lonIndex = column("station_coordinates_wgs84_lon");
  const altitudeIndex = column("station_height_masl");
  return lines.flatMap((line) => {
    const values = line.split(";");
    // Number("") is 0, so empty coordinates are checked first
    if (!values[abbrIndex] || !values[latIndex]?.trim() || !values[lonIndex]?.trim()) return [];
    const lat = Number(values[latIndex]);
    const lon = Number(values[lonIndex]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const altitude = Number(values[altitudeIndex]);
    return [
      {
        abbr: values[abbrIndex],
        name: values[nameIndex],
        canton: values[cantonIndex],
        lat,
        lon,
        altitudeM: values[altitudeIndex] && Number.isFinite(altitude) ? Math.round(altitude) : null,
        collection,
      },
    ];
  });
}

/**
 * Parses a daily data CSV ("station_abbr;reference_timestamp;rre150d0;rka150d0", reference_timestamp
 * "dd.MM.yyyy HH:mm"). Uses the daily total of the calendar day (rka150d0, 0–0 UTC) and falls back to the
 * climatological day (rre150d0, 6–6 UTC) where that's missing, e.g. in older years. Days without a value are
 * skipped (not measured is not 0 mm).
 */
export function parseDailyPrecipitationCsv(text: string): DailyPrecipitation[] {
  const [headerLine, ...lines] = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = headerLine.split(";");
  const timestampIndex = header.indexOf("reference_timestamp");
  const calendarDayIndex = header.indexOf("rka150d0");
  const climateDayIndex = header.indexOf("rre150d0");
  return lines.flatMap((line) => {
    const values = line.split(";");
    const match = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(values[timestampIndex] ?? "");
    if (!match) return [];
    const raw = values[calendarDayIndex] || values[climateDayIndex];
    if (raw === undefined || raw.trim() === "") return [];
    const amountMm = Number(raw);
    if (!Number.isFinite(amountMm) || amountMm < 0) return [];
    const [, day, month, year] = match;
    return [{ date: new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))), amountMm }];
  });
}

// Distance in km between two WGS84 points
export function distanceKm(fromLat: number, fromLon: number, toLat: number, toLon: number): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = toRadians(toLat - fromLat);
  const deltaLon = toRadians(toLon - fromLon);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(fromLat)) * Math.cos(toRadians(toLat)) * Math.sin(deltaLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function nearestStations(
  stations: MeteoSwissStation[],
  lat: number,
  lon: number,
  count: number
): (MeteoSwissStation & { distanceKm: number })[] {
  return stations
    .map((station) => ({ ...station, distanceKm: distanceKm(lat, lon, station.lat, station.lon) }))
    .sort((first, second) => first.distanceKm - second.distanceKm)
    .slice(0, count);
}

async function fetchText(url: string, encoding: "latin1" | "utf8"): Promise<string> {
  const response = await axios.get<ArrayBuffer>(url, { responseType: "arraybuffer", timeout: REQUEST_TIMEOUT_MS });
  return Buffer.from(response.data).toString(encoding);
}

let stationCache: { stations: MeteoSwissStation[]; loadedAt: number } | null = null;

/** All stations with daily precipitation; a station in both networks counts once. Cached for a day. */
export async function listStations(): Promise<MeteoSwissStation[]> {
  if (stationCache && Date.now() - stationCache.loadedAt < STATION_LIST_TTL_MS) return stationCache.stations;
  // One network failing doesn't take the stations of the other with it
  const results = await Promise.allSettled(
    COLLECTIONS.map(async (collection) =>
      parseStationsCsv(
        await fetchText(`${DATA_BASE_URL}/ch.meteoschweiz.${collection}/${collection}_meta_stations.csv`, "latin1"),
        collection
      )
    )
  );
  const lists = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (lists.length === 0) {
    const failure = results.find((result) => result.status === "rejected");
    throw failure?.status === "rejected" ? failure.reason : new Error("MeteoSwiss station lists unavailable");
  }
  // cache an incomplete list only briefly, so the missing network comes back soon
  const complete = lists.length === COLLECTIONS.length;
  const byAbbr = new Map<string, MeteoSwissStation>();
  for (const station of lists.flat()) {
    if (!byAbbr.has(station.abbr)) byAbbr.set(station.abbr, station);
  }
  stationCache = {
    stations: [...byAbbr.values()],
    loadedAt: complete ? Date.now() : Date.now() - STATION_LIST_TTL_MS + INCOMPLETE_LIST_TTL_MS,
  };
  return stationCache.stations;
}

export async function findStation(abbr: string): Promise<MeteoSwissStation | null> {
  return (await listStations()).find((station) => station.abbr === abbr) ?? null;
}

/**
 * The station's daily precipitation: "recent" covers the current year until yesterday, "historical" the
 * years before.
 */
export async function fetchDailyPrecipitation(
  station: MeteoSwissStation,
  period: "recent" | "historical"
): Promise<DailyPrecipitation[]> {
  const abbr = station.abbr.toLowerCase();
  const url = `${DATA_BASE_URL}/ch.meteoschweiz.${station.collection}/${abbr}/${station.collection}_${abbr}_d_${period}.csv`;
  return parseDailyPrecipitationCsv(await fetchText(url, "latin1"));
}

// MeteoSwiss corrects values for a few days afterwards, so the last days are imported again each time
const REIMPORT_DAYS = 7;
// "recent" only holds this year, and the previous year moves to "historical" once a year, some time after
// New Year. Until the end of this month (0-based: February) the whole previous year is imported again daily,
// so its last days (Dec 31 is published on Jan 1) and late corrections arrive once that file is refreshed.
const PREVIOUS_YEAR_REIMPORT_UNTIL_MONTH = 1;

/** From when the daily import loads values: the last days, early in the year the whole previous year too. */
export function precipitationImportFromDate(now: Date): Date {
  if (now.getUTCMonth() <= PREVIOUS_YEAR_REIMPORT_UNTIL_MONTH) {
    return new Date(Date.UTC(now.getUTCFullYear() - 1, 0, 1));
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - REIMPORT_DAYS));
}

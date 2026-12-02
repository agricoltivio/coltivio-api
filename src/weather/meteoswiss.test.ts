import { describe, it, expect } from "@jest/globals";
import {
  distanceKm,
  nearestStations,
  parseDailyPrecipitationCsv,
  parseStationsCsv,
  precipitationImportFromDate,
} from "./meteoswiss";

const STATIONS_CSV = [
  "station_abbr;station_name;station_canton;station_wigos_id;station_type_de;station_height_masl;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon",
  "ABE;Aarberg;BE;0-756-0-ABE;Niederschlag;444.0;47.057969;7.28535",
  "BER;Bern / Zollikofen;BE;0-756-0-BER;Wetter;552.0;46.990744;7.464061",
  "XXX;Ohne Koordinaten;ZH;0-756-0-XXX;Wetter;400.0;;",
].join("\n");

describe("parseStationsCsv", () => {
  it("reads abbreviation, name, canton, coordinates and altitude, skips stations without coordinates", () => {
    const stations = parseStationsCsv(STATIONS_CSV, "ogd-smn-precip");
    expect(stations).toEqual([
      {
        abbr: "ABE",
        name: "Aarberg",
        canton: "BE",
        lat: 47.057969,
        lon: 7.28535,
        altitudeM: 444,
        collection: "ogd-smn-precip",
      },
      {
        abbr: "BER",
        name: "Bern / Zollikofen",
        canton: "BE",
        lat: 46.990744,
        lon: 7.464061,
        altitudeM: 552,
        collection: "ogd-smn-precip",
      },
    ]);
  });
});

describe("parseDailyPrecipitationCsv", () => {
  it("uses the calendar day total, falls back to the climatological day and skips days without a value", () => {
    const csv = [
      "station_abbr;reference_timestamp;rre150d0;rka150d0",
      "ABE;01.01.1990 00:00;1.2;",
      "ABE;27.11.2026 00:00;0.4;0",
      "ABE;28.11.2026 00:00;3.1;2.6",
      "ABE;29.11.2026 00:00;;",
    ].join("\n");
    expect(parseDailyPrecipitationCsv(csv)).toEqual([
      { date: new Date("1990-01-01T00:00:00Z"), amountMm: 1.2 },
      { date: new Date("2026-11-27T00:00:00Z"), amountMm: 0 },
      { date: new Date("2026-11-28T00:00:00Z"), amountMm: 2.6 },
    ]);
  });
});

describe("nearestStations", () => {
  it("sorts the stations by distance from the point", () => {
    const stations = parseStationsCsv(STATIONS_CSV, "ogd-smn");
    // Bern main station: Zollikofen is closer than Aarberg
    const nearest = nearestStations(stations, 46.9488, 7.4393, 2);
    expect(nearest.map((station) => station.abbr)).toEqual(["BER", "ABE"]);
    expect(nearest[0].distanceKm).toBeCloseTo(distanceKm(46.9488, 7.4393, 46.990744, 7.464061), 5);
    expect(nearest[0].distanceKm).toBeGreaterThan(4);
    expect(nearest[0].distanceKm).toBeLessThan(6);
  });
});

describe("precipitationImportFromDate", () => {
  it("imports the last 7 days during the year", () => {
    expect(precipitationImportFromDate(new Date("2026-06-15T12:00:00Z"))).toEqual(new Date("2026-06-08T00:00:00Z"));
  });

  it("imports the whole previous year in January and February, for its last days and corrections", () => {
    expect(precipitationImportFromDate(new Date("2026-01-01T13:00:00Z"))).toEqual(new Date("2025-01-01T00:00:00Z"));
    expect(precipitationImportFromDate(new Date("2026-02-28T13:00:00Z"))).toEqual(new Date("2025-01-01T00:00:00Z"));
    expect(precipitationImportFromDate(new Date("2026-03-01T13:00:00Z"))).toEqual(new Date("2026-02-22T00:00:00Z"));
  });
});

import { ez } from "express-zod-api";
import { z } from "zod";
import { precipitationSourceSchema } from "../db/schema";
import { permissionFarmEndpoint } from "../endpoint-factory";

const fieldCalendarRead = permissionFarmEndpoint("field_calendar", "read");
const fieldCalendarWrite = permissionFarmEndpoint("field_calendar", "write");

const measurementSchema = z.object({
  id: z.string(),
  date: ez.dateOut(),
  amountMm: z.number(),
  note: z.string().nullable(),
  source: precipitationSourceSchema,
  stationAbbr: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: ez.dateOut(),
  updatedAt: ez.dateOut(),
});

const stationSchema = z.object({
  abbr: z.string(),
  name: z.string(),
  canton: z.string(),
  altitudeM: z.number().nullable(),
  // from the farm's location; null when the farm has none
  distanceKm: z.number().nullable(),
});

function toStationOutput(station: {
  abbr: string;
  name: string;
  canton: string;
  altitudeM: number | null;
  distanceKm: number | null;
}) {
  return {
    abbr: station.abbr,
    name: station.name,
    canton: station.canton,
    altitudeM: station.altitudeM,
    distanceKm: station.distanceKm === null ? null : Math.round(station.distanceKm * 10) / 10,
  };
}

export const listPrecipitationEndpoint = fieldCalendarRead.build({
  method: "get",
  input: z.object({
    fromDate: ez.dateIn(),
    toDate: ez.dateIn(),
  }),
  output: z.object({
    measurements: z.array(measurementSchema),
    // sums per month of the period, for charts
    monthlyTotals: z.array(z.object({ year: z.number(), month: z.number(), amountMm: z.number() })),
  }),
  handler: async ({ input, ctx: { precipitation } }) => {
    const [measurements, monthlyTotals] = await Promise.all([
      precipitation.listMeasurements(input.fromDate, input.toDate),
      precipitation.monthlyTotals(input.fromDate, input.toDate),
    ]);
    return { measurements, monthlyTotals };
  },
});

export const setPrecipitationEndpoint = fieldCalendarWrite.build({
  method: "put",
  input: z.object({
    date: ez.dateIn(),
    amountMm: z.number().min(0).max(1000),
    note: z.string().nullable().optional(),
  }),
  output: measurementSchema,
  handler: async ({ input, ctx: { precipitation, farmId, user } }) => {
    return precipitation.setManualValue(farmId, user.id, input);
  },
});

export const deletePrecipitationEndpoint = fieldCalendarWrite.build({
  method: "delete",
  input: z.object({ date: ez.dateIn() }),
  output: z.object({}),
  handler: async ({ input, ctx: { precipitation, farmId } }) => {
    await precipitation.deleteValue(farmId, input.date);
    return {};
  },
});

export const listNearestWeatherStationsEndpoint = fieldCalendarRead.build({
  method: "get",
  input: z.object({}),
  output: z.object({ stations: z.array(stationSchema) }),
  handler: async ({ ctx: { precipitation, farmId } }) => {
    const stations = await precipitation.nearestToFarm(farmId);
    return { stations: stations.map(toStationOutput) };
  },
});

export const getPrecipitationStationEndpoint = fieldCalendarRead.build({
  method: "get",
  input: z.object({}),
  // null: no import
  output: z.object({ station: stationSchema.nullable() }),
  handler: async ({ ctx: { precipitation, farmId } }) => {
    const station = await precipitation.getStation(farmId);
    return { station: station ? toStationOutput(station) : null };
  },
});

export const setPrecipitationStationEndpoint = fieldCalendarWrite.build({
  method: "put",
  input: z.object({
    // null turns the import off
    stationAbbr: z.string().nullable(),
  }),
  output: z.object({ station: stationSchema.nullable() }),
  handler: async ({ input, ctx: { precipitation, farmId } }) => {
    await precipitation.setStation(farmId, input.stationAbbr);
    const station = await precipitation.getStation(farmId);
    return { station: station ? toStationOutput(station) : null };
  },
});

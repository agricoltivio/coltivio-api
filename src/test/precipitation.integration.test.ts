import { describe, it, expect, beforeEach } from "@jest/globals";
import { cleanDb, getAdminDb, request } from "./helpers";
import { createFarmMember, createUserWithFarm } from "./test-utils";
import { eq } from "drizzle-orm";
import { farms } from "../db/schema";
import { importPrecipitationValues } from "../weather/precipitation";

type Measurement = { date: string; amountMm: number; note: string | null; source: string; stationAbbr: string | null };
type ListResponse = {
  measurements: Measurement[];
  monthlyTotals: { year: number; month: number; amountMm: number }[];
};

async function setValue(jwt: string, date: string, body: Record<string, unknown>) {
  return request("PUT", `/v1/precipitation/byDate/${date}`, body, jwt);
}

async function list(jwt: string, fromDate = "2024-01-01", toDate = "2024-12-31") {
  const res = await request("GET", `/v1/precipitation?fromDate=${fromDate}&toDate=${toDate}`, undefined, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: ListResponse }).data;
}

describe("Precipitation", () => {
  beforeEach(cleanDb);

  it("stores one value per day, a second entry for the day replaces it", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });

    expect((await setValue(owner.jwt, "2024-06-01", { amountMm: 12.34, note: "Gewitter" })).status).toBe(200);
    expect((await setValue(owner.jwt, "2024-06-01", { amountMm: 14 })).status).toBe(200);
    expect((await setValue(owner.jwt, "2024-06-03", { amountMm: 0 })).status).toBe(200);

    const result = await list(owner.jwt);
    expect(result.measurements).toEqual([
      expect.objectContaining({ date: "2024-06-01T00:00:00.000Z", amountMm: 14, note: null, source: "manual" }),
      expect.objectContaining({ date: "2024-06-03T00:00:00.000Z", amountMm: 0, source: "manual" }),
    ]);
  });

  it("rounds to one decimal and rejects negative values", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });

    await setValue(owner.jwt, "2024-06-01", { amountMm: 12.34 });
    expect((await list(owner.jwt)).measurements[0].amountMm).toBe(12.3);
    expect((await setValue(owner.jwt, "2024-06-02", { amountMm: -1 })).status).toBe(400);
  });

  it("sums the values per month", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await setValue(owner.jwt, "2024-05-31", { amountMm: 5 });
    await setValue(owner.jwt, "2024-06-01", { amountMm: 2.5 });
    await setValue(owner.jwt, "2024-06-20", { amountMm: 10 });

    expect((await list(owner.jwt)).monthlyTotals).toEqual([
      { year: 2024, month: 5, amountMm: 5 },
      { year: 2024, month: 6, amountMm: 12.5 },
    ]);
  });

  it("deletes the value of a day", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await setValue(owner.jwt, "2024-06-01", { amountMm: 5 });

    const res = await request("DELETE", "/v1/precipitation/byDate/2024-06-01", undefined, owner.jwt);
    expect(res.status).toBe(200);
    expect((await list(owner.jwt)).measurements).toEqual([]);
  });

  it("keeps manually entered days when values are imported, updates imported ones", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await setValue(owner.jwt, "2024-06-01", { amountMm: 20 });
    const db = { admin: getAdminDb() };

    await importPrecipitationValues(db, owner.farmId, "ABE", [
      { date: new Date("2024-06-01T00:00:00Z"), amountMm: 3 },
      { date: new Date("2024-06-02T00:00:00Z"), amountMm: 4 },
    ]);
    // MeteoSwiss corrected a value
    await importPrecipitationValues(db, owner.farmId, "ABE", [
      { date: new Date("2024-06-02T00:00:00Z"), amountMm: 4.5 },
    ]);

    expect((await list(owner.jwt)).measurements).toEqual([
      expect.objectContaining({ date: "2024-06-01T00:00:00.000Z", amountMm: 20, source: "manual", stationAbbr: null }),
      expect.objectContaining({
        date: "2024-06-02T00:00:00.000Z",
        amountMm: 4.5,
        source: "meteoswiss",
        stationAbbr: "ABE",
      }),
    ]);

    // a value of the farm's current station isn't deleted: the next import would bring it back
    await db.admin.update(farms).set({ precipitationStationAbbr: "ABE" }).where(eq(farms.id, owner.farmId));
    const deleteImported = await request("DELETE", "/v1/precipitation/byDate/2024-06-02", undefined, owner.jwt);
    expect(deleteImported.status).toBe(409);
    expect(((await deleteImported.json()) as { code?: string }).code).toBe("imported_value");
    expect((await list(owner.jwt)).measurements).toHaveLength(2);

    // entering an imported day by hand turns it into a manual value
    await setValue(owner.jwt, "2024-06-02", { amountMm: 6 });
    expect((await list(owner.jwt)).measurements[1]).toEqual(
      expect.objectContaining({ amountMm: 6, source: "manual", stationAbbr: null })
    );
  });

  it("deletes imported values that aren't from the current station", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    const db = { admin: getAdminDb() };
    await importPrecipitationValues(db, owner.farmId, "ABE", [{ date: new Date("2024-06-02T00:00:00Z"), amountMm: 4 }]);

    // import turned off (no station): the old station's values can be removed
    const deleteAfterImportOff = await request("DELETE", "/v1/precipitation/byDate/2024-06-02", undefined, owner.jwt);
    expect(deleteAfterImportOff.status).toBe(200);
    expect((await list(owner.jwt)).measurements).toEqual([]);

    // another station now: the values of the previous one can be removed too
    await importPrecipitationValues(db, owner.farmId, "ABE", [{ date: new Date("2024-06-03T00:00:00Z"), amountMm: 2 }]);
    await db.admin.update(farms).set({ precipitationStationAbbr: "BER" }).where(eq(farms.id, owner.farmId));
    const deleteAfterStationChange = await request(
      "DELETE",
      "/v1/precipitation/byDate/2024-06-03",
      undefined,
      owner.jwt
    );
    expect(deleteAfterStationChange.status).toBe(200);
    expect((await list(owner.jwt)).measurements).toEqual([]);
  });

  it("needs field calendar access: read to see, write to enter", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await setValue(owner.jwt, "2024-06-01", { amountMm: 5 });
    const reader = await createFarmMember(owner.jwt, "reader@test.com", {
      permissions: [{ feature: "field_calendar", access: "read" }],
    });
    const outsider = await createFarmMember(owner.jwt, "outsider@test.com", {
      permissions: [
        { feature: "field_calendar", access: "none" },
        { feature: "animals", access: "write" },
      ],
    });

    expect((await list(reader.jwt)).measurements).toHaveLength(1);
    expect((await setValue(reader.jwt, "2024-06-02", { amountMm: 1 })).status).toBe(403);
    const outsiderList = await request(
      "GET",
      "/v1/precipitation?fromDate=2024-01-01&toDate=2024-12-31",
      undefined,
      outsider.jwt
    );
    expect(outsiderList.status).toBe(403);
  });

  it("doesn't show values of another farm", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await setValue(owner.jwt, "2024-06-01", { amountMm: 5 });
    const other = await createUserWithFarm({}, "other@test.com", { withActiveMembership: true });

    expect((await list(other.jwt)).measurements).toEqual([]);
  });

  it("needs the farm's location for the nearest stations and can turn the import off", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await getAdminDb().execute(`update farms set location = null where id = '${owner.farmId}'`);

    const stations = await request("GET", "/v1/precipitation/stations", undefined, owner.jwt);
    expect(stations.status).toBe(409);
    expect(((await stations.json()) as { code: string }).code).toBe("farm_location_missing");

    const off = await request("PUT", "/v1/precipitation/station", { stationAbbr: null }, owner.jwt);
    expect(off.status).toBe(200);
    expect(((await off.json()) as { data: { station: unknown } }).data.station).toBeNull();
  });
});

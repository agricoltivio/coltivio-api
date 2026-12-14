import { describe, it, expect, beforeEach } from "@jest/globals";

import { eq } from "drizzle-orm";
import { cleanDb, getAdminDb, request } from "./helpers";
import * as schema from "../db/schema";
import { createUserWithFarm, createPlot, createCrop, createCropRotation } from "./test-utils";

// ---------------------------------------------------------------------------
// Crop Rotations CRUD
// ---------------------------------------------------------------------------
describe("Crop Rotations CRUD", () => {
  beforeEach(cleanDb);

  it("creates a crop rotation and retrieves it by id", async () => {
    const { jwt, farmId } = await createUserWithFarm();
    const plot = await createPlot(jwt, { name: "RotationField" });
    const crop = await createCrop(jwt, { name: "Winter Wheat", category: "grain" });
    const rotation = await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2025-03-01",
      toDate: "2025-10-31",
    });

    expect(rotation.farmId).toBe(farmId);
    expect(rotation.plotId).toBe(plot.id);
    expect(rotation.cropId).toBe(crop.id);

    // Verify DB
    const db = getAdminDb();
    const dbRotation = await db.query.cropRotations.findFirst({
      where: { id: rotation.id },
    });
    expect(dbRotation!.plotId).toBe(plot.id);
    expect(dbRotation!.cropId).toBe(crop.id);
    expect(dbRotation!.farmId).toBe(farmId);

    // GET by id includes crop
    const getRes = await request("GET", `/v1/cropRotations/byId/${rotation.id}`, undefined, jwt);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      data: { crop: { id: string; name: string } };
    };
    expect(getBody.data.crop.id).toBe(crop.id);
    expect(getBody.data.crop.name).toBe("Winter Wheat");
  });

  it("lists crop rotations for farm", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop1 = await createCrop(jwt, { name: "Wheat" });
    const crop2 = await createCrop(jwt, { name: "Barley" });
    await createCropRotation(jwt, plot.id, crop1.id, {
      fromDate: "2025-01-01",
      toDate: "2025-06-30",
    });
    await createCropRotation(jwt, plot.id, crop2.id, {
      fromDate: "2025-07-01",
      toDate: "2025-12-31",
    });

    const res = await request("GET", "/v1/cropRotations", undefined, jwt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { count: number } };
    expect(body.data.count).toBe(2);
  });

  it("lists crop rotations for a specific plot with date range", async () => {
    const { jwt } = await createUserWithFarm();
    const p1 = await createPlot(jwt, { name: "Plot1" });
    const p2 = await createPlot(jwt, { name: "Plot2" });
    const crop = await createCrop(jwt);
    await createCropRotation(jwt, p1.id, crop.id);
    await createCropRotation(jwt, p2.id, crop.id);

    const res = await request(
      "GET",
      `/v1/plots/byId/${p1.id}/cropRotations?fromDate=2025-01-01&toDate=2025-12-31`,
      undefined,
      jwt
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { count: number } };
    expect(body.data.count).toBe(1);
  });

  it("creates batch crop rotations by plot", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop1 = await createCrop(jwt, { name: "C1" });
    const crop2 = await createCrop(jwt, { name: "C2" });

    const res = await request(
      "POST",
      "/v1/cropRotations/batch/byPlot",
      {
        plotId: plot.id,
        crops: [
          { cropId: crop1.id, fromDate: "2025-01-01", toDate: "2025-06-30" },
          { cropId: crop2.id, fromDate: "2025-07-01", toDate: "2025-12-31" },
        ],
      },
      jwt
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { count: number } };
    expect(body.data.count).toBe(2);

    // Verify DB
    const db = getAdminDb();
    const dbRotations = await db.query.cropRotations.findMany({
      where: { plotId: plot.id },
    });
    expect(dbRotations).toHaveLength(2);
  });

  it("rejects foreign plots and crops across crop rotation write paths", async () => {
    const { jwt } = await createUserWithFarm({}, `rotation-local-${Date.now()}@test.ch`);
    const { jwt: foreignJwt } = await createUserWithFarm({}, `rotation-foreign-${Date.now()}@test.ch`);
    const localPlot = await createPlot(jwt, { name: "Local plot" });
    const localCrop = await createCrop(jwt, { name: "Local crop" });
    const foreignPlot = await createPlot(foreignJwt, { name: "Foreign plot" });
    const foreignCrop = await createCrop(foreignJwt, { name: "Foreign crop" });

    const createRes = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: localPlot.id, cropId: foreignCrop.id, fromDate: "2025-01-01", toDate: "2025-06-30" },
      jwt
    );
    expect(createRes.status).toBe(400);

    const rotation = await createCropRotation(jwt, localPlot.id, localCrop.id);
    const updateRes = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { cropId: foreignCrop.id }, jwt);
    expect(updateRes.status).toBe(400);

    const byPlotRes = await request(
      "POST",
      "/v1/cropRotations/batch/byPlot",
      {
        plotId: localPlot.id,
        // After the existing rotation, so the overlap check doesn't answer first
        crops: [{ cropId: foreignCrop.id, fromDate: "2026-01-01", toDate: "2026-06-30" }],
      },
      jwt
    );
    expect(byPlotRes.status).toBe(400);

    const byCropRes = await request(
      "POST",
      "/v1/cropRotations/batch/byCrop",
      {
        cropId: localCrop.id,
        plots: [{ plotId: foreignPlot.id, fromDate: "2025-01-01", toDate: "2025-06-30" }],
      },
      jwt
    );
    expect(byCropRes.status).toBe(400);

    const planRes = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: foreignPlot.id,
            rotations: [{ cropId: localCrop.id, fromDate: "2025-01-01", toDate: "2025-06-30" }],
          },
        ],
      },
      jwt
    );
    expect(planRes.status).toBe(400);
  });

  it("updates a crop rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "OldCrop" });
    const rotation = await createCropRotation(jwt, plot.id, crop.id);

    const newCrop = await createCrop(jwt, { name: "NewCrop" });
    const res = await request(
      "PATCH",
      `/v1/cropRotations/byId/${rotation.id}`,
      { cropId: newCrop.id, sowingDate: "2025-02-15" },
      jwt
    );
    expect(res.status).toBe(200);

    // Verify DB
    const db = getAdminDb();
    const dbRotation = await db.query.cropRotations.findFirst({
      where: { id: rotation.id },
    });
    expect(dbRotation!.cropId).toBe(newCrop.id);
  });

  it("deletes a crop rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    const rotation = await createCropRotation(jwt, plot.id, crop.id);

    const res = await request("DELETE", `/v1/cropRotations/byId/${rotation.id}`, undefined, jwt);
    expect(res.status).toBe(200);

    // Verify DB
    const db = getAdminDb();
    const dbRotation = await db.query.cropRotations.findFirst({
      where: { id: rotation.id },
    });
    expect(dbRotation).toBeUndefined();
  });

  it("returns crop rotation years", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2025-03-01",
      toDate: "2025-10-31",
    });

    const res = await request("GET", "/v1/cropRotations/years", undefined, jwt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { result: string[] } };
    expect(body.data.result).toContain("2025");
  });

  it("GET /v1/cropRotations with expand=false returns raw rotations without expanding recurrences", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    // Create one rotation with a yearly recurrence — without expand it should appear once, not multiple times
    await request(
      "POST",
      "/v1/cropRotations",
      {
        plotId: plot.id,
        cropId: crop.id,
        fromDate: "2024-03-01",
        toDate: "2024-10-31",
        recurrence: { interval: 1 },
      },
      jwt
    );

    // Default (expand=true) — expands into multiple years within the date range
    const expandedRes = await request("GET", "/v1/cropRotations?fromDate=2024-01-01&toDate=2026-12-31", undefined, jwt);
    const expandedBody = (await expandedRes.json()) as { data: { count: number } };
    expect(expandedBody.data.count).toBeGreaterThan(1);

    // expand=false — one raw rotation regardless of date range
    const rawRes = await request(
      "GET",
      "/v1/cropRotations?fromDate=2024-01-01&toDate=2026-12-31&expand=false",
      undefined,
      jwt
    );
    expect(rawRes.status).toBe(200);
    const rawBody = (await rawRes.json()) as { data: { count: number } };
    expect(rawBody.data.count).toBe(1);
  });

  it("GET /v1/cropRotations with withRecurrences=true includes recurrence data", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    await request(
      "POST",
      "/v1/cropRotations",
      {
        plotId: plot.id,
        cropId: crop.id,
        fromDate: "2025-03-01",
        toDate: "2025-10-31",
        recurrence: { interval: 2, until: "2030-12-31" },
      },
      jwt
    );

    // Default — recurrence is null
    const defaultRes = await request("GET", "/v1/cropRotations?fromDate=2025-01-01&toDate=2025-12-31", undefined, jwt);
    const defaultBody = (await defaultRes.json()) as {
      data: { result: { recurrence: unknown }[] };
    };
    expect(defaultBody.data.result[0].recurrence).toBeNull();

    // withRecurrences=true — recurrence object included
    const withRecRes = await request(
      "GET",
      "/v1/cropRotations?fromDate=2025-01-01&toDate=2025-12-31&expand=false&withRecurrences=true",
      undefined,
      jwt
    );
    expect(withRecRes.status).toBe(200);
    const withRecBody = (await withRecRes.json()) as {
      data: { result: { recurrence: { interval: number; until: string } | null }[] };
    };
    expect(withRecBody.data.result[0].recurrence).not.toBeNull();
    expect(withRecBody.data.result[0].recurrence!.interval).toBe(2);
  });

  it("plan replaces all existing rotations for a plot", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop1 = await createCrop(jwt, { name: "OldCrop" });
    const crop2 = await createCrop(jwt, { name: "NewCrop" });

    // Seed an existing rotation
    await createCropRotation(jwt, plot.id, crop1.id, { fromDate: "2026-01-01", toDate: "2026-06-30" });

    // Plan with a different rotation — should replace, not conflict
    const res = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: plot.id,
            rotations: [{ cropId: crop2.id, fromDate: "2026-03-01", toDate: "2026-12-31" }],
          },
        ],
      },
      jwt
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { result: { cropId: string }[]; count: number } };
    expect(body.data.count).toBe(1);
    expect(body.data.result[0].cropId).toBe(crop2.id);

    const db = getAdminDb();
    const rotations = await db.query.cropRotations.findMany({ where: { plotId: plot.id } });
    expect(rotations).toHaveLength(1);
    expect(rotations[0].cropId).toBe(crop2.id);
  });

  it("plan with empty rotations array clears all rotations for that plot", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2026-01-01", toDate: "2026-06-30" });
    await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2026-07-01", toDate: "2026-12-31" });

    const res = await request("PATCH", "/v1/cropRotations/plan", { plots: [{ plotId: plot.id, rotations: [] }] }, jwt);
    expect(res.status).toBe(200);

    const db = getAdminDb();
    const rotations = await db.query.cropRotations.findMany({ where: { plotId: plot.id } });
    expect(rotations).toHaveLength(0);
  });

  it("plan rejects overlapping rotations within the plan itself", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: plot.id,
            rotations: [
              { cropId: crop.id, fromDate: "2026-01-01", toDate: "2026-08-31" },
              { cropId: crop.id, fromDate: "2026-06-01", toDate: "2026-12-31" },
            ],
          },
        ],
      },
      jwt
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code?: string }).code).toBe("crop_rotation_overlap");
  });

  it("rejects creating a rotation that overlaps an existing one with 409 and a code", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2026-01-01", toDate: "2026-06-30" });

    const res = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: plot.id, cropId: crop.id, fromDate: "2026-05-01", toDate: "2026-09-30" },
      jwt
    );
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code?: string }).code).toBe("crop_rotation_overlap");
  });

  it("creates a rotation that overlaps nothing on a plot that already holds overlapping rotations", async () => {
    const { jwt, farmId } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2026-01-01", toDate: "2026-03-31" });
    // Overlapping rows as they can exist from before single create checked overlaps
    const db = getAdminDb();
    await db.insert(schema.cropRotations).values({
      farmId,
      plotId: plot.id,
      cropId: crop.id,
      fromDate: new Date("2026-02-01"),
      toDate: new Date("2026-04-30"),
    });

    const res = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: plot.id, cropId: crop.id, fromDate: "2026-06-01", toDate: "2026-09-30" },
      jwt
    );
    expect(res.status).toBe(200);
  });

  it("plan only touches plots included — leaves other plots untouched", async () => {
    const { jwt } = await createUserWithFarm();
    const plotA = await createPlot(jwt, { name: "A" });
    const plotB = await createPlot(jwt, { name: "B" });
    const crop = await createCrop(jwt);

    const existingA = await createCropRotation(jwt, plotA.id, crop.id, {
      fromDate: "2026-01-01",
      toDate: "2026-06-30",
    });

    // Plan only touches plotB
    const res = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [{ plotId: plotB.id, rotations: [{ cropId: crop.id, fromDate: "2026-03-01", toDate: "2026-10-31" }] }],
      },
      jwt
    );
    expect(res.status).toBe(200);

    const db = getAdminDb();
    const plotARotations = await db.query.cropRotations.findMany({ where: { plotId: plotA.id } });
    expect(plotARotations).toHaveLength(1);
    expect(plotARotations[0].id).toBe(existingA.id);
  });

  it("marks crop as in use when referenced by a rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "UsedCrop" });
    await createCropRotation(jwt, plot.id, crop.id);

    const res = await request("GET", `/v1/crops/byId/${crop.id}/inUse`, undefined, jwt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { inUse: boolean } };
    expect(body.data.inUse).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Date order: the end may not lie before the start, nor the recurrence end before the end
// ---------------------------------------------------------------------------
describe("Crop Rotations date order", () => {
  beforeEach(cleanDb);

  async function expectInvalidDateRange(res: Response) {
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("invalid_date_range");
  }

  it("rejects creating a rotation that ends before it starts", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: plot.id, cropId: crop.id, fromDate: "2027-01-01", toDate: "2026-11-18" },
      jwt
    );
    await expectInvalidDateRange(res);

    const db = getAdminDb();
    const rotations = await db.query.cropRotations.findMany({ where: { plotId: plot.id } });
    expect(rotations).toHaveLength(0);
  });

  it("accepts a rotation that starts and ends on the same day", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2026-11-18", toDate: "2026-11-18" });
  });

  it("rejects a recurrence that ends before the rotation ends", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations",
      {
        plotId: plot.id,
        cropId: crop.id,
        fromDate: "2026-03-01",
        toDate: "2026-10-31",
        recurrence: { interval: 1, until: "2026-06-30" },
      },
      jwt
    );
    await expectInvalidDateRange(res);
  });

  it("rejects batch creating by plot with an entry that ends before it starts", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations/batch/byPlot",
      {
        plotId: plot.id,
        crops: [{ cropId: crop.id, fromDate: "2026-10-31", toDate: "2026-03-01" }],
      },
      jwt
    );
    await expectInvalidDateRange(res);
  });

  it("rejects batch creating by crop with a plot entry that ends before it starts", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations/batch/byCrop",
      {
        cropId: crop.id,
        plots: [{ plotId: plot.id, cropId: crop.id, fromDate: "2026-10-31", toDate: "2026-03-01" }],
      },
      jwt
    );
    await expectInvalidDateRange(res);
  });

  it("rejects updating only the start past the stored end", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    // 2025-03-01 – 2025-10-31
    const rotation = await createCropRotation(jwt, plot.id, crop.id);

    const res = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { fromDate: "2025-12-01" }, jwt);
    await expectInvalidDateRange(res);

    const db = getAdminDb();
    const dbRotation = await db.query.cropRotations.findFirst({ where: { id: rotation.id } });
    expect(dbRotation!.fromDate.toISOString().slice(0, 10)).toBe("2025-03-01");
  });

  it("rejects a partial recurrence update that leaves the stored until before the new end", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    const rotation = await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2026-03-01",
      toDate: "2026-06-30",
      recurrence: { interval: 1, until: "2026-07-31" },
    });

    // until isn't sent, so the stored 2026-07-31 stays and would end before the new end
    const res = await request(
      "PATCH",
      `/v1/cropRotations/byId/${rotation.id}`,
      { toDate: "2026-10-31", recurrence: { interval: 1 } },
      jwt
    );
    await expectInvalidDateRange(res);
  });

  it("rejects a plan with a rotation that ends before it starts", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: plot.id,
            rotations: [{ cropId: crop.id, fromDate: "2027-01-01", toDate: "2026-11-18" }],
          },
        ],
      },
      jwt
    );
    await expectInvalidDateRange(res);
  });
});

// ---------------------------------------------------------------------------
// Recurrence overlap: a recurring rotation must end before its next occurrence starts
// ---------------------------------------------------------------------------
describe("Crop Rotations recurrence overlap", () => {
  beforeEach(cleanDb);

  async function expectRecurrenceOverlap(res: Response) {
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("crop_rotation_recurrence_overlap");
  }

  it("rejects a yearly rotation that lasts longer than a year", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: plot.id, cropId: crop.id, fromDate: "2025-01-01", toDate: "2026-06-30", recurrence: { interval: 1 } },
      jwt
    );
    await expectRecurrenceOverlap(res);

    const db = getAdminDb();
    const rotations = await db.query.cropRotations.findMany({ where: { plotId: plot.id } });
    expect(rotations).toHaveLength(0);
  });

  it("rejects a yearly rotation that ends on the day its next occurrence starts", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations",
      { plotId: plot.id, cropId: crop.id, fromDate: "2025-03-01", toDate: "2026-03-01", recurrence: { interval: 1 } },
      jwt
    );
    await expectRecurrenceOverlap(res);
  });

  it("accepts a yearly rotation that ends the day before its next occurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2025-03-01",
      toDate: "2026-02-28",
      recurrence: { interval: 1 },
    });
  });

  it("accepts a rotation longer than a year that repeats every two years", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2025-03-01",
      toDate: "2026-08-31",
      recurrence: { interval: 2 },
    });
  });

  it("rejects batch creating by plot with an overlapping recurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations/batch/byPlot",
      {
        plotId: plot.id,
        crops: [{ cropId: crop.id, fromDate: "2025-01-01", toDate: "2026-06-30", recurrence: { interval: 1 } }],
      },
      jwt
    );
    await expectRecurrenceOverlap(res);
  });

  it("rejects batch creating by crop with an overlapping recurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "POST",
      "/v1/cropRotations/batch/byCrop",
      {
        cropId: crop.id,
        plots: [
          {
            plotId: plot.id,
            cropId: crop.id,
            fromDate: "2025-01-01",
            toDate: "2026-06-30",
            recurrence: { interval: 1 },
          },
        ],
      },
      jwt
    );
    await expectRecurrenceOverlap(res);
  });

  it("rejects a plan with an overlapping recurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);

    const res = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: plot.id,
            rotations: [{ cropId: crop.id, fromDate: "2025-01-01", toDate: "2026-06-30", recurrence: { interval: 1 } }],
          },
        ],
      },
      jwt
    );
    await expectRecurrenceOverlap(res);
  });

  it("rejects adding a yearly recurrence to a rotation that lasts longer than a year", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    const rotation = await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2025-01-01", toDate: "2026-06-30" });

    const res = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { recurrence: { interval: 1 } }, jwt);
    await expectRecurrenceOverlap(res);

    const db = getAdminDb();
    const recurrence = await db.query.cropRotationRecurrences.findFirst({ where: { cropRotationId: rotation.id } });
    expect(recurrence).toBeUndefined();
  });

  it("rejects extending a yearly rotation past its next occurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    const rotation = await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: "2025-03-01",
      toDate: "2025-10-31",
      recurrence: { interval: 1 },
    });

    const res = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { toDate: "2026-04-30" }, jwt);
    await expectRecurrenceOverlap(res);
  });

  it("still lets a stored self-overlapping rotation be edited without touching its dates", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt);
    const otherCrop = await createCrop(jwt, { name: "Other crop" });
    const rotation = await createCropRotation(jwt, plot.id, crop.id, { fromDate: "2025-01-01", toDate: "2025-10-31" });
    // Stored before the check existed: lasts longer than its yearly interval
    const db = getAdminDb();
    await db
      .update(schema.cropRotations)
      .set({ toDate: new Date("2026-06-30") })
      .where(eq(schema.cropRotations.id, rotation.id));
    await db
      .insert(schema.cropRotationYearlyRecurrences)
      .values({ farmId: rotation.farmId, cropRotationId: rotation.id, interval: 1 });

    const res = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { cropId: otherCrop.id }, jwt);
    expect(res.status).toBe(200);
  });
});

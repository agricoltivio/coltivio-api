import { describe, it, expect, beforeEach } from "@jest/globals";

import { cleanDb, getAdminDb, request } from "./helpers";
import { createUserWithFarm, createCrop, createCropRotation, createPlot, TEST_GEOMETRY } from "./test-utils";

type PlotResponse = {
  id: string;
  usage: number | null;
  currentCropRotation: { id: string; cropId: string; usage: number | null; crop: { name: string } } | null;
};

const year = new Date().getFullYear();
const thisYear = { fromDate: `${year}-01-01`, toDate: `${year}-12-31` };

async function getPlot(jwt: string, plotId: string): Promise<PlotResponse> {
  const res = await request("GET", `/v1/plots/byId/${plotId}`, undefined, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: PlotResponse }).data;
}

describe("Crop usage code", () => {
  beforeEach(cleanDb);

  it("creates, updates and clears the usage code of a crop", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
    expect(crop.usage).toBe(513);

    const updateRes = await request("PATCH", `/v1/crops/byId/${crop.id}`, { usage: 514 }, jwt);
    expect(updateRes.status).toBe(200);
    expect(((await updateRes.json()) as { data: { usage: number | null } }).data.usage).toBe(514);

    const clearRes = await request("PATCH", `/v1/crops/byId/${crop.id}`, { usage: null }, jwt);
    expect(clearRes.status).toBe(200);
    expect(((await clearRes.json()) as { data: { usage: number | null } }).data.usage).toBeNull();

    // a crop without a usage code
    const noCode = await createCrop(jwt, { name: "Mischkultur" });
    expect(noCode.usage).toBeNull();
  });

  it("still accepts the old usageCodes field and ignores it", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usageCodes: [601] });
    expect(crop.usage).toBeNull();
    expect(crop).not.toHaveProperty("usageCodes");
  });
});

describe("Plot usage code derived from the active crop rotation", () => {
  beforeEach(cleanDb);

  it("has no usage code without a crop rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    expect(plot.usage).toBeNull();
  });

  it("stores the crop's default only when the usage field is omitted, null means no code", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });

    // omitted (older app versions): the crop's current default is stored on the rotation
    const rotation = await createCropRotation(jwt, plot.id, crop.id, thisYear);
    expect(rotation.usage).toBe(611);
    expect((await getPlot(jwt, plot.id)).usage).toBe(611);

    // changing the crop's default later doesn't change the existing rotation
    await request("PATCH", `/v1/crops/byId/${crop.id}`, { usage: 612 }, jwt);
    expect((await getPlot(jwt, plot.id)).usage).toBe(611);

    const changeRes = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { usage: 613 }, jwt);
    expect(changeRes.status).toBe(200);
    expect(((await changeRes.json()) as { data: { usage: number | null } }).data.usage).toBe(613);

    // the list returns the same value
    const listRes = await request("GET", "/v1/plots", undefined, jwt);
    const list = ((await listRes.json()) as { data: { result: PlotResponse[] } }).data.result;
    expect(list.find((entry) => entry.id === plot.id)!.usage).toBe(613);

    // clearing the code leaves the rotation without one, no fallback to the crop
    await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { usage: null }, jwt);
    expect((await getPlot(jwt, plot.id)).usage).toBeNull();

    // explicit null on create: no code
    const otherPlot = await createPlot(jwt);
    const withoutCode = await createCropRotation(jwt, otherPlot.id, crop.id, { ...thisYear, usage: null });
    expect(withoutCode.usage).toBeNull();
  });

  it("takes the new crop's default when the crop changes and the usage field is omitted", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const meadow = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });
    const wheat = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
    const rotation = await createCropRotation(jwt, plot.id, meadow.id, thisYear);

    const cropChangeRes = await request("PATCH", `/v1/cropRotations/byId/${rotation.id}`, { cropId: wheat.id }, jwt);
    expect(((await cropChangeRes.json()) as { data: { usage: number | null } }).data.usage).toBe(513);

    // a sent code wins, also null
    const withNullRes = await request(
      "PATCH",
      `/v1/cropRotations/byId/${rotation.id}`,
      { cropId: meadow.id, usage: null },
      jwt
    );
    expect(((await withNullRes.json()) as { data: { usage: number | null } }).data.usage).toBeNull();
  });

  it("plan: omitted usage gets the crop's default, null stays without a code", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usage: 601 });
    const planRes = await request(
      "PATCH",
      "/v1/cropRotations/plan",
      {
        plots: [
          {
            plotId: plot.id,
            rotations: [
              { cropId: crop.id, fromDate: `${year - 1}-01-01`, toDate: `${year - 1}-12-31` },
              { cropId: crop.id, ...thisYear, usage: null },
            ],
          },
        ],
      },
      jwt
    );
    expect(planRes.status).toBe(200);
    const rotations = ((await planRes.json()) as { data: { result: { fromDate: string; usage: number | null }[] } })
      .data.result;
    const usageByYear = new Map(rotations.map((rotation) => [rotation.fromDate.slice(0, 4), rotation.usage]));
    expect(usageByYear.get(String(year - 1))).toBe(601);
    expect(usageByYear.get(String(year))).toBeNull();
  });

  it("has no usage code when the active crop has none", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Mischkultur" });
    await createCropRotation(jwt, plot.id, crop.id, thisYear);
    const result = await getPlot(jwt, plot.id);
    expect(result.currentCropRotation).not.toBeNull();
    expect(result.usage).toBeNull();
  });

  it("ignores rotations that don't cover today", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const pastCrop = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
    await createCropRotation(jwt, plot.id, pastCrop.id, {
      fromDate: `${year - 2}-03-01`,
      toDate: `${year - 2}-08-31`,
    });
    expect((await getPlot(jwt, plot.id)).usage).toBeNull();
  });

  it("still counts a rotation on its last day", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usage: 601 });
    // Today in Swiss time, the day the API compares with; a rotation ending today must still be the current one
    // after midnight (it used to be compared with the current time, so it dropped out during its last day)
    const swissToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
    const tenDaysAgo = new Date(`${swissToday}T00:00:00Z`);
    tenDaysAgo.setUTCDate(tenDaysAgo.getUTCDate() - 10);
    await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: tenDaysAgo.toISOString().slice(0, 10),
      toDate: swissToday,
      usage: 601,
    });
    expect((await getPlot(jwt, plot.id)).usage).toBe(601);
  });

  it("picks the rotation covering today, not the one with the latest start", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const coveringCrop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usage: 601 });
    const laterCrop = await createCrop(jwt, { name: "Zwischenkultur", category: "other", usage: 556 });
    const dayString = (daysFromToday: number, yearsBack: number) => {
      const date = new Date();
      date.setDate(date.getDate() + daysFromToday);
      date.setFullYear(date.getFullYear() - yearsBack);
      return date.toISOString().slice(0, 10);
    };
    // yearly around today, started two years ago
    await createCropRotation(jwt, plot.id, coveringCrop.id, {
      fromDate: dayString(-30, 2),
      toDate: dayString(30, 2),
      recurrence: { interval: 1 },
      usage: 601,
    });
    // yearly, starts later (last year) but its occurrences don't cover today
    await createCropRotation(jwt, plot.id, laterCrop.id, {
      fromDate: dayString(60, 1),
      toDate: dayString(90, 1),
      recurrence: { interval: 1 },
      usage: 556,
    });
    const result = await getPlot(jwt, plot.id);
    expect(result.currentCropRotation?.cropId).toBe(coveringCrop.id);
    expect(result.usage).toBe(601);

    const listRes = await request("GET", "/v1/plots", undefined, jwt);
    const list = ((await listRes.json()) as { data: { result: PlotResponse[] } }).data.result;
    expect(list.find((entry) => entry.id === plot.id)?.usage).toBe(601);

    const dashboardRes = await request("GET", "/v1/farm/dashboard", undefined, jwt);
    const dashboard = ((await dashboardRes.json()) as { data: { plots: { byUsage: { usage: string }[] } } }).data;
    expect(dashboard.plots.byUsage.map((entry) => entry.usage)).toEqual(["601"]);
  });

  it("rejects a usage code that isn't an integer", async () => {
    const { jwt } = await createUserWithFarm();
    const res = await request("POST", "/v1/crops", { name: "Weizen", category: "grain", usage: 513.5 }, jwt);
    expect(res.status).toBe(400);
  });

  it("follows yearly recurrences", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const recurringCrop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usage: 601 });
    // a yearly recurring rotation that started three years ago covers today
    await createCropRotation(jwt, plot.id, recurringCrop.id, {
      fromDate: `${year - 3}-01-01`,
      toDate: `${year - 3}-12-31`,
      recurrence: { interval: 1 },
      usage: 602,
    });
    expect((await getPlot(jwt, plot.id)).usage).toBe(602);
  });

  it("creates a current-year rotation for a usage code sent on plot create", async () => {
    const { jwt } = await createUserWithFarm();
    // 613 maps to Naturwiese, which every farm starts with (no default code): the code goes on the rotation
    const created = await createPlot(jwt, { usage: 613 });
    const plot = await getPlot(jwt, created.id);
    expect(plot.usage).toBe(613);
    expect(plot.currentCropRotation).toMatchObject({ usage: 613, crop: { name: "Naturwiese" } });

    // a plot without a code gets no rotation
    const withoutCode = await createPlot(jwt, {
      geometry: squareGeometry(9.0),
      name: "Without code",
    });
    expect(withoutCode.usage).toBeNull();
    expect(withoutCode.currentCropRotation).toBeNull();
  });

  it("writes a usage code sent on plot update (older app versions) onto the crop rotations", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });

    // with a rotation covering today: the code goes onto that rotation, the crop stays
    const withRotation = await createPlot(jwt);
    const rotation = await createCropRotation(jwt, withRotation.id, crop.id, thisYear);
    const updateRes = await request("PATCH", `/v1/plots/byId/${withRotation.id}`, { usage: 613, name: "Renamed" }, jwt);
    expect(updateRes.status).toBe(200);
    const updated = ((await updateRes.json()) as { data: PlotResponse & { name: string } }).data;
    expect(updated.name).toBe("Renamed");
    expect(updated.usage).toBe(613);
    expect(updated.currentCropRotation).toMatchObject({ id: rotation.id, cropId: crop.id, usage: 613 });

    // without any rotation: a current-year rotation with the crop for the code, like on plot create
    const withoutRotation = await createPlot(jwt, { geometry: squareGeometry(9.0), name: "No rotation" });
    // only the usage code, no plot column to update
    const onlyUsageRes = await request("PATCH", `/v1/plots/byId/${withoutRotation.id}`, { usage: 613 }, jwt);
    expect(onlyUsageRes.status).toBe(200);
    const created = await getPlot(jwt, withoutRotation.id);
    expect(created.usage).toBe(613);
    expect(created.currentCropRotation).toMatchObject({ usage: 613 });

    // a rotation later this year doesn't cover today, a yearly current-year rotation would overlap it: dropped
    const laterThisYear = await createPlot(jwt, { geometry: squareGeometry(9.1), name: "Later rotation" });
    const later = new Date();
    later.setDate(later.getDate() + 1);
    const laterEnd = new Date(later);
    laterEnd.setDate(laterEnd.getDate() + 1);
    await createCropRotation(jwt, laterThisYear.id, crop.id, {
      fromDate: later.toISOString().slice(0, 10),
      toDate: laterEnd.toISOString().slice(0, 10),
    });
    const droppedRes = await request("PATCH", `/v1/plots/byId/${laterThisYear.id}`, { usage: 613 }, jwt);
    expect(droppedRes.status).toBe(200);
    expect((await getPlot(jwt, laterThisYear.id)).usage).toBeNull();
  });

  it("groups the dashboard plots by the derived usage code", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });

    const dashboardBefore = await request("GET", "/v1/farm/dashboard", undefined, jwt);
    const before = ((await dashboardBefore.json()) as { data: { plots: { byUsage: { usage: string }[] } } }).data;
    expect(before.plots.byUsage.map((entry) => entry.usage)).toEqual(["unknown"]);

    await createCropRotation(jwt, plot.id, crop.id, { ...thisYear, usage: 611 });
    const dashboardRes = await request("GET", "/v1/farm/dashboard", undefined, jwt);
    expect(dashboardRes.status).toBe(200);
    const dashboard = (
      (await dashboardRes.json()) as {
        data: { plots: { total: number; byUsage: { usage: string; count: number; totalAreaM2: number }[] } };
      }
    ).data;
    expect(dashboard.plots.total).toBe(1);
    expect(dashboard.plots.byUsage).toEqual([{ usage: "611", count: 1, totalAreaM2: plot.size }]);
  });
});

function squareGeometry(west: number) {
  return {
    type: "MultiPolygon" as const,
    coordinates: [
      [
        [
          [west, 47.0],
          [west + 0.05, 47.0],
          [west + 0.05, 47.1],
          [west, 47.1],
          [west, 47.0],
        ],
      ],
    ],
  };
}

describe("Splitting a plot keeps the usage code", () => {
  beforeEach(cleanDb);

  async function splitWithActiveRotation(strategyOptions: object) {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt, { name: "Original", size: 10000 });
    const crop = await createCrop(jwt, { name: "Naturwiese", category: "grass" });
    // yearly recurring rotation that started two years ago, with a usage override
    await createCropRotation(jwt, plot.id, crop.id, {
      fromDate: `${year - 2}-01-01`,
      toDate: `${year - 2}-12-31`,
      recurrence: { interval: 1 },
      usage: 611,
    });
    const res = await request(
      "POST",
      `/v1/plots/byId/${plot.id}/split`,
      {
        ...strategyOptions,
        subPlots: [
          { geometry: squareGeometry(8.0), name: "Split A", size: 5000 },
          { geometry: squareGeometry(8.05), name: "Split B", size: 5000 },
        ],
      },
      jwt
    );
    expect(res.status).toBe(200);
    const subPlots = ((await res.json()) as { data: { result: PlotResponse[] } }).data.result;
    return { jwt, plot, crop, subPlots };
  }

  it("copies the active rotation to every sub-plot with keep_reference", async () => {
    const { jwt, plot, crop, subPlots } = await splitWithActiveRotation({ strategy: "keep_reference" });
    expect(subPlots.map((subPlot) => subPlot.usage)).toEqual([611, 611]);

    // the copy starts at the current occurrence and keeps the recurrence
    const rotationsRes = await request(
      "GET",
      `/v1/plots/byId/${subPlots[0].id}/cropRotations?fromDate=${year - 3}-01-01&toDate=${year}-12-31`,
      undefined,
      jwt
    );
    expect(rotationsRes.status).toBe(200);
    const rotations = (
      (await rotationsRes.json()) as {
        data: { result: { cropId: string; fromDate: string; usage: number | null; recurrence: unknown }[] };
      }
    ).data.result;
    expect(rotations).toHaveLength(1);
    expect(rotations[0]).toMatchObject({ cropId: crop.id, usage: 611, recurrence: { interval: 1 } });
    expect(rotations[0].fromDate.slice(0, 10)).toBe(`${year}-01-01`);

    // the reference plot keeps its own rotation
    expect((await getPlot(jwt, plot.id)).usage).toBe(611);
  });

  it("copies the active rotation to the other sub-plots with delete_and_migrate", async () => {
    const { subPlots } = await splitWithActiveRotation({ strategy: "delete_and_migrate", migrateToIndex: 0 });
    // sub-plot A got the migrated rotation, B a copy
    expect(subPlots.map((subPlot) => subPlot.usage)).toEqual([611, 611]);
  });

  it("copies nothing without an active rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt, { name: "Original", size: 10000 });
    const res = await request(
      "POST",
      `/v1/plots/byId/${plot.id}/split`,
      {
        strategy: "keep_reference",
        subPlots: [
          { geometry: squareGeometry(8.0), name: "Split A", size: 5000 },
          { geometry: squareGeometry(8.05), name: "Split B", size: 5000 },
        ],
      },
      jwt
    );
    expect(res.status).toBe(200);
    const subPlots = ((await res.json()) as { data: { result: PlotResponse[] } }).data.result;
    expect(subPlots.map((subPlot) => subPlot.currentCropRotation)).toEqual([null, null]);
  });
});

describe("Draft plans carry the usage code", () => {
  beforeEach(cleanDb);

  it("stores the usage code on draft entries and applies it to the rotations", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const crop = await createCrop(jwt, { name: "Naturwiese", category: "grass" });

    const createRes = await request(
      "POST",
      "/v1/cropRotations/draftPlans",
      { name: "Plan", plots: [{ plotId: plot.id, rotations: [{ cropId: crop.id, ...thisYear, usage: 612 }] }] },
      jwt
    );
    expect(createRes.status).toBe(200);
    const plan = (
      (await createRes.json()) as { data: { id: string; plots: { rotations: { usage: number | null }[] }[] } }
    ).data;
    expect(plan.plots[0].rotations[0].usage).toBe(612);

    const applyRes = await request("POST", `/v1/cropRotations/draftPlans/byId/${plan.id}/apply`, undefined, jwt);
    expect(applyRes.status).toBe(200);
    expect((await getPlot(jwt, plot.id)).usage).toBe(612);
  });

  it("draft entries: omitted usage gets the crop's default, null stays without a code through apply", async () => {
    const { jwt } = await createUserWithFarm();
    const plot = await createPlot(jwt);
    const otherPlot = await createPlot(jwt, { name: "Other", geometry: squareGeometry(8.1) });
    const crop = await createCrop(jwt, { name: "Kunstwiese", category: "grass", usage: 601 });
    const createRes = await request(
      "POST",
      "/v1/cropRotations/draftPlans",
      {
        name: "Plan",
        plots: [
          { plotId: plot.id, rotations: [{ cropId: crop.id, ...thisYear }] },
          { plotId: otherPlot.id, rotations: [{ cropId: crop.id, ...thisYear, usage: null }] },
        ],
      },
      jwt
    );
    const plan = (
      (await createRes.json()) as {
        data: { id: string; plots: { plotId: string; rotations: { usage: number | null }[] }[] };
      }
    ).data;
    const draftUsage = (plotId: string) =>
      plan.plots.find((draftPlot) => draftPlot.plotId === plotId)!.rotations[0].usage;
    expect(draftUsage(plot.id)).toBe(601);
    expect(draftUsage(otherPlot.id)).toBeNull();

    const applyRes = await request("POST", `/v1/cropRotations/draftPlans/byId/${plan.id}/apply`, undefined, jwt);
    expect(applyRes.status).toBe(200);
    expect((await getPlot(jwt, plot.id)).usage).toBe(601);
    expect((await getPlot(jwt, otherPlot.id)).usage).toBeNull();
  });
});

describe("Merging plots keeps the usage code", () => {
  beforeEach(cleanDb);

  async function createTwoPlots(jwt: string) {
    const first = await createPlot(jwt, { name: "A", geometry: squareGeometry(8.0), size: 5000 });
    const second = await createPlot(jwt, { name: "B", geometry: squareGeometry(8.05), size: 5000 });
    return { first, second };
  }

  it.each(["keep_reference", "delete_and_migrate"] as const)(
    "copies the primary plot's active rotation to the merged plot (%s)",
    async (strategy) => {
      const { jwt } = await createUserWithFarm();
      const { first, second } = await createTwoPlots(jwt);
      const meadow = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });
      const wheat = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
      await createCropRotation(jwt, first.id, meadow.id, thisYear);
      await createCropRotation(jwt, second.id, wheat.id, { ...thisYear, usage: 514 });
      const res = await request(
        "POST",
        "/v1/plots/merge",
        { strategy, plotIds: [first.id, second.id], primaryPlotId: second.id, name: `Merged ${strategy}` },
        jwt
      );
      expect(res.status).toBe(200);
      const merged = ((await res.json()) as { data: PlotResponse }).data;
      expect(merged.usage).toBe(514);
      expect(merged.currentCropRotation?.cropId).toBe(wheat.id);
      if (strategy === "keep_reference") {
        // the kept source plots still have their own rotation
        expect((await getPlot(jwt, second.id)).usage).toBe(514);
      }
    }
  );

  it("uses the sent usage code (older app versions) when the primary plot has no active rotation", async () => {
    const { jwt } = await createUserWithFarm();
    const { first, second } = await createTwoPlots(jwt);
    const res = await request(
      "POST",
      "/v1/plots/merge",
      { strategy: "delete_and_migrate", plotIds: [first.id, second.id], name: "Merged", usage: 613 },
      jwt
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: PlotResponse }).data.usage).toBe(613);
  });
});

describe("Plot create with a crop rotation", () => {
  beforeEach(cleanDb);

  // A second, non-overlapping square (TEST_GEOMETRY is 8.0–8.1 / 47.0–47.1)
  const OTHER_GEOMETRY = {
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [9.0, 47.0],
          [9.1, 47.0],
          [9.1, 47.1],
          [9.0, 47.1],
          [9.0, 47.0],
        ],
      ],
    ],
  };
  const DEFAULT_PLOT_PAYLOAD = { name: "Test Plot", geometry: TEST_GEOMETRY, size: 1000 };

  async function getPlotRotations(plotId: string) {
    return getAdminDb().query.cropRotations.findMany({ where: { plotId }, with: { recurrence: true } });
  }

  it("creates the rotation with the crop's default usage code and a yearly recurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });
    const plot = await createPlot(jwt, { cropRotation: { cropId: crop.id, ...thisYear, recurrence: { interval: 1 } } });

    const result = await getPlot(jwt, plot.id);
    expect(result.usage).toBe(611);
    expect(result.currentCropRotation?.cropId).toBe(crop.id);
    const rotations = await getPlotRotations(plot.id);
    expect(rotations).toHaveLength(1);
    expect(rotations[0].recurrence?.interval).toBe(1);
  });

  it("takes a sent usage code, also null, and works without recurrence", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Naturwiese extensiv", category: "grass", usage: 611 });
    const withCode = await createPlot(jwt, {
      name: "A",
      cropRotation: { cropId: crop.id, ...thisYear, usage: 612, sowingDate: `${year}-04-15` },
    });
    expect((await getPlot(jwt, withCode.id)).usage).toBe(612);
    const [withCodeRotation] = await getPlotRotations(withCode.id);
    expect(withCodeRotation.recurrence).toBeNull();
    expect(withCodeRotation.sowingDate?.toISOString().slice(0, 10)).toBe(`${year}-04-15`);

    const withoutCode = await createPlot(jwt, {
      name: "B",
      geometry: OTHER_GEOMETRY,
      cropRotation: { cropId: crop.id, ...thisYear, usage: null },
    });
    expect((await getPlot(jwt, withoutCode.id)).usage).toBeNull();
  });

  it("ignores the legacy usage field when a crop rotation is sent", async () => {
    const { jwt } = await createUserWithFarm();
    const crop = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
    const plot = await createPlot(jwt, { usage: 611, cropRotation: { cropId: crop.id, ...thisYear } });
    const rotations = await getPlotRotations(plot.id);
    expect(rotations).toHaveLength(1);
    expect(rotations[0].cropId).toBe(crop.id);
    expect(rotations[0].usage).toBe(513);
  });

  it("rejects a crop of another farm and an invalid date range without creating the plot", async () => {
    const { jwt } = await createUserWithFarm();
    const { jwt: otherJwt } = await createUserWithFarm(undefined, "other@test.com");
    const otherCrop = await createCrop(otherJwt, { name: "Fremde Kultur" });
    const ownCrop = await createCrop(jwt, { name: "Eigene Kultur" });

    const foreignRes = await request(
      "POST",
      "/v1/plots",
      { ...DEFAULT_PLOT_PAYLOAD, cropRotation: { cropId: otherCrop.id, ...thisYear } },
      jwt
    );
    expect(foreignRes.status).toBe(400);
    expect(((await foreignRes.json()) as { code?: string }).code).toBe("crop_not_found");

    const reversedRes = await request(
      "POST",
      "/v1/plots",
      {
        ...DEFAULT_PLOT_PAYLOAD,
        cropRotation: { cropId: ownCrop.id, fromDate: `${year}-12-31`, toDate: `${year}-01-01` },
      },
      jwt
    );
    expect(reversedRes.status).toBe(400);
    expect(((await reversedRes.json()) as { code?: string }).code).toBe("invalid_date_range");

    // both requests rolled back: no plot was created
    const listRes = await request("GET", "/v1/plots", undefined, jwt);
    expect(((await listRes.json()) as { data: { count: number } }).data.count).toBe(0);
  });
});

describe("Crop for a usage code", () => {
  beforeEach(cleanDb);

  async function cropIdFor(jwt: string, usage: number): Promise<string | null> {
    const res = await request("GET", `/v1/plots/cropForUsageCode?usage=${usage}`, undefined, jwt);
    expect(res.status).toBe(200);
    return ((await res.json()) as { data: { cropId: string | null } }).data.cropId;
  }

  it("finds a crop by default code, by rotation usage or by name, and creates nothing", async () => {
    const { jwt, farmId } = await createUserWithFarm();
    const wheat = await createCrop(jwt, { name: "Winterweizen", category: "grain", usage: 513 });
    expect(await cropIdFor(jwt, 513)).toBe(wheat.id);

    // a crop without default code, used with 616 on a rotation
    const meadow = await createCrop(jwt, { name: "Meine Wiese", category: "grass" });
    const plot = await createPlot(jwt);
    await createCropRotation(jwt, plot.id, meadow.id, { ...thisYear, usage: 616 });
    expect(await cropIdFor(jwt, 616)).toBe(meadow.id);

    // a crop with the name the code maps to (Naturwiese for all meadow codes), without default code. Farm creation
    // may already have created it
    const existingNaturwiese = await getAdminDb().query.crops.findFirst({
      where: { farmId, name: "Naturwiese" },
    });
    const naturwieseId =
      existingNaturwiese?.id ?? (await createCrop(jwt, { name: "Naturwiese", category: "grass" })).id;
    expect(await cropIdFor(jwt, 613)).toBe(naturwieseId);

    // a code outside the federal list: no suggestion, not the farm's "unknown" crop
    await createCrop(jwt, { name: "Unbekannt" });
    expect(await cropIdFor(jwt, 12345)).toBeNull();

    // no matching crop: null, and no crop was created
    const cropCountBefore = (await getAdminDb().query.crops.findMany()).length;
    expect(await cropIdFor(jwt, 801)).toBeNull();
    expect((await getAdminDb().query.crops.findMany()).length).toBe(cropCountBefore);
  });
});

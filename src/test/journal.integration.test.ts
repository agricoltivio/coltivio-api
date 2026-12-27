import { describe, it, expect, beforeEach } from "@jest/globals";
import crypto from "crypto";
import sharp from "sharp";
import { cleanDb, getAdminDb, rawRequest, request } from "./helpers";
import { farmJournalImages } from "../db/schema";
import { createAnimal, createFarmMember, createPlot, createUserWithFarm } from "./test-utils";

type CombinedEntry = {
  id: string;
  type: "farm" | "plot" | "animal";
  date: string;
  title: string;
  content: string | null;
  plotName: string | null;
  animalName: string | null;
  imageCount: number;
};
type CombinedResponse = { entries: CombinedEntry[]; hasMore: boolean; readableTypes: string[] };

async function post(jwt: string, path: string, body: Record<string, unknown>) {
  const res = await request("POST", path, body, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: { id: string } }).data;
}

async function listCombined(jwt: string, query = "") {
  const res = await request("GET", `/v1/journal${query}`, undefined, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: CombinedResponse }).data;
}

// An owner with one entry in each journal, on different days
async function farmWithEntries() {
  const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
  const plot = await createPlot(owner.jwt, { name: "Weizenacker" });
  const animal = await createAnimal(owner.jwt, { name: "Bella" });
  await post(owner.jwt, "/v1/farm/journal", { title: "Stall repariert", date: "2024-06-01", content: "Dach" });
  await post(owner.jwt, `/v1/plots/byId/${plot.id}/journal`, {
    title: "Unkraut",
    date: "2024-06-03",
    content: "Viel Blacke am Rand",
  });
  await post(owner.jwt, `/v1/animals/byId/${animal.id}/journal`, {
    title: "Lahm",
    date: "2024-06-02",
    content: "Linkes Vorderbein",
  });
  return { owner, plot, animal };
}

describe("Combined journal", () => {
  beforeEach(cleanDb);

  it("lists farm, plot and animal entries together, newest first", async () => {
    const { owner } = await farmWithEntries();

    const result = await listCombined(owner.jwt);
    expect(result.entries.map((entry) => entry.title)).toEqual(["Unkraut", "Lahm", "Stall repariert"]);
    expect(result.entries.map((entry) => entry.type)).toEqual(["plot", "animal", "farm"]);
    expect(result.entries[0].plotName).toBe("Weizenacker");
    expect(result.entries[1].animalName).toBe("Bella");
    expect(result.entries[2].date).toBe("2024-06-01T00:00:00.000Z");
    expect(result.readableTypes).toEqual(["farm", "plot", "animal"]);
    expect(result.hasMore).toBe(false);
  });

  it("filters by type, period, plot and search", async () => {
    const { owner, plot, animal } = await farmWithEntries();

    const onlyFarm = await listCombined(owner.jwt, "?types=farm");
    expect(onlyFarm.entries.map((entry) => entry.title)).toEqual(["Stall repariert"]);

    const twoTypes = await listCombined(owner.jwt, "?types=farm&types=animal");
    expect(twoTypes.entries.map((entry) => entry.type)).toEqual(["animal", "farm"]);

    const period = await listCombined(owner.jwt, "?fromDate=2024-06-02&toDate=2024-06-02");
    expect(period.entries.map((entry) => entry.title)).toEqual(["Lahm"]);

    const byPlot = await listCombined(owner.jwt, `?plotIds=${plot.id}`);
    expect(byPlot.entries.map((entry) => entry.title)).toEqual(["Unkraut"]);

    // a plot and an animal together: the entries of both
    const plotAndAnimal = await listCombined(owner.jwt, `?plotIds=${plot.id}&animalIds=${animal.id}`);
    expect(plotAndAnimal.entries.map((entry) => entry.title)).toEqual(["Unkraut", "Lahm"]);

    // an id that isn't a UUID is a bad request, not a server error
    const invalid = await request("GET", "/v1/journal?plotIds=abc", undefined, owner.jwt);
    expect(invalid.status).toBe(400);

    // search in the text, case-insensitive
    const search = await listCombined(owner.jwt, "?search=vorderbein");
    expect(search.entries.map((entry) => entry.title)).toEqual(["Lahm"]);

    // % is matched literally, not as a wildcard
    const literal = await listCombined(owner.jwt, "?search=%25");
    expect(literal.entries).toEqual([]);
  });

  it("pages through the entries", async () => {
    const { owner } = await farmWithEntries();

    const firstPage = await listCombined(owner.jwt, "?limit=2");
    expect(firstPage.entries).toHaveLength(2);
    expect(firstPage.hasMore).toBe(true);

    const secondPage = await listCombined(owner.jwt, "?limit=2&offset=2");
    expect(secondPage.entries.map((entry) => entry.title)).toEqual(["Stall repariert"]);
    expect(secondPage.hasMore).toBe(false);
  });

  it("shortens long texts to a preview", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    await post(owner.jwt, "/v1/farm/journal", { title: "Lang", date: "2024-06-01", content: "x".repeat(500) });

    const result = await listCombined(owner.jwt);
    expect(result.entries[0].content).toHaveLength(200);
  });

  it("only shows a member the journals they can read, never the farm journal", async () => {
    const { owner } = await farmWithEntries();
    const animalsOnly = await createFarmMember(owner.jwt, "member@test.com", {
      permissions: [
        { feature: "animals", access: "read" },
        { feature: "field_calendar", access: "none" },
      ],
    });

    const result = await listCombined(animalsOnly.jwt);
    expect(result.entries.map((entry) => entry.type)).toEqual(["animal"]);
    expect(result.readableTypes).toEqual(["animal"]);

    // asking for other journals doesn't reveal them
    const asked = await listCombined(animalsOnly.jwt, "?types=farm&types=plot");
    expect(asked.entries).toEqual([]);
  });

  it("doesn't show entries of another farm", async () => {
    await farmWithEntries();
    const other = await createUserWithFarm({}, "other@test.com", { withActiveMembership: true });

    const result = await listCombined(other.jwt);
    expect(result.entries).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// PDF report
// ---------------------------------------------------------------------------

type ReportResponse = { base64: string; fileName: string };

async function downloadReport(jwt: string, body: Record<string, unknown>) {
  const res = await request("POST", "/v1/reports/journal/download", body, jwt);
  expect(res.status).toBe(200);
  const data = ((await res.json()) as { data: ReportResponse }).data;
  return { fileName: data.fileName, pdf: Buffer.from(data.base64, "base64") };
}

// Puts a file into the test storage (see the fake storage in globalSetup) and registers it as an image
// of the entry. Registered in the database directly: the register endpoint also signs the URL, which the
// fake storage doesn't support.
async function addFarmJournalImage(entryId: string, image: Buffer, extension: string) {
  const storagePath = `${entryId}/${crypto.randomUUID()}.${extension}`;
  const upload = await fetch(`${process.env.SUPABASE_API_URL}/storage/v1/object/farm-journal-images/${storagePath}`, {
    method: "POST",
    body: new Uint8Array(image),
    headers: { "content-type": `image/${extension}` },
  });
  expect(upload.status).toBe(200);
  await getAdminDb().insert(farmJournalImages).values({ journalEntryId: entryId, storagePath });
}

// Image objects embedded in the PDF
function countPdfImages(pdf: Buffer) {
  return (pdf.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
}

describe("Journal PDF report", () => {
  beforeEach(cleanDb);

  it("creates a PDF of the period with the entries' images", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    const entry = await post(owner.jwt, "/v1/farm/journal", {
      title: "Neuer Stall",
      date: "2024-06-01",
      content: "Fundament gegossen.",
    });
    const portrait = await sharp({
      create: { width: 300, height: 400, channels: 3, background: "#2a5159" },
    })
      .png()
      .toBuffer();
    const landscape = await sharp({
      create: { width: 640, height: 360, channels: 3, background: "#82d39c" },
    })
      .jpeg()
      .toBuffer();
    await addFarmJournalImage(entry.id, portrait, "png");
    await addFarmJournalImage(entry.id, landscape, "jpeg");
    // an image missing in storage is left out, the report still works
    await getAdminDb()
      .insert(farmJournalImages)
      .values({ journalEntryId: entry.id, storagePath: `${entry.id}/${crypto.randomUUID()}.jpg` });

    const withImages = await downloadReport(owner.jwt, {
      fromDate: "2024-01-01",
      toDate: "2024-12-31",
      includeImages: true,
    });
    expect(withImages.pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(withImages.fileName).toMatch(/\.pdf$/);
    expect(countPdfImages(withImages.pdf)).toBe(2);

    const withoutImages = await downloadReport(owner.jwt, {
      fromDate: "2024-01-01",
      toDate: "2024-12-31",
      includeImages: false,
    });
    expect(countPdfImages(withoutImages.pdf)).toBe(0);
  });

  it("rejects a period ending before it starts or longer than 2 years", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    const reversed = await request(
      "POST",
      "/v1/reports/journal/download",
      { fromDate: "2024-12-31", toDate: "2024-01-01" },
      owner.jwt
    );
    expect(reversed.status).toBe(400);
    const tooLong = await request(
      "POST",
      "/v1/reports/journal/download",
      { fromDate: "2022-01-01", toDate: "2024-01-01" },
      owner.jwt
    );
    expect(tooLong.status).toBe(400);
    // this and last year, as the clients preselect it
    const twoYears = await request(
      "POST",
      "/v1/reports/journal/download",
      { fromDate: "2023-01-01", toDate: "2024-12-31", includeImages: false },
      owner.jwt
    );
    expect(twoYears.status).toBe(200);
  });

  it("names the file without escaped characters or slashes", async () => {
    const owner = await createUserWithFarm({}, "owner@test.com", { withActiveMembership: true });
    const res = await rawRequest("POST", "/v1/reports/journal/download", {
      body: { fromDate: "2024-06-01", toDate: "2024-12-31" },
      headers: { Authorization: `Bearer ${owner.jwt}`, "Accept-Language": "en" },
    });
    expect(res.status).toBe(200);
    const { fileName } = ((await res.json()) as { data: ReportResponse }).data;
    expect(fileName).toBe("Diary 06.01.2024 - 12.31.2024.pdf");
  });

  it("creates a report for a member and for a period without entries", async () => {
    const { owner } = await farmWithEntries();
    const animalsOnly = await createFarmMember(owner.jwt, "member@test.com", {
      permissions: [{ feature: "animals", access: "read" }],
    });

    const member = await downloadReport(animalsOnly.jwt, { fromDate: "2024-01-01", toDate: "2024-12-31" });
    expect(member.pdf.subarray(0, 4).toString()).toBe("%PDF");

    const empty = await downloadReport(owner.jwt, { fromDate: "2020-01-01", toDate: "2020-12-31" });
    expect(empty.pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

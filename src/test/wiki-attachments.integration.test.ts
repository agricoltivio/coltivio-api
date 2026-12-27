import { describe, it, expect, beforeEach } from "@jest/globals";
import { cleanDb, createTestUser, getAdminDb, request } from "./helpers";
import { createUserWithFarm } from "./test-utils";
import { wikiCategories, wikiCategoryTranslations, wikiEntryAttachments, wikiModerators } from "../db/schema";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

type Attachment = {
  id: string;
  entryId: string;
  storagePath: string;
  url: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: "pending" | "approved";
};
type Entry = { id: string; attachments: Attachment[] };

async function seedCategory() {
  const db = getAdminDb();
  const [cat] = await db.insert(wikiCategories).values({ slug: "plants" }).returning();
  await db.insert(wikiCategoryTranslations).values({ categoryId: cat.id, locale: "en", name: "Plants" });
  return cat;
}

async function createEntry(jwt: string, categoryId: string): Promise<Entry> {
  const res = await request(
    "POST",
    "/v1/wiki",
    { categoryId, translations: [{ locale: "en", title: "Tomato", body: "A red fruit." }] },
    jwt
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Entry }).data;
}

async function getEntry(jwt: string, entryId: string): Promise<Entry> {
  const res = await request("GET", `/v1/wiki/byId/${entryId}`, undefined, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Entry }).data;
}

// Same flow as the clients: signed URL, upload to storage, register
async function uploadAttachment(jwt: string, entryId: string, file: Buffer, fileName: string) {
  const signRes = await request("POST", "/v1/wiki/attachments/signedUrl", { entryId, fileName }, jwt);
  expect(signRes.status).toBe(200);
  const { path } = ((await signRes.json()) as { data: { path: string } }).data;
  await putInStorage(path, file);
  return request("POST", "/v1/wiki/attachments", { entryId, storagePath: path, fileName }, jwt);
}

async function putInStorage(storagePath: string, file: Buffer) {
  const upload = await fetch(`${process.env.SUPABASE_API_URL}/storage/v1/object/wiki-images/${storagePath}`, {
    method: "POST",
    body: new Uint8Array(file),
  });
  expect(upload.status).toBe(200);
}

async function existsInStorage(storagePath: string) {
  const res = await fetch(`${process.env.SUPABASE_API_URL}/storage/v1/object/wiki-images/${storagePath}`);
  return res.status === 200;
}

// Submits the private entry and approves it as moderator: returns the public copy's id
async function publish(ownerJwt: string, entryId: string) {
  const { jwt: modJwt, userId: modId } = await createTestUser("mod@test.com", "password123");
  await getAdminDb().insert(wikiModerators).values({ userId: modId });
  const submitRes = await request("POST", `/v1/wiki/byId/${entryId}/submit`, {}, ownerJwt);
  expect(submitRes.status).toBe(200);
  const changeRequest = ((await submitRes.json()) as { data: { id: string } }).data;
  const approveRes = await request("POST", `/v1/wiki/changeRequests/byId/${changeRequest.id}/approve`, {}, modJwt);
  expect(approveRes.status).toBe(200);
  const publicEntry = await getAdminDb().query.wikiEntries.findFirst({ where: { visibility: "public" } });
  return { publicEntryId: publicEntry!.id, modJwt };
}

async function expectCode(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = (await res.json()) as { code?: string };
  expect(body.code).toBe(code);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Wiki attachments — upload and validation", () => {
  beforeEach(cleanDb);

  it("registers a PDF and an image on a private entry, approved and listed with the entry", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);

    const pdfRes = await uploadAttachment(jwt, entry.id, PDF, "Pflanzplan 2026.pdf");
    expect(pdfRes.status).toBe(200);
    const pdf = ((await pdfRes.json()) as { data: Attachment }).data;
    expect(pdf).toMatchObject({
      fileName: "Pflanzplan 2026.pdf",
      contentType: "application/pdf",
      sizeBytes: PDF.byteLength,
      status: "approved",
    });
    expect(pdf.url).toContain(pdf.storagePath);

    const imageRes = await uploadAttachment(jwt, entry.id, PNG, "feld.png");
    expect(imageRes.status).toBe(200);

    const loaded = await getEntry(jwt, entry.id);
    expect(loaded.attachments.map((attachment) => attachment.contentType)).toEqual(["application/pdf", "image/png"]);
  });

  it("works before the entry exists (pre-generated id)", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entryId = crypto.randomUUID();

    const res = await uploadAttachment(jwt, entryId, PDF, "plan.pdf");
    expect(res.status).toBe(200);

    const createRes = await request(
      "POST",
      "/v1/wiki",
      { id: entryId, categoryId: cat.id, translations: [{ locale: "en", title: "Tomato", body: "" }] },
      jwt
    );
    expect(createRes.status).toBe(200);
    const created = ((await createRes.json()) as { data: Entry }).data;
    expect(created.attachments).toHaveLength(1);
  });

  it("rejects a file whose content isn't an image or PDF and removes it from storage", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);

    const signRes = await request(
      "POST",
      "/v1/wiki/attachments/signedUrl",
      { entryId: entry.id, fileName: "fake.pdf" },
      jwt
    );
    const { path } = ((await signRes.json()) as { data: { path: string } }).data;
    await putInStorage(path, Buffer.from("<script>alert(1)</script>"));

    const res = await request(
      "POST",
      "/v1/wiki/attachments",
      { entryId: entry.id, storagePath: path, fileName: "fake.pdf" },
      jwt
    );
    await expectCode(res, 400, "invalid_attachment");
    expect(await existsInStorage(path)).toBe(false);
    expect(await getAdminDb().query.wikiEntryAttachments.findMany({})).toHaveLength(0);
  });

  it("rejects a file larger than 10 MB", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);

    const tooLarge = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
    const res = await uploadAttachment(jwt, entry.id, tooLarge, "big.pdf");
    await expectCode(res, 400, "invalid_attachment");
  });

  it("refuses a signed URL for a file type that isn't allowed", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);

    const res = await request(
      "POST",
      "/v1/wiki/attachments/signedUrl",
      { entryId: entry.id, fileName: "tabelle.xlsx" },
      jwt
    );
    await expectCode(res, 400, "invalid_attachment");
  });

  it("refuses a storage path outside the entry's attachment folder", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const otherEntry = await createEntry(jwt, cat.id);
    await putInStorage(`${otherEntry.id}/attachments/x.pdf`, PDF);

    const res = await request(
      "POST",
      "/v1/wiki/attachments",
      { entryId: entry.id, storagePath: `${otherEntry.id}/attachments/x.pdf`, fileName: "x.pdf" },
      jwt
    );
    await expectCode(res, 400, "invalid_attachment");

    const traversal = await request(
      "POST",
      "/v1/wiki/attachments",
      {
        entryId: entry.id,
        storagePath: `${entry.id}/attachments/../../${otherEntry.id}/attachments/x.pdf`,
        fileName: "x.pdf",
      },
      jwt
    );
    await expectCode(traversal, 400, "invalid_attachment");
  });

  it("allows at most 20 attachments per entry", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    await getAdminDb()
      .insert(wikiEntryAttachments)
      .values(
        Array.from({ length: 20 }, (_, index) => ({
          entryId: entry.id,
          storagePath: `${entry.id}/attachments/${index}.pdf`,
          fileName: `${index}.pdf`,
          contentType: "application/pdf",
          sizeBytes: 10,
        }))
      );

    const res = await uploadAttachment(jwt, entry.id, PDF, "21.pdf");
    await expectCode(res, 409, "too_many_attachments");
  });
});

describe("Wiki attachments — farms", () => {
  beforeEach(cleanDb);

  it("another farm can't add, see or delete attachments of a private entry", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const attachment = (
      (await (await uploadAttachment(ownerJwt, entry.id, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const signRes = await request(
      "POST",
      "/v1/wiki/attachments/signedUrl",
      { entryId: entry.id, fileName: "x.pdf" },
      otherJwt
    );
    await expectCode(signRes, 403, "wiki_entry_of_other_farm");

    const deleteRes = await request("DELETE", `/v1/wiki/attachments/byId/${attachment.id}`, undefined, otherJwt);
    expect(deleteRes.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryAttachments.findFirst({ where: { id: attachment.id } })).toBeDefined();
    expect(await existsInStorage(attachment.storagePath)).toBe(true);
  });

  it("the owner deletes an attachment: row and file are gone", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const attachment = (
      (await (await uploadAttachment(jwt, entry.id, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const res = await request("DELETE", `/v1/wiki/attachments/byId/${attachment.id}`, undefined, jwt);
    expect(res.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryAttachments.findFirst({ where: { id: attachment.id } })).toBeUndefined();
    expect(await existsInStorage(attachment.storagePath)).toBe(false);
  });
});

describe("Wiki attachments — publishing and moderation", () => {
  beforeEach(cleanDb);

  it("approving a new entry copies its attachments to the public entry, sharing the file", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const attachment = (
      (await (await uploadAttachment(ownerJwt, entry.id, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const { publicEntryId } = await publish(ownerJwt, entry.id);

    const publicEntry = await getEntry(otherJwt, publicEntryId);
    expect(publicEntry.attachments).toHaveLength(1);
    expect(publicEntry.attachments[0]).toMatchObject({
      fileName: "plan.pdf",
      storagePath: attachment.storagePath,
      status: "approved",
    });

    // Deleting it on the private entry keeps the file, the public copy still uses it
    await request("DELETE", `/v1/wiki/attachments/byId/${attachment.id}`, undefined, ownerJwt);
    expect(await existsInStorage(attachment.storagePath)).toBe(true);
  });

  it("an attachment added to a public entry waits for a moderator", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const { publicEntryId, modJwt } = await publish(ownerJwt, entry.id);

    const addRes = await uploadAttachment(ownerJwt, publicEntryId, PDF, "neu.pdf");
    expect(addRes.status).toBe(200);
    const pending = ((await addRes.json()) as { data: Attachment }).data;
    expect(pending.status).toBe("pending");

    // The owner sees it as pending, other farms don't see it
    expect((await getEntry(ownerJwt, publicEntryId)).attachments.map((attachment) => attachment.status)).toEqual([
      "pending",
    ]);
    expect((await getEntry(otherJwt, publicEntryId)).attachments).toHaveLength(0);

    // Only moderators list and approve
    expect((await request("GET", "/v1/wiki/attachments/pending", undefined, otherJwt)).status).toBe(403);
    expect((await request("POST", `/v1/wiki/attachments/byId/${pending.id}/approve`, {}, ownerJwt)).status).toBe(403);

    const listRes = await request("GET", "/v1/wiki/attachments/pending", undefined, modJwt);
    expect(listRes.status).toBe(200);
    const list = (
      (await listRes.json()) as {
        data: { result: (Attachment & { entry: { translations: { title: string }[] } })[] };
      }
    ).data.result;
    expect(list.map((attachment) => attachment.id)).toEqual([pending.id]);
    expect(list[0].entry.translations[0].title).toBe("Tomato");

    const approveRes = await request("POST", `/v1/wiki/attachments/byId/${pending.id}/approve`, {}, modJwt);
    expect(approveRes.status).toBe(200);
    expect((await getEntry(otherJwt, publicEntryId)).attachments.map((attachment) => attachment.fileName)).toEqual([
      "neu.pdf",
    ]);
  });

  it("a rejected attachment is removed with its file", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const { publicEntryId, modJwt } = await publish(ownerJwt, entry.id);
    const pending = (
      (await (await uploadAttachment(ownerJwt, publicEntryId, PDF, "neu.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const rejectRes = await request("POST", `/v1/wiki/attachments/byId/${pending.id}/reject`, {}, modJwt);
    expect(rejectRes.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryAttachments.findFirst({ where: { id: pending.id } })).toBeUndefined();
    expect(await existsInStorage(pending.storagePath)).toBe(false);

    // Approving or rejecting again: no longer pending
    expect((await request("POST", `/v1/wiki/attachments/byId/${pending.id}/approve`, {}, modJwt)).status).toBe(404);
  });

  it("another farm can't delete an approved attachment of a public entry", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    await uploadAttachment(ownerJwt, entry.id, PDF, "plan.pdf");
    const { publicEntryId } = await publish(ownerJwt, entry.id);
    const publicAttachment = (await getEntry(otherJwt, publicEntryId)).attachments[0];

    const res = await request("DELETE", `/v1/wiki/attachments/byId/${publicAttachment.id}`, undefined, otherJwt);
    expect(res.status).toBe(200);
    expect((await getEntry(otherJwt, publicEntryId)).attachments).toHaveLength(1);
  });
});

describe("Wiki inline images — access", () => {
  beforeEach(cleanDb);

  async function uploadImage(jwt: string, entryId: string) {
    const storagePath = `${entryId}/${crypto.randomUUID()}.png`;
    await putInStorage(storagePath, PNG);
    const res = await request("POST", "/v1/wiki/images", { entryId, storagePath }, jwt);
    expect(res.status).toBe(200);
    return { ...((await res.json()) as { data: { id: string } }).data, storagePath };
  }

  it("another farm can't delete an inline image of a public entry (row and file stay)", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const image = await uploadImage(ownerJwt, entry.id);
    const { publicEntryId } = await publish(ownerJwt, entry.id);
    const publicImage = await getAdminDb().query.wikiEntryImages.findFirst({ where: { entryId: publicEntryId } });

    const res = await request("DELETE", `/v1/wiki/images/byId/${publicImage!.id}`, undefined, otherJwt);
    expect(res.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryImages.findFirst({ where: { id: publicImage!.id } })).toBeDefined();
    expect(await existsInStorage(image.storagePath)).toBe(true);
  });

  it("deleting an inline image of the private entry keeps the file the public copy uses", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(ownerJwt, cat.id);
    const image = await uploadImage(ownerJwt, entry.id);
    await publish(ownerJwt, entry.id);

    const res = await request("DELETE", `/v1/wiki/images/byId/${image.id}`, undefined, ownerJwt);
    expect(res.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryImages.findFirst({ where: { id: image.id } })).toBeUndefined();
    expect(await existsInStorage(image.storagePath)).toBe(true);
  });

  it("refuses to register a file in the attachment folder as inline image", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    await putInStorage(`${entry.id}/attachments/a.png`, PNG);

    const res = await request(
      "POST",
      "/v1/wiki/images",
      { entryId: entry.id, storagePath: `${entry.id}/attachments/a.png` },
      jwt
    );
    await expectCode(res, 400, "invalid_image_reference");
  });
});

describe("Wiki attachments — review fixes", () => {
  beforeEach(cleanDb);

  it("deletes an attachment uploaded for an entry that isn't saved yet", async () => {
    const { jwt } = await createUserWithFarm({});
    const entryId = crypto.randomUUID();
    const attachment = (
      (await (await uploadAttachment(jwt, entryId, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const res = await request("DELETE", `/v1/wiki/attachments/byId/${attachment.id}`, undefined, jwt);
    expect(res.status).toBe(200);
    expect(await getAdminDb().query.wikiEntryAttachments.findFirst({ where: { id: attachment.id } })).toBeUndefined();
    expect(await existsInStorage(attachment.storagePath)).toBe(false);
  });

  it("another user can't delete an attachment of an entry that isn't saved yet", async () => {
    const { jwt: ownerJwt } = await createUserWithFarm({});
    const { jwt: otherJwt } = await createUserWithFarm({}, "other@test.com");
    const entryId = crypto.randomUUID();
    const attachment = (
      (await (await uploadAttachment(ownerJwt, entryId, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    await request("DELETE", `/v1/wiki/attachments/byId/${attachment.id}`, undefined, otherJwt);
    expect(await getAdminDb().query.wikiEntryAttachments.findFirst({ where: { id: attachment.id } })).toBeDefined();
  });

  it("deleting an entry removes the files no other entry uses", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const attachment = (
      (await (await uploadAttachment(jwt, entry.id, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;

    const res = await request("DELETE", `/v1/wiki/byId/${entry.id}`, undefined, jwt);
    expect(res.status).toBe(200);
    expect(await existsInStorage(attachment.storagePath)).toBe(false);
  });

  it("deleting the private entry keeps the files of its published copy", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const attachment = (
      (await (await uploadAttachment(jwt, entry.id, PDF, "plan.pdf")).json()) as {
        data: Attachment;
      }
    ).data;
    await publish(jwt, entry.id);

    await request("DELETE", `/v1/wiki/byId/${entry.id}`, undefined, jwt);
    expect(await existsInStorage(attachment.storagePath)).toBe(true);
  });

  it("deleting a submitted entry keeps its image files for the open change request", async () => {
    const { jwt } = await createUserWithFarm({});
    const { jwt: modJwt, userId: modId } = await createTestUser("mod@test.com", "password123");
    await getAdminDb().insert(wikiModerators).values({ userId: modId });
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const storagePath = `${entry.id}/${crypto.randomUUID()}.png`;
    await putInStorage(storagePath, PNG);
    expect((await request("POST", "/v1/wiki/images", { entryId: entry.id, storagePath }, jwt)).status).toBe(200);
    const submitRes = await request("POST", `/v1/wiki/byId/${entry.id}/submit`, {}, jwt);
    expect(submitRes.status).toBe(200);
    const changeRequest = ((await submitRes.json()) as { data: { id: string } }).data;

    expect((await request("DELETE", `/v1/wiki/byId/${entry.id}`, undefined, jwt)).status).toBe(200);
    expect(await existsInStorage(storagePath)).toBe(true);

    // Approving afterwards publishes the snapshot, whose body links the kept file
    const approveRes = await request("POST", `/v1/wiki/changeRequests/byId/${changeRequest.id}/approve`, {}, modJwt);
    expect(approveRes.status).toBe(200);
    expect(await existsInStorage(storagePath)).toBe(true);
  });

  it("refuses an AVIF file (generic HEIF brand) instead of storing it as HEIC", async () => {
    const { jwt } = await createUserWithFarm({});
    const cat = await seedCategory();
    const entry = await createEntry(jwt, cat.id);
    const avif = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from("ftypmif1"), Buffer.alloc(32)]);

    const res = await uploadAttachment(jwt, entry.id, avif, "photo.heic");
    await expectCode(res, 400, "invalid_attachment");
  });
});

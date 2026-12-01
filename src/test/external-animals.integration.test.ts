import { describe, it, expect, beforeEach } from "@jest/globals";

import { cleanDb, getAdminDb, request } from "./helpers";
import { createUserWithFarm, createAnimal, createHerd } from "./test-utils";

type AnimalResponse = { id: string; external: boolean; originFarm: string | null; registrationNumber: string | null };
type ErrorResponse = { error: string; code?: string };

async function createExternalBull(jwt: string): Promise<AnimalResponse> {
  const res = await request(
    "POST",
    "/v1/animals",
    {
      name: "Zuchtstier",
      type: "cow",
      sex: "male",
      dateOfBirth: "2019-05-01",
      registered: true,
      usage: "other",
      external: true,
      originFarm: "Hof Muster",
      registrationNumber: "CH 120.1234.5678.9",
    },
    jwt
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: AnimalResponse }).data;
}

describe("External animals", () => {
  beforeEach(cleanDb);

  it("creates an external animal and lists it only in the external list", async () => {
    const { jwt } = await createUserWithFarm();
    await createAnimal(jwt, { name: "Bella" });
    const bull = await createExternalBull(jwt);
    expect(bull.external).toBe(true);
    expect(bull.originFarm).toBe("Hof Muster");
    expect(bull.registrationNumber).toBe("CH 120.1234.5678.9");

    const listRes = await request("GET", "/v1/animals", undefined, jwt);
    const list = ((await listRes.json()) as { data: { result: AnimalResponse[]; count: number } }).data;
    expect(list.count).toBe(1);
    expect(list.result.every((animal) => !animal.external)).toBe(true);

    const externalRes = await request("GET", "/v1/animals/external?animalTypes=cow", undefined, jwt);
    expect(externalRes.status).toBe(200);
    const external = ((await externalRes.json()) as { data: { result: AnimalResponse[]; count: number } }).data;
    expect(external.result.map((animal) => animal.id)).toEqual([bull.id]);

    const goatsRes = await request("GET", "/v1/animals/external?animalTypes=goat", undefined, jwt);
    expect(((await goatsRes.json()) as { data: { count: number } }).data.count).toBe(0);
  });

  it("is not counted in the dashboard and farm stats", async () => {
    const { jwt } = await createUserWithFarm();
    await createAnimal(jwt, { name: "Bella" });
    await createExternalBull(jwt);

    const dashboardRes = await request("GET", "/v1/farm/dashboard", undefined, jwt);
    expect(dashboardRes.status).toBe(200);
    const dashboard = (
      (await dashboardRes.json()) as {
        data: { animals: { byType: { count: number }[]; bySex: { sex: string; count: number }[] } };
      }
    ).data;
    expect(dashboard.animals.byType.reduce((sum, entry) => sum + entry.count, 0)).toBe(1);
    expect(dashboard.animals.bySex.find((entry) => entry.sex === "male")).toBeUndefined();

    const statsRes = await request("GET", "/v1/farm/stats", undefined, jwt);
    expect(statsRes.status).toBe(200);
    const stats = ((await statsRes.json()) as { data: { animals: { byType: { count: number }[] } } }).data;
    expect(stats.animals.byType.reduce((sum, entry) => sum + entry.count, 0)).toBe(1);
  });

  it("can be a parent and sire, and shows up in the family tree as a parent", async () => {
    const { jwt } = await createUserWithFarm();
    const bull = await createExternalBull(jwt);
    // an external animal without children stays out of the tree, also with an external father
    const externalGrandfather = await createAnimal(jwt, { name: "Fremder Grossvater", sex: "male", external: true });
    await createAnimal(jwt, { name: "Fremde Kuh", external: true, fatherId: externalGrandfather.id });
    const calf = await createAnimal(jwt, { name: "Kalb", fatherId: bull.id });

    const getRes = await request("GET", `/v1/animals/byId/${calf.id}`, undefined, jwt);
    const calfWithRelations = ((await getRes.json()) as { data: { father: AnimalResponse | null } }).data;
    expect(calfWithRelations.father?.id).toBe(bull.id);
    expect(calfWithRelations.father?.external).toBe(true);

    const treeRes = await request("GET", "/v1/animals/familyTree?type=cow", undefined, jwt);
    const tree = (
      (await treeRes.json()) as {
        data: {
          nodes: { id: string; name: string; external: boolean; registrationNumber: string | null }[];
          edges: { parentId: string; childId: string; relation: string }[];
        };
      }
    ).data;
    expect(tree.nodes.map((node) => node.name).sort()).toEqual(["Kalb", "Zuchtstier"]);
    const bullNode = tree.nodes.find((node) => node.id === bull.id);
    expect(bullNode?.external).toBe(true);
    expect(bullNode?.registrationNumber).toBe("CH 120.1234.5678.9");
    expect(tree.edges).toEqual([{ parentId: bull.id, childId: calf.id, relation: "father" }]);

    // an external bull can be the sire of a mating
    const heatRes = await request(
      "POST",
      `/v1/animals/byId/${calf.id}/heats`,
      { date: "2025-10-01", mated: true, sireId: bull.id },
      jwt
    );
    expect(heatRes.status).toBe(200);
  });

  it("is rejected in treatments, herds, weights, heats and the journal", async () => {
    const { jwt } = await createUserWithFarm();
    const cow = await createAnimal(jwt, { name: "Bella" });
    const bull = await createExternalBull(jwt);

    const rejectedRequests = [
      request(
        "POST",
        "/v1/treatments",
        {
          name: "Entwurmung",
          startDate: "2025-01-01",
          endDate: "2025-01-03",
          criticalAntibiotic: false,
          antibiogramAvailable: false,
          animalIds: [cow.id, bull.id],
        },
        jwt
      ),
      request("POST", "/v1/animals/herds", { name: "Herde", animalIds: [bull.id] }, jwt),
      request("POST", `/v1/animals/byId/${bull.id}/weights`, { date: "2025-01-01", weightKg: 800 }, jwt),
      request("POST", `/v1/animals/byId/${bull.id}/heats`, { date: "2025-10-01" }, jwt),
      request("POST", `/v1/animals/byId/${bull.id}/journal`, { title: "Besuch", date: "2025-01-01", content: "" }, jwt),
    ];
    for (const response of await Promise.all(rejectedRequests)) {
      expect(response.status).toBe(400);
      expect(((await response.json()) as ErrorResponse).code).toBe("invalid_reference");
    }

    const db = getAdminDb();
    expect(await db.query.animalTreatments.findMany({})).toHaveLength(0);
    expect(await db.query.herdMemberships.findMany({})).toHaveLength(0);
  });

  it("can't get a herd or ear tag, and can't become a farm animal", async () => {
    const { jwt } = await createUserWithFarm();
    const herd = await createHerd(jwt, { name: "Herde", animalIds: [] });
    const bull = await createExternalBull(jwt);

    const herdRes = await request("PATCH", `/v1/animals/byId/${bull.id}`, { herdId: herd.id }, jwt);
    expect(herdRes.status).toBe(400);
    expect(((await herdRes.json()) as ErrorResponse).code).toBe("invalid_reference");

    const createInHerdRes = await request(
      "POST",
      "/v1/animals",
      {
        name: "Fremd",
        type: "cow",
        sex: "female",
        dateOfBirth: "2020-01-01",
        registered: false,
        usage: "other",
        external: true,
        herdId: herd.id,
      },
      jwt
    );
    expect(createInHerdRes.status).toBe(400);
    expect(((await createInHerdRes.json()) as ErrorResponse).code).toBe("invalid_reference");

    // the flag isn't part of the update input and stays as it is
    const flipRes = await request("PATCH", `/v1/animals/byId/${bull.id}`, { external: false, name: "Stier" }, jwt);
    expect(flipRes.status).toBe(200);
    const flipped = ((await flipRes.json()) as { data: AnimalResponse }).data;
    expect(flipped.external).toBe(true);
  });

  it("clears the parent reference when deleted", async () => {
    const { jwt } = await createUserWithFarm();
    const bull = await createExternalBull(jwt);
    const calf = await createAnimal(jwt, { name: "Kalb", fatherId: bull.id });

    const deleteRes = await request("DELETE", `/v1/animals/byId/${bull.id}`, undefined, jwt);
    expect(deleteRes.status).toBe(200);

    const db = getAdminDb();
    const storedCalf = await db.query.animals.findFirst({ where: { id: calf.id } });
    expect(storedCalf?.fatherId).toBeNull();
  });
});

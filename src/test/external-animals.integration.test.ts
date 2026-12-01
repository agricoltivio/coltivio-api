import { describe, it, expect, beforeEach } from "@jest/globals";

import { cleanDb, getAdminDb, request } from "./helpers";
import { createUserWithFarm, createAnimal } from "./test-utils";

type AnimalResponse = {
  id: string;
  external: boolean;
  originFarm: string | null;
  earTagId: string | null;
};
type ListResponse = { result: AnimalResponse[]; count: number };

async function createExternalBull(jwt: string, data: Record<string, unknown> = {}): Promise<AnimalResponse> {
  const res = await request(
    "POST",
    "/v1/animals",
    {
      name: "Zuchtstier",
      type: "cow",
      sex: "male",
      dateOfBirth: "2019-05-01",
      registered: false,
      usage: "other",
      external: true,
      originFarm: "Hof Muster",
      ...data,
    },
    jwt
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: AnimalResponse }).data;
}

async function listAnimals(jwt: string, query = ""): Promise<ListResponse> {
  const res = await request("GET", `/v1/animals${query}`, undefined, jwt);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: ListResponse }).data;
}

describe("External animals", () => {
  beforeEach(cleanDb);

  it("creates an external animal, left out of the list unless asked for", async () => {
    const { jwt } = await createUserWithFarm();
    const cow = await createAnimal(jwt, { name: "Bella" });
    const bull = await createExternalBull(jwt);
    expect(bull.external).toBe(true);
    expect(bull.originFarm).toBe("Hof Muster");

    expect((await listAnimals(jwt)).result.map((animal) => animal.id)).toEqual([cow.id]);
    const withExternal = await listAnimals(jwt, "?includeExternal=true");
    expect(withExternal.result.map((animal) => animal.id).sort()).toEqual([cow.id, bull.id].sort());
    expect((await listAnimals(jwt, "?includeExternal=false")).count).toBe(1);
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

  it("can be a parent and sire, and shows up in the family tree as an ancestor", async () => {
    const { jwt } = await createUserWithFarm();
    const bull = await createExternalBull(jwt);
    // an external animal without offspring here stays out of the tree, also with an external father
    const externalGrandfather = await createExternalBull(jwt, { name: "Fremder Grossvater" });
    await createExternalBull(jwt, { name: "Fremde Kuh", sex: "female", fatherId: externalGrandfather.id });
    const calf = await createAnimal(jwt, { name: "Kalb", fatherId: bull.id });

    const getRes = await request("GET", `/v1/animals/byId/${calf.id}`, undefined, jwt);
    const calfWithRelations = ((await getRes.json()) as { data: { father: AnimalResponse | null } }).data;
    expect(calfWithRelations.father?.id).toBe(bull.id);
    expect(calfWithRelations.father?.external).toBe(true);

    const treeRes = await request("GET", "/v1/animals/familyTree?type=cow", undefined, jwt);
    const tree = (
      (await treeRes.json()) as {
        data: {
          nodes: { id: string; name: string; external: boolean }[];
          edges: { parentId: string; childId: string; relation: string }[];
        };
      }
    ).data;
    expect(tree.nodes.map((node) => node.name).sort()).toEqual(["Kalb", "Zuchtstier"]);
    expect(tree.nodes.find((node) => node.id === bull.id)?.external).toBe(true);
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

  it("can have an ear tag and be turned into a farm animal and back", async () => {
    const { jwt } = await createUserWithFarm();
    const earTagRes = await request("POST", "/v1/earTags/range", { fromNumber: "CH070", toNumber: "CH070" }, jwt);
    const [earTag] = ((await earTagRes.json()) as { data: { result: { id: string }[] } }).data.result;
    const bull = await createExternalBull(jwt, { earTagId: earTag.id });
    expect(bull.earTagId).toBe(earTag.id);

    // e.g. the animal was bought
    const boughtRes = await request("PATCH", `/v1/animals/byId/${bull.id}`, { external: false }, jwt);
    expect(boughtRes.status).toBe(200);
    expect(((await boughtRes.json()) as { data: AnimalResponse }).data.external).toBe(false);
    expect((await listAnimals(jwt)).result.map((animal) => animal.id)).toEqual([bull.id]);

    const backRes = await request("PATCH", `/v1/animals/byId/${bull.id}`, { external: true }, jwt);
    expect(((await backRes.json()) as { data: AnimalResponse }).data.external).toBe(true);
    expect((await listAnimals(jwt)).count).toBe(0);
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

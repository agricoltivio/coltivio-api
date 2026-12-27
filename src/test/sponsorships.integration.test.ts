import { describe, it, expect, beforeEach } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";
import { cleanDb, getAdminSql, request } from "./helpers";
import {
  createUserWithFarm,
  createContact,
  createAnimal,
  createSponsorship,
  createSponsorshipProgram,
  createPayment,
} from "./test-utils";

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const currentYear = new Date().getUTCFullYear();
const janFirstThisYear = `${currentYear}-01-01`;

type SponsorshipListBody = { data: { result: Array<Record<string, unknown>> } };

describe("Sponsorships", () => {
  beforeEach(cleanDb);

  it("retrieves sponsorship by id with sponsorshipProgram included", async () => {
    const { jwt } = await createUserWithFarm({}, undefined);
    const contact = await createContact(jwt);
    const animal = await createAnimal(jwt);
    const program = await createSponsorshipProgram(jwt, { yearlyCost: 150 });
    const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id);

    const res = await request("GET", `/v1/sponsorships/byId/${sponsorship.id}`, undefined, jwt);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, unknown> };
    const fetched = body.data;

    expect(fetched.id).toBe(sponsorship.id);
    expect(fetched.sponsorshipProgram).toBeDefined();
    expect((fetched.sponsorshipProgram as Record<string, unknown>).id).toBe(program.id);
    expect((fetched.sponsorshipProgram as Record<string, unknown>).yearlyCost).toBe(150);
    expect(fetched.contact).toBeDefined();
    expect(fetched.animal).toBeDefined();
    expect(Array.isArray(fetched.payments)).toBe(true);
  });

  it("rejects foreign contact, animal, and program IDs on create and update", async () => {
    const { jwt } = await createUserWithFarm({}, `sponsorship-local-${Date.now()}@test.ch`);
    const { jwt: foreignJwt } = await createUserWithFarm({}, `sponsorship-foreign-${Date.now()}@test.ch`);
    const localContact = await createContact(jwt);
    const localAnimal = await createAnimal(jwt);
    const localProgram = await createSponsorshipProgram(jwt);
    const foreignContact = await createContact(foreignJwt);
    const foreignAnimal = await createAnimal(foreignJwt);
    const foreignProgram = await createSponsorshipProgram(foreignJwt);

    const createRes = await request(
      "POST",
      "/v1/sponsorships",
      {
        contactId: localContact.id,
        animalId: foreignAnimal.id,
        sponsorshipProgramId: localProgram.id,
        startDate: "2026-01-01",
      },
      jwt
    );
    expect(createRes.status).toBe(400);

    const sponsorship = await createSponsorship(jwt, localContact.id, localAnimal.id, localProgram.id);
    const updateCases = [
      { contactId: foreignContact.id },
      { animalId: foreignAnimal.id },
      { sponsorshipProgramId: foreignProgram.id },
    ];
    for (const data of updateCases) {
      const updateRes = await request("PATCH", `/v1/sponsorships/byId/${sponsorship.id}`, data, jwt);
      expect(updateRes.status).toBe(400);
    }
  });

  describe("GET /v1/sponsorships — paid status of the current period", () => {
    it("returns paidThisYear=false when no payments exist", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      await createSponsorship(jwt, contact.id, animal.id, program.id, { startDate: janFirstThisYear });

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SponsorshipListBody;
      const sponsorships = body.data.result;
      expect(sponsorships).toHaveLength(1);
      expect(sponsorships[0].paidThisYear).toBe(false);
      expect(sponsorships[0].paidCurrentPeriod).toBe(false);
      expect(sponsorships[0].currentPeriodStart).toBe(`${janFirstThisYear}T00:00:00.000Z`);
      expect(sponsorships[0].currentPeriodEnd).toBe(`${currentYear}-12-31T00:00:00.000Z`);
    });

    it("returns paidThisYear=false when payments are insufficient", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: janFirstThisYear,
      });

      // Pay only 100 of 200 required
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 100,
        date: `${currentYear}-06-01`,
      });

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SponsorshipListBody;
      expect(body.data.result[0].paidThisYear).toBe(false);
    });

    it("returns paid=true when payments dated in the current period cover yearlyCost", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: janFirstThisYear,
      });

      // Two payments of 100 each without periodStart, counted by date
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 100,
        date: `${currentYear}-01-01`,
      });
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 100,
        date: `${currentYear}-01-02`,
      });

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SponsorshipListBody;
      expect(body.data.result[0].paidThisYear).toBe(true);
      expect(body.data.result[0].paidCurrentPeriod).toBe(true);
    });

    it("does not count payments dated before the current period", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: `${currentYear - 1}-01-01`,
      });

      // Full payment, dated in the previous period
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: `${currentYear - 1}-12-01`,
      });

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SponsorshipListBody;
      expect(body.data.result[0].paidThisYear).toBe(false);
      expect(body.data.result[0].paidCurrentPeriod).toBe(false);
    });

    it("counts an advance payment only for the period given by periodStart", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      // Started one year ago tomorrow, so the next period starts tomorrow
      const today = new Date();
      const tomorrow = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1));
      const startDate = new Date(
        Date.UTC(tomorrow.getUTCFullYear() - 1, tomorrow.getUTCMonth(), tomorrow.getUTCDate())
      );
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: isoDate(startDate),
      });

      // Paid today for the period starting tomorrow
      const payment = await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: isoDate(today),
        periodStart: isoDate(tomorrow),
      });
      expect(payment.periodStart).toBe(tomorrow.toISOString());

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SponsorshipListBody;
      expect(body.data.result[0].currentPeriodStart).toBe(startDate.toISOString());
      expect(body.data.result[0].paidCurrentPeriod).toBe(false);
      expect(body.data.result[0].paidThisYear).toBe(false);
    });

    it("counts a payment with periodStart of the current period regardless of its date", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: janFirstThisYear,
      });

      // Advance payment made before the period started
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: `${currentYear - 1}-12-15`,
        periodStart: janFirstThisYear,
      });

      const byIdRes = await request("GET", `/v1/sponsorships/byId/${sponsorship.id}`, undefined, jwt);
      expect(byIdRes.status).toBe(200);
      const byIdBody = (await byIdRes.json()) as { data: Record<string, unknown> };
      expect(byIdBody.data.paidCurrentPeriod).toBe(true);
      expect(byIdBody.data.currentPeriodStart).toBe(`${janFirstThisYear}T00:00:00.000Z`);

      const contactRes = await request("GET", `/v1/contacts/byId/${contact.id}/sponsorships`, undefined, jwt);
      expect(contactRes.status).toBe(200);
      const contactBody = (await contactRes.json()) as SponsorshipListBody;
      expect(contactBody.data.result[0].paidCurrentPeriod).toBe(true);
    });

    it("rejects a periodStart that is not a period start of the sponsorship", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: "2026-06-01",
      });
      const paymentsUrl = `/v1/sponsorships/byId/${sponsorship.id}/payments`;
      const basePayment = { date: "2026-06-01", amount: 200, method: "bank_transfer" };

      for (const periodStart of ["2026-07-01", "2025-06-01"]) {
        const res = await request("POST", paymentsUrl, { ...basePayment, periodStart }, jwt);
        expect(res.status).toBe(400);
      }

      const payment = await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        ...basePayment,
        periodStart: "2027-06-01",
      });
      const invalidUpdate = await request(
        "PATCH",
        `${paymentsUrl}/byId/${payment.id}`,
        { periodStart: "2027-01-01" },
        jwt
      );
      expect(invalidUpdate.status).toBe(400);
      const validUpdate = await request(
        "PATCH",
        `${paymentsUrl}/byId/${payment.id}`,
        { periodStart: "2026-06-01" },
        jwt
      );
      expect(validUpdate.status).toBe(200);

      // A payment can only be updated through its own sponsorship
      const otherSponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: "2026-07-01",
      });
      const crossUpdate = await request(
        "PATCH",
        `/v1/sponsorships/byId/${otherSponsorship.id}/payments/byId/${payment.id}`,
        { periodStart: "2026-07-01" },
        jwt
      );
      expect(crossUpdate.status).toBe(404);
    });

    it("counts a period marked as paid by hand without a payment", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: janFirstThisYear,
      });
      const paidPeriodsUrl = `/v1/sponsorships/byId/${sponsorship.id}/paidPeriods`;

      const invalidMark = await request("POST", paidPeriodsUrl, { periodStart: `${currentYear}-02-01` }, jwt);
      expect(invalidMark.status).toBe(400);

      const markRes = await request(
        "POST",
        paidPeriodsUrl,
        { periodStart: janFirstThisYear, notes: "Paid in cash" },
        jwt
      );
      expect(markRes.status).toBe(200);
      const paidPeriod = ((await markRes.json()) as { data: Record<string, unknown> }).data;
      expect(paidPeriod.notes).toBe("Paid in cash");

      // Marking the same period again updates the existing mark
      const remarkRes = await request("POST", paidPeriodsUrl, { periodStart: janFirstThisYear }, jwt);
      expect(remarkRes.status).toBe(200);

      const paidRes = await request("GET", `/v1/sponsorships/byId/${sponsorship.id}`, undefined, jwt);
      const paidBody = (await paidRes.json()) as { data: Record<string, unknown> };
      expect(paidBody.data.paidCurrentPeriod).toBe(true);
      expect(paidBody.data.paidPeriods).toHaveLength(1);

      const unmarkRes = await request("DELETE", `${paidPeriodsUrl}/byId/${String(paidPeriod.id)}`, undefined, jwt);
      expect(unmarkRes.status).toBe(200);

      const unpaidRes = await request("GET", "/v1/sponsorships", undefined, jwt);
      const unpaidBody = (await unpaidRes.json()) as SponsorshipListBody;
      expect(unpaidBody.data.result[0].paidCurrentPeriod).toBe(false);
      expect(unpaidBody.data.result[0].paidPeriods).toHaveLength(0);
    });

    it("keeps payments and marks on their sponsorship year when the dates change", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, program.id, {
        startDate: "2026-06-01",
      });
      const sponsorshipUrl = `/v1/sponsorships/byId/${sponsorship.id}`;

      // 2nd and 3rd sponsorship year paid in advance, 1st marked by hand
      const secondYearPayment = await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: "2026-12-01",
        periodStart: "2027-06-01",
      });
      const thirdYearPayment = await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: "2026-12-01",
        periodStart: "2028-06-01",
      });
      const markRes = await request("POST", `${sponsorshipUrl}/paidPeriods`, { periodStart: "2026-06-01" }, jwt);
      expect(markRes.status).toBe(200);

      const moveRes = await request("PATCH", sponsorshipUrl, { startDate: "2026-09-01" }, jwt);
      expect(moveRes.status).toBe(200);

      const movedRes = await request("GET", sponsorshipUrl, undefined, jwt);
      const moved = (
        (await movedRes.json()) as {
          data: { payments: Array<Record<string, unknown>>; paidPeriods: Array<Record<string, unknown>> };
        }
      ).data;
      const periodStartOf = (paymentId: unknown) =>
        moved.payments.find((payment) => payment.id === paymentId)?.periodStart;
      expect(periodStartOf(secondYearPayment.id)).toBe("2027-09-01T00:00:00.000Z");
      expect(periodStartOf(thirdYearPayment.id)).toBe("2028-09-01T00:00:00.000Z");
      expect(moved.paidPeriods.map((paidPeriod) => paidPeriod.periodStart)).toEqual(["2026-09-01T00:00:00.000Z"]);

      // Ending the sponsorship before its 3rd year: that payment counts by date again
      const endRes = await request("PATCH", sponsorshipUrl, { endDate: "2028-03-01" }, jwt);
      expect(endRes.status).toBe(200);
      const endedRes = await request("GET", sponsorshipUrl, undefined, jwt);
      const ended = ((await endedRes.json()) as { data: { payments: Array<Record<string, unknown>> } }).data;
      const endedPeriodStartOf = (paymentId: unknown) =>
        ended.payments.find((payment) => payment.id === paymentId)?.periodStart;
      expect(endedPeriodStartOf(secondYearPayment.id)).toBe("2027-09-01T00:00:00.000Z");
      expect(endedPeriodStartOf(thirdYearPayment.id)).toBeNull();
    });

    it("keeps the paid amount but shows unpaid after a mid-period change to a more expensive program", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const basicProgram = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
      const goldProgram = await createSponsorshipProgram(jwt, { name: "Gold", yearlyCost: 300 });
      const sponsorship = await createSponsorship(jwt, contact.id, animal.id, basicProgram.id, {
        startDate: janFirstThisYear,
      });
      await createPayment(jwt, contact.id, {
        sponsorshipId: sponsorship.id,
        amount: 200,
        date: janFirstThisYear,
        periodStart: janFirstThisYear,
      });
      const sponsorshipUrl = `/v1/sponsorships/byId/${sponsorship.id}`;

      const paidRes = await request("GET", sponsorshipUrl, undefined, jwt);
      const paidBody = (await paidRes.json()) as { data: Record<string, unknown> };
      expect(paidBody.data.paidCurrentPeriod).toBe(true);
      expect(paidBody.data.currentPeriodPaidAmount).toBe(200);

      const changeRes = await request("PATCH", sponsorshipUrl, { sponsorshipProgramId: goldProgram.id }, jwt);
      expect(changeRes.status).toBe(200);

      const changedRes = await request("GET", sponsorshipUrl, undefined, jwt);
      const changedBody = (await changedRes.json()) as { data: Record<string, unknown> };
      expect(changedBody.data.paidCurrentPeriod).toBe(false);
      expect(changedBody.data.currentPeriodPaidAmount).toBe(200);
    });

    it("includes sponsorshipProgram in the list response", async () => {
      const { jwt } = await createUserWithFarm({}, undefined);
      const contact = await createContact(jwt);
      const animal = await createAnimal(jwt);
      const program = await createSponsorshipProgram(jwt, { name: "Gold", yearlyCost: 500 });
      await createSponsorship(jwt, contact.id, animal.id, program.id);

      const res = await request("GET", "/v1/sponsorships", undefined, jwt);
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        data: { result: Array<Record<string, unknown>> };
      };
      const sp = body.data.result[0];
      expect(sp.sponsorshipProgram).toBeDefined();
      const prog = sp.sponsorshipProgram as Record<string, unknown>;
      expect(prog.id).toBe(program.id);
      expect(prog.name).toBe("Gold");
      expect(prog.yearlyCost).toBe(500);
    });
  });

  it("migration backfill keeps the calendar year paid status of existing payments", async () => {
    const { jwt } = await createUserWithFarm({}, undefined);
    const contact = await createContact(jwt);
    const animal = await createAnimal(jwt);
    const program = await createSponsorshipProgram(jwt, { yearlyCost: 200 });
    const juneStart = await createSponsorship(jwt, contact.id, animal.id, program.id, { startDate: "2025-06-01" });
    const endedEarly = await createSponsorship(jwt, contact.id, animal.id, program.id, {
      startDate: "2025-06-01",
      endDate: "2027-03-01",
    });
    const leapStart = await createSponsorship(jwt, contact.id, animal.id, program.id, { startDate: "2024-02-29" });

    // Existing payments have no periodStart; the last one already has one and must stay as is
    const paymentCases: Array<{ sponsorshipId: unknown; date: string; periodStart?: string; expected: string | null }> =
      [
        { sponsorshipId: juneStart.id, date: "2025-06-01", expected: "2025-06-01" },
        { sponsorshipId: juneStart.id, date: "2026-02-10", expected: "2026-06-01" },
        { sponsorshipId: juneStart.id, date: "2025-03-01", expected: "2025-06-01" },
        { sponsorshipId: juneStart.id, date: "2024-12-01", expected: "2025-06-01" },
        { sponsorshipId: endedEarly.id, date: "2027-01-10", expected: null },
        { sponsorshipId: leapStart.id, date: "2025-01-15", expected: "2025-02-28" },
        { sponsorshipId: juneStart.id, date: "2026-12-01", periodStart: "2027-06-01", expected: "2027-06-01" },
      ];
    const paymentIds: string[] = [];
    for (const paymentCase of paymentCases) {
      const payment = await createPayment(jwt, contact.id, {
        sponsorshipId: paymentCase.sponsorshipId,
        date: paymentCase.date,
        ...(paymentCase.periodStart ? { periodStart: paymentCase.periodStart } : {}),
      });
      paymentIds.push(String(payment.id));
    }

    const migrationSql = readFileSync(
      join(__dirname, "../../drizzle/migrations/20261209101834_sponsorship_payment_periods/migration.sql"),
      "utf8"
    );
    const backfillSql = migrationSql.split("-- sponsorship-payment-backfill")[1];
    expect(backfillSql).toBeDefined();
    const sql = getAdminSql();
    await sql.unsafe(backfillSql);

    const rows = await sql<Array<{ id: string; period_start: string | null }>>`
      SELECT id, to_char(period_start, 'YYYY-MM-DD') AS period_start FROM payments WHERE id = ANY(${paymentIds})
    `;
    const periodStartById = new Map(rows.map((row) => [row.id, row.period_start]));
    paymentCases.forEach((paymentCase, index) => {
      expect([paymentCase.date, periodStartById.get(paymentIds[index])]).toEqual([
        paymentCase.date,
        paymentCase.expected,
      ]);
    });
  });
});

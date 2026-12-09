import { and, eq, isNotNull } from "drizzle-orm";
import { RlsDb } from "../db/db";
import { sponsorships, payments, sponsorshipPaidPeriods, farmIdColumnValue } from "../db/schema";
import { Animal } from "../animals/animals";
import { Contact } from "../contacts/contacts";
import { Payment } from "../payments/payments";
import { SponsorshipPrograms } from "./sponsorship-programs";
import { shiftPeriodStart } from "./periods";

export type SponsorshipCreateInput = Omit<typeof sponsorships.$inferInsert, "id" | "farmId">;
export type SponsorshipUpdateInput = Partial<SponsorshipCreateInput>;
export type Sponsorship = typeof sponsorships.$inferSelect;
export type SponsorshipPaidPeriod = typeof sponsorshipPaidPeriods.$inferSelect;

export type SponsorshipWithRelations = Sponsorship & {
  sponsorshipProgram: SponsorshipPrograms;
  animal: Animal;
  contact: Contact;
  payments: Payment[];
  paidPeriods: SponsorshipPaidPeriod[];
};

export function sponsorshipsApi(rlsDb: RlsDb) {
  return {
    async createSponsorship(sponsorshipInput: SponsorshipCreateInput): Promise<Sponsorship> {
      return rlsDb.rls(async (tx) => {
        const [sponsorship] = await tx
          .insert(sponsorships)
          .values({ ...farmIdColumnValue, ...sponsorshipInput })
          .returning();
        return sponsorship;
      });
    },

    async getSponsorshipById(id: string): Promise<SponsorshipWithRelations | undefined> {
      return rlsDb.rls(async (tx) => {
        return tx.query.sponsorships.findFirst({
          where: { id },
          with: {
            sponsorshipProgram: true,
            animal: {
              with: {
                earTag: true,
              },
            },
            contact: true,
            payments: true,
            paidPeriods: true,
          },
        });
      });
    },

    async getSponsorshipsForFarm(farmId: string, onlyActive: boolean): Promise<SponsorshipWithRelations[]> {
      return rlsDb.rls(async (tx) => {
        return tx.query.sponsorships.findMany({
          with: {
            sponsorshipProgram: true,
            animal: {
              with: {
                earTag: true,
              },
            },
            contact: true,
            payments: true,
            paidPeriods: true,
          },
          where: onlyActive
            ? {
                farmId,
                endDate: { OR: [{ gte: new Date() }, { isNull: true }] },
              }
            : { farmId },
        });
      });
    },

    async getSponsorshipsForContact(
      contactId: string,
      onlyActive: boolean
    ): Promise<Array<Omit<SponsorshipWithRelations, "contact">>> {
      return rlsDb.rls(async (tx) => {
        return tx.query.sponsorships.findMany({
          with: {
            sponsorshipProgram: true,
            animal: {
              with: {
                earTag: true,
              },
            },
            payments: true,
            paidPeriods: true,
          },
          where: onlyActive
            ? {
                contactId: contactId,
                endDate: { OR: [{ gte: new Date() }, { isNull: true }] },
              }
            : { contactId: contactId },
        });
      });
    },

    async getSponsorshipsForAnimal(
      animalId: string,
      onlyActive: boolean
    ): Promise<Array<Omit<SponsorshipWithRelations, "animal">>> {
      return rlsDb.rls(async (tx) => {
        return tx.query.sponsorships.findMany({
          with: {
            sponsorshipProgram: true,
            contact: true,
            payments: true,
            paidPeriods: true,
          },
          where: onlyActive
            ? {
                animalId: animalId,
                endDate: { OR: [{ gte: new Date() }, { isNull: true }] },
              }
            : { animalId: animalId },
        });
      });
    },

    async getPaymentsForSponsorship(sponsorshipId: string): Promise<Payment[]> {
      return rlsDb.rls(async (tx) => {
        return tx.select().from(payments).where(eq(payments.sponsorshipId, sponsorshipId));
      });
    },

    async updateSponsorship(id: string, data: SponsorshipUpdateInput): Promise<Sponsorship> {
      return rlsDb.rls(async (tx) => {
        const oldSponsorship = await tx.query.sponsorships.findFirst({ where: { id } });
        const [sponsorship] = await tx.update(sponsorships).set(data).where(eq(sponsorships.id, id)).returning();
        if (!oldSponsorship || !sponsorship) return sponsorship;

        const datesChanged =
          oldSponsorship.startDate.getTime() !== sponsorship.startDate.getTime() ||
          oldSponsorship.endDate?.getTime() !== sponsorship.endDate?.getTime();
        if (!datesChanged) return sponsorship;

        // Payments for a sponsorship year stay with that year (1st, 2nd, …); without that year they count by date
        const paymentsWithPeriod = await tx
          .select()
          .from(payments)
          .where(and(eq(payments.sponsorshipId, id), isNotNull(payments.periodStart)));
        for (const payment of paymentsWithPeriod) {
          if (!payment.periodStart) continue;
          const shiftedPeriodStart = shiftPeriodStart(oldSponsorship, sponsorship, payment.periodStart);
          if (shiftedPeriodStart?.getTime() === payment.periodStart.getTime()) continue;
          await tx.update(payments).set({ periodStart: shiftedPeriodStart }).where(eq(payments.id, payment.id));
        }

        // Same for manually marked periods; marks without that year are dropped.
        // Delete and reinsert, as shifting row by row could briefly collide on the unique period start.
        const paidPeriods = await tx
          .delete(sponsorshipPaidPeriods)
          .where(eq(sponsorshipPaidPeriods.sponsorshipId, id))
          .returning();
        const shiftedPaidPeriods = paidPeriods.flatMap((paidPeriod) => {
          const shiftedPeriodStart = shiftPeriodStart(oldSponsorship, sponsorship, paidPeriod.periodStart);
          return shiftedPeriodStart ? [{ ...paidPeriod, periodStart: shiftedPeriodStart }] : [];
        });
        if (shiftedPaidPeriods.length > 0) {
          await tx.insert(sponsorshipPaidPeriods).values(shiftedPaidPeriods);
        }
        return sponsorship;
      });
    },

    async markPeriodPaid(sponsorshipId: string, periodStart: Date, notes?: string): Promise<SponsorshipPaidPeriod> {
      return rlsDb.rls(async (tx) => {
        const [paidPeriod] = await tx
          .insert(sponsorshipPaidPeriods)
          .values({ ...farmIdColumnValue, sponsorshipId, periodStart, notes })
          .onConflictDoUpdate({
            target: [sponsorshipPaidPeriods.sponsorshipId, sponsorshipPaidPeriods.periodStart],
            // Without notes the existing mark stays as is
            set: notes === undefined ? { periodStart } : { notes },
          })
          .returning();
        return paidPeriod;
      });
    },

    async unmarkPeriodPaid(sponsorshipId: string, paidPeriodId: string): Promise<void> {
      return rlsDb.rls(async (tx) => {
        await tx
          .delete(sponsorshipPaidPeriods)
          .where(
            and(eq(sponsorshipPaidPeriods.id, paidPeriodId), eq(sponsorshipPaidPeriods.sponsorshipId, sponsorshipId))
          );
      });
    },

    async deleteSponsorship(id: string): Promise<void> {
      return rlsDb.rls(async (tx) => {
        await tx.delete(sponsorships).where(eq(sponsorships.id, id));
      });
    },
  };
}

import { ez } from "express-zod-api";
import createHttpError from "http-errors";
import { z } from "zod";
import { animalSchema } from "../animals/animals.endpoint";
import { contactSchema } from "../contacts/contacts.endpoint";
import { preferredCommunicationSchema } from "../db/schema";
import { permissionFarmEndpoint } from "../endpoint-factory";

const sponsorshipsRead = permissionFarmEndpoint("commerce", "read");
const sponsorshipsWrite = permissionFarmEndpoint("commerce", "write");
import { paymentSchema } from "../payments/payment-schema";
import { paymentMethodSchema } from "../db/schema";
import { sponsorshipProgramSchema } from "./sponsorship-programs.endpoint";
import { isPeriodStart, paidAmountForPeriod, periodContaining, PeriodPayment, utcToday } from "./periods";

export const sponsorshipSchema = z.object({
  id: z.string(),
  farmId: z.string(),
  contactId: z.string(),
  animalId: z.string(),
  sponsorshipProgramId: z.string(),
  startDate: ez.dateOut(),
  endDate: ez.dateOut().nullable(),
  notes: z.string().nullable(),
  preferredCommunication: preferredCommunicationSchema.nullable(),
});

export const sponsorshipWithRelationsSchema = sponsorshipSchema.extend({
  get contact() {
    return contactSchema;
  },
  get animal() {
    return animalSchema.omit({ earTag: true });
  },
  get payments() {
    return z.array(paymentSchema);
  },
  get sponsorshipProgram() {
    return sponsorshipProgramSchema;
  },
});

const createSponsorshipSchema = z.object({
  contactId: z.string(),
  animalId: z.string(),
  sponsorshipProgramId: z.string(),
  startDate: ez.dateIn(),
  endDate: ez.dateIn().optional(),
  notes: z.string().optional(),
  preferredCommunication: preferredCommunicationSchema.optional(),
});

const updateSponsorshipSchema = createSponsorshipSchema.partial();

export const sponsorshipPaidPeriodSchema = z.object({
  id: z.string(),
  farmId: z.string(),
  sponsorshipId: z.string(),
  periodStart: ez.dateOut(),
  notes: z.string().nullable(),
  createdAt: ez.dateOut(),
});

const paymentStatusShape = {
  paidPeriods: z.array(sponsorshipPaidPeriodSchema).describe("Sponsorship years marked as paid by hand"),
  currentPeriodStart: ez.dateOut().nullable(),
  currentPeriodEnd: ez.dateOut().nullable(),
  currentPeriodPaidAmount: z
    .number()
    .describe("Sum of payments for the current period, compared against the current program's yearlyCost"),
  paidCurrentPeriod: z.boolean(),
  paidThisYear: z.boolean().describe("Deprecated: same value as paidCurrentPeriod"),
};

// Paid status for the sponsorship year containing today
function paymentStatus(sponsorship: {
  startDate: Date;
  endDate: Date | null;
  payments: PeriodPayment[];
  paidPeriods: Array<{ periodStart: Date }>;
  sponsorshipProgram: { yearlyCost: number };
}) {
  const currentPeriod = periodContaining(sponsorship, utcToday());
  const currentPeriodPaidAmount = currentPeriod ? paidAmountForPeriod(sponsorship.payments, currentPeriod) : 0;
  // After a program change mid-period, the payments made so far are compared against the new cost
  const paidCurrentPeriod =
    currentPeriod !== null &&
    (sponsorship.paidPeriods.some((paidPeriod) => paidPeriod.periodStart.getTime() === currentPeriod.start.getTime()) ||
      currentPeriodPaidAmount >= sponsorship.sponsorshipProgram.yearlyCost);
  return {
    currentPeriodStart: currentPeriod?.start ?? null,
    currentPeriodEnd: currentPeriod?.end ?? null,
    currentPeriodPaidAmount,
    paidCurrentPeriod,
    paidThisYear: paidCurrentPeriod,
  };
}

export const getSponsorshipByIdEndpoint = sponsorshipsRead.build({
  method: "get",
  input: z.object({ sponsorshipId: z.string() }),
  output: sponsorshipWithRelationsSchema.extend(paymentStatusShape),
  handler: async ({ input, ctx: { sponsorships } }) => {
    const sponsorship = await sponsorships.getSponsorshipById(input.sponsorshipId);
    if (!sponsorship) {
      throw createHttpError(404, "Sponsorship not found");
    }
    return { ...sponsorship, ...paymentStatus(sponsorship) };
  },
});

const sponsorshipWithPaidFlagSchema = sponsorshipWithRelationsSchema.extend(paymentStatusShape);

export const getFarmSponsorshipsEndpoint = sponsorshipsRead.build({
  method: "get",
  input: z.object({ onlyActive: z.boolean().optional().default(true) }),
  output: z.object({
    result: z.array(sponsorshipWithPaidFlagSchema),
    count: z.number(),
  }),
  handler: async ({ input, ctx: { sponsorships, farmId } }) => {
    const rawResult = await sponsorships.getSponsorshipsForFarm(farmId, input.onlyActive);
    const result = rawResult.map((sponsorship) => ({ ...sponsorship, ...paymentStatus(sponsorship) }));
    return {
      result,
      count: result.length,
    };
  },
});

export const getContactSponsorshipsEndpoint = sponsorshipsRead.build({
  method: "get",
  input: z.object({
    contactId: z.string(),
    onlyActive: z.boolean().optional().default(true),
  }),
  output: z.object({
    result: z.array(sponsorshipWithRelationsSchema.omit({ contact: true }).extend(paymentStatusShape)),
    count: z.number(),
  }),
  handler: async ({ input, ctx: { sponsorships } }) => {
    const rawResult = await sponsorships.getSponsorshipsForContact(input.contactId, input.onlyActive);
    const result = rawResult.map((sponsorship) => ({ ...sponsorship, ...paymentStatus(sponsorship) }));
    return {
      result,
      count: result.length,
    };
  },
});

export const getAnimalSponsorshipsEndpoint = sponsorshipsRead.build({
  method: "get",
  input: z.object({
    animalId: z.string(),
    onlyActive: z.boolean().optional().default(true),
  }),
  output: z.object({
    result: z.array(sponsorshipWithRelationsSchema.omit({ animal: true }).extend(paymentStatusShape)),
    count: z.number(),
  }),
  handler: async ({ input, ctx: { sponsorships } }) => {
    const rawResult = await sponsorships.getSponsorshipsForAnimal(input.animalId, input.onlyActive);
    const result = rawResult.map((sponsorship) => ({ ...sponsorship, ...paymentStatus(sponsorship) }));
    return {
      result,
      count: result.length,
    };
  },
});

// export const getSponsorshipPaymentsEndpoint = sponsorshipsRead.build({
//   method: "get",
//   input: z.object({ sponsorshipId: z.string() }),
//   output: z.object({
//     result: z.array(paymentSchema),
//     count: z.number(),
//   }),
//   handler: async ({ input, ctx: { sponsorships } }) => {
//     const result = await sponsorships.getPaymentsForSponsorship(
//       input.sponsorshipId,
//     );
//     return {
//       result,
//       count: result.length,
//     };
//   },
// });

export const createSponsorshipEndpoint = sponsorshipsWrite.build({
  method: "post",
  input: createSponsorshipSchema,
  output: sponsorshipSchema,
  handler: async ({ input, ctx: { sponsorships } }) => {
    return sponsorships.createSponsorship(input);
  },
});

export const updateSponsorshipEndpoint = sponsorshipsWrite.build({
  method: "patch",
  input: updateSponsorshipSchema.extend({
    sponsorshipId: z.string(),
  }),
  output: sponsorshipSchema,
  handler: async ({ input, ctx: { sponsorships } }) => {
    const { sponsorshipId, ...data } = input;
    return sponsorships.updateSponsorship(sponsorshipId, data);
  },
});

export const deleteSponsorshipEndpoint = sponsorshipsWrite.build({
  method: "delete",
  input: z.object({ sponsorshipId: z.string() }),
  output: z.object({}),
  handler: async ({ input: { sponsorshipId }, ctx: { sponsorships } }) => {
    await sponsorships.deleteSponsorship(sponsorshipId);
    return {};
  },
});

const sponsorshipPaymentInputSchema = z.object({
  date: ez.dateIn(),
  amount: z.number().positive(),
  currency: z.string().default("CHF"),
  method: paymentMethodSchema,
  notes: z.string().optional(),
  periodStart: ez.dateIn().optional(),
});

function assertPeriodStart(sponsorship: { startDate: Date; endDate: Date | null }, periodStart: Date | undefined) {
  if (periodStart && !isPeriodStart(sponsorship, periodStart)) {
    throw createHttpError(400, "periodStart is not the start of a period of this sponsorship");
  }
}

export const createSponsorshipPaymentEndpoint = sponsorshipsWrite.build({
  method: "post",
  input: sponsorshipPaymentInputSchema.extend({ sponsorshipId: z.string() }),
  output: paymentSchema,
  handler: async ({ input, ctx: { sponsorships, payments } }) => {
    const sponsorship = await sponsorships.getSponsorshipById(input.sponsorshipId);
    if (!sponsorship) throw createHttpError(404, "Sponsorship not found");
    assertPeriodStart(sponsorship, input.periodStart);
    const { sponsorshipId, ...paymentData } = input;
    return payments.createPayment({ ...paymentData, sponsorshipId, contactId: sponsorship.contactId, orderId: null });
  },
});

export const getSponsorshipPaymentEndpoint = sponsorshipsRead.build({
  method: "get",
  input: z.object({ sponsorshipId: z.string(), paymentId: z.string() }),
  output: paymentSchema,
  handler: async ({ input, ctx: { payments } }) => {
    const payment = await payments.getPaymentById(input.paymentId);
    if (!payment || payment.sponsorshipId !== input.sponsorshipId) throw createHttpError(404, "Payment not found");
    return payment;
  },
});

export const updateSponsorshipPaymentEndpoint = sponsorshipsWrite.build({
  method: "patch",
  input: sponsorshipPaymentInputSchema.partial().extend({ sponsorshipId: z.string(), paymentId: z.string() }),
  output: paymentSchema,
  handler: async ({ input, ctx: { sponsorships, payments } }) => {
    const existingPayment = await payments.getPaymentById(input.paymentId);
    if (!existingPayment || existingPayment.sponsorshipId !== input.sponsorshipId) {
      throw createHttpError(404, "Payment not found");
    }
    if (input.periodStart) {
      const sponsorship = await sponsorships.getSponsorshipById(input.sponsorshipId);
      if (!sponsorship) throw createHttpError(404, "Sponsorship not found");
      assertPeriodStart(sponsorship, input.periodStart);
    }
    const { paymentId, sponsorshipId: _sponsorshipId, ...data } = input;
    return payments.updatePayment(paymentId, data);
  },
});

export const deleteSponsorshipPaymentEndpoint = sponsorshipsWrite.build({
  method: "delete",
  input: z.object({ sponsorshipId: z.string(), paymentId: z.string() }),
  output: z.object({}),
  handler: async ({ input, ctx: { payments } }) => {
    await payments.deletePayment(input.paymentId);
    return {};
  },
});

export const markSponsorshipPeriodPaidEndpoint = sponsorshipsWrite.build({
  method: "post",
  input: z.object({ sponsorshipId: z.string(), periodStart: ez.dateIn(), notes: z.string().optional() }),
  output: sponsorshipPaidPeriodSchema,
  handler: async ({ input, ctx: { sponsorships } }) => {
    const sponsorship = await sponsorships.getSponsorshipById(input.sponsorshipId);
    if (!sponsorship) throw createHttpError(404, "Sponsorship not found");
    assertPeriodStart(sponsorship, input.periodStart);
    return sponsorships.markPeriodPaid(input.sponsorshipId, input.periodStart, input.notes);
  },
});

export const unmarkSponsorshipPeriodPaidEndpoint = sponsorshipsWrite.build({
  method: "delete",
  input: z.object({ sponsorshipId: z.string(), paidPeriodId: z.string() }),
  output: z.object({}),
  handler: async ({ input, ctx: { sponsorships } }) => {
    await sponsorships.unmarkPeriodPaid(input.sponsorshipId, input.paidPeriodId);
    return {};
  },
});

import { ez } from "express-zod-api";
import { z } from "zod";
import { farmEndpointFactory } from "../endpoint-factory";
import { FarmPermissions } from "../farm/farm-permissions";
import { JOURNAL_ENTRY_TYPES, JournalEntryType } from "./journal";

const journalEntryTypeSchema = z.enum(["farm", "plot", "animal"]);

// A single query value arrives as a string, several as an array
function queryArray<T extends z.ZodType>(itemSchema: T) {
  return z.preprocess((value) => (typeof value === "string" ? [value] : value), z.array(itemSchema));
}

export const combinedJournalEntrySchema = z.object({
  id: z.string(),
  type: journalEntryTypeSchema,
  date: ez.dateOut(),
  title: z.string(),
  // a preview of the text, the whole text comes with the entry of its journal
  content: z.string().nullable(),
  plotId: z.string().nullable(),
  plotName: z.string().nullable(),
  animalId: z.string().nullable(),
  animalName: z.string().nullable(),
  earTagNumber: z.string().nullable(),
  imageCount: z.number(),
  createdAt: ez.dateOut(),
});

/**
 * The journals the caller may read: the farm journal only for owners (as its own endpoints),
 * plot journals with field calendar access, animal journals with animal access.
 */
export async function readableJournalTypes(ctx: {
  farmRole: string | null;
  farmId: string;
  user: { id: string };
  farmPermissions: FarmPermissions;
}): Promise<JournalEntryType[]> {
  if (ctx.farmRole === "owner") return JOURNAL_ENTRY_TYPES;
  const [fieldCalendarAccess, animalsAccess] = await Promise.all([
    ctx.farmPermissions.getFeatureAccess(ctx.user.id, ctx.farmId, "field_calendar"),
    ctx.farmPermissions.getFeatureAccess(ctx.user.id, ctx.farmId, "animals"),
  ]);
  const types: JournalEntryType[] = [];
  if (fieldCalendarAccess !== "none") types.push("plot");
  if (animalsAccess !== "none") types.push("animal");
  return types;
}

export const listCombinedJournalEntriesEndpoint = farmEndpointFactory.build({
  method: "get",
  input: z.object({
    // all readable journals when not given
    types: queryArray(journalEntryTypeSchema).optional(),
    fromDate: ez.dateIn().optional(),
    toDate: ez.dateIn().optional(),
    // only entries of these years
    years: queryArray(z.coerce.number().int()).optional(),
    search: z.string().optional(),
    plotIds: queryArray(z.string()).optional(),
    animalIds: queryArray(z.string()).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  }),
  output: z.object({
    entries: z.array(combinedJournalEntrySchema),
    // more entries follow after this page
    hasMore: z.boolean(),
    // the journals the caller can read, so clients only offer those filters
    readableTypes: z.array(journalEntryTypeSchema),
    // years with entries in the readable journals (all filters but the journals ignored), newest first
    availableYears: z.array(z.number()),
  }),
  handler: async ({ input, ctx }) => {
    const readableTypes = await readableJournalTypes(ctx);
    const types = input.types ? readableTypes.filter((type) => input.types?.includes(type)) : readableTypes;
    // one more than asked tells whether another page follows
    const entriesQuery = ctx.journal.listEntries(
      {
        types,
        fromDate: input.fromDate,
        toDate: input.toDate,
        years: input.years,
        search: input.search,
        plotIds: input.plotIds,
        animalIds: input.animalIds,
      },
      { limit: input.limit + 1, offset: input.offset }
    );
    const [entries, availableYears] = await Promise.all([entriesQuery, ctx.journal.listYears(types)]);
    return {
      entries: entries.slice(0, input.limit),
      hasMore: entries.length > input.limit,
      readableTypes,
      availableYears,
    };
  },
});

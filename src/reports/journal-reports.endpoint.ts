import { ez } from "express-zod-api";
import createHttpError from "http-errors";
import { z } from "zod";
import { farmEndpointFactory } from "../endpoint-factory";
import { readableJournalTypes } from "../journal/journal.endpoint";

const MAX_REPORT_YEARS = 2;

export const downloadJournalReport = farmEndpointFactory.build({
  method: "post",
  input: z.object({
    fromDate: ez.dateIn(),
    toDate: ez.dateIn(),
    // all readable journals when not given
    types: z.array(z.enum(["farm", "plot", "animal"])).optional(),
    // the entries' photos; without them the PDF is small and quick to generate
    includeImages: z.boolean().default(true),
    // monthly precipitation (chart and table) at the end; only with field calendar access
    includePrecipitation: z.boolean().default(true),
  }),
  output: z.object({
    base64: z.string(),
    fileName: z.string(),
  }),
  handler: async ({ input, ctx }) => {
    if (input.fromDate > input.toDate) throw createHttpError(400, "fromDate must not be after toDate");
    // a report holds every entry (and image) of the period in memory
    const maxToDate = new Date(input.fromDate);
    maxToDate.setUTCFullYear(maxToDate.getUTCFullYear() + MAX_REPORT_YEARS);
    if (input.toDate >= maxToDate) throw createHttpError(400, `The period may span at most ${MAX_REPORT_YEARS} years`);
    // Same access as the combined journal: only the journals the caller can read
    const readableTypes = await readableJournalTypes(ctx);
    const types = input.types ? readableTypes.filter((type) => input.types?.includes(type)) : readableTypes;
    const { buffer, fileName } = await ctx.journalReports.generateReportBuffer(
      { types, fromDate: input.fromDate, toDate: input.toDate },
      {
        includeImages: input.includeImages,
        // precipitation needs field calendar access, like plot journals
        includePrecipitation: input.includePrecipitation && readableTypes.includes("plot"),
      }
    );
    return { base64: buffer.toString("base64"), fileName };
  },
});

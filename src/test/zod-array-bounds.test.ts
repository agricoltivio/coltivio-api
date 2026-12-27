import { describe, it, expect } from "@jest/globals";
import { z } from "zod";
import { wikiLocaleSchema } from "../db/schema";

describe("bounded array validation (GHSA-mrhx-c7xc-m3w5)", () => {
  it("short-circuits oversized invalid arrays under .max() without collecting per-element issues", () => {
    const translationInputSchema = z.object({
      locale: wikiLocaleSchema,
      title: z.string(),
      body: z.string(),
    });
    const boundedSchema = z.object({
      translations: z.array(translationInputSchema).min(1).max(10),
    });

    const oversized = { translations: Array.from({ length: 250_000 }, () => ({})) };
    const result = boundedSchema.safeParse(oversized);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeLessThanOrEqual(2);
    }
  });
});

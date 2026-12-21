import { describe, it, expect } from "@jest/globals";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { wikiLocaleSchema } from "../db/schema";

describe("zod version and bounded array validation (GHSA-mrhx-c7xc-m3w5)", () => {
  it("resolves zod >= 4.6.6", () => {
    const pkgPath = require.resolve("zod/package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version: string };
    const [major, minor, patch] = pkg.version.split(".").map(Number);
    const isAtLeast466 = major > 4 || (major === 4 && (minor > 6 || (minor === 6 && patch >= 6)));
    expect(isAtLeast466).toBe(true);
    expect(path.basename(pkgPath)).toBe("package.json");
  });

  it("short-circuits oversized invalid arrays in bounded time and memory under .max()", () => {
    const translationInputSchema = z.object({
      locale: wikiLocaleSchema,
      title: z.string(),
      body: z.string(),
    });
    const boundedSchema = z.object({
      translations: z.array(translationInputSchema).min(1).max(10),
    });

    const oversized = { translations: Array.from({ length: 250_000 }, () => ({})) };
    const heapBefore = process.memoryUsage().heapUsed;
    const start = Date.now();
    const result = boundedSchema.safeParse(oversized);
    const elapsedMs = Date.now() - start;
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeLessThanOrEqual(2);
    }
    expect(elapsedMs).toBeLessThan(200);
    expect(heapDeltaMb).toBeLessThan(20);
  });
});

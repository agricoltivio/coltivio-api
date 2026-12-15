import cron from "node-cron";
import { and, eq, isNull, lt, ne } from "drizzle-orm";
import { captureException } from "@sentry/node";
import { adminDrizzle } from "../db/db";
import { wikiEntries, wikiEntryAttachments, wikiEntryImages } from "../db/schema";
import { wikiStorage } from "../supabase/supabase";

function oneDayAgo(): Date {
  return new Date(Date.now() - 24 * 60 * 60 * 1000);
}

async function cleanupOrphanedWikiImages(): Promise<void> {
  // Find image rows whose entryId has no matching wiki_entries row
  const orphans = await adminDrizzle
    .select({
      id: wikiEntryImages.id,
      storagePath: wikiEntryImages.storagePath,
      entryId: wikiEntryImages.entryId,
    })
    .from(wikiEntryImages)
    .leftJoin(wikiEntries, eq(wikiEntryImages.entryId, wikiEntries.id))
    // Older than a day: a new entry's form uploads before the entry is saved
    .where(and(isNull(wikiEntries.id), lt(wikiEntryImages.createdAt, oneDayAgo())));

  for (const orphan of orphans) {
    // Check if another image row shares the same storage path (e.g. approval copy)
    const siblings = await adminDrizzle
      .select({ id: wikiEntryImages.id })
      .from(wikiEntryImages)
      .where(and(eq(wikiEntryImages.storagePath, orphan.storagePath), ne(wikiEntryImages.id, orphan.id)));

    if (siblings.length === 0) {
      // No other row references this path — safe to delete from storage
      const { error } = await wikiStorage.remove([orphan.storagePath]);
      if (error) {
        // Keep the DB row so the next cron run can retry the storage deletion
        console.error(`[wiki-cron] Failed to delete storage file ${orphan.storagePath}:`, error.message);
        continue;
      }
    }

    await adminDrizzle.delete(wikiEntryImages).where(eq(wikiEntryImages.id, orphan.id));
  }

  if (orphans.length > 0) {
    console.log(`[wiki-cron] Cleaned up ${orphans.length} orphaned image(s)`);
  }
}

// Same for attachments: rows of entries that were never created or were deleted, the file only once no other
// attachment row (the public copy of an approved entry) uses it
async function cleanupOrphanedWikiAttachments(): Promise<void> {
  const orphans = await adminDrizzle
    .select({ id: wikiEntryAttachments.id, storagePath: wikiEntryAttachments.storagePath })
    .from(wikiEntryAttachments)
    .leftJoin(wikiEntries, eq(wikiEntryAttachments.entryId, wikiEntries.id))
    // Older than a day: a new entry's form uploads before the entry is saved
    .where(and(isNull(wikiEntries.id), lt(wikiEntryAttachments.createdAt, oneDayAgo())));

  for (const orphan of orphans) {
    const siblings = await adminDrizzle
      .select({ id: wikiEntryAttachments.id })
      .from(wikiEntryAttachments)
      .where(and(eq(wikiEntryAttachments.storagePath, orphan.storagePath), ne(wikiEntryAttachments.id, orphan.id)));
    if (siblings.length === 0) {
      const { error } = await wikiStorage.remove([orphan.storagePath]);
      if (error) {
        // Keep the row so the next run retries the storage deletion
        console.error(`[wiki-cron] Failed to delete storage file ${orphan.storagePath}:`, error.message);
        continue;
      }
    }
    await adminDrizzle.delete(wikiEntryAttachments).where(eq(wikiEntryAttachments.id, orphan.id));
  }

  if (orphans.length > 0) {
    console.log(`[wiki-cron] Cleaned up ${orphans.length} orphaned attachment(s)`);
  }
}

export function startWikiImageCleanupCron(): void {
  cron.schedule("0 0 * * *", async () => {
    try {
      await cleanupOrphanedWikiImages();
      await cleanupOrphanedWikiAttachments();
    } catch (err) {
      captureException(err);
      console.error("[wiki-cron] Orphaned image cleanup failed:", err);
    }
  });
}

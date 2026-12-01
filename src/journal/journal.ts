import { and, eq, getTableName, gte, ilike, inArray, lte, or, sql, SQL } from "drizzle-orm";
import { RlsDb } from "../db/db";
import {
  animalJournalEntries,
  animalJournalImages,
  animals,
  earTags,
  farmJournalEntries,
  farmJournalImages,
  plotJournalEntries,
  plotJournalImages,
  plots,
} from "../db/schema";

export type JournalEntryType = "farm" | "plot" | "animal";
export const JOURNAL_ENTRY_TYPES: JournalEntryType[] = ["farm", "plot", "animal"];

// Characters of the text sent per entry in the list; the full text comes with the entry itself
const LIST_PREVIEW_LENGTH = 200;

export type CombinedJournalEntry = {
  id: string;
  type: JournalEntryType;
  date: Date;
  title: string;
  // the whole text in the report, a preview in the list
  content: string | null;
  plotId: string | null;
  plotName: string | null;
  animalId: string | null;
  animalName: string | null;
  earTagNumber: string | null;
  imageCount: number;
  createdAt: Date;
};

export type CombinedJournalFilter = {
  // the journals to include; the caller has already left out the ones the user can't read
  types: JournalEntryType[];
  fromDate?: Date;
  toDate?: Date;
  // only entries of these years (e.g. the year chips of a client)
  years?: number[];
  // in title and text, case-insensitive
  search?: string;
  plotIds?: string[];
  animalIds?: string[];
};

// A row of the combined query, column names as in SQL
type CombinedJournalRow = {
  id: string;
  type: JournalEntryType;
  date: string;
  title: string;
  content: string | null;
  plot_id: string | null;
  plot_name: string | null;
  animal_id: string | null;
  animal_name: string | null;
  ear_tag_number: string | null;
  image_count: number;
  created_at: string;
};

type JournalTable = typeof farmJournalEntries | typeof plotJournalEntries | typeof animalJournalEntries;

// The conditions every journal shares: period and free-text search
function commonConditions(table: JournalTable, filter: CombinedJournalFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.fromDate) conditions.push(gte(table.date, filter.fromDate));
  if (filter.toDate) conditions.push(lte(table.date, filter.toDate));
  if (filter.years?.length) {
    conditions.push(
      sql`extract(year from ${table.date})::int in (${sql.join(
        filter.years.map((year) => sql`${year}`),
        sql`, `
      )})`
    );
  }
  const search = filter.search?.trim();
  if (search) {
    // % and _ typed by the user are matched literally
    const pattern = `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
    const matches = or(ilike(table.title, pattern), ilike(table.content, pattern));
    if (matches) conditions.push(matches);
  }
  return conditions;
}

// The entry's id is written with its table name: Drizzle leaves a column unqualified in a select without
// joins, and a bare "id" inside the subquery would be the image's own id
function imageCount(imageTable: string, entryTable: JournalTable) {
  return sql<number>`(select count(*) from ${sql.identifier(imageTable)} i where i.journal_entry_id = ${sql.identifier(getTableName(entryTable))}.id)::int`;
}

export function journalApi(db: RlsDb) {
  /**
   * Farm, plot and animal journal entries in one list, newest first. `previewLength` cuts the text
   * (the list); without it the whole text is returned (the report).
   */
  async function listEntries(
    filter: CombinedJournalFilter,
    paging: { limit: number; offset: number } | null,
    previewLength: number | null = LIST_PREVIEW_LENGTH
  ): Promise<CombinedJournalEntry[]> {
    if (filter.types.length === 0) return [];
    // A plot or animal filter only keeps the journal it belongs to
    const types = filter.types.filter((type) => {
      if (filter.plotIds?.length && type !== "plot") return false;
      if (filter.animalIds?.length && type !== "animal") return false;
      return true;
    });
    if (types.length === 0) return [];

    // The same columns (and column types) for all three journals, so they can be combined. Dates
    // and timestamps come as text and are parsed below: the union skips Drizzle's column decoding.
    function entryColumns(
      table: JournalTable,
      imageTable: string,
      type: JournalEntryType,
      related: {
        plotId: SQL<string | null>;
        plotName: SQL<string | null>;
        animalId: SQL<string | null>;
        animalName: SQL<string | null>;
        earTagNumber: SQL<string | null>;
      }
    ) {
      return {
        id: sql<string>`${table.id}`.as("id"),
        type: sql<JournalEntryType>`${type}::text`.as("type"),
        date: sql<string>`${table.date}::text`.as("date"),
        title: sql<string>`${table.title}`.as("title"),
        content: (previewLength === null
          ? sql<string | null>`${table.content}`
          : sql<string | null>`left(${table.content}, ${previewLength})`
        ).as("content"),
        plotId: related.plotId.as("plot_id"),
        plotName: related.plotName.as("plot_name"),
        animalId: related.animalId.as("animal_id"),
        animalName: related.animalName.as("animal_name"),
        earTagNumber: related.earTagNumber.as("ear_tag_number"),
        imageCount: imageCount(imageTable, table).as("image_count"),
        createdAt: sql<string>`${table.createdAt}::text`.as("created_at"),
      };
    }

    return db.rls(async (tx) => {
      const farmQuery = tx
        .select(
          entryColumns(farmJournalEntries, "farm_journal_images", "farm", {
            plotId: sql<string | null>`null::uuid`,
            plotName: sql<string | null>`null::text`,
            animalId: sql<string | null>`null::uuid`,
            animalName: sql<string | null>`null::text`,
            earTagNumber: sql<string | null>`null::text`,
          })
        )
        .from(farmJournalEntries)
        .where(and(...commonConditions(farmJournalEntries, filter)));

      const plotConditions = commonConditions(plotJournalEntries, filter);
      if (filter.plotIds?.length) plotConditions.push(inArray(plotJournalEntries.plotId, filter.plotIds));
      const plotQuery = tx
        .select(
          entryColumns(plotJournalEntries, "plot_journal_images", "plot", {
            plotId: sql<string | null>`${plotJournalEntries.plotId}`,
            plotName: sql<string | null>`${plots.name}`,
            animalId: sql<string | null>`null::uuid`,
            animalName: sql<string | null>`null::text`,
            earTagNumber: sql<string | null>`null::text`,
          })
        )
        .from(plotJournalEntries)
        .innerJoin(plots, eq(plots.id, plotJournalEntries.plotId))
        .where(and(...plotConditions));

      const animalConditions = commonConditions(animalJournalEntries, filter);
      if (filter.animalIds?.length) animalConditions.push(inArray(animalJournalEntries.animalId, filter.animalIds));
      const animalQuery = tx
        .select(
          entryColumns(animalJournalEntries, "animal_journal_images", "animal", {
            plotId: sql<string | null>`null::uuid`,
            plotName: sql<string | null>`null::text`,
            animalId: sql<string | null>`${animalJournalEntries.animalId}`,
            animalName: sql<string | null>`${animals.name}`,
            earTagNumber: sql<string | null>`${earTags.number}`,
          })
        )
        .from(animalJournalEntries)
        .innerJoin(animals, eq(animals.id, animalJournalEntries.animalId))
        .leftJoin(earTags, eq(earTags.id, animals.earTagId))
        .where(and(...animalConditions));

      // Combined as SQL: Drizzle's typed union only accepts selects from the same tables
      const queriesByType = { farm: farmQuery, plot: plotQuery, animal: animalQuery };
      const union = sql.join(
        types.map((type) => sql`(${queriesByType[type].getSQL()})`),
        sql` union all `
      );
      const pagingClause = paging ? sql` limit ${paging.limit} offset ${paging.offset}` : sql``;
      const result = await tx.execute<CombinedJournalRow>(
        sql`select * from (${union}) entries order by date desc, created_at desc${pagingClause}`
      );
      const rows = result.map((row) => ({
        id: row.id,
        type: row.type,
        date: row.date,
        title: row.title,
        content: row.content,
        plotId: row.plot_id,
        plotName: row.plot_name,
        animalId: row.animal_id,
        animalName: row.animal_name,
        earTagNumber: row.ear_tag_number,
        imageCount: row.image_count,
        createdAt: row.created_at,
      }));
      return rows.map((row) => ({
        ...row,
        // a date column is midnight UTC, like Drizzle's date mode
        date: new Date(`${row.date}T00:00:00Z`),
        // timestamps are stored in UTC without a time zone
        createdAt: new Date(`${row.createdAt.replace(" ", "T")}Z`),
      }));
    });
  }

  /** The storage paths of the entries' images (oldest first), by entry id. */
  async function listImagePaths(entries: CombinedJournalEntry[]): Promise<Map<string, string[]>> {
    const idsByType: Record<JournalEntryType, string[]> = { farm: [], plot: [], animal: [] };
    for (const entry of entries) {
      if (entry.imageCount > 0) idsByType[entry.type].push(entry.id);
    }
    const imageTables = { farm: farmJournalImages, plot: plotJournalImages, animal: animalJournalImages };
    const pathsByEntry = new Map<string, string[]>();
    await db.rls(async (tx) => {
      for (const type of JOURNAL_ENTRY_TYPES) {
        if (idsByType[type].length === 0) continue;
        const table = imageTables[type];
        const images = await tx
          .select({ journalEntryId: table.journalEntryId, storagePath: table.storagePath })
          .from(table)
          .where(inArray(table.journalEntryId, idsByType[type]))
          .orderBy(table.createdAt);
        for (const image of images) {
          pathsByEntry.set(image.journalEntryId, [
            ...(pathsByEntry.get(image.journalEntryId) ?? []),
            image.storagePath,
          ]);
        }
      }
    });
    return pathsByEntry;
  }

  /** The years with entries in the given journals, newest first (e.g. for year chips). */
  async function listYears(types: JournalEntryType[]): Promise<number[]> {
    if (types.length === 0) return [];
    const tablesByType = { farm: farmJournalEntries, plot: plotJournalEntries, animal: animalJournalEntries };
    const union = sql.join(
      types.map((type) => sql`select distinct extract(year from date)::int as year from ${tablesByType[type]}`),
      sql` union `
    );
    const rows = await db.rls((tx) => tx.execute<{ year: number }>(sql`${union} order by year desc`));
    return rows.map((row) => row.year);
  }

  return { listEntries, listImagePaths, listYears };
}

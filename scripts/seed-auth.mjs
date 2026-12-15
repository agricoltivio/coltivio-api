// Creates the seed auth users via the public signup endpoint (no admin JWT
// needed), captures the generated UUIDs, then loads supabase/seed/*.sql in name
// order with those UUIDs substituted for the placeholders.
//
// Rewritten from the former seed-auth.sh so the whole `yarn db:reset` chain
// runs in one command on every platform. The shell version depended on bash +
// python3 + curl + sed, which is brittle on Windows (bare `bash` resolves to
// WSL, `python3` to the Microsoft Store stub). This needs only Node (already a
// prerequisite), the Supabase CLI, and psql.

import { execSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DB_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const SIGNUP_URL = "http://127.0.0.1:54321/auth/v1/signup";
const PASSWORD = "123456";
// The seed files reference users by these placeholder UUIDs
const SEED_USERS = [
  { email: "farmA@test.ch", placeholderUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  { email: "member@test.ch", placeholderUuid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
];

// Dates in the seed files are written as seen on SEED_REFERENCE_DAY of this year (end of
// the 2026 season, winter ahead). When loading they are moved by whole years to the last
// such day that has passed, so the season is complete and the winter schedules and coming
// rotations are current; the data is up to a year old. 00_farm.sql (federal plot data)
// keeps its dates.
const SEED_BASE_YEAR = 2026;
// November 15 (month is zero based)
const SEED_REFERENCE_MONTH = 10;
const SEED_REFERENCE_DAY = 15;

const scriptDir = dirname(fileURLToPath(import.meta.url));
const seedDir = join(scriptDir, "..", "supabase", "seed");

function readApiKey() {
  const env = execSync("supabase status -o env", { encoding: "utf8" });
  const find = (name) => {
    const match = env.match(new RegExp(`^${name}=(.*)$`, "m"));
    return match ? match[1].trim().replace(/^"|"$/g, "") : "";
  };
  // Newer CLI calls it PUBLISHABLE_KEY; older ones ANON_KEY.
  return find("PUBLISHABLE_KEY") || find("ANON_KEY");
}

async function main() {
  const apiKey = readApiKey();
  if (!apiKey) {
    console.error(
      "Could not read PUBLISHABLE_KEY/ANON_KEY from `supabase status`. Is Supabase running?",
    );
    process.exit(1);
  }

  console.log("Creating auth users...");
  const userIdByPlaceholder = new Map();
  for (const seedUser of SEED_USERS) {
    const response = await fetch(SIGNUP_URL, {
      method: "POST",
      headers: { apikey: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: seedUser.email, password: PASSWORD }),
    });
    const body = await response.json();
    const userId = body?.user?.id;
    if (!userId) {
      console.error(
        `Failed to get user ID for ${seedUser.email} from signup response: ${JSON.stringify(body)}`,
      );
      process.exit(1);
    }
    console.log(`Auth user created: ${seedUser.email} ${userId}`);
    userIdByPlaceholder.set(seedUser.placeholderUuid, userId);
  }

  const seedFiles = readdirSync(seedDir)
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();
  console.log(`Seeding database (${seedFiles.join(", ")})...`);
  const now = new Date();
  const referenceDayPassed =
    now >=
    new Date(now.getFullYear(), SEED_REFERENCE_MONTH, SEED_REFERENCE_DAY);
  const yearOffset =
    now.getFullYear() - SEED_BASE_YEAR - (referenceDayPassed ? 0 : 1);
  let sql = seedFiles
    .map((fileName) => {
      const fileSql = readFileSync(join(seedDir, fileName), "utf8");
      if (yearOffset === 0 || fileName === "00_farm.sql") return fileSql;
      // 'YYYY-MM-DD literals; Feb 29 becomes Feb 28 when the target year has none
      return fileSql.replace(
        /'(\d{4})-(\d{2})-(\d{2})/g,
        (_match, year, month, day) => {
          const shiftedYear = Number(year) + yearOffset;
          const isLeapYear =
            (shiftedYear % 4 === 0 && shiftedYear % 100 !== 0) ||
            shiftedYear % 400 === 0;
          const shiftedDay =
            month === "02" && day === "29" && !isLeapYear ? "28" : day;
          return `'${shiftedYear}-${month}-${shiftedDay}`;
        },
      );
    })
    .join("\n");
  for (const [placeholderUuid, userId] of userIdByPlaceholder) {
    sql = sql.replaceAll(placeholderUuid, userId);
  }
  // One transaction, stop at the first error: a broken seed fails loudly instead of half-seeding
  execSync(`psql "${DB_URL}" -v ON_ERROR_STOP=1 --single-transaction -q`, {
    input: sql,
    stdio: ["pipe", "inherit", "inherit"],
  });
  console.log("Done.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

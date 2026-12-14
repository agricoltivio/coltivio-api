ALTER TABLE "crop_rotation_draft_plan_entries" ADD COLUMN "usage" integer;--> statement-breakpoint
ALTER TABLE "crop_rotations" ADD COLUMN "usage" integer;--> statement-breakpoint
ALTER TABLE "crops" ADD COLUMN "usage" integer;--> statement-breakpoint
-- Data migration: the usage code moves from the plot to the crop (default) and the crop rotation (override).
-- Defensive: only set a code where it is certain, never guess.
-- 1. Crop default only for crops with exactly one usage code (multi-code crops like Naturwiese get none).
UPDATE "crops" SET "usage" = "usage_codes"[1] WHERE cardinality("usage_codes") = 1;--> statement-breakpoint
-- 2. The plot's usage code becomes an override on the crop rotation covering today (yearly recurrences included),
-- only if the plot has exactly one such rotation, the code differs from the crop default and the crop doesn't
-- contradict it (the crop has no codes, or the code is one of its codes). Otherwise the crop wins.
WITH "active_rotations" AS (
  SELECT "crop_rotations"."id", "crop_rotations"."plot_id", "crops"."usage" AS "crop_usage", "crops"."usage_codes"
  FROM "crop_rotations"
  JOIN "crops" ON "crops"."id" = "crop_rotations"."crop_id"
  LEFT JOIN "crop_rotation_yearly_recurrences" "recurrence" ON "recurrence"."crop_rotation_id" = "crop_rotations"."id"
  WHERE EXISTS (
    SELECT 1
    FROM generate_series(
      0,
      CASE WHEN "recurrence"."id" IS NULL THEN 0
        ELSE GREATEST(0, extract(year FROM CURRENT_DATE)::int - extract(year FROM "crop_rotations"."from_date")::int)
      END,
      COALESCE("recurrence"."interval", 1)
    ) AS "years"
    WHERE "crop_rotations"."from_date" + make_interval(years => "years") <= CURRENT_DATE
      AND "crop_rotations"."to_date" + make_interval(years => "years") >= CURRENT_DATE
      AND ("recurrence"."until" IS NULL OR "crop_rotations"."from_date" + make_interval(years => "years") <= "recurrence"."until")
  )
),
"single_active_rotations" AS (
  SELECT * FROM "active_rotations"
  WHERE "plot_id" IN (SELECT "plot_id" FROM "active_rotations" GROUP BY "plot_id" HAVING count(*) = 1)
)
UPDATE "crop_rotations" SET "usage" = "plots"."usage"
FROM "single_active_rotations"
JOIN "plots" ON "plots"."id" = "single_active_rotations"."plot_id"
WHERE "crop_rotations"."id" = "single_active_rotations"."id"
  AND "plots"."usage" IS NOT NULL
  AND "plots"."usage" IS DISTINCT FROM "single_active_rotations"."crop_usage"
  AND (cardinality("single_active_rotations"."usage_codes") = 0 OR "plots"."usage" = ANY("single_active_rotations"."usage_codes"));
--> statement-breakpoint
-- 3. The usage codes array is replaced by crops.usage
ALTER TABLE "crops" DROP COLUMN "usage_codes";--> statement-breakpoint
-- Rotations always store their usage code: rotations without one get their crop's current default, so a later change
-- of the crop's default no longer changes them.
UPDATE "crop_rotations" SET "usage" = "crops"."usage"
FROM "crops"
WHERE "crops"."id" = "crop_rotations"."crop_id" AND "crop_rotations"."usage" IS NULL AND "crops"."usage" IS NOT NULL;--> statement-breakpoint
UPDATE "crop_rotation_draft_plan_entries" SET "usage" = "crops"."usage"
FROM "crops"
WHERE "crops"."id" = "crop_rotation_draft_plan_entries"."crop_id" AND "crop_rotation_draft_plan_entries"."usage" IS NULL AND "crops"."usage" IS NOT NULL;

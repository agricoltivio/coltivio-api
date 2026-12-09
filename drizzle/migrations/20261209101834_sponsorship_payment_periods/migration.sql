CREATE TABLE "sponsorship_paid_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"farm_id" uuid NOT NULL,
	"sponsorship_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sponsorship_paid_periods_sponsorship_id_period_start_unique" UNIQUE("sponsorship_id","period_start")
);
--> statement-breakpoint
ALTER TABLE "sponsorship_paid_periods" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "period_start" date;--> statement-breakpoint
ALTER TABLE "sponsorship_paid_periods" ADD CONSTRAINT "sponsorship_paid_periods_farm_id_farms_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sponsorship_paid_periods" ADD CONSTRAINT "sponsorship_paid_periods_sponsorship_id_farm_fk" FOREIGN KEY ("sponsorship_id","farm_id") REFERENCES "sponsorships"("id","farm_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "only farm members" ON "sponsorship_paid_periods" AS PERMISSIVE FOR ALL TO "authenticated" USING ("sponsorship_paid_periods"."farm_id" = (select farm_id())) WITH CHECK ("sponsorship_paid_periods"."farm_id" = (select farm_id()));--> statement-breakpoint
-- sponsorship-payment-backfill
-- Existing payments keep the paid status they had with the calendar year logic:
-- a payment from calendar year Y counts for the sponsorship year starting in Y (Feb 29 falls on Feb 28).
-- If that year is not within the sponsorship: payments before the start count for the first year,
-- the others keep no period and count by payment date.
WITH "mapped_payments" AS (
  SELECT
    "payments"."id",
    CASE
      WHEN "anniversary"."date" >= "sponsorships"."start_date"
        AND ("sponsorships"."end_date" IS NULL OR "anniversary"."date" <= "sponsorships"."end_date")
        THEN "anniversary"."date"
      WHEN "payments"."date" < "sponsorships"."start_date" THEN "sponsorships"."start_date"
    END AS "period_start"
  FROM "payments"
  JOIN "sponsorships" ON "sponsorships"."id" = "payments"."sponsorship_id"
  CROSS JOIN LATERAL (
    SELECT make_date(
      extract(year FROM "payments"."date")::int,
      extract(month FROM "sponsorships"."start_date")::int,
      least(
        extract(day FROM "sponsorships"."start_date")::int,
        extract(day FROM (make_date(extract(year FROM "payments"."date")::int, extract(month FROM "sponsorships"."start_date")::int, 1) + interval '1 month - 1 day'))::int
      )
    ) AS "date"
  ) AS "anniversary"
  WHERE "payments"."period_start" IS NULL
)
UPDATE "payments" SET "period_start" = "mapped_payments"."period_start"
FROM "mapped_payments"
WHERE "payments"."id" = "mapped_payments"."id" AND "mapped_payments"."period_start" IS NOT NULL;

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
-- Payments made before their sponsorship started count for its first sponsorship year
UPDATE "payments" SET "period_start" = "sponsorships"."start_date" FROM "sponsorships" WHERE "payments"."sponsorship_id" = "sponsorships"."id" AND "payments"."date" < "sponsorships"."start_date" AND "payments"."period_start" IS NULL;

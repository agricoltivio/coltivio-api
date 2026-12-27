CREATE TYPE "precipitation_source" AS ENUM('manual', 'meteoswiss');--> statement-breakpoint
CREATE TABLE "precipitation_measurements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"farm_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount_mm" real NOT NULL,
	"note" text,
	"source" "precipitation_source" NOT NULL,
	"station_abbr" text,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "precipitation_measurements_farm_date_unique" UNIQUE("farm_id","date"),
	CONSTRAINT "precipitation_measurements_amount_non_negative" CHECK ("amount_mm" >= 0)
);
--> statement-breakpoint
ALTER TABLE "precipitation_measurements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "farms" ADD COLUMN "precipitation_station_abbr" text;--> statement-breakpoint
ALTER TABLE "precipitation_measurements" ADD CONSTRAINT "precipitation_measurements_farm_id_farms_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "precipitation_measurements" ADD CONSTRAINT "precipitation_measurements_created_by_profiles_id_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE POLICY "only farm members" ON "precipitation_measurements" AS PERMISSIVE FOR ALL TO "authenticated" USING ("precipitation_measurements"."farm_id" = (select farm_id())) WITH CHECK ("precipitation_measurements"."farm_id" = (select farm_id()));
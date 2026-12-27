CREATE TYPE "wiki_attachment_status" AS ENUM('pending', 'approved');--> statement-breakpoint
CREATE TABLE "wiki_entry_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"entry_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"status" "wiki_attachment_status" DEFAULT 'approved'::"wiki_attachment_status" NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wiki_entry_attachments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "wiki_entry_attachments_entry_id_idx" ON "wiki_entry_attachments" ("entry_id");--> statement-breakpoint
ALTER TABLE "wiki_entry_attachments" ADD CONSTRAINT "wiki_entry_attachments_uploaded_by_profiles_id_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE POLICY "read approved public or own entry attachments" ON "wiki_entry_attachments" AS PERMISSIVE FOR SELECT TO "authenticated" USING (
        ("wiki_entry_attachments"."status" = 'approved'::wiki_attachment_status AND EXISTS (SELECT 1 FROM "wiki_entries" we WHERE we.id = "wiki_entry_attachments"."entry_id" AND we.status = 'published'::wiki_entry_status AND we.visibility = 'public'::wiki_visibility))
        OR EXISTS (SELECT 1 FROM "wiki_entries" we WHERE we.id = "wiki_entry_attachments"."entry_id" AND we.farm_id = (SELECT current_setting('request.farm_id', TRUE)::uuid))
      );--> statement-breakpoint
CREATE POLICY "entry farm manages attachments" ON "wiki_entry_attachments" AS PERMISSIVE FOR ALL TO "authenticated" USING (EXISTS (SELECT 1 FROM "wiki_entries" we WHERE we.id = "wiki_entry_attachments"."entry_id" AND we.farm_id = (SELECT current_setting('request.farm_id', TRUE)::uuid))) WITH CHECK (EXISTS (SELECT 1 FROM "wiki_entries" we WHERE we.id = "wiki_entry_attachments"."entry_id" AND we.farm_id = (SELECT current_setting('request.farm_id', TRUE)::uuid)));
-- Rotations always store their usage code: rotations without one get their crop's current default, so a later change
-- of the crop's default no longer changes them.
UPDATE "crop_rotations" SET "usage" = "crops"."usage"
FROM "crops"
WHERE "crops"."id" = "crop_rotations"."crop_id" AND "crop_rotations"."usage" IS NULL AND "crops"."usage" IS NOT NULL;--> statement-breakpoint
UPDATE "crop_rotation_draft_plan_entries" SET "usage" = "crops"."usage"
FROM "crops"
WHERE "crops"."id" = "crop_rotation_draft_plan_entries"."crop_id" AND "crop_rotation_draft_plan_entries"."usage" IS NULL AND "crops"."usage" IS NOT NULL;

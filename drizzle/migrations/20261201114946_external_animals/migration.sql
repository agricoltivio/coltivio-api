ALTER TABLE "animals" ADD COLUMN "external" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "animals" ADD COLUMN "origin_farm" text;--> statement-breakpoint
ALTER TABLE "animals" ADD COLUMN "registration_number" text;--> statement-breakpoint
-- Hand-edited: drizzle-kit doesn't model triggers.
-- External animals (of another farm) can only be referenced as mother, father or sire. The errors use the foreign key
-- violation code and message prefix, so the API answers them like any invalid reference (400 invalid_reference).
CREATE FUNCTION "reject_external_animal"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "public"."animals" WHERE "id" = NEW."animal_id" AND "external") THEN
    RAISE EXCEPTION 'insert or update on table "%" references an animal of another farm', TG_TABLE_NAME
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "sponsorships_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "sponsorships" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "herd_memberships_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "herd_memberships" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "custom_outdoor_journal_categories_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "custom_outdoor_journal_categories" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "animal_treatments_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "animal_treatments" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "animal_weights_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "animal_weights" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
-- Only the animal in heat, an external bull can be the sire
CREATE TRIGGER "animal_heats_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "animal_heats" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "parasite_check_animals_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "parasite_check_animals" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "parasite_fec_sample_animals_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "parasite_fec_sample_animals" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
CREATE TRIGGER "animal_journal_entries_reject_external_animal" BEFORE INSERT OR UPDATE OF "animal_id" ON "animal_journal_entries" FOR EACH ROW EXECUTE FUNCTION "reject_external_animal"();--> statement-breakpoint
-- An external animal has no ear tag (the farm's TVD ear tags) and no herd, and an animal can't change sides later
-- (it would leave the records above pointing at an external animal)
CREATE FUNCTION "check_external_animal"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."external" <> OLD."external" THEN
    RAISE EXCEPTION 'insert or update on table "animals" changes whether the animal is of another farm'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW."external" AND (NEW."ear_tag_id" IS NOT NULL OR NEW."herd_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'insert or update on table "animals" gives an animal of another farm an ear tag or herd'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "animals_check_external" BEFORE INSERT OR UPDATE OF "external", "ear_tag_id", "herd_id" ON "animals" FOR EACH ROW EXECUTE FUNCTION "check_external_animal"();

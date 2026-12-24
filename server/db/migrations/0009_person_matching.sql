CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
-- unaccent() can't be used in an index because it isn't immutable: its rules could be changed.
-- They won't be, so this wrapper promises that they won't. If they ever do change, as in a Postgres
-- upgrade, run `REINDEX INDEX cast_members_name_unaccent_trgm_idx`. The dictionary is named with its
-- schema so the result doesn't depend on search_path.
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;--> statement-breakpoint
CREATE TABLE "person_distinctions" (
	"person_id" text NOT NULL,
	"other_person_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_distinctions_person_id_other_person_id_pk" PRIMARY KEY("person_id","other_person_id"),
	CONSTRAINT "person_distinctions_ordered" CHECK ("person_distinctions"."person_id" < "person_distinctions"."other_person_id")
);
--> statement-breakpoint
DROP INDEX "cast_members_name_trgm_idx";--> statement-breakpoint
ALTER TABLE "person_distinctions" ADD CONSTRAINT "person_distinctions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_distinctions" ADD CONSTRAINT "person_distinctions_other_person_id_people_id_fk" FOREIGN KEY ("other_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_distinctions_other_person_idx" ON "person_distinctions" USING btree ("other_person_id");--> statement-breakpoint
CREATE INDEX "cast_members_name_unaccent_trgm_idx" ON "cast_members" USING gin (immutable_unaccent("name_as_billed") gin_trgm_ops);
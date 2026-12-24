CREATE TABLE "person_distinctions" (
	"person_id" text NOT NULL,
	"other_person_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_distinctions_person_id_other_person_id_pk" PRIMARY KEY("person_id","other_person_id"),
	CONSTRAINT "person_distinctions_ordered" CHECK ("person_distinctions"."person_id" < "person_distinctions"."other_person_id")
);
--> statement-breakpoint
ALTER TABLE "person_distinctions" ADD CONSTRAINT "person_distinctions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_distinctions" ADD CONSTRAINT "person_distinctions_other_person_id_people_id_fk" FOREIGN KEY ("other_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_distinctions_other_person_idx" ON "person_distinctions" USING btree ("other_person_id");
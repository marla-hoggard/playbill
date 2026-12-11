CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE "cast_credits" (
	"id" text PRIMARY KEY NOT NULL,
	"performance_id" text NOT NULL,
	"name_as_billed" text NOT NULL,
	"role" text NOT NULL,
	"person_id" text NOT NULL,
	"billing_order" integer DEFAULT 0 NOT NULL,
	"bio" text,
	"is_understudy" boolean DEFAULT false NOT NULL,
	"performed" boolean,
	"headshot_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" text PRIMARY KEY NOT NULL,
	"canonical_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "performances" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"venue" text,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"country" text NOT NULL,
	"date_performed" date NOT NULL,
	"time_performed" time,
	"image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seen" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"performance_id" text NOT NULL,
	"review" text,
	"rating" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"email" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"password_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "cast_credits" ADD CONSTRAINT "cast_credits_performance_id_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."performances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cast_credits" ADD CONSTRAINT "cast_credits_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seen" ADD CONSTRAINT "seen_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seen" ADD CONSTRAINT "seen_performance_id_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."performances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cast_credits_person_performance_idx" ON "cast_credits" USING btree ("person_id","performance_id");--> statement-breakpoint
CREATE INDEX "cast_credits_performance_idx" ON "cast_credits" USING btree ("performance_id");--> statement-breakpoint
CREATE INDEX "cast_credits_name_trgm_idx" ON "cast_credits" USING gin ("name_as_billed" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "performances_date_performed_idx" ON "performances" USING btree ("date_performed");--> statement-breakpoint
CREATE INDEX "performances_name_idx" ON "performances" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "seen_user_performance_unique" ON "seen" USING btree ("user_id","performance_id");
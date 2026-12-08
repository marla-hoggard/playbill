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
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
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
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
);
--> statement-breakpoint
CREATE TABLE "seen" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"performance_id" text NOT NULL,
	"review" text,
	"rating" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"email" text NOT NULL,
	"name" text,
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
ALTER TABLE "seen" ADD CONSTRAINT "seen_performance_id_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."performances"("id") ON DELETE cascade ON UPDATE no action;
CREATE TYPE "public"."performance_level" AS ENUM('Broadway', 'Off Broadway', 'Broadway Tour', 'Regional', 'Community', 'Friend or Family', 'Other');--> statement-breakpoint
CREATE TYPE "public"."performance_rating" AS ENUM('1', '2a', '2b', '3', '4', 'CATS');--> statement-breakpoint
ALTER TABLE "seen" ALTER COLUMN "rating" SET DATA TYPE "public"."performance_rating" USING "rating"::"public"."performance_rating";--> statement-breakpoint
ALTER TABLE "performances" ADD COLUMN "level" "performance_level" DEFAULT 'Other';
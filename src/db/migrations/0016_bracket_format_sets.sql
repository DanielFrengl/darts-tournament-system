ALTER TYPE "public"."match_phase" ADD VALUE IF NOT EXISTS 'round_of_16' BEFORE 'quarter';--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "set_legs" integer;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "legs_a" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "legs_b" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "legs" ADD COLUMN "set_number" integer;

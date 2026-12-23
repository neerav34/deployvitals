CREATE TYPE "public"."device_class" AS ENUM('mobile', 'desktop');--> statement-breakpoint
CREATE TYPE "public"."vital_metric" AS ENUM('LCP', 'INP', 'CLS', 'FCP', 'TTFB');--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"public_key" text NOT NULL,
	"allowed_origins" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sites_public_key_unique" UNIQUE("public_key"),
	CONSTRAINT "sites_name_len" CHECK (length("sites"."name") BETWEEN 1 AND 100),
	CONSTRAINT "sites_origins_count" CHECK (cardinality("sites"."allowed_origins") BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "vital_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vital_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"site_id" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"path" text NOT NULL,
	"metric" "vital_metric" NOT NULL,
	"value" double precision NOT NULL,
	"device" "device_class" NOT NULL,
	"release" text DEFAULT '' NOT NULL,
	"target" text,
	CONSTRAINT "vital_events_value_nonneg" CHECK ("vital_events"."value" >= 0),
	CONSTRAINT "vital_events_path_len" CHECK (length("vital_events"."path") <= 512),
	CONSTRAINT "vital_events_release_len" CHECK (length("vital_events"."release") <= 64),
	CONSTRAINT "vital_events_target_len" CHECK (length("vital_events"."target") <= 256)
);
--> statement-breakpoint
ALTER TABLE "vital_events" ADD CONSTRAINT "vital_events_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vital_events_site_time_idx" ON "vital_events" USING btree ("site_id","received_at");--> statement-breakpoint
CREATE INDEX "vital_events_release_idx" ON "vital_events" USING btree ("site_id","release","metric","path");
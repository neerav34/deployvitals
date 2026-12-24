-- Hourly -> daily (UTC) histogram cells. Measured in M2: at 100k page views/week, hourly cells held about one
-- event per row, so they saved nothing; daily cells hold 2.7x fewer rows there and 14x fewer at 1M page views/week.
-- Existing counts are preserved by summing each day's hours.
ALTER TABLE "vital_hist" RENAME TO "vital_hist_hourly";--> statement-breakpoint
ALTER INDEX "vital_hist_release_idx" RENAME TO "vital_hist_hourly_release_idx";--> statement-breakpoint
CREATE TABLE "vital_hist" (
	"site_id" uuid NOT NULL,
	"metric" "vital_metric" NOT NULL,
	"day" date NOT NULL,
	"path" text NOT NULL,
	"device" "device_class" NOT NULL,
	"release" text DEFAULT '' NOT NULL,
	"bucket" smallint NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "vital_hist_site_id_metric_day_path_device_release_bucket_pk" PRIMARY KEY("site_id","metric","day","path","device","release","bucket"),
	CONSTRAINT "vital_hist_count_pos" CHECK ("vital_hist"."count" > 0)
);--> statement-breakpoint
INSERT INTO "vital_hist" ("site_id","metric","day","path","device","release","bucket","count")
SELECT "site_id","metric",("hour" AT TIME ZONE 'UTC')::date,"path","device","release","bucket",sum("count")::integer
FROM "vital_hist_hourly"
GROUP BY 1,2,3,4,5,6,7;--> statement-breakpoint
DROP TABLE "vital_hist_hourly";--> statement-breakpoint
ALTER TABLE "vital_hist" ADD CONSTRAINT "vital_hist_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vital_hist_release_idx" ON "vital_hist" USING btree ("site_id","release","metric");

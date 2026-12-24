CREATE TABLE "vital_hist" (
	"site_id" uuid NOT NULL,
	"metric" "vital_metric" NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"path" text NOT NULL,
	"device" "device_class" NOT NULL,
	"release" text DEFAULT '' NOT NULL,
	"bucket" smallint NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "vital_hist_site_id_metric_hour_path_device_release_bucket_pk" PRIMARY KEY("site_id","metric","hour","path","device","release","bucket"),
	CONSTRAINT "vital_hist_count_pos" CHECK ("vital_hist"."count" > 0)
);
--> statement-breakpoint
ALTER TABLE "vital_hist" ADD CONSTRAINT "vital_hist_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vital_hist_release_idx" ON "vital_hist" USING btree ("site_id","release","metric");
CREATE TABLE "releases" (
	"site_id" uuid NOT NULL,
	"release" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "releases_site_id_release_pk" PRIMARY KEY("site_id","release")
);
--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "releases_first_seen_idx" ON "releases" USING btree ("site_id","first_seen_at");
CREATE TABLE "score_syncs" (
	"user_id" integer NOT NULL,
	"activity_link_id" integer NOT NULL,
	"pending_version" integer DEFAULT 1 NOT NULL,
	"sent_version" integer DEFAULT 0 NOT NULL,
	"sent_score" double precision,
	"sent_at" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "score_syncs_user_id_activity_link_id_pk" PRIMARY KEY("user_id","activity_link_id")
);
--> statement-breakpoint
ALTER TABLE "score_syncs" ADD CONSTRAINT "score_syncs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_syncs" ADD CONSTRAINT "score_syncs_activity_link_id_activity_links_id_fk" FOREIGN KEY ("activity_link_id") REFERENCES "public"."activity_links"("id") ON DELETE cascade ON UPDATE no action;
-- The anon role (public anon key) never reads or writes tables: all data goes through the API, the Data API
-- exposes no schemas and the API's RLS transactions run as "authenticated". Revoking anon's table rights keeps the
-- tables closed even if the Data API is turned on later. The default privileges cover tables created from now on.
REVOKE ALL ON ALL TABLES IN SCHEMA "public" FROM "anon";--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM "anon";--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon";--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon";

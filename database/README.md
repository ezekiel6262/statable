# Statable reviewer storage

Apply `reviewer-links.sql` to the Statable Supabase project before enabling reviewer links. The table enables Row Level Security and grants access only to the server's service role.

Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the Vercel project's server environment. A legacy `SUPABASE_SERVICE_ROLE_KEY` also works. Keep these credentials out of browser code and Git. Redeploy after changing environment variables.

For local testing without Supabase, set `STATABLE_LOCAL_REVIEW_DIR` to a dedicated directory outside the tracked source and run `node server.mjs`. The local file adapter is disabled on Vercel.

The application refuses expired links immediately and deletes revoked snapshots. Expired snapshots can be purged with a scheduled database job using `DELETE FROM public.statable_reviewer_links WHERE expires_at <= now();`.

# Statable reviewer storage

Apply `reviewer-links.sql`, `account-wallets.sql`, and `reviewer-publication-limits.sql` to the Statable Supabase project before enabling accounts and reviewer links. Reviewer snapshots and the publication limiter are service-role only. Wallet-account backups use owner-scoped Row Level Security.

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` in Vercel. A legacy `SUPABASE_SERVICE_ROLE_KEY` can replace the secret key. Only the project URL and publishable key are intentionally exposed to browsers. Configure the deployed origin as the Supabase Auth Site URL or an allowed redirect, then verify confirmation and recovery emails. Redeploy after changing environment variables.

For local testing without Supabase, set `STATABLE_LOCAL_REVIEW_DIR` to a dedicated directory outside the tracked source and run `node server.mjs`. The local file adapter is disabled on Vercel.

The application refuses expired links immediately and deletes revoked snapshots. Expired snapshots can be purged with a scheduled database job using `DELETE FROM public.statable_reviewer_links WHERE expires_at <= now();`.

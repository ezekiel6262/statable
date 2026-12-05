# Statable reviewer storage

Apply `reviewer-links.sql`, `account-wallets.sql`, `reviewer-publication-limits.sql`, and `saved-sources.sql` in that order before enabling the full app. Reviewer snapshots and the publication limiter are service-role only. Wallet-account backups and saved sources use owner-scoped Row Level Security. The account wallet table uses a revision check to prevent stale device writes from overwriting a newer backup.

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` in Vercel. A legacy `SUPABASE_SERVICE_ROLE_KEY` can replace the secret key. Only the project URL and publishable key are intentionally exposed to browsers. In Supabase Auth URL Configuration, set the Site URL to `https://statable-proof.vercel.app` and add `https://statable-proof.vercel.app/onboarding/` to Redirect URLs. Add `http://localhost:3000/onboarding/` separately if local email callbacks are needed. Verify confirmation and recovery emails. Redeploy after changing Vercel environment variables.

For local testing without Supabase, set `STATABLE_LOCAL_REVIEW_DIR` to a dedicated directory outside the tracked source and run `node server.mjs`. The local file adapter is disabled on Vercel.

The application refuses expired links immediately and deletes revoked snapshots. Expired snapshots can be purged with a scheduled database job using `DELETE FROM public.statable_reviewer_links WHERE expires_at <= now();`.

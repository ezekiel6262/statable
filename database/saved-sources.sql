begin;

create table public.statable_saved_sources (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  match_kind text not null check (match_kind in ('wallet','mint')),
  address text not null check (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  category text not null check (category in ('business','salary','staking','airdrop','grant','gift','personal','other')),
  details text not null default '' check (char_length(details) <= 500),
  enabled boolean not null default true,
  primary key (user_id,match_kind,address)
);

alter table public.statable_saved_sources enable row level security;
revoke all privileges on table public.statable_saved_sources from public, anon, authenticated;
grant select, insert, update on table public.statable_saved_sources to authenticated;
create policy own_source_reads on public.statable_saved_sources for select to authenticated using ((select auth.uid())=user_id);
create policy own_source_inserts on public.statable_saved_sources for insert to authenticated with check ((select auth.uid())=user_id);
create policy own_source_updates on public.statable_saved_sources for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

alter table public.statable_account_wallets add column revision bigint not null default 1 check (revision>0);

commit;

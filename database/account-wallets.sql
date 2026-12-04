begin;

create table public.statable_account_wallets (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  address text not null check (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  workspace jsonb not null check (jsonb_typeof(workspace) = 'object' and octet_length(workspace::text) <= 1048576),
  primary key (user_id, address)
);

alter table public.statable_account_wallets enable row level security;
revoke all privileges on table public.statable_account_wallets from public, anon, authenticated;
grant select, insert, update on table public.statable_account_wallets to authenticated;
create policy account_reads_own_wallets on public.statable_account_wallets for select to authenticated using ((select auth.uid()) = user_id);
create policy account_adds_own_wallets on public.statable_account_wallets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy account_updates_own_wallets on public.statable_account_wallets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

commit;

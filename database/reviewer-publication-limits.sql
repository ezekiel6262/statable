begin;

create table public.statable_reviewer_publication_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 4)
);

alter table public.statable_reviewer_publication_limits enable row level security;
revoke all on table public.statable_reviewer_publication_limits from public, anon, authenticated, service_role;
grant select, insert, update on table public.statable_reviewer_publication_limits to service_role;

create function public.statable_take_reviewer_publication_slot(account_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with slot as (
    insert into public.statable_reviewer_publication_limits as existing (user_id,window_start,attempts)
    values (account_id,date_trunc('minute',statement_timestamp()),1)
    on conflict (user_id) do update
      set attempts = case when existing.window_start < excluded.window_start then 1 else existing.attempts + 1 end,
          window_start = excluded.window_start
      where existing.window_start < excluded.window_start or (
        existing.window_start = excluded.window_start and existing.attempts < 4
      )
    returning user_id
  )
  select exists (select 1 from slot)
$$;

revoke execute on function public.statable_take_reviewer_publication_slot(uuid) from public, anon, authenticated, service_role;
grant execute on function public.statable_take_reviewer_publication_slot(uuid) to service_role;

commit;

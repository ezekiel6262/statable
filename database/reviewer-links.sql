begin;

create table public.statable_reviewer_links (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{32}$'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  revoke_hash text not null check (revoke_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at > created_at)
);

alter table public.statable_reviewer_links enable row level security;
revoke all on table public.statable_reviewer_links from public, anon, authenticated, service_role;
grant select, insert, delete on table public.statable_reviewer_links to service_role;
create index statable_reviewer_links_expiry_idx on public.statable_reviewer_links (expires_at);

commit;

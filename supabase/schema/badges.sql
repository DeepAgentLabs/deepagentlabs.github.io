-- Dedicated badge project. Apply once with the Supabase SQL editor or MCP migration tool.
create table public.badge_credentials (
  id uuid primary key default gen_random_uuid(),
  recipient_name text not null check (char_length(recipient_name) between 1 and 120),
  recipient_email text not null check (char_length(recipient_email) <= 254),
  badge_type text not null default '1m-downloads' check (badge_type = '1m-downloads'),
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  email_sent_at timestamptz,
  email_id text,
  unique (recipient_email, badge_type)
);
alter table public.badge_credentials enable row level security;
revoke all on public.badge_credentials from anon, authenticated;
grant all on public.badge_credentials to service_role;

create table public.badge_rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null
);
alter table public.badge_rate_limits enable row level security;
revoke all on public.badge_rate_limits from anon, authenticated;
grant all on public.badge_rate_limits to service_role;

create function public.badge_take_rate_limit(bucket_key text, max_hits integer, window_seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare current_hits integer;
begin
  insert into public.badge_rate_limits as limits (bucket, window_start, hits)
  values (bucket_key, now(), 1)
  on conflict (bucket) do update set
    hits = case when limits.window_start < now() - make_interval(secs => window_seconds) then 1 else limits.hits + 1 end,
    window_start = case when limits.window_start < now() - make_interval(secs => window_seconds) then now() else limits.window_start end
  returning hits into current_hits;
  return current_hits <= max_hits;
end;
$$;
revoke all on function public.badge_take_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.badge_take_rate_limit(text, integer, integer) to service_role;

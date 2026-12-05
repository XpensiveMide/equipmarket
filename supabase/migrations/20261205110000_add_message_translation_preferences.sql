-- EquipMarket: private message translation preferences and per-user AI rate limit.
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferred_language text not null default 'en'
    check (preferred_language in ('en','fr','es','pt','de','it','ar','zh','ja','ko','sw','ha')),
  updated_at timestamptz not null default now()
);
alter table public.user_preferences enable row level security;
drop policy if exists "Users can read own preferences" on public.user_preferences;
create policy "Users can read own preferences" on public.user_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own preferences" on public.user_preferences;
create policy "Users can create own preferences" on public.user_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own preferences" on public.user_preferences;
create policy "Users can update own preferences" on public.user_preferences
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update on public.user_preferences to authenticated;

create table if not exists public.message_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, window_start)
);
alter table public.message_ai_usage enable row level security;
revoke all on public.message_ai_usage from anon, authenticated;

create or replace function public.consume_message_ai_request()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / 600) * 600);
  v_count integer;
begin
  if v_user_id is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  delete from public.message_ai_usage
    where user_id = v_user_id and window_start < now() - interval '1 day';
  insert into public.message_ai_usage(user_id, window_start, request_count)
    values (v_user_id, v_window, 1)
    on conflict (user_id, window_start)
    do update set request_count = public.message_ai_usage.request_count + 1
    returning request_count into v_count;
  return v_count <= 30;
end;
$$;
revoke all on function public.consume_message_ai_request() from public, anon;
grant execute on function public.consume_message_ai_request() to authenticated;

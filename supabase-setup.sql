-- Household Tracker: complete Supabase database setup (tables, privacy rules, functions).
-- Applied to project wuekbkytscoytpktezwz on 2026-12-05. Safe to re-run on a new project in order.

-- Household Tracker: households, membership, and one generic table for every list.
create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our household' check (char_length(name) between 1 and 80),
  owner uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create table if not exists public.household_invites (
  code text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days'
);
create table if not exists public.items (
  household_id uuid not null references public.households(id) on delete cascade,
  coll text not null check (coll in ('chores','shopping','bills','upkeep','expenses','barcodes','members','prices')),
  id text not null check (char_length(id) between 1 and 190),
  data jsonb not null check (pg_column_size(data) < 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (household_id, coll, id)
);
create index if not exists items_hh_coll on public.items(household_id, coll);
create index if not exists hm_user on public.household_members(user_id);

-- helpers (security definer so policies do not recurse); fixed search_path
create or replace function public.is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from household_members where household_id = h and user_id = auth.uid()) $$;
create or replace function public.is_owner(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from households where id = h and owner = auth.uid()) $$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.items enable row level security;

drop policy if exists hh_read on public.households;
create policy hh_read on public.households for select to authenticated using (is_member(id));
drop policy if exists hh_rename on public.households;
create policy hh_rename on public.households for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists hm_read on public.household_members;
create policy hm_read on public.household_members for select to authenticated using (is_member(household_id));
drop policy if exists hm_leave on public.household_members;
create policy hm_leave on public.household_members for delete to authenticated
  using ((user_id = auth.uid() and not is_owner(household_id)) or (is_owner(household_id) and user_id <> auth.uid()));

drop policy if exists inv_read on public.household_invites;
create policy inv_read on public.household_invites for select to authenticated using (is_owner(household_id));

-- lists: members of the household only. The "members" list (people) is owner-managed, except your own entry.
drop policy if exists it_read on public.items;
create policy it_read on public.items for select to authenticated using (is_member(household_id));
drop policy if exists it_ins on public.items;
create policy it_ins on public.items for insert to authenticated with check (is_member(household_id)
  and (coll <> 'members' or is_owner(household_id) or data->>'uid' = auth.uid()::text));
drop policy if exists it_upd on public.items;
create policy it_upd on public.items for update to authenticated
  using (is_member(household_id) and (coll <> 'members' or is_owner(household_id) or data->>'uid' = auth.uid()::text or coalesce(data->>'uid','') = ''))
  with check (is_member(household_id) and (coll <> 'members' or is_owner(household_id) or data->>'uid' = auth.uid()::text));
drop policy if exists it_del on public.items;
create policy it_del on public.items for delete to authenticated using (is_member(household_id) and (coll <> 'members' or is_owner(household_id)));

-- no direct inserts into households/members/invites: only through these functions
create or replace function public.create_household(hh_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from households where owner = auth.uid()) >= 5 then raise exception 'too many households'; end if;
  insert into households(name, owner) values (coalesce(nullif(trim(hh_name),''),'Our household'), auth.uid()) returning id into h;
  insert into household_members(household_id, user_id) values (h, auth.uid());
  return h;
end $$;

create or replace function public.new_invite(h uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_owner(h) then raise exception 'only the owner can invite'; end if;
  delete from household_invites where household_id = h;
  c := upper(substr(translate(encode(gen_random_bytes(9),'base64'),'+/=0O1lI','XYZABCDE'),1,8));
  insert into household_invites(code, household_id, created_by) values (c, h, auth.uid());
  return c;
end $$;

create or replace function public.join_household(invite text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select household_id into h from household_invites where code = upper(trim(invite)) and expires_at > now();
  if h is null then raise exception 'invite code not valid'; end if;
  insert into household_members(household_id, user_id) values (h, auth.uid()) on conflict do nothing;
  return h;
end $$;

revoke all on function public.create_household(text), public.new_invite(uuid), public.join_household(text) from public, anon;
grant execute on function public.create_household(text), public.new_invite(uuid), public.join_household(text) to authenticated;
revoke all on public.households, public.household_members, public.household_invites, public.items from anon;

-- live updates between phones (row level security still applies)
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='items') then
    alter publication supabase_realtime add table public.items; end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='household_members') then
    alter publication supabase_realtime add table public.household_members; end if;
end $$;
alter table public.items replica identity full;

-- private helper functions (not reachable over the web)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create or replace function private.is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.household_members where household_id = h and user_id = auth.uid()) $$;
create or replace function private.is_owner(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.households where id = h and owner = auth.uid()) $$;
revoke all on function private.is_member(uuid), private.is_owner(uuid) from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid) to authenticated;

drop policy hh_read on public.households;
create policy hh_read on public.households for select to authenticated using (private.is_member(id));
drop policy hm_read on public.household_members;
create policy hm_read on public.household_members for select to authenticated using (private.is_member(household_id));
drop policy hm_leave on public.household_members;
create policy hm_leave on public.household_members for delete to authenticated
  using ((user_id = auth.uid() and not private.is_owner(household_id)) or (private.is_owner(household_id) and user_id <> auth.uid()));
drop policy inv_read on public.household_invites;
create policy inv_read on public.household_invites for select to authenticated using (private.is_owner(household_id));
drop policy it_read on public.items;
create policy it_read on public.items for select to authenticated using (private.is_member(household_id));
drop policy it_ins on public.items;
create policy it_ins on public.items for insert to authenticated with check (private.is_member(household_id)
  and (coll <> 'members' or private.is_owner(household_id) or data->>'uid' = auth.uid()::text));
drop policy it_upd on public.items;
create policy it_upd on public.items for update to authenticated
  using (private.is_member(household_id) and (coll <> 'members' or private.is_owner(household_id) or data->>'uid' = auth.uid()::text or coalesce(data->>'uid','') = ''))
  with check (private.is_member(household_id) and (coll <> 'members' or private.is_owner(household_id) or data->>'uid' = auth.uid()::text));
drop policy it_del on public.items;
create policy it_del on public.items for delete to authenticated using (private.is_member(household_id) and (coll <> 'members' or private.is_owner(household_id)));

create or replace function public.new_invite(h uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not private.is_owner(h) then raise exception 'only the owner can invite'; end if;
  delete from household_invites where household_id = h;
  c := upper(substr(translate(encode(gen_random_bytes(9),'base64'),'+/=0O1lI','XYZABCDE'),1,8));
  insert into household_invites(code, household_id, created_by) values (c, h, auth.uid());
  return c;
end $$;
drop function public.is_member(uuid);
drop function public.is_owner(uuid);

-- soft delete so live updates never leak other households' ids
alter table public.items add column if not exists deleted boolean not null default false;
drop policy if exists it_del on public.items; revoke delete on public.items from authenticated;
create index if not exists items_live on public.items(household_id) where not deleted;

create or replace function public.new_invite(h uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare c text;
begin
  if not private.is_owner(h) then raise exception 'only the owner can invite'; end if;
  delete from household_invites where household_id = h;
  c := upper(substr(translate(encode(extensions.gen_random_bytes(9),'base64'),'+/=0O1lI','XYZABCDE'),1,8));
  insert into household_invites(code, household_id, created_by) values (c, h, auth.uid());
  return c;
end $$;
revoke all on function public.new_invite(uuid) from public, anon;
grant execute on function public.new_invite(uuid) to authenticated;

-- 2026-12-06: allow the 'prices' list (price memory)
alter table public.items drop constraint if exists items_coll_check;
alter table public.items add constraint items_coll_check check (coll in ('chores','shopping','bills','upkeep','expenses','barcodes','members','prices'));
-- 2026-12-06: household activity list + push notification subscriptions
alter table public.items drop constraint if exists items_coll_check;
alter table public.items add constraint items_coll_check check (coll in ('chores','shopping','bills','upkeep','expenses','barcodes','members','prices','activity'));
create table if not exists public.push_subs (
  endpoint text primary key check (char_length(endpoint) between 10 and 1000 and endpoint like 'https://%'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) < 200),
  auth text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists ps_sel on public.push_subs;
drop policy if exists ps_ins on public.push_subs;
drop policy if exists ps_upd on public.push_subs;
drop policy if exists ps_del on public.push_subs;
create policy ps_sel on public.push_subs for select to authenticated using (user_id = auth.uid());
create policy ps_ins on public.push_subs for insert to authenticated with check (user_id = auth.uid() and private.is_member(household_id));
create policy ps_upd on public.push_subs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and private.is_member(household_id));
create policy ps_del on public.push_subs for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated;
-- 2026-12-06 (1.8.0 / 2.0.0): budgets, staples, meters, meals, recipes
alter table public.items drop constraint if exists items_coll_check;
alter table public.items add constraint items_coll_check check (coll in ('chores','shopping','bills','upkeep','expenses','barcodes','members','prices','activity','budgets','staples','meters','meals','recipes'));
-- 2026-12-06 (1.8.0): private photo storage for upkeep, one folder per household
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create or replace function private.photo_hh(name text) returns uuid language sql immutable as $$
  select case when split_part(name,'/',1) ~ '^[0-9a-f-]{36}$' then split_part(name,'/',1)::uuid end $$;
grant execute on function private.photo_hh(text) to authenticated;
drop policy if exists photos_sel on storage.objects;
drop policy if exists photos_ins on storage.objects;
drop policy if exists photos_del on storage.objects;
create policy photos_sel on storage.objects for select to authenticated using (bucket_id = 'photos' and private.is_member(private.photo_hh(name)));
create policy photos_ins on storage.objects for insert to authenticated with check (bucket_id = 'photos' and private.is_member(private.photo_hh(name)));
create policy photos_del on storage.objects for delete to authenticated using (bucket_id = 'photos' and private.is_member(private.photo_hh(name)));

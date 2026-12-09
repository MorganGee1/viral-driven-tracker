-- Viral Driven Library: the owner's own video library, at /library.
--
-- How to use: Supabase > SQL Editor > New query > paste this whole file > Run.
-- Run supabase/schema.sql first (this file uses its profiles table and its is_owner() check).
-- Safe to run more than once. It only adds things. It changes nothing the tracker or the generator has.
--
-- The rules, in one place:
--   * The library holds folders, and each folder holds videos. A video is a link (Loom, mostly): the film
--     itself stays where it is hosted and plays inside the site.
--   * Only the owner adds, changes, moves or removes anything. The database decides that, not the screens.
--   * Everyone else gets in with the library password. They are not signed in to anything, so the database
--     gives them nothing at all: the server checks the password and reads the library for them.
--   * The password is kept as a one-way hash. Nobody can read it back, the owner included.
--   * Changing the password makes a new signing key, which locks out everyone who got in with the old one.

-- =====================================================================
-- 1. Folders and videos
-- =====================================================================
create table if not exists public.library_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  note text not null default '' check (char_length(note) <= 600),
  position integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists library_folders_order_idx on public.library_folders(position, created_at);

create table if not exists public.library_videos (
  id uuid primary key default gen_random_uuid(),
  folder_id uuid not null references public.library_folders(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  -- the link exactly as it was pasted (tidied). The player's address is worked out from it when a page is drawn.
  url text not null check (char_length(url) between 8 and 2000),
  -- a still picture for the list, when the host gives one
  thumb_url text check (thumb_url is null or char_length(thumb_url) <= 2000),
  -- how long the film runs, when the host says
  seconds integer check (seconds is null or seconds >= 0),
  note text not null default '' check (char_length(note) <= 4000),
  position integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists library_videos_folder_idx on public.library_videos(folder_id, position, created_at);

-- =====================================================================
-- 2. The password (one row) and wrong tries
-- =====================================================================
create table if not exists public.library_settings (
  id boolean primary key default true check (id),
  -- empty until the owner sets a password. Until then nobody but the owner gets in.
  password_hash text,
  password_set_at timestamptz,
  -- signs the "this browser typed the right password" cookie. Replaced whenever the password changes.
  session_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.library_settings (id) values (true) on conflict (id) do nothing;

-- One row per wrong password, so guessing can be slowed down. The address is stored scrambled, never as it is.
create table if not exists public.library_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists library_attempts_recent_idx on public.library_attempts(created_at);

-- =====================================================================
-- 3. Who can do what
-- =====================================================================
alter table public.library_folders enable row level security;
alter table public.library_videos enable row level security;
alter table public.library_settings enable row level security;
alter table public.library_attempts enable row level security;

do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('library_folders', 'library_videos', 'library_settings', 'library_attempts')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- The owner, signed in, does everything with folders and videos. Nobody else has any rule, so nobody else
-- can read or write a row.
create policy "library folders owner" on public.library_folders for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "library videos owner" on public.library_videos for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- The password row and the wrong tries have no rule at all: only the server reaches them.
revoke all on public.library_settings from anon, authenticated;
revoke all on public.library_attempts from anon, authenticated;

-- Said out loud rather than left to the project's defaults: a signed-in person may ask for folders and
-- videos (the rules above then let only the owner through), a signed-out visitor may ask for nothing, and
-- the server may reach all four tables.
revoke all on public.library_folders, public.library_videos from anon;
grant select, insert, update, delete on public.library_folders, public.library_videos to authenticated;
grant all on public.library_folders, public.library_videos, public.library_settings, public.library_attempts to service_role;

-- =====================================================================
-- 4. Putting things in order
-- =====================================================================
-- Both take the ids in the order they should appear. They run as the person calling them, so the rules
-- above apply: for anyone but the owner they change nothing.
create or replace function public.library_order_videos(p_folder uuid, p_ids uuid[])
returns integer language plpgsql set search_path = public as $$
declare n integer;
begin
  update public.library_videos v set position = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where v.id = o.id and v.folder_id = p_folder;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.library_order_folders(p_ids uuid[])
returns integer language plpgsql set search_path = public as $$
declare n integer;
begin
  update public.library_folders f set position = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where f.id = o.id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.library_order_videos(uuid, uuid[]) from public, anon;
revoke all on function public.library_order_folders(uuid[]) from public, anon;
grant execute on function public.library_order_videos(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.library_order_folders(uuid[]) to authenticated, service_role;

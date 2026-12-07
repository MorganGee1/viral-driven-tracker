-- Viral Driven Generate: database.
--
-- How to use: Supabase > SQL Editor > New query > paste this whole file > Run.
-- Run supabase/schema.sql first (this file uses its profiles table and its is_team() / is_owner() checks).
-- Safe to run more than once. It adds tables. It changes nothing the tracker already has.
--
-- The money rules, in one place:
--   * Nobody can generate until the owner switches them on (gen_access). Only the owner can do that:
--     team members cannot switch themselves or anyone else on. The owner is always on.
--   * The default cap is one cent, so a person who is switched on without a cap of their own still
--     cannot spend anything. Giving someone a real cap is the owner's deliberate second step.
--   * Every clip is priced before it is sent. If it would take the creator past their monthly cap, or the
--     whole team past the monthly ceiling, it is refused and nothing is sent or charged.
--   * Only the server writes clips and their cost. A signed-in person can read their own clips and nothing
--     else, so nobody can zero their own spend.
--   * Months are calendar months in UTC.

-- =====================================================================
-- 1. Settings (one row)
-- =====================================================================
create table if not exists public.gen_settings (
  id boolean primary key default true check (id),
  -- what a person may spend in a month unless the owner gave them their own cap.
  -- One cent on purpose: less than the cheapest clip, so nobody spends until they are given a cap.
  default_cap_usd numeric(10,2) not null default 0.01 check (default_cap_usd >= 0),
  -- hard stop for everyone added together in a month
  team_ceiling_usd numeric(10,2) not null default 1000 check (team_ceiling_usd >= 0),
  -- clips one person may have in the queue at once
  max_running integer not null default 4 check (max_running between 1 and 20),
  -- who new clips are sent to. The owner switches it on the spend page.
  provider text not null default 'kie' check (provider in ('kie', 'revana')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.gen_settings alter column default_cap_usd set default 0.01;
alter table public.gen_settings add column if not exists provider text not null default 'kie' check (provider in ('kie', 'revana'));
insert into public.gen_settings (id) values (true) on conflict (id) do nothing;

-- =====================================================================
-- 2. Who may generate
-- =====================================================================
create table if not exists public.gen_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  name text not null,
  cap_usd numeric(10,2) check (cap_usd is null or cap_usd >= 0),
  active boolean not null default true,
  expires_at timestamptz,
  max_uses integer,
  uses integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.gen_access (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  enabled boolean not null default true,
  -- this person's own monthly cap. Empty means the default cap in gen_settings (one cent unless the owner raised it).
  cap_usd numeric(10,2) check (cap_usd is null or cap_usd >= 0),
  invite_id uuid references public.gen_invites(id) on delete set null,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now()
);

-- True for the owner, and for anyone the owner has switched on.
create or replace function public.gen_can_use()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role = 'owner' from public.profiles p where p.id = auth.uid()), false)
      or exists (select 1 from public.gen_access a where a.user_id = auth.uid() and a.enabled);
$$;

-- =====================================================================
-- 3. Reference images (each creator's own library)
-- =====================================================================
-- The files sit in the private storage bucket "gen-refs", under a folder named after the creator's id.
create table if not exists public.gen_refs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  path text not null unique,
  thumb_path text,
  name text not null default '',
  bytes integer not null default 0,
  width integer not null default 0,
  height integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists gen_refs_owner_idx on public.gen_refs(owner_id, created_at desc);

-- =====================================================================
-- 4. Clips
-- =====================================================================
create table if not exists public.gen_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  batch_id uuid,
  model text not null,                       -- our name for it: seedance-2-5, wan-3-0, magi-2
  provider text not null default 'kie',      -- who rendered it: kie or revana
  provider_model text not null,              -- the provider's name for it
  provider_task_id text unique,
  mode text not null check (mode in ('text', 'reference', 'frames', 'voice')),   -- 'voice': a voice change made from a clip (supabase/2026-12-07-voice.sql)
  prompt text not null,
  settings jsonb not null default '{}'::jsonb,  -- duration, resolution, aspect, audio
  refs jsonb not null default '[]'::jsonb,      -- [{ id, path, thumb, role }] in the order the prompt names them
  seconds integer not null check (seconds > 0),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  est_usd numeric(10,4) not null check (est_usd >= 0),  -- priced before sending
  cost_usd numeric(10,4),                    -- what the provider actually charged, once it says
  credits numeric(12,2),                     -- the provider's own units for that charge
  result_urls jsonb not null default '[]'::jsonb,
  error text,
  hidden_at timestamptz,                     -- the creator took it off their feed (it still counts as spend)
  source_job_id uuid references public.gen_jobs(id) on delete set null,  -- a voice change: the clip it was made from
  out_path text,                             -- a voice change: where its audio file is kept
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists gen_jobs_owner_idx on public.gen_jobs(owner_id, created_at desc);
create index if not exists gen_jobs_created_idx on public.gen_jobs(created_at desc);
create index if not exists gen_jobs_open_idx on public.gen_jobs(status) where status in ('queued', 'running');

-- What a clip counts for: nothing if it failed (failed clips are not charged), the real charge once
-- known, and the estimate while it is still in the queue so nobody can run past a cap by firing fast.
create or replace function public.gen_counted(p_status text, p_cost numeric, p_est numeric)
returns numeric language sql immutable set search_path = public as $$
  select case when p_status = 'failed' then 0 else coalesce(p_cost, p_est) end;
$$;

create or replace function public.gen_month_start()
returns timestamptz language sql stable set search_path = public as $$
  select date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
$$;

-- =====================================================================
-- 5. Who can see what
-- =====================================================================
alter table public.gen_settings enable row level security;
alter table public.gen_invites enable row level security;
alter table public.gen_access enable row level security;
alter table public.gen_refs enable row level security;
alter table public.gen_jobs enable row level security;

do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('gen_settings', 'gen_invites', 'gen_access', 'gen_refs', 'gen_jobs')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- The generator is the owner's to run: only the owner sees the limits, the invite links, who has access and
-- what everyone has spent, and only the owner changes any of it. Team members get nothing extra here.
-- settings: owner only
create policy "gen settings read" on public.gen_settings for select to authenticated
  using ((select public.is_owner()));
create policy "gen settings owner update" on public.gen_settings for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- invite links: owner only
create policy "gen invites owner" on public.gen_invites for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- access: you can see your own row. Only the owner sees everyone's, switches people on and sets caps.
create policy "gen access read" on public.gen_access for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_owner()));
create policy "gen access owner insert" on public.gen_access for insert to authenticated
  with check ((select public.is_owner()));
create policy "gen access owner update" on public.gen_access for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- reference images: your own. The owner can look at anyone's. Nobody deletes, so old clips keep their pictures.
create policy "gen refs read" on public.gen_refs for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_owner()));
create policy "gen refs insert" on public.gen_refs for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select public.gen_can_use())
              and path like (select auth.uid())::text || '/%');
create policy "gen refs update" on public.gen_refs for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- clips: read your own, the owner reads all. No insert, update or delete rule on purpose:
-- only the server (service role) writes clips and their cost.
create policy "gen jobs read" on public.gen_jobs for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_owner()));

-- A creator may rename or archive a reference image, never move it to another file or person.
create or replace function public.gen_refs_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (
       new.owner_id <> old.owner_id or new.path <> old.path
    or new.thumb_path is distinct from old.thumb_path or new.created_at <> old.created_at) then
    raise exception 'You can rename or archive your own images. Nothing else can change.';
  end if;
  return new;
end $$;
drop trigger if exists gen_refs_guard on public.gen_refs;
create trigger gen_refs_guard before update on public.gen_refs
  for each row execute procedure public.gen_refs_guard();

-- =====================================================================
-- 6. Storage for reference images
-- =====================================================================
-- Private bucket. The browser shrinks every picture to a JPEG before it uploads, so 5 MB is generous.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gen-refs', 'gen-refs', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "gen refs files read" on storage.objects;
drop policy if exists "gen refs files upload" on storage.objects;
create policy "gen refs files read" on storage.objects for select to authenticated
  using (bucket_id = 'gen-refs'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_owner())));
create policy "gen refs files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'gen-refs'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.gen_can_use()));

-- =====================================================================
-- 7. The gate every clip goes through (server only)
-- =====================================================================
-- Checks access, the creator's cap, the team ceiling and the queue limit, then books the clip.
-- One at a time (the lock), so ten requests fired together cannot all slip under the same cap.
drop function if exists public.gen_reserve(uuid, uuid, text, text, text, text, jsonb, jsonb, integer, numeric);
create function public.gen_reserve(
  p_user uuid, p_batch uuid, p_model text, p_provider_model text, p_mode text, p_prompt text,
  p_settings jsonb, p_refs jsonb, p_seconds integer, p_est numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.gen_settings;
  a public.gen_access;
  has_row boolean;
  v_owner boolean;
  cap numeric;
  used numeric;
  team_used numeric;
  running integer;
  since timestamptz := public.gen_month_start();
  new_id uuid;
begin
  perform pg_advisory_xact_lock(7412390123);

  -- a clip that was booked but never reached the model (the server died in between) stops counting
  update public.gen_jobs set status = 'failed', error = 'This clip never reached the model. Not charged.', finished_at = now()
    where status = 'queued' and provider_task_id is null and created_at < now() - interval '10 minutes';

  select * into s from public.gen_settings where id;
  select role = 'owner' into v_owner from public.profiles where id = p_user;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'reason', 'no_profile');
  end if;
  select * into a from public.gen_access where user_id = p_user;
  has_row := found;
  if not v_owner and (not has_row or not a.enabled) then
    return jsonb_build_object('ok', false, 'reason', 'no_access');
  end if;

  select coalesce(sum(public.gen_counted(status, cost_usd, est_usd)), 0) into team_used
    from public.gen_jobs where created_at >= since;
  if team_used + p_est > s.team_ceiling_usd then
    return jsonb_build_object('ok', false, 'reason', 'ceiling', 'left', greatest(s.team_ceiling_usd - team_used, 0));
  end if;

  -- the owner has no personal cap unless they give themselves one
  cap := case when has_row and a.cap_usd is not null then a.cap_usd when v_owner then null else s.default_cap_usd end;
  select coalesce(sum(public.gen_counted(status, cost_usd, est_usd)), 0) into used
    from public.gen_jobs where owner_id = p_user and created_at >= since;
  if cap is not null and used + p_est > cap then
    return jsonb_build_object('ok', false, 'reason', 'cap', 'left', greatest(cap - used, 0), 'cap', cap);
  end if;

  select count(*) into running from public.gen_jobs where owner_id = p_user and status in ('queued', 'running');
  if running >= s.max_running then
    return jsonb_build_object('ok', false, 'reason', 'busy', 'max', s.max_running);
  end if;

  insert into public.gen_jobs (owner_id, batch_id, model, provider_model, mode, prompt, settings, refs, seconds, est_usd)
  values (p_user, p_batch, p_model, p_provider_model, p_mode, p_prompt, p_settings, p_refs, p_seconds, p_est)
  returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;

-- =====================================================================
-- 8. Numbers for the screens (run as the signed-in person, so the rules above still apply)
-- =====================================================================
-- What the signed-in person has spent this month and what they have left.
-- "left" is the lower of their own room and the team's room, so a creator is stopped by whichever comes
-- first without being shown the team's ceiling or what anyone else has spent.
create or replace function public.gen_my_budget()
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (
    select p.role = 'owner' as is_owner from public.profiles p where p.id = auth.uid()
  ), acc as (
    select a.enabled, a.cap_usd from public.gen_access a where a.user_id = auth.uid()
  ), s as (
    select * from public.gen_settings where id
  ), spent as (
    select coalesce(sum(public.gen_counted(j.status, j.cost_usd, j.est_usd)), 0) as used
    from public.gen_jobs j where j.owner_id = auth.uid() and j.created_at >= public.gen_month_start()
  ), team as (
    select coalesce(sum(public.gen_counted(j.status, j.cost_usd, j.est_usd)), 0) as used
    from public.gen_jobs j where j.created_at >= public.gen_month_start()
  ), calc as (
    select
      coalesce((select is_owner from me), false) or coalesce((select enabled from acc), false) as can_use,
      (select used from spent) as used,
      case
        when (select cap_usd from acc) is not null then (select cap_usd from acc)
        when coalesce((select is_owner from me), false) then null
        else (select default_cap_usd from s) end as cap,
      greatest((select team_ceiling_usd from s) - (select used from team), 0) as team_left,
      (select max_running from s) as max_running
  )
  select jsonb_build_object(
    'can_use', can_use,
    'used', used,
    'cap', cap,
    'left', case when cap is null then team_left else least(greatest(cap - used, 0), team_left) end,
    'limited_by', case when cap is null or team_left < greatest(cap - used, 0) then 'team' else 'cap' end,
    'max_running', max_running)
  from calc;
$$;

-- Spend per person for a date range. The owner gets everyone, anyone else gets their own row.
drop function if exists public.gen_spend(timestamptz, timestamptz);
create function public.gen_spend(p_from timestamptz default null, p_to timestamptz default null)
returns table (owner_id uuid, clips bigint, failed bigint, seconds bigint, usd numeric, last_at timestamptz)
language sql stable set search_path = public as $$
  select j.owner_id,
         -- a voice change is money spent, but it is not a clip and its seconds are not video
         count(*) filter (where j.status <> 'failed' and j.mode <> 'voice'),
         count(*) filter (where j.status = 'failed' and j.mode <> 'voice'),
         coalesce(sum(j.seconds) filter (where j.status <> 'failed' and j.mode <> 'voice'), 0),
         coalesce(sum(public.gen_counted(j.status, j.cost_usd, j.est_usd)), 0),
         max(j.created_at)
  from public.gen_jobs j
  where (p_from is null or j.created_at >= p_from) and (p_to is null or j.created_at < p_to)
  group by j.owner_id;
$$;

-- Spend per model for a date range.
drop function if exists public.gen_spend_by_model(timestamptz, timestamptz);
create function public.gen_spend_by_model(p_from timestamptz default null, p_to timestamptz default null)
returns table (model text, clips bigint, seconds bigint, usd numeric)
language sql stable set search_path = public as $$
  select j.model,
         count(*) filter (where j.status <> 'failed'),
         coalesce(sum(j.seconds) filter (where j.status <> 'failed'), 0),
         coalesce(sum(public.gen_counted(j.status, j.cost_usd, j.est_usd)), 0)
  from public.gen_jobs j
  where (p_from is null or j.created_at >= p_from) and (p_to is null or j.created_at < p_to)
  group by j.model;
$$;

-- =====================================================================
-- 9. Invite links
-- =====================================================================
-- What the join page shows before sign-in: only whether the link is real and still open.
create or replace function public.gen_invite_preview(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('found', true,
      'open', i.active and (i.expires_at is null or i.expires_at > now()) and (i.max_uses is null or i.uses < i.max_uses))
    from public.gen_invites i where i.code = p_code
  ), jsonb_build_object('found', false, 'open', false));
$$;

-- Signed-in person uses a generator invite: they are switched on, with the link's cap if it has one.
create or replace function public.gen_redeem_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  inv public.gen_invites;
  me uuid := auth.uid();
  acc public.gen_access;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if not exists (select 1 from public.profiles where id = me) then
    return jsonb_build_object('ok', false, 'reason', 'no_profile');
  end if;
  select * into inv from public.gen_invites where code = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select * into acc from public.gen_access where user_id = me;
  if found then
    -- already has a row: an invite never switches a paused person back on. Only the owner does that.
    if acc.enabled then
      return jsonb_build_object('ok', true, 'already', true);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'paused');
  end if;

  if not inv.active then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if inv.expires_at is not null and inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;

  insert into public.gen_access (user_id, enabled, cap_usd, invite_id, granted_by)
  values (me, true, inv.cap_usd, inv.id, inv.created_by);
  update public.gen_invites set uses = uses + 1 where id = inv.id;
  return jsonb_build_object('ok', true, 'already', false);
end $$;

-- =====================================================================
-- 10. Access for the app's database roles
-- =====================================================================
revoke all on public.gen_settings, public.gen_invites, public.gen_access, public.gen_refs, public.gen_jobs from public, anon, authenticated;
grant select, update on public.gen_settings to authenticated;
grant select, insert, update on public.gen_invites to authenticated;
grant select, insert, update on public.gen_access to authenticated;
grant select, insert, update on public.gen_refs to authenticated;
grant select on public.gen_jobs to authenticated;
grant select, insert, update, delete on
  public.gen_settings, public.gen_invites, public.gen_access, public.gen_refs, public.gen_jobs to service_role;

revoke execute on function
  public.gen_can_use(), public.gen_counted(text, numeric, numeric), public.gen_month_start(), public.gen_refs_guard(),
  public.gen_reserve(uuid, uuid, text, text, text, text, jsonb, jsonb, integer, numeric),
  public.gen_my_budget(), public.gen_spend(timestamptz, timestamptz), public.gen_spend_by_model(timestamptz, timestamptz),
  public.gen_invite_preview(text), public.gen_redeem_invite(text)
  from public, anon, authenticated;
grant execute on function
  public.gen_can_use(), public.gen_counted(text, numeric, numeric), public.gen_month_start(),
  public.gen_my_budget(), public.gen_spend(timestamptz, timestamptz), public.gen_spend_by_model(timestamptz, timestamptz),
  public.gen_redeem_invite(text)
  to authenticated, service_role;
-- the join page shows whether a link is open before sign-in
grant execute on function public.gen_invite_preview(text) to anon, authenticated, service_role;
-- booking a clip is for the server only: it takes the person as an argument, so nobody signed in may call it
grant execute on function public.gen_reserve(uuid, uuid, text, text, text, text, jsonb, jsonb, integer, numeric) to service_role;

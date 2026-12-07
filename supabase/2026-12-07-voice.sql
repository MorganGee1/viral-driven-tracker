-- Viral Driven Generate: changing the voice on a finished clip (ElevenLabs voice changer).
--
-- How to use: Supabase > SQL Editor > New query > paste this whole file > Run.
-- Run supabase/generator.sql first. Safe to run more than once. It changes nothing clips already use.
--
-- A voice change is written down in gen_jobs like a clip: mode 'voice', model 'eleven-voice', pointing at
-- the clip it was made from. So it goes through the same gate (gen_reserve), sits under the same caps and
-- the same team ceiling, and shows in the spend numbers. The new audio file is kept in a private bucket.

-- 1. what a voice change needs written down
alter table public.gen_jobs add column if not exists source_job_id uuid references public.gen_jobs(id) on delete set null;
alter table public.gen_jobs add column if not exists out_path text;   -- where the new audio file is kept (bucket gen-audio)
alter table public.gen_jobs drop constraint if exists gen_jobs_mode_check;
alter table public.gen_jobs add constraint gen_jobs_mode_check check (mode in ('text', 'reference', 'frames', 'voice'));
create index if not exists gen_jobs_source_idx on public.gen_jobs(source_job_id) where source_job_id is not null;

-- 2. where the new audio files are kept
-- Private bucket, MP3 only. A file sits in a folder named after the creator's id. A creator can open their
-- own, the owner can open anyone's. Nobody signed in can add, change or remove one: only the server writes here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gen-audio', 'gen-audio', false, 20971520, array['audio/mpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "gen audio files read" on storage.objects;
create policy "gen audio files read" on storage.objects for select to authenticated
  using (bucket_id = 'gen-audio'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_owner())));

-- 3. spend per person: a voice change is money spent, but it is not a clip and its seconds are not video
create or replace function public.gen_spend(p_from timestamptz default null, p_to timestamptz default null)
returns table (owner_id uuid, clips bigint, failed bigint, seconds bigint, usd numeric, last_at timestamptz)
language sql stable set search_path = public as $$
  select j.owner_id,
         count(*) filter (where j.status <> 'failed' and j.mode <> 'voice'),
         count(*) filter (where j.status = 'failed' and j.mode <> 'voice'),
         coalesce(sum(j.seconds) filter (where j.status <> 'failed' and j.mode <> 'voice'), 0),
         coalesce(sum(public.gen_counted(j.status, j.cost_usd, j.est_usd)), 0),
         max(j.created_at)
  from public.gen_jobs j
  where (p_from is null or j.created_at >= p_from) and (p_to is null or j.created_at < p_to)
  group by j.owner_id;
$$;

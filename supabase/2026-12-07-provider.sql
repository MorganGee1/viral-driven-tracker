-- Viral Driven Generate: a second provider (Revana) and the switch between the two.
--
-- How to use: Supabase > SQL Editor > New query > paste this whole file > Run.
-- Run supabase/generator.sql first. Safe to run more than once. It adds one column and changes nothing else.
--
-- gen_settings.provider is who new clips are sent to: 'kie' (the default, so nothing changes until the
-- owner switches) or 'revana'. Only the owner can read or change gen_settings, same as the limits.
-- A clip remembers the provider it was sent to (gen_jobs.provider, which has been there from the start),
-- so clips already rendering finish where they started.

alter table public.gen_settings
  add column if not exists provider text not null default 'kie' check (provider in ('kie', 'revana'));

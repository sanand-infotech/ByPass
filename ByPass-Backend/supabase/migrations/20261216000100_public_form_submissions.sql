-- Abuse protection for the portal's public forms that send email (Book a demo, Careers, password reset).
-- Rollback: database/rollbacks/20261216000100_public_form_submissions.down.sql
--
-- The portal (Vercel) records one row per accepted submission and counts earlier rows to enforce:
--   * one demo request / one job application per email inside a window (30 / 90 days),
--   * hourly and daily caps per visitor IP, across all server instances,
--   * a cap on password-reset codes per email.
-- Only keyed HMAC-SHA256 hashes of the email and IP are stored, never the values themselves.
-- No RLS policies: anon and authenticated get nothing; only the portal's service-role client reads/writes.
-- The portal deletes rows older than 120 days as it goes. Idempotent: safe to re-run.

create table if not exists public.public_form_submissions (
  id bigint generated always as identity primary key,
  form text not null check (form in ('demo_request', 'career_application', 'password_reset')),
  email_hash text not null check (char_length(email_hash) = 64),
  ip_hash text check (ip_hash is null or char_length(ip_hash) = 64),
  created_at timestamptz not null default now()
);

comment on table public.public_form_submissions is
  'Public form abuse limits (portal form-guard). Hashed email/IP only. Service role only; rows kept 120 days.';

create index if not exists public_form_submissions_form_email_idx
  on public.public_form_submissions (form, email_hash, created_at desc);
create index if not exists public_form_submissions_ip_idx
  on public.public_form_submissions (ip_hash, created_at desc)
  where ip_hash is not null;
create index if not exists public_form_submissions_created_idx
  on public.public_form_submissions (created_at);

alter table public.public_form_submissions enable row level security;
revoke all on table public.public_form_submissions from anon, authenticated;
grant select, insert, delete on table public.public_form_submissions to service_role;

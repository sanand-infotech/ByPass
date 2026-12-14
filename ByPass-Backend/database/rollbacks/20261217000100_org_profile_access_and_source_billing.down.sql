-- Rollback for 20261217000100. The portal tolerates every piece being absent (it falls back to
-- payment_settings.timezone, the full_* flags and the funding source rate card).
drop table if exists public.source_billing_profiles;
alter table public.desktop drop constraint if exists desktop_access_is_object;
alter table public.desktop drop column if exists access;
alter table public.org drop constraint if exists org_latitude_range;
alter table public.org drop constraint if exists org_longitude_range;
alter table public.org drop constraint if exists org_time_zone_length;
alter table public.org drop column if exists time_zone;
alter table public.org drop column if exists city;
alter table public.org drop column if exists region;
alter table public.org drop column if exists country;
alter table public.org drop column if exists latitude;
alter table public.org drop column if exists longitude;
alter table public.org drop column if exists updated_at;

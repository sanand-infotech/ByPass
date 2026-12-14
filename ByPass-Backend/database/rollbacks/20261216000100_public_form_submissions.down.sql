-- Rollback for 20261216000100_public_form_submissions. The portal keeps working without the table:
-- its public-form limits fall back to the per-browser cookie and per-instance memory checks.
drop table if exists public.public_form_submissions;

-- Live in production but not in database/remote/urbroute-public-schema.sql or any migration (applied by hand).
-- Copied verbatim from production (pg_get_functiondef, read on 2026-12-13) so the e2e stack has the same
-- triggers. It runs alongside guard_driver_review() (20261211000100) and, unlike it, has no exception for
-- trusted callers: anyone who is not office staff of the row's org is treated as the driver.
-- File name starts with zz_ so it loads after driver_documents.sql, which creates the tables.

CREATE OR REPLACE FUNCTION public.guard_driver_review_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at := now();

  -- Office staff of the same org: any change. Stamp the review time when the status moves.
  if public.current_desktop_org_id() is not null
     and public.current_desktop_org_id() is not distinct from new.org_id then
    if new.review_status is distinct from old.review_status then
      new.reviewed_at := now();
    end if;
    return new;
  end if;

  -- Everyone else (the driver): identity columns never change.
  if new.org_id is distinct from old.org_id or new.driver_id is distinct from old.driver_id then
    raise exception 'Not allowed to change the owner of this record' using errcode = '42501';
  end if;
  if tg_table_name = 'driver_documents'
     and (to_jsonb(new) ->> 'kind') is distinct from (to_jsonb(old) ->> 'kind') then
    raise exception 'Not allowed to change the document type' using errcode = '42501';
  end if;

  -- Upload or replace: allowed until the office verifies it, or after it was unlocked or rejected.
  if new.review_status = 'submitted'
     and old.review_status in ('submitted', 'rejected', 'change_approved') then
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.review_note := null;
    return new;
  end if;

  -- Ask the office to unlock a verified item. Only the reason (review_note) may change with it.
  if new.review_status = 'change_requested' and old.review_status = 'verified'
     and (to_jsonb(new) - 'review_status' - 'review_note' - 'updated_at')
         = (to_jsonb(old) - 'review_status' - 'review_note' - 'updated_at') then
    return new;
  end if;

  raise exception 'Not allowed to change review status from % to %', old.review_status, new.review_status
    using errcode = '42501';
end;
$function$;

drop trigger if exists trg_guard_driver_documents on public.driver_documents;
CREATE TRIGGER trg_guard_driver_documents BEFORE UPDATE ON public.driver_documents
  FOR EACH ROW EXECUTE FUNCTION guard_driver_review_update();
drop trigger if exists trg_guard_driver_vehicle_details on public.driver_vehicle_details;
CREATE TRIGGER trg_guard_driver_vehicle_details BEFORE UPDATE ON public.driver_vehicle_details
  FOR EACH ROW EXECUTE FUNCTION guard_driver_review_update();

-- Let a driver resubmit a REJECTED document or vehicle record.
--
-- guard_driver_review() (20261211000100) allowed a driver to move a row to `submitted` only from `submitted` or
-- `change_approved`. The portal's upload routes (POST /drivers/documents, /drivers/vehicle-details) resubmit
-- any row that is not verified / change_requested, and `rejected` is a valid status (check constraint), so after
-- the office rejected an item the driver could not upload a replacement (42501). Only the transition list
-- changes; everything else in the function is identical. No existing rows are affected.
--
-- Rollback: re-run the function body from 20261211000100_rls_tenant_isolation.sql.

begin;

create or replace function public.guard_driver_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.rls_is_trusted_caller() or public.rls_is_org_staff(coalesce(old.org_id, new.org_id)) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.review_status <> 'submitted' or new.reviewed_at is not null or new.reviewed_by is not null then
      raise exception 'New submissions start as submitted' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.org_id is distinct from old.org_id or new.driver_id is distinct from old.driver_id
     or new.reviewed_at is distinct from old.reviewed_at or new.reviewed_by is distinct from old.reviewed_by then
    raise exception 'You cannot change review details' using errcode = '42501';
  end if;
  if new.review_status is distinct from old.review_status and not (
       (old.review_status in ('submitted', 'rejected', 'change_approved') and new.review_status = 'submitted')
    or (old.review_status = 'verified' and new.review_status = 'change_requested')
  ) then
    raise exception 'Only the office can set this review status' using errcode = '42501';
  end if;
  if old.review_status in ('verified', 'change_requested') and new.review_status = old.review_status
     and row(new.*) is distinct from row(old.*) then
    raise exception 'This item is locked until the office approves a change' using errcode = '42501';
  end if;
  return new;
end $$;

commit;

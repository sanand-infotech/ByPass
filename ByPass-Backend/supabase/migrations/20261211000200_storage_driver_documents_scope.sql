-- Scope the private `driver-documents` Storage bucket to the owning driver and their organisation's office.
--
-- Production storage.objects has two permissive policies: INSERT for any authenticated user and SELECT for
-- everyone (USING true, role public). With them, anyone holding the anon key that ships in the apps can list and
-- download every driver's licence and ID images, even though the bucket is marked private.
--
-- This migration adds RESTRICTIVE policies only. Restrictive policies are ANDed with the existing permissive
-- ones, so every other bucket (signatures, etc.) behaves exactly as before and no existing policy is changed.
-- Objects in driver-documents follow the portal's path layout: orgs/<org_id>/drivers/<driver_id>/<file>.png
-- Allowed: the driver in the path (same org), or office staff / org admin of the org in the path.
-- The service role bypasses RLS and is unaffected.
--
-- Rollback: database/rollbacks/20261211000200_storage_driver_documents_scope.down.sql

begin;

create or replace function public.rls_driver_document_object_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := storage.foldername(p_name);
  v_org bigint;
  v_driver bigint;
begin
  if coalesce(array_length(parts, 1), 0) < 4 or parts[1] <> 'orgs' or parts[3] <> 'drivers'
     or parts[2] !~ '^\d{1,18}$' or parts[4] !~ '^\d{1,18}$' then
    return false;
  end if;
  v_org := parts[2]::bigint;
  v_driver := parts[4]::bigint;
  return public.rls_is_org_staff(v_org)
      or (v_driver = any(public.current_user_driver_ids()) and v_org = public.current_user_org_id());
end;
$$;

revoke all on function public.rls_driver_document_object_allowed(text) from public, anon;
grant execute on function public.rls_driver_document_object_allowed(text) to authenticated, service_role;

drop policy if exists "driver_documents_bucket_anon_block" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_select" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_insert" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_update" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_delete" on storage.objects;

create policy "driver_documents_bucket_anon_block" on storage.objects
  as restrictive for all to anon
  using (bucket_id <> 'driver-documents')
  with check (bucket_id <> 'driver-documents');

create policy "driver_documents_bucket_scope_select" on storage.objects
  as restrictive for select to authenticated
  using (bucket_id <> 'driver-documents' or public.rls_driver_document_object_allowed(name));

create policy "driver_documents_bucket_scope_insert" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'driver-documents' or public.rls_driver_document_object_allowed(name));

create policy "driver_documents_bucket_scope_update" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'driver-documents' or public.rls_driver_document_object_allowed(name))
  with check (bucket_id <> 'driver-documents' or public.rls_driver_document_object_allowed(name));

create policy "driver_documents_bucket_scope_delete" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'driver-documents' or public.rls_driver_document_object_allowed(name));

commit;

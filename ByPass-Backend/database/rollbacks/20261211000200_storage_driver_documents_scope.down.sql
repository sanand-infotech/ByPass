-- Rollback for supabase/migrations/20261211000200_storage_driver_documents_scope.sql
-- Removes only the restrictive policies and helper it added; the original permissive storage policies were
-- never changed, so nothing needs recreating.
begin;
drop policy if exists "driver_documents_bucket_anon_block" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_select" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_insert" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_update" on storage.objects;
drop policy if exists "driver_documents_bucket_scope_delete" on storage.objects;
drop function if exists public.rls_driver_document_object_allowed(text);
commit;

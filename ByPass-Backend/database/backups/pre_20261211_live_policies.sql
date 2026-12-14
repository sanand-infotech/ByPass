-- Live production policies captured 2026-12-11 before RLS hardening (generated from pg_policies).
-- Restore: drop current policies on these tables, then run this file.
begin;
create policy "insert tor auth" on public.desktop as PERMISSIVE for INSERT to authenticated with check (true);
create policy "select for authenticated users" on public.desktop as PERMISSIVE for SELECT to authenticated using (true);
create policy "update to authnticated" on public.desktop as PERMISSIVE for UPDATE to authenticated using (true);
create policy driver_documents_desktop_all on public.driver_documents as PERMISSIVE for ALL to authenticated using ((org_id = current_desktop_org_id())) with check ((org_id = current_desktop_org_id()));
create policy driver_documents_driver_insert on public.driver_documents as PERMISSIVE for INSERT to authenticated with check (((driver_id = ANY (current_user_driver_ids())) AND (EXISTS ( SELECT 1
   FROM drivers d
  WHERE ((d.id = driver_documents.driver_id) AND (d.org_id = driver_documents.org_id)))) AND (review_status = 'submitted'::text) AND (reviewed_at IS NULL) AND (reviewed_by IS NULL) AND (review_note IS NULL)));
create policy driver_documents_driver_select on public.driver_documents as PERMISSIVE for SELECT to authenticated using ((driver_id = ANY (current_user_driver_ids())));
create policy driver_documents_driver_update on public.driver_documents as PERMISSIVE for UPDATE to authenticated using ((driver_id = ANY (current_user_driver_ids()))) with check ((driver_id = ANY (current_user_driver_ids())));
create policy driver_vehicle_details_desktop_all on public.driver_vehicle_details as PERMISSIVE for ALL to authenticated using ((org_id = current_desktop_org_id())) with check ((org_id = current_desktop_org_id()));
create policy driver_vehicle_details_driver_insert on public.driver_vehicle_details as PERMISSIVE for INSERT to authenticated with check (((driver_id = ANY (current_user_driver_ids())) AND (EXISTS ( SELECT 1
   FROM drivers d
  WHERE ((d.id = driver_vehicle_details.driver_id) AND (d.org_id = driver_vehicle_details.org_id)))) AND (review_status = 'submitted'::text) AND (reviewed_at IS NULL) AND (reviewed_by IS NULL) AND (review_note IS NULL)));
create policy driver_vehicle_details_driver_select on public.driver_vehicle_details as PERMISSIVE for SELECT to authenticated using ((driver_id = ANY (current_user_driver_ids())));
create policy driver_vehicle_details_driver_update on public.driver_vehicle_details as PERMISSIVE for UPDATE to authenticated using ((driver_id = ANY (current_user_driver_ids()))) with check ((driver_id = ANY (current_user_driver_ids())));
create policy "insert for auth" on public.drivers as PERMISSIVE for INSERT to authenticated with check (true);
create policy "select for authenticated users" on public.drivers as PERMISSIVE for SELECT to authenticated using (true);
create policy "update for authenticated users" on public.drivers as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.funding_sources as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable select for authenticated users only" on public.funding_sources as PERMISSIVE for SELECT to authenticated using (true);
create policy "Enable update for authenticated users only" on public.funding_sources as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.login_history as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable select for authenticated users only" on public.login_history as PERMISSIVE for SELECT to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.org as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable read access for authenticated users" on public.org as PERMISSIVE for SELECT to authenticated using (true);
create policy "insert for auth" on public.passengers as PERMISSIVE for INSERT to authenticated with check (true);
create policy "select for authenticated users" on public.passengers as PERMISSIVE for SELECT to authenticated using (true);
create policy "udatae for authenticated" on public.passengers as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.pull_in_out_history as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable select for authenticated users only" on public.pull_in_out_history as PERMISSIVE for SELECT to authenticated using (true);
create policy "Enable update for authenticated users only" on public.pull_in_out_history as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable delete for authenticated users only" on public.trip_routes as PERMISSIVE for DELETE to authenticated;
create policy "Enable insert for authenticated users only" on public.trip_routes as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable read access for all users" on public.trip_routes as PERMISSIVE for SELECT to public using (true);
create policy "Enable insert for authenticated users only" on public.trips as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable select for authenticated users only" on public.trips as PERMISSIVE for SELECT to authenticated using (true);
create policy "update to authenticated " on public.trips as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.trips_cancelled_by_users as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable select for authenticated users only" on public.trips_cancelled_by_users as PERMISSIVE for SELECT to authenticated using (true);
create policy "Enable update for authenticated users only" on public.trips_cancelled_by_users as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Enable insert for authenticated users only" on public.users as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable read access for authenticated users only" on public.users as PERMISSIVE for SELECT to authenticated using (true);
create policy "update to authenticated" on public.users as PERMISSIVE for UPDATE to authenticated using (true);
create policy "insert for authenticated" on public.vehicles as PERMISSIVE for INSERT to authenticated with check (true);
create policy "select for authenticated users" on public.vehicles as PERMISSIVE for SELECT to authenticated using (true);
create policy "update for authenticated" on public.vehicles as PERMISSIVE for UPDATE to authenticated using (true);
create policy "Authenticated: read driver documents" on storage.objects as PERMISSIVE for SELECT to authenticated using ((bucket_id = 'driver-documents'::text));
create policy "Driver: update own documents" on storage.objects as PERMISSIVE for UPDATE to authenticated using ((bucket_id = 'driver-documents'::text)) with check ((bucket_id = 'driver-documents'::text));
create policy "Driver: upload own documents" on storage.objects as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'driver-documents'::text) AND ((storage.foldername(name))[1] = 'orgs'::text) AND ((storage.foldername(name))[3] = 'drivers'::text)));
create policy "Enable insert for authenticated users only" on storage.objects as PERMISSIVE for INSERT to authenticated with check (true);
create policy "Enable read access for all users" on storage.objects as PERMISSIVE for SELECT to public using (true);
commit;

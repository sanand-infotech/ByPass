-- Rollback for supabase/migrations/20261211000100_rls_tenant_isolation.sql
-- Restores the policies that existed before the migration and removes everything it added.
-- Policy text comes from database/remote/urbroute-public-schema.sql (production dump, 2026-12-10) and, for
-- driver_documents / driver_vehicle_details, from the portal's scripts/database_migration_driver_documents.sql.
-- IMPORTANT: before applying the migration to production, a fresh read-only snapshot of live policies
-- (database/backups/pre_20261211000100_policies.json) must be compared with this file; live wins if they differ.

begin;

-- 1. Drop the policies the migration created.
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename = any (array['org', 'users', 'desktop', 'drivers', 'passengers', 'vehicles', 'funding_sources', 'trips', 'trips_cancelled_by_users', 'pull_in_out_history', 'trip_routes', 'login_history', 'driver_documents', 'driver_vehicle_details'])
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- 2. Recreate the original policies (34 from the production dump, 4 for driver documents).
CREATE POLICY "Enable delete for authenticated users only" ON "public"."trip_routes" FOR DELETE TO "authenticated";

CREATE POLICY "Enable insert for authenticated users only" ON "public"."funding_sources" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."login_history" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."org" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."pull_in_out_history" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."trip_routes" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."trips" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."trips_cancelled_by_users" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable insert for authenticated users only" ON "public"."users" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "Enable read access for all users" ON "public"."trip_routes" FOR SELECT USING (true);

CREATE POLICY "Enable read access for authenticated users" ON "public"."org" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable read access for authenticated users only" ON "public"."users" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable select for authenticated users only" ON "public"."funding_sources" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable select for authenticated users only" ON "public"."login_history" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable select for authenticated users only" ON "public"."pull_in_out_history" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable select for authenticated users only" ON "public"."trips" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable select for authenticated users only" ON "public"."trips_cancelled_by_users" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Enable update for authenticated users only" ON "public"."funding_sources" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "Enable update for authenticated users only" ON "public"."pull_in_out_history" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "Enable update for authenticated users only" ON "public"."trips_cancelled_by_users" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "insert for auth" ON "public"."drivers" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "insert for auth" ON "public"."passengers" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "insert for authenticated" ON "public"."vehicles" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "insert tor auth" ON "public"."desktop" FOR INSERT TO "authenticated" WITH CHECK (true);

CREATE POLICY "select for authenticated users" ON "public"."desktop" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "select for authenticated users" ON "public"."drivers" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "select for authenticated users" ON "public"."passengers" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "select for authenticated users" ON "public"."vehicles" FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "udatae for authenticated" ON "public"."passengers" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "update for authenticated" ON "public"."vehicles" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "update for authenticated users" ON "public"."drivers" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "update to authenticated" ON "public"."users" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "update to authenticated " ON "public"."trips" FOR UPDATE TO "authenticated" USING (true);

CREATE POLICY "update to authnticated" ON "public"."desktop" FOR UPDATE TO "authenticated" USING (true);

create policy "Driver: own documents" on public.driver_documents
  for all
  using (
    driver_id = (
      select id from drivers where uuid = auth.uid() and org_id = driver_documents.org_id
      limit 1
    )
  );

create policy "Org manager: all documents" on public.driver_documents
  for all
  using (
    org_id = (select org_id from users where uuid = auth.uid() limit 1)
    and exists (
      select 1 from desktop where uuid = auth.uid()
    )
  );

create policy "Driver: own vehicle details" on public.driver_vehicle_details
  for all
  using (
    driver_id = (
      select id from drivers where uuid = auth.uid() and org_id = driver_vehicle_details.org_id
      limit 1
    )
  );

create policy "Org manager: all vehicle details" on public.driver_vehicle_details
  for all
  using (
    org_id = (select org_id from users where uuid = auth.uid() limit 1)
    and exists (
      select 1 from desktop where uuid = auth.uid()
    )
  );

-- 3. Remove the guard triggers and their functions.
drop trigger if exists guard_users_update on public.users;
drop trigger if exists guard_drivers_update on public.drivers;
drop trigger if exists guard_trips_update on public.trips;
drop trigger if exists guard_driver_documents_review on public.driver_documents;
drop trigger if exists guard_driver_vehicle_details_review on public.driver_vehicle_details;
drop function if exists public.guard_users_update();
drop function if exists public.guard_drivers_update();
drop function if exists public.guard_trips_update();
drop function if exists public.guard_driver_review();

-- 4. Remove the helper functions (the storage migration 20261211000200 depends on rls_is_org_staff:
--    roll that one back first).
drop function if exists public.rls_is_org_staff(bigint);
drop function if exists public.rls_is_org_admin(bigint);
drop function if exists public.rls_current_user_type();
drop function if exists public.rls_current_user_id();
drop function if exists public.rls_current_passenger_ids();
drop function if exists public.rls_is_trusted_caller();

commit;

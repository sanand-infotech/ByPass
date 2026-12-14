-- storage.objects / storage.buckets policies exactly as they are in production
-- (database/remote/urbroute-storage-schema.sql, lines 2416-2428), so the local stack has the same Storage access.
create policy "Enable insert for authenticated users only" on storage.buckets for insert to authenticated with check (true);
create policy "Enable insert for authenticated users only" on storage.objects for insert to authenticated with check (true);
create policy "Enable read access for all users" on storage.buckets for select using (true);
create policy "Enable read access for all users" on storage.objects for select using (true);

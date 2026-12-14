-- Rollback for 20261209000100_pull_in_out_address.sql
-- DESTRUCTIVE: deletes every stored pull address. Run manually, only with approval,
-- after taking a backup (see docs/08-migrations-and-rollback.md). The apps keep working
-- without the column.
alter table public.pull_in_out_history drop column if exists address;

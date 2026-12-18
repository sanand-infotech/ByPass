-- Rolls back 20261228000100_mobility_quick_dispatch. Stops the dispatch job first, then removes what the migration
-- added. Queued pushes and device tokens are deleted with their tables (tokens re-register when the app opens).
-- pg_net is left installed: other features may come to rely on it, and leaving it is harmless.

select cron.unschedule('mobility-dispatch') where exists (select 1 from cron.job where jobname = 'mobility-dispatch');

drop policy if exists mobility_channels_listen on realtime.messages;

drop trigger if exists pilot_presence_broadcast on mobility.pilot_presence;
drop trigger if exists ride_requests_broadcast on mobility.ride_requests;
drop trigger if exists request_offers_broadcast on mobility.request_offers;

drop function if exists mobility.dispatch_cron();
drop function if exists mobility.push_kick();
drop view if exists mobility.request_coords;
drop function if exists mobility.nearby_pilots(double precision, double precision, smallint, mobility.request_kind);
drop function if exists mobility.can_listen(text);
drop function if exists mobility.on_presence_move();
drop function if exists mobility.on_request_change();
drop function if exists mobility.on_offer_change();
drop function if exists mobility.broadcast(text, text, jsonb);
drop function if exists mobility.finish_pushes(bigint[], jsonb, text[]);
drop function if exists mobility.claim_pushes(integer);
drop function if exists mobility.queue_push(uuid, text, text, jsonb, timestamptz);
drop function if exists mobility.remove_push_token(text);
drop function if exists mobility.register_push_token(text, text);
drop table if exists mobility.push_outbox;
drop table if exists mobility.push_tokens;

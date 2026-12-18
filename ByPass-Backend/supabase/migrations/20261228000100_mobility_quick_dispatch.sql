-- Day 9: Quick Ride dispatch loop, push notifications and live status.
--
-- * Dispatch runs in SQL every 5 seconds (pg_cron -> mobility.dispatch_cron -> the existing dispatch_tick). It never
--   depends on the push service; the portal also dispatches right after a request is created.
-- * Push: triggers queue notifications in mobility.push_outbox (new offer -> pilot; accepted, no pilot found,
--   cancelled -> the other party). When something is queued, the cron job calls the mobility-push edge function
--   through pg_net. The function's URL and shared secret live in Vault ('mobility_push_url',
--   'mobility_push_secret'); without them nothing is called and the outbox simply waits.
-- * Realtime: triggers broadcast on private channels (mobility:pilot:<id>, mobility:request:<id>); a policy on
--   realtime.messages lets only the pilot, or the parties of the request, listen. Clients can't send on them.
--
-- Additive only: new extension, tables, functions, triggers, one policy and one cron job. Nothing existing is
-- replaced. Rollback: database/rollbacks/20261228000100_mobility_quick_dispatch.down.sql

create extension if not exists pg_net with schema extensions;

-- Push tokens ---------------------------------------------------------------------------------------------
-- One row per device. A token moves to whoever signed in last on that phone.
create table mobility.push_tokens (
  token text primary key check (length(token) between 20 and 4096),
  account_id uuid not null references mobility.accounts (id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  updated_at timestamptz not null default now()
);
create index push_tokens_account on mobility.push_tokens (account_id);
alter table mobility.push_tokens enable row level security;
-- No client policies or grants: only the functions below and the service role touch it.

create function mobility.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  if p_token is null or length(p_token) not between 20 and 4096 or p_platform not in ('android', 'ios') then
    raise exception 'invalid_input';
  end if;
  insert into mobility.push_tokens (token, account_id, platform) values (p_token, v_id, p_platform)
  on conflict (token) do update set account_id = excluded.account_id, platform = excluded.platform, updated_at = now();
end $$;

-- On sign-out. Only the caller's own token can be removed.
create function mobility.remove_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from mobility.push_tokens where token = p_token and account_id = (select auth.uid());
$$;

-- Push outbox ---------------------------------------------------------------------------------------------
create table mobility.push_outbox (
  id bigint generated always as identity primary key,
  account_id uuid not null references mobility.accounts (id) on delete cascade,
  title text not null,
  body text not null,
  -- Ids only (type, request_id); never names, phone numbers or codes.
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  -- Not worth sending after this (an offer that has already expired).
  expires_at timestamptz not null default now() + interval '10 minutes',
  claimed_at timestamptz,
  sent_at timestamptz,
  error text
);
create index push_outbox_pending on mobility.push_outbox (created_at) where claimed_at is null;
alter table mobility.push_outbox enable row level security;

create function mobility.queue_push(p_account uuid, p_title text, p_body text, p_data jsonb,
  p_expires_at timestamptz default null) returns void
language sql security definer set search_path = '' as $$
  insert into mobility.push_outbox (account_id, title, body, data, expires_at)
  values (p_account, p_title, p_body, coalesce(p_data, '{}'), coalesce(p_expires_at, now() + interval '10 minutes'));
$$;

-- The push service takes up to p_limit queued messages with their device tokens. Claimed rows are not handed out
-- again, so two overlapping runs never send twice. Unclaimed rows past expiry are dropped.
create function mobility.claim_pushes(p_limit integer default 100) returns table (
  id bigint, account_id uuid, title text, body text, data jsonb, tokens text[], platforms text[]
) language plpgsql security definer set search_path = '' as $$
begin
  delete from mobility.push_outbox o where o.claimed_at is null and o.expires_at < now();
  return query
  with picked as (
    select o.id from mobility.push_outbox o
    where o.claimed_at is null
    order by o.created_at
    limit greatest(1, least(p_limit, 500))
    for update skip locked
  ), claimed as (
    update mobility.push_outbox o set claimed_at = now()
    from picked where o.id = picked.id
    returning o.id, o.account_id, o.title, o.body, o.data
  )
  select c.id, c.account_id, c.title, c.body, c.data,
         coalesce(array_agg(t.token) filter (where t.token is not null), '{}'),
         coalesce(array_agg(t.platform) filter (where t.token is not null), '{}')
  from claimed c left join mobility.push_tokens t on t.account_id = c.account_id
  group by c.id, c.account_id, c.title, c.body, c.data;
end $$;

-- After sending: what happened, and the tokens FCM says are gone (app uninstalled).
create function mobility.finish_pushes(p_sent bigint[], p_failed jsonb default '{}', p_dead_tokens text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  update mobility.push_outbox set sent_at = now() where id = any (coalesce(p_sent, '{}'));
  update mobility.push_outbox o set error = left(f.value, 300)
  from jsonb_each_text(coalesce(p_failed, '{}')) f where o.id = f.key::bigint;
  delete from mobility.push_tokens where token = any (coalesce(p_dead_tokens, '{}'));
  -- Keep a week of history.
  delete from mobility.push_outbox where created_at < now() - interval '7 days';
end $$;

-- Realtime ------------------------------------------------------------------------------------------------
-- A failed broadcast must never undo the change that caused it.
create function mobility.broadcast(p_topic text, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(p_payload, p_event, p_topic, true);
exception when others then
  raise warning 'mobility.broadcast % % failed: %', p_topic, p_event, sqlerrm;
end $$;

-- Offers: the pilot's channel hears about new and closed offers; a new offer is also pushed.
create function mobility.on_offer_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r mobility.ride_requests;
begin
  perform mobility.broadcast('mobility:pilot:' || new.pilot_id, 'offer',
    jsonb_build_object('request_id', new.request_id, 'status', new.status, 'expires_at', new.expires_at));
  if tg_op = 'INSERT' and new.status = 'pending' then
    select * into r from mobility.ride_requests x where x.id = new.request_id;
    perform mobility.queue_push(new.pilot_id,
      case when r.kind = 'parcel' then 'New parcel request' else 'New ride request' end,
      format('%s · %s km away · pickup %s', '₹' || ceil(r.fare_paise / 100.0)::integer,
        round(new.distance_m / 1000.0, 1), r.pickup_name),
      jsonb_build_object('type', 'offer', 'request_id', new.request_id),
      new.expires_at);
  end if;
  return null;
end $$;

create trigger request_offers_broadcast after insert or update of status on mobility.request_offers
for each row execute function mobility.on_offer_change();

-- Requests: both parties' channel hears every status change; the ones that matter when the app is closed are pushed.
create function mobility.on_request_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_what text := case when new.kind = 'parcel' then 'parcel' else 'ride' end;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  perform mobility.broadcast('mobility:request:' || new.id, 'status',
    jsonb_build_object('request_id', new.id, 'status', new.status, 'pilot_id', new.pilot_id));
  if tg_op <> 'UPDATE' then return null; end if;

  if new.status = 'accepted' then
    perform mobility.queue_push(new.requester_id, 'Pilot on the way',
      format('Your %s is confirmed. Open ByPass to see your pilot.', v_what),
      jsonb_build_object('type', 'request', 'request_id', new.id));
  elsif new.status = 'arrived_pickup' then
    perform mobility.queue_push(new.requester_id, 'Your pilot has arrived',
      'Meet your pilot at the pickup point and share your code.',
      jsonb_build_object('type', 'request', 'request_id', new.id));
  elsif new.status = 'expired' then
    perform mobility.queue_push(new.requester_id, 'No pilot found',
      format('No pilot nearby took your %s. Please try again in a few minutes.', v_what),
      jsonb_build_object('type', 'request', 'request_id', new.id));
  elsif new.status = 'cancelled' and new.cancelled_by = 'pilot' then
    perform mobility.queue_push(new.requester_id, format('Your %s was cancelled', v_what),
      'The pilot cancelled. You can request again.', jsonb_build_object('type', 'request', 'request_id', new.id));
  elsif new.status = 'cancelled' and new.cancelled_by = 'passenger' and new.pilot_id is not null then
    perform mobility.queue_push(new.pilot_id, format('The %s was cancelled', v_what),
      'The passenger cancelled. You are back online for new requests.',
      jsonb_build_object('type', 'request', 'request_id', new.id));
  elsif new.status = 'cancelled' and new.cancelled_by = 'admin' then
    perform mobility.queue_push(new.requester_id, format('Your %s was cancelled', v_what),
      'ByPass support cancelled this trip.', jsonb_build_object('type', 'request', 'request_id', new.id));
    if new.pilot_id is not null then
      perform mobility.queue_push(new.pilot_id, format('The %s was cancelled', v_what),
        'ByPass support cancelled this trip.', jsonb_build_object('type', 'request', 'request_id', new.id));
    end if;
  end if;
  return null;
end $$;

create trigger ride_requests_broadcast after insert or update of status on mobility.ride_requests
for each row execute function mobility.on_request_change();

-- The pilot's position, on the channel of the request they're on (not while searching or offline).
create function mobility.on_presence_move() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_request bigint;
begin
  if new.state <> 'on_trip' or new.point is null or new.point is not distinct from old.point then return null; end if;
  select r.id into v_request from mobility.ride_requests r
  where r.pilot_id = new.account_id and r.status in ('accepted', 'arrived_pickup', 'in_progress', 'arrived_drop');
  if v_request is null then return null; end if;
  perform mobility.broadcast('mobility:request:' || v_request, 'position', jsonb_build_object(
    'lat', extensions.st_y(new.point::extensions.geometry), 'lng', extensions.st_x(new.point::extensions.geometry),
    'heading', new.heading, 'speed_kmh', new.speed_kmh, 'updated_at', new.updated_at));
  return null;
end $$;

create trigger pilot_presence_broadcast after update of point on mobility.pilot_presence
for each row execute function mobility.on_presence_move();

-- Who may listen. Nobody gets an insert policy, so clients can't send on these channels.
create function mobility.can_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_topic = 'mobility:pilot:' || (select auth.uid())::text then true
    when p_topic ~ '^mobility:request:[0-9]{1,18}$' then mobility.is_request_party(split_part(p_topic, ':', 3)::bigint)
    else false
  end;
$$;

create policy mobility_channels_listen on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and mobility.can_listen((select realtime.topic())));

-- Estimates and request views -----------------------------------------------------------------------------
-- How many pilots could take a request here right now, per vehicle type, and the nearest one's distance.
-- Counts only, never who or exactly where. Service role only (the portal's estimate).
create function mobility.nearby_pilots(p_lat double precision, p_lng double precision, p_city smallint,
  p_kind mobility.request_kind default 'ride')
returns table (vehicle_type mobility.vehicle_type, pilots integer, nearest_m integer)
language sql stable security definer set search_path = '' as $$
  with cfg as (
    select coalesce(ds.max_radius_m, 6000) as radius, coalesce(ds.stale_after_s, 30) as stale
    from (select 1) one left join mobility.dispatch_settings ds on ds.city_id = p_city
  ), here as (select mobility.make_point(p_lat, p_lng) as pt)
  select v.vehicle_type, count(*)::integer, min(extensions.st_distance(p.point, here.pt))::integer
  from mobility.pilot_presence p
  cross join cfg cross join here
  join mobility.pilot_profiles pp on pp.account_id = p.account_id and pp.verification = 'approved'
  join mobility.account_roles ar on ar.account_id = p.account_id and ar.role = 'pilot' and ar.status = 'active'
  join mobility.accounts a on a.id = p.account_id and a.status = 'active'
  join mobility.pilot_vehicles v on v.id = pp.active_vehicle_id and v.status = 'approved'
  where p.state = 'online'
    and p.updated_at > now() - make_interval(secs => cfg.stale)
    and p.account_id is distinct from (select auth.uid())
    and case when p_kind = 'parcel' then pp.parcels_enabled and v.parcel_capable else pp.quick_ride_enabled end
    and extensions.st_dwithin(p.point, here.pt, cfg.radius)
  group by v.vehicle_type;
$$;

-- Plain coordinates of a request's points (PostgREST returns geography as binary). RLS of ride_requests applies.
create view mobility.request_coords with (security_invoker = true) as
  select r.id,
         extensions.st_y(r.pickup_point::extensions.geometry) as pickup_lat,
         extensions.st_x(r.pickup_point::extensions.geometry) as pickup_lng,
         extensions.st_y(r.drop_point::extensions.geometry) as drop_lat,
         extensions.st_x(r.drop_point::extensions.geometry) as drop_lng
  from mobility.ride_requests r;

-- Dispatch job --------------------------------------------------------------------------------------------
create function mobility.push_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from mobility.push_outbox o where o.claimed_at is null and o.expires_at > now()) then return; end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'mobility_push_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'mobility_push_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000);
end $$;

create function mobility.dispatch_cron() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform mobility.dispatch_tick();
  perform mobility.push_kick();
end $$;

select cron.schedule('mobility-dispatch', '5 seconds', 'select mobility.dispatch_cron()');

-- Grants ----------------------------------------------------------------------------------------------------
revoke all on mobility.push_tokens, mobility.push_outbox from anon, authenticated;
revoke all on function
  mobility.register_push_token(text, text), mobility.remove_push_token(text),
  mobility.queue_push(uuid, text, text, jsonb, timestamptz), mobility.claim_pushes(integer),
  mobility.finish_pushes(bigint[], jsonb, text[]), mobility.broadcast(text, text, jsonb),
  mobility.on_offer_change(), mobility.on_request_change(), mobility.on_presence_move(),
  mobility.can_listen(text), mobility.nearby_pilots(double precision, double precision, smallint, mobility.request_kind),
  mobility.push_kick(), mobility.dispatch_cron()
from public, anon, authenticated;
grant all on mobility.push_tokens, mobility.push_outbox to service_role;
grant execute on function
  mobility.register_push_token(text, text), mobility.remove_push_token(text),
  mobility.queue_push(uuid, text, text, jsonb, timestamptz), mobility.claim_pushes(integer),
  mobility.finish_pushes(bigint[], jsonb, text[]), mobility.broadcast(text, text, jsonb),
  mobility.can_listen(text), mobility.nearby_pilots(double precision, double precision, smallint, mobility.request_kind),
  mobility.push_kick(), mobility.dispatch_cron()
to service_role;
grant execute on function mobility.register_push_token(text, text), mobility.remove_push_token(text),
  mobility.can_listen(text) to authenticated;
revoke all on mobility.request_coords from public, anon;
grant select on mobility.request_coords to authenticated, service_role;

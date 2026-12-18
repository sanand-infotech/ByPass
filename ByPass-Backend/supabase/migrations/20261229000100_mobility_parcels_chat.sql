-- Day 11: parcels and trip chat.
--
-- 1. Bucket `mobility-trips` (private): parcel pickup and delivery photos at requests/<request id>/…. The portal
--    signs one-time uploads after checking the caller is the assigned pilot; nobody reads it without a signed URL.
-- 2. mobility.track_parcel(token): what the receiver's tracking link shows (status, pilot first name, vehicle,
--    live position while active), for 24 hours after the trip ends. Service role only (the portal rate-limits it).
-- 3. Chat: every new trip message is broadcast on `mobility:thread:<id>` and pushed to the other participants.
--    mobility.can_listen() now also allows thread topics to participants. View trip_message_points gives the
--    lat/lng of location messages.
-- Additive only: no table or column is dropped or changed. Rollback: database/rollbacks/20261229000100_*.down.sql

-- 1. Photos -------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mobility-trips', 'mobility-trips', false, 10485760, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- 2. Receiver tracking ------------------------------------------------------------------------------------
create or replace function mobility.track_parcel(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r mobility.ride_requests;
  pd mobility.parcel_details;
  v_pilot jsonb;
  v_position jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select x.* into r
  from mobility.trip_secrets t
  join mobility.ride_requests x on x.id = t.request_id
  where t.kind = 'tracking_token' and t.secret_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and x.kind = 'parcel';
  if not found then return null; end if;
  if coalesce(r.completed_at, r.cancelled_at, now()) < now() - interval '24 hours' then return null; end if;
  select * into pd from mobility.parcel_details where request_id = r.id;

  if r.pilot_id is not null then
    select jsonb_build_object(
      'name', split_part(a.name, ' ', 1),
      'vehicle', (select jsonb_build_object('type', v.vehicle_type, 'make', v.make, 'model', v.model, 'colour', v.colour, 'registration', v.registration)
                  from mobility.pilot_vehicles v where v.id = r.vehicle_id))
    into v_pilot
    from mobility.accounts a where a.id = r.pilot_id;
  end if;
  if r.status in ('accepted', 'arrived_pickup', 'in_progress', 'arrived_drop') then
    select jsonb_build_object('lat', extensions.st_y(p.point::extensions.geometry), 'lng', extensions.st_x(p.point::extensions.geometry),
      'heading', p.heading, 'updated_at', p.updated_at)
    into v_position
    from mobility.pilot_presence p where p.account_id = r.pilot_id and p.point is not null;
  end if;

  return jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'pickup_name', r.pickup_name,
    'drop_name', r.drop_name,
    'receiver_name', split_part(pd.receiver_name, ' ', 1),
    'size', pd.size,
    'created_at', r.created_at,
    'accepted_at', r.accepted_at,
    'started_at', r.started_at,
    'arrived_drop_at', r.arrived_drop_at,
    'completed_at', r.completed_at,
    'cancelled_at', r.cancelled_at,
    'pilot', v_pilot,
    'pilot_position', v_position);
end $$;

revoke all on function mobility.track_parcel(text) from public, anon, authenticated;
grant execute on function mobility.track_parcel(text) to service_role;

-- 3. Chat -------------------------------------------------------------------------------------------------
create or replace function mobility.on_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t mobility.chat_threads;
  v_name text;
  v_body text;
  p record;
begin
  select * into t from mobility.chat_threads x where x.id = new.thread_id;
  perform mobility.broadcast('mobility:thread:' || new.thread_id, 'message', jsonb_build_object(
    'id', new.id, 'sender_id', new.sender_id, 'kind', new.kind, 'body', new.body, 'created_at', new.created_at));

  select split_part(coalesce(cp.display_name, 'ByPass'), ' ', 1) into v_name
  from mobility.chat_participants cp where cp.thread_id = new.thread_id and cp.account_id = new.sender_id;
  v_body := case new.kind
    when 'location' then 'Shared a location'
    when 'voice' then 'Sent a voice message'
    else left(coalesce(new.body, ''), 140)
  end;
  for p in
    select cp.account_id from mobility.chat_participants cp
    where cp.thread_id = new.thread_id and cp.account_id <> new.sender_id
  loop
    perform mobility.queue_push(p.account_id, coalesce(v_name, 'ByPass'), v_body,
      jsonb_build_object('type', 'message', 'thread_id', new.thread_id,
        case when t.kind = 'request' then 'request_id' else 'ride_id' end, t.ref_id),
      now() + interval '10 minutes');
  end loop;
  return null;
end $$;

drop trigger if exists trip_messages_notify on mobility.trip_messages;
create trigger trip_messages_notify
  after insert on mobility.trip_messages
  for each row execute function mobility.on_message_insert();

create or replace function mobility.can_listen(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_topic = 'mobility:pilot:' || (select auth.uid())::text then true
    when p_topic ~ '^mobility:request:[0-9]{1,18}$' then mobility.is_request_party(split_part(p_topic, ':', 3)::bigint)
    when p_topic ~ '^mobility:thread:[0-9]{1,18}$' then mobility.is_participant(split_part(p_topic, ':', 3)::bigint)
    else false
  end;
$$;

revoke all on function mobility.on_message_insert() from public, anon, authenticated;

-- Where a "location" message points. security_invoker: trip_messages RLS (participants only) still applies.
create or replace view mobility.trip_message_points with (security_invoker = true) as
  select m.id, extensions.st_y(m.point::extensions.geometry) as lat, extensions.st_x(m.point::extensions.geometry) as lng
  from mobility.trip_messages m
  where m.point is not null;
grant select on mobility.trip_message_points to authenticated, service_role;

-- Mobility module, part 4: every state change, as security-definer functions. Each one checks the caller,
-- locks the row, checks the current state and writes the audit log. Design: docs/mobility-design.md.
-- Errors are raised with the API error code as the message (e.g. 'invalid_state'). Code checks never raise
-- on a wrong code: they return {ok:false,...} so the attempt counter is kept (a raise would roll it back).
-- Rollback: database/rollbacks/20261225000400_mobility_functions.down.sql

-- Internal helpers ---------------------------------------------------------------------------------------
create function mobility.make_point(p_lat double precision, p_lng double precision) returns extensions.geography
language plpgsql immutable set search_path = '' as $$
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_point';
  end if;
  return extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
end $$;

create function mobility.require_account() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  v_status mobility.account_status;
begin
  if v_id is null then raise exception 'not_signed_in'; end if;
  select a.status into v_status from mobility.accounts a where a.id = v_id;
  if not found then raise exception 'onboarding_required'; end if;
  if v_status <> 'active' then raise exception 'account_suspended'; end if;
  return v_id;
end $$;

create function mobility.require_role(p_role mobility.mobility_role) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  if not mobility.has_role(p_role) then raise exception 'role_required' using detail = p_role::text; end if;
  return v_id;
end $$;

create function mobility.require_approved_pilot() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  if not exists (select 1 from mobility.pilot_profiles p where p.account_id = v_id) then
    raise exception 'role_required' using detail = 'pilot';
  end if;
  if not exists (select 1 from mobility.pilot_profiles p where p.account_id = v_id and p.verification = 'approved') then
    raise exception 'pilot_not_approved';
  end if;
  -- Approved but suspended by Super Admin.
  if not mobility.has_role('pilot') then raise exception 'role_required' using detail = 'pilot'; end if;
  return v_id;
end $$;

-- A fresh 4-digit code (or, for tracking, a long token); only its hash is stored. Returns the plain value once.
create function mobility.new_secret(p_request_id bigint, p_booking_id bigint, p_kind mobility.secret_kind)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_bytes bytea;
  v_plain text;
  v_hash text;
begin
  if p_kind = 'tracking_token' then
    v_plain := encode(extensions.gen_random_bytes(24), 'hex');
    v_hash := encode(extensions.digest(v_plain, 'sha256'), 'hex');
  else
    v_bytes := extensions.gen_random_bytes(2);
    v_plain := lpad(((get_byte(v_bytes, 0) * 256 + get_byte(v_bytes, 1)) % 10000)::text, 4, '0');
    v_hash := extensions.crypt(v_plain, extensions.gen_salt('bf', 6));
  end if;
  if p_request_id is not null then
    insert into mobility.trip_secrets (request_id, kind, secret_hash) values (p_request_id, p_kind, v_hash)
    on conflict (request_id, kind) where request_id is not null
    do update set secret_hash = excluded.secret_hash, attempts = 0, locked_at = null, used_at = null,
                  resets = mobility.trip_secrets.resets + 1;
  else
    insert into mobility.trip_secrets (booking_id, kind, secret_hash) values (p_booking_id, p_kind, v_hash)
    on conflict (booking_id, kind) where booking_id is not null
    do update set secret_hash = excluded.secret_hash, attempts = 0, locked_at = null, used_at = null,
                  resets = mobility.trip_secrets.resets + 1;
  end if;
  return v_plain;
end $$;

-- Checks a code. 5 wrong tries lock it. Never raises on a wrong code (see the header).
create function mobility.check_code(p_request_id bigint, p_booking_id bigint, p_kind mobility.secret_kind, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s mobility.trip_secrets;
  v_ok boolean;
begin
  select * into s from mobility.trip_secrets t
  where t.kind = p_kind
    and ((p_request_id is not null and t.request_id = p_request_id) or (p_booking_id is not null and t.booking_id = p_booking_id))
  for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'otp_missing'); end if;
  if s.locked_at is not null then return jsonb_build_object('ok', false, 'error', 'otp_locked'); end if;

  v_ok := coalesce(p_code, '') ~ '^[0-9]{4}$' and s.secret_hash = extensions.crypt(p_code, s.secret_hash);
  if v_ok then
    update mobility.trip_secrets set used_at = now() where id = s.id;
    perform mobility.audit('code_ok', 'trip_secret', s.id::text, jsonb_build_object('kind', p_kind));
    return jsonb_build_object('ok', true);
  end if;

  update mobility.trip_secrets
  set attempts = attempts + 1, locked_at = case when attempts + 1 >= 5 then now() end
  where id = s.id;
  perform mobility.audit('code_wrong', 'trip_secret', s.id::text,
    jsonb_build_object('kind', p_kind, 'attempt', s.attempts + 1));
  if s.attempts + 1 >= 5 then return jsonb_build_object('ok', false, 'error', 'otp_locked'); end if;
  return jsonb_build_object('ok', false, 'error', 'otp_incorrect', 'attempts_left', 5 - (s.attempts + 1));
end $$;

create function mobility.ensure_thread(p_kind mobility.thread_kind, p_ref_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into mobility.chat_threads (kind, ref_id) values (p_kind, p_ref_id)
  on conflict (kind, ref_id) do nothing returning id into v_id;
  if v_id is null then
    select t.id into v_id from mobility.chat_threads t where t.kind = p_kind and t.ref_id = p_ref_id;
  end if;
  return v_id;
end $$;

create function mobility.add_participant(p_thread_id bigint, p_account uuid, p_role mobility.participant_role)
returns void language sql security definer set search_path = '' as $$
  insert into mobility.chat_participants (thread_id, account_id, role, display_name)
  select p_thread_id, p_account, p_role, coalesce((select a.name from mobility.accounts a where a.id = p_account), 'ByPass user')
  on conflict (thread_id, account_id) do nothing;
$$;

create function mobility.close_thread(p_kind mobility.thread_kind, p_ref_id bigint) returns void
language sql security definer set search_path = '' as $$
  update mobility.chat_threads set closed_at = now() + interval '24 hours'
  where kind = p_kind and ref_id = p_ref_id and closed_at is null;
$$;

create function mobility.set_presence(p_pilot uuid, p_state mobility.presence_state) returns void
language sql security definer set search_path = '' as $$
  update mobility.pilot_presence set state = p_state, updated_at = now() where account_id = p_pilot;
$$;

-- Accounts ----------------------------------------------------------------------------------------------
create function mobility.onboard(
  p_name text, p_mobile text, p_city_id smallint, p_emergency_name text, p_emergency_phone text,
  p_roles mobility.mobility_role[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  v_role mobility.mobility_role;
begin
  if v_id is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from mobility.accounts a where a.id = v_id) then raise exception 'already_onboarded'; end if;
  if p_roles is null or cardinality(p_roles) = 0 then raise exception 'role_required'; end if;
  if p_city_id is not null and not exists (select 1 from mobility.cities c where c.id = p_city_id and c.active) then
    raise exception 'invalid_city';
  end if;

  insert into mobility.accounts (id, name, email, mobile, city_id, emergency_name, emergency_phone)
  values (v_id, btrim(p_name), (select u.email from auth.users u where u.id = v_id), p_mobile, p_city_id,
          nullif(btrim(p_emergency_name), ''), nullif(btrim(p_emergency_phone), ''));

  foreach v_role in array p_roles loop
    perform mobility.add_role_for(v_id, v_role);
  end loop;
  perform mobility.audit('onboard', 'account', v_id::text, jsonb_build_object('roles', p_roles));
  return v_id;
end $$;

-- Passenger is active at once; pilot waits for Super Admin approval.
create function mobility.add_role_for(p_account uuid, p_role mobility.mobility_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into mobility.account_roles (account_id, role, status)
  values (p_account, p_role, case when p_role = 'passenger' then 'active' else 'pending' end::mobility.role_status)
  on conflict (account_id, role) do nothing;
  if p_role = 'pilot' then
    insert into mobility.pilot_profiles (account_id, city_id)
    values (p_account, (select a.city_id from mobility.accounts a where a.id = p_account))
    on conflict (account_id) do nothing;
    insert into mobility.pilot_presence (account_id) values (p_account) on conflict (account_id) do nothing;
  end if;
end $$;

create function mobility.add_role(p_role mobility.mobility_role) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  perform mobility.add_role_for(v_id, p_role);
  perform mobility.audit('add_role', 'account', v_id::text, jsonb_build_object('role', p_role));
end $$;

create function mobility.update_profile(
  p_name text default null, p_mobile text default null, p_city_id smallint default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_photo_path text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  if p_city_id is not null and not exists (select 1 from mobility.cities c where c.id = p_city_id and c.active) then
    raise exception 'invalid_city';
  end if;
  if p_photo_path is not null and p_photo_path not like v_id::text || '/%' then raise exception 'invalid_path'; end if;
  update mobility.accounts set
    name = coalesce(nullif(btrim(p_name), ''), name),
    mobile = coalesce(p_mobile, mobile),
    city_id = coalesce(p_city_id, city_id),
    emergency_name = coalesce(nullif(btrim(p_emergency_name), ''), emergency_name),
    emergency_phone = coalesce(nullif(btrim(p_emergency_phone), ''), emergency_phone),
    photo_path = coalesce(p_photo_path, photo_path)
  where id = v_id;
end $$;

-- Pilot onboarding --------------------------------------------------------------------------------------
create function mobility.pilot_save_onboarding(
  p_licence_number text, p_licence_expiry date, p_vehicle_type mobility.vehicle_type, p_make text, p_model text,
  p_colour text, p_registration text, p_seats smallint, p_parcel_capable boolean default true
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  p mobility.pilot_profiles;
  v_vehicle bigint;
  v_reg text := upper(regexp_replace(coalesce(p_registration, ''), '[^A-Za-z0-9]', '', 'g'));
  v_max_seats smallint;
begin
  select * into p from mobility.pilot_profiles pp where pp.account_id = v_id for update;
  if not found then raise exception 'role_required' using detail = 'pilot'; end if;
  if p.verification not in ('draft', 'rejected') then raise exception 'invalid_state'; end if;
  if p_licence_expiry is null or p_licence_expiry <= current_date then raise exception 'licence_expired'; end if;
  v_max_seats := case p_vehicle_type when 'bike' then 1 when 'auto' then 3 else 7 end;
  if p_seats is null or p_seats > v_max_seats then
    raise exception 'invalid_seats';
  end if;

  update mobility.pilot_profiles set
    licence_number = upper(regexp_replace(p_licence_number, '\s', '', 'g')),
    licence_expiry = p_licence_expiry
  where account_id = v_id;

  select v.id into v_vehicle from mobility.pilot_vehicles v where v.id = p.active_vehicle_id and v.status <> 'approved';
  if v_vehicle is null then
    insert into mobility.pilot_vehicles (pilot_id, vehicle_type, make, model, colour, registration, seats, parcel_capable)
    values (v_id, p_vehicle_type, btrim(p_make), btrim(p_model), btrim(p_colour), v_reg, p_seats, coalesce(p_parcel_capable, true))
    returning id into v_vehicle;
    update mobility.pilot_profiles set active_vehicle_id = v_vehicle where account_id = v_id;
  else
    update mobility.pilot_vehicles set vehicle_type = p_vehicle_type, make = btrim(p_make), model = btrim(p_model),
      colour = btrim(p_colour), registration = v_reg, seats = p_seats,
      parcel_capable = coalesce(p_parcel_capable, true), status = 'pending'
    where id = v_vehicle;
  end if;
  return v_vehicle;
end $$;

create function mobility.pilot_add_document(
  p_kind mobility.document_kind, p_storage_path text, p_vehicle_id bigint default null, p_expires_on date default null
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  v_doc bigint;
begin
  if not exists (select 1 from mobility.pilot_profiles p where p.account_id = v_id) then
    raise exception 'role_required' using detail = 'pilot';
  end if;
  if p_storage_path is null or p_storage_path not like v_id::text || '/%' then raise exception 'invalid_path'; end if;
  if p_vehicle_id is not null and not exists (
    select 1 from mobility.pilot_vehicles v where v.id = p_vehicle_id and v.pilot_id = v_id) then
    raise exception 'not_found';
  end if;
  -- Replaces an earlier upload of the same kind that wasn't approved.
  delete from mobility.pilot_documents d
  where d.pilot_id = v_id and d.kind = p_kind and d.vehicle_id is not distinct from p_vehicle_id and d.status <> 'approved';
  insert into mobility.pilot_documents (pilot_id, vehicle_id, kind, storage_path, expires_on)
  values (v_id, p_vehicle_id, p_kind, p_storage_path, p_expires_on) returning id into v_doc;
  return v_doc;
end $$;

create function mobility.pilot_submit() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  p mobility.pilot_profiles;
  v_missing text[];
begin
  select * into p from mobility.pilot_profiles pp where pp.account_id = v_id for update;
  if not found then raise exception 'role_required' using detail = 'pilot'; end if;
  if p.verification not in ('draft', 'rejected') then raise exception 'invalid_state'; end if;
  if p.licence_number is null or p.active_vehicle_id is null then raise exception 'incomplete' using detail = 'licence, vehicle'; end if;

  select array_agg(k) into v_missing from unnest(array['driving_licence', 'photo', 'vehicle_rc', 'insurance']::mobility.document_kind[]) k
  where not exists (
    select 1 from mobility.pilot_documents d
    where d.pilot_id = v_id and d.kind = k and d.status <> 'rejected'
      and (k in ('driving_licence', 'photo') or d.vehicle_id = p.active_vehicle_id)
  );
  if v_missing is not null then raise exception 'incomplete' using detail = array_to_string(v_missing, ', '); end if;

  update mobility.pilot_profiles set verification = 'submitted', rejection_reason = null where account_id = v_id;
  perform mobility.audit('pilot_submit', 'pilot', v_id::text);
end $$;

-- Super Admin (called by the platform API with the service role; p_admin is the signed-in admin) ----------
create function mobility.admin_review_pilot(p_admin uuid, p_pilot uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare p mobility.pilot_profiles;
begin
  select * into p from mobility.pilot_profiles pp where pp.account_id = p_pilot for update;
  if not found then raise exception 'not_found'; end if;
  if p.verification <> 'submitted' then raise exception 'invalid_state'; end if;
  if p_approve then
    update mobility.pilot_profiles set verification = 'approved', rejection_reason = null,
      reviewed_by = p_admin, reviewed_at = now() where account_id = p_pilot;
    update mobility.pilot_vehicles set status = 'approved' where id = p.active_vehicle_id;
    update mobility.pilot_documents set status = 'approved', reviewed_by = p_admin, reviewed_at = now()
      where pilot_id = p_pilot and status = 'pending';
    update mobility.account_roles set status = 'active' where account_id = p_pilot and role = 'pilot' and status = 'pending';
  else
    if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
    update mobility.pilot_profiles set verification = 'rejected', rejection_reason = p_reason,
      reviewed_by = p_admin, reviewed_at = now() where account_id = p_pilot;
  end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', case when p_approve then 'pilot_approve' else 'pilot_reject' end, 'pilot', p_pilot::text,
          jsonb_build_object('reason', p_reason));
end $$;

create function mobility.admin_review_document(p_admin uuid, p_document_id bigint, p_status mobility.review_status, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update mobility.pilot_documents set status = p_status, review_note = p_note, reviewed_by = p_admin, reviewed_at = now()
  where id = p_document_id;
  if not found then raise exception 'not_found'; end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'document_review', 'pilot_document', p_document_id::text,
          jsonb_build_object('status', p_status, 'note', p_note));
end $$;

create function mobility.admin_set_role_status(p_admin uuid, p_account uuid, p_role mobility.mobility_role,
  p_status mobility.role_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update mobility.account_roles set status = p_status, suspended_reason = case when p_status = 'suspended' then p_reason end
  where account_id = p_account and role = p_role;
  if not found then raise exception 'not_found'; end if;
  if p_role = 'pilot' and p_status = 'suspended' then
    update mobility.pilot_presence set state = 'offline', updated_at = now() where account_id = p_account and state = 'online';
  end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'role_status', 'account', p_account::text,
          jsonb_build_object('role', p_role, 'status', p_status, 'reason', p_reason));
end $$;

-- Pilot availability and location -----------------------------------------------------------------------
create function mobility.set_availability(
  p_online boolean default null, p_quick_ride boolean default null, p_parcels boolean default null, p_vehicle_id bigint default null
) returns mobility.presence_state language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  v_state mobility.presence_state;
begin
  if p_vehicle_id is not null then
    if not exists (select 1 from mobility.pilot_vehicles v where v.id = p_vehicle_id and v.pilot_id = v_id and v.status = 'approved') then
      raise exception 'vehicle_not_approved';
    end if;
    update mobility.pilot_profiles set active_vehicle_id = p_vehicle_id where account_id = v_id;
  end if;
  update mobility.pilot_profiles set
    quick_ride_enabled = coalesce(p_quick_ride, quick_ride_enabled),
    parcels_enabled = coalesce(p_parcels, parcels_enabled)
  where account_id = v_id;

  select pr.state into v_state from mobility.pilot_presence pr where pr.account_id = v_id for update;
  if p_online is true and v_state = 'offline' then
    if not exists (
      select 1 from mobility.pilot_profiles p join mobility.pilot_vehicles v on v.id = p.active_vehicle_id
      where p.account_id = v_id and v.status = 'approved') then
      raise exception 'vehicle_not_approved';
    end if;
    v_state := 'online';
  elsif p_online is false and v_state = 'online' then
    v_state := 'offline';
  elsif p_online is false and v_state = 'on_trip' then
    raise exception 'invalid_state' using detail = 'Finish the current trip first.';
  end if;
  update mobility.pilot_presence set state = v_state, updated_at = now() where account_id = v_id;
  return v_state;
end $$;

-- Called every few seconds by the pilot app, straight to Supabase. Ignored if called again within 2 seconds.
create function mobility.ping(p_lat double precision, p_lng double precision, p_heading smallint default null,
  p_speed_kmh numeric default null, p_accuracy_m numeric default null)
returns mobility.presence_state language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  pr mobility.pilot_presence;
  v_point extensions.geography := mobility.make_point(p_lat, p_lng);
  v_request bigint;
  v_ride bigint;
begin
  if v_id is null then raise exception 'not_signed_in'; end if;
  select * into pr from mobility.pilot_presence p where p.account_id = v_id for update;
  if not found then raise exception 'role_required' using detail = 'pilot'; end if;
  if pr.state = 'offline' then return pr.state; end if;
  if pr.point is not null and pr.updated_at > now() - interval '2 seconds' then return pr.state; end if;

  update mobility.pilot_presence set point = v_point, heading = p_heading, speed_kmh = p_speed_kmh,
    accuracy_m = p_accuracy_m, updated_at = now()
  where account_id = v_id;

  if pr.state = 'on_trip' then
    select r.id into v_request from mobility.ride_requests r
    where r.pilot_id = v_id and r.status in ('accepted', 'arrived_pickup', 'in_progress', 'arrived_drop');
    if v_request is null then
      select s.id into v_ride from mobility.scheduled_rides s where s.pilot_id = v_id and s.status = 'started' limit 1;
    end if;
    if v_request is not null or v_ride is not null then
      insert into mobility.trip_positions (request_id, ride_id, pilot_id, point, speed_kmh, heading)
      values (v_request, v_ride, v_id, v_point, p_speed_kmh, p_heading);
    end if;
  end if;
  return pr.state;
end $$;

-- Shared rides ------------------------------------------------------------------------------------------
create function mobility.publish_ride(p_quote_id uuid, p_depart_at timestamptz, p_seats smallint,
  p_price_per_seat_paise integer, p_notes text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  q mobility.fare_quotes;
  v mobility.pilot_vehicles;
  v_ride bigint;
begin
  select * into q from mobility.fare_quotes f where f.id = p_quote_id and f.account_id = v_id for update;
  if not found or q.service <> 'shared' then raise exception 'not_found'; end if;
  if q.used_at is not null or q.expires_at < now() then raise exception 'quote_expired'; end if;
  select vv.* into v from mobility.pilot_profiles p join mobility.pilot_vehicles vv on vv.id = p.active_vehicle_id
  where p.account_id = v_id and vv.status = 'approved';
  if not found then raise exception 'vehicle_not_approved'; end if;
  if p_seats is null or p_seats < 1 or p_seats > v.seats then raise exception 'invalid_seats'; end if;
  if p_depart_at < now() + interval '15 minutes' then raise exception 'invalid_time'; end if;
  if p_price_per_seat_paise is null or p_price_per_seat_paise < 1000
     or p_price_per_seat_paise > (q.fares ->> 'cap_paise')::integer then
    raise exception 'invalid_price';
  end if;

  insert into mobility.scheduled_rides (pilot_id, vehicle_id, city_id, from_name, from_point, to_name, to_point,
    depart_at, eta_at, route_km, route_min, route_polyline, seats_total, price_per_seat_paise, notes)
  values (v_id, v.id, q.city_id, q.pickup_name, q.pickup_point, q.drop_name, q.drop_point,
    p_depart_at, p_depart_at + make_interval(mins => q.route_min), q.route_km, q.route_min, q.route_polyline,
    p_seats, p_price_per_seat_paise, nullif(btrim(p_notes), ''))
  returning id into v_ride;
  update mobility.fare_quotes set used_at = now() where id = q.id;
  perform mobility.add_participant(mobility.ensure_thread('scheduled_ride', v_ride), v_id, 'pilot');
  perform mobility.audit('ride_publish', 'scheduled_ride', v_ride::text);
  return v_ride;
end $$;

-- Atomic: the ride row is locked, so two passengers can never both get the last seat.
create function mobility.book_seats(p_ride_id bigint, p_seats smallint, p_payment_method mobility.pay_method default 'cash')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_role('passenger');
  s mobility.scheduled_rides;
  v_booking bigint;
  v_code text;
begin
  select * into s from mobility.scheduled_rides r where r.id = p_ride_id for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'open' or s.depart_at <= now() then raise exception 'invalid_state'; end if;
  if s.pilot_id = v_id then raise exception 'invalid_state' using detail = 'You are the pilot of this ride.'; end if;
  if p_seats is null or p_seats < 1 or p_seats > 4 then raise exception 'invalid_seats'; end if;
  if s.seats_total - s.seats_booked < p_seats then raise exception 'seats_unavailable'; end if;
  if exists (select 1 from mobility.ride_bookings b where b.ride_id = p_ride_id and b.passenger_id = v_id
             and b.status in ('confirmed', 'picked_up')) then
    raise exception 'already_booked';
  end if;

  insert into mobility.ride_bookings (ride_id, passenger_id, seats, fare_paise, payment_method)
  values (p_ride_id, v_id, p_seats, p_seats * s.price_per_seat_paise, coalesce(p_payment_method, 'cash'))
  returning id into v_booking;
  update mobility.scheduled_rides set seats_booked = seats_booked + p_seats where id = p_ride_id;
  v_code := mobility.new_secret(null, v_booking, 'pickup_otp');
  perform mobility.add_participant(mobility.ensure_thread('scheduled_ride', p_ride_id), v_id, 'passenger');
  perform mobility.audit('booking_create', 'ride_booking', v_booking::text, jsonb_build_object('seats', p_seats));
  return jsonb_build_object('booking_id', v_booking, 'otp', v_code);
end $$;

create function mobility.finish_ride_if_done(p_ride_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from mobility.scheduled_rides s where s.id = p_ride_id and s.status = 'started')
     and not exists (select 1 from mobility.ride_bookings b where b.ride_id = p_ride_id and b.status in ('confirmed', 'picked_up')) then
    update mobility.scheduled_rides set status = 'completed', completed_at = now() where id = p_ride_id;
    perform mobility.set_presence((select s.pilot_id from mobility.scheduled_rides s where s.id = p_ride_id), 'online');
    perform mobility.close_thread('scheduled_ride', p_ride_id);
    perform mobility.audit('ride_complete', 'scheduled_ride', p_ride_id::text);
  end if;
end $$;

create function mobility.cancel_booking(p_booking_id bigint, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  b mobility.ride_bookings;
  s mobility.scheduled_rides;
  v_by mobility.party;
begin
  select * into b from mobility.ride_bookings x where x.id = p_booking_id;
  if not found then raise exception 'not_found'; end if;
  select * into s from mobility.scheduled_rides r where r.id = b.ride_id for update;
  select * into b from mobility.ride_bookings x where x.id = p_booking_id for update;
  if b.passenger_id = v_id then
    v_by := 'passenger';
    if s.depart_at <= now() or s.status <> 'open' then raise exception 'invalid_state'; end if;
  elsif s.pilot_id = v_id then
    v_by := 'pilot';
    if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  else
    raise exception 'not_found';
  end if;
  if b.status <> 'confirmed' then raise exception 'invalid_state'; end if;

  update mobility.ride_bookings set status = 'cancelled', cancelled_by = v_by, cancel_reason = p_reason, cancelled_at = now()
  where id = p_booking_id;
  update mobility.scheduled_rides set seats_booked = seats_booked - b.seats where id = s.id;
  perform mobility.audit('booking_cancel', 'ride_booking', p_booking_id::text, jsonb_build_object('by', v_by, 'reason', p_reason));
  perform mobility.finish_ride_if_done(s.id);
end $$;

create function mobility.start_ride(p_ride_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  s mobility.scheduled_rides;
begin
  select * into s from mobility.scheduled_rides r where r.id = p_ride_id and r.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'open' or now() < s.depart_at - interval '30 minutes' then raise exception 'invalid_state'; end if;
  if not exists (select 1 from mobility.ride_bookings b where b.ride_id = p_ride_id and b.status = 'confirmed') then
    raise exception 'invalid_state' using detail = 'No passengers are booked.';
  end if;
  if exists (select 1 from mobility.pilot_presence p where p.account_id = v_id and p.state = 'on_trip') then
    raise exception 'invalid_state' using detail = 'Finish the current trip first.';
  end if;
  update mobility.scheduled_rides set status = 'started', started_at = now() where id = p_ride_id;
  perform mobility.set_presence(v_id, 'on_trip');
  perform mobility.audit('ride_start', 'scheduled_ride', p_ride_id::text);
end $$;

create function mobility.cancel_ride(p_ride_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  s mobility.scheduled_rides;
  v_trusted boolean := mobility.is_trusted();
begin
  select * into s from mobility.scheduled_rides r where r.id = p_ride_id for update;
  if not found or (s.pilot_id is distinct from v_id and not v_trusted) then raise exception 'not_found'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if not (s.status = 'open' or (s.status = 'started' and v_trusted)) then raise exception 'invalid_state'; end if;

  update mobility.scheduled_rides set status = 'cancelled', cancel_reason = p_reason, cancelled_at = now() where id = p_ride_id;
  update mobility.ride_bookings set status = 'cancelled', cancelled_by = case when v_trusted then 'admin' else 'pilot' end::mobility.party,
    cancel_reason = p_reason, cancelled_at = now()
  where ride_id = p_ride_id and status in ('confirmed', 'picked_up');
  update mobility.scheduled_rides set seats_booked = 0 where id = p_ride_id;
  if s.status = 'started' then perform mobility.set_presence(s.pilot_id, 'online'); end if;
  perform mobility.close_thread('scheduled_ride', p_ride_id);
  perform mobility.audit('ride_cancel', 'scheduled_ride', p_ride_id::text, jsonb_build_object('reason', p_reason));
end $$;

-- Pilot picks up a booked passenger with their code. Returns {ok:false,...} on a wrong code.
create function mobility.pickup_booking(p_booking_id bigint, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  b mobility.ride_bookings;
  v_result jsonb;
begin
  select b2.* into b from mobility.ride_bookings b2 join mobility.scheduled_rides s on s.id = b2.ride_id
  where b2.id = p_booking_id and s.pilot_id = v_id and s.status = 'started' for update of b2;
  if not found then raise exception 'not_found'; end if;
  if b.status <> 'confirmed' then raise exception 'invalid_state'; end if;
  v_result := mobility.check_code(null, p_booking_id, 'pickup_otp', p_code);
  if (v_result ->> 'ok')::boolean then
    update mobility.ride_bookings set status = 'picked_up', picked_up_at = now() where id = p_booking_id;
    perform mobility.audit('booking_pickup', 'ride_booking', p_booking_id::text);
  end if;
  return v_result;
end $$;

create function mobility.drop_booking(p_booking_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  b mobility.ride_bookings;
  v_payment bigint;
  v_pct numeric;
begin
  select b2.* into b from mobility.ride_bookings b2 join mobility.scheduled_rides s on s.id = b2.ride_id
  where b2.id = p_booking_id and s.pilot_id = v_id for update of b2;
  if not found then raise exception 'not_found'; end if;
  if b.status <> 'picked_up' then raise exception 'invalid_state'; end if;
  update mobility.ride_bookings set status = 'completed', dropped_at = now() where id = p_booking_id;

  select coalesce(fr.commission_pct, 0) into v_pct
  from mobility.scheduled_rides s
  join mobility.pilot_vehicles v on v.id = s.vehicle_id
  left join mobility.fare_rules fr on fr.city_id = s.city_id and fr.vehicle_type = v.vehicle_type and fr.service = 'shared' and fr.active
  where s.id = b.ride_id;
  insert into mobility.payments (booking_id, payer_id, pilot_id, amount_paise, commission_paise, method)
  values (p_booking_id, b.passenger_id, v_id, b.fare_paise, round(b.fare_paise * coalesce(v_pct, 0) / 100), b.payment_method)
  returning id into v_payment;
  perform mobility.audit('booking_drop', 'ride_booking', p_booking_id::text);
  perform mobility.finish_ride_if_done(b.ride_id);
  return v_payment;
end $$;

create function mobility.no_show_booking(p_booking_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  b mobility.ride_bookings;
  v_started timestamptz;
begin
  select b2.* into b
  from mobility.ride_bookings b2 join mobility.scheduled_rides s on s.id = b2.ride_id
  where b2.id = p_booking_id and s.pilot_id = v_id and s.status = 'started' for update of b2;
  if not found then raise exception 'not_found'; end if;
  select s.started_at into v_started from mobility.scheduled_rides s where s.id = b.ride_id;
  if b.status <> 'confirmed' or now() < v_started + interval '10 minutes' then raise exception 'invalid_state'; end if;
  update mobility.ride_bookings set status = 'no_show' where id = p_booking_id;
  perform mobility.audit('booking_no_show', 'ride_booking', p_booking_id::text);
  perform mobility.finish_ride_if_done(b.ride_id);
end $$;

-- Quick rides and parcels -------------------------------------------------------------------------------
create function mobility.create_request(p_quote_id uuid, p_vehicle_type mobility.vehicle_type,
  p_payment_method mobility.pay_method default 'cash', p_parcel jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_role('passenger');
  q mobility.fare_quotes;
  v_fare jsonb;
  v_kind mobility.request_kind;
  v_request bigint;
  v_max_kg numeric;
  v_result jsonb;
begin
  select * into q from mobility.fare_quotes f where f.id = p_quote_id and f.account_id = v_id for update;
  if not found or q.service = 'shared' then raise exception 'not_found'; end if;
  if q.used_at is not null or q.expires_at < now() then raise exception 'quote_expired'; end if;
  v_fare := q.fares -> p_vehicle_type::text;
  if v_fare is null then raise exception 'vehicle_unavailable'; end if;
  v_kind := q.service::text::mobility.request_kind;

  if v_kind = 'parcel' then
    if p_parcel is null then raise exception 'parcel_required'; end if;
    select fr.parcel_max_kg into v_max_kg from mobility.fare_rules fr where fr.id = (v_fare ->> 'fare_rule_id')::bigint;
    if v_max_kg is not null and (p_parcel ->> 'weight_kg')::numeric > v_max_kg then raise exception 'too_heavy'; end if;
  end if;

  insert into mobility.ride_requests (kind, requester_id, quote_id, city_id, vehicle_type, pickup_name, pickup_point,
    drop_name, drop_point, est_km, est_min, fare_paise, fare_rule_id, payment_method)
  values (v_kind, v_id, q.id, q.city_id, p_vehicle_type, q.pickup_name, q.pickup_point, q.drop_name, q.drop_point,
    q.route_km, q.route_min, (v_fare ->> 'fare_paise')::integer, (v_fare ->> 'fare_rule_id')::bigint,
    coalesce(p_payment_method, 'cash'))
  returning id into v_request;
  update mobility.fare_quotes set used_at = now() where id = q.id;

  v_result := jsonb_build_object('request_id', v_request, 'pickup_otp', mobility.new_secret(v_request, null, 'pickup_otp'));
  if v_kind = 'parcel' then
    insert into mobility.parcel_details (request_id, receiver_name, receiver_phone, receiver_email, size, weight_kg, contents, notes)
    values (v_request, p_parcel ->> 'receiver_name', p_parcel ->> 'receiver_phone', nullif(p_parcel ->> 'receiver_email', ''),
      (p_parcel ->> 'size')::mobility.parcel_size, (p_parcel ->> 'weight_kg')::numeric, p_parcel ->> 'contents',
      nullif(p_parcel ->> 'notes', ''));
    v_result := v_result || jsonb_build_object(
      'drop_otp', mobility.new_secret(v_request, null, 'drop_otp'),
      'tracking_token', mobility.new_secret(v_request, null, 'tracking_token'));
  end if;
  perform mobility.audit('request_create', 'ride_request', v_request::text, jsonb_build_object('kind', v_kind));
  return v_result;
end $$;

-- Offers the next batch of nearby pilots for one searching request. Called by the portal right after a
-- request is created and by the dispatch job; never by apps. Returns the new offers, to push.
create function mobility.dispatch_request(p_request_id bigint) returns setof mobility.request_offers
language plpgsql security definer set search_path = '' as $$
declare
  r mobility.ride_requests;
  cfg record;
  v_radius integer;
  v_batch smallint;
  v_count integer;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id for update skip locked;
  if not found or r.status <> 'searching' then return; end if;

  select coalesce(ds.first_radius_m, 3000) as first_radius_m, coalesce(ds.radius_step_m, 1500) as radius_step_m,
         coalesce(ds.max_radius_m, 6000) as max_radius_m, coalesce(ds.batch_size, 3) as batch_size,
         coalesce(ds.offer_seconds, 20) as offer_seconds, coalesce(ds.search_seconds, 120) as search_seconds,
         coalesce(ds.stale_after_s, 30) as stale_after_s
  into cfg
  from (select 1) one left join mobility.dispatch_settings ds on ds.city_id = r.city_id;

  update mobility.request_offers set status = 'expired', responded_at = now()
  where request_id = r.id and status = 'pending' and expires_at <= now();
  if exists (select 1 from mobility.request_offers o where o.request_id = r.id and o.status = 'pending') then return; end if;

  if r.search_started_at + make_interval(secs => cfg.search_seconds) <= now() then
    update mobility.ride_requests set status = 'expired' where id = r.id;
    perform mobility.audit('request_expire', 'ride_request', r.id::text);
    return;
  end if;

  v_radius := coalesce(r.search_radius_m, cfg.first_radius_m);
  v_batch := coalesce((select max(o.batch) from mobility.request_offers o where o.request_id = r.id), 0) + 1;
  loop
    return query
    with candidates as (
      select p.account_id, extensions.st_distance(p.point, r.pickup_point)::integer as distance_m
      from mobility.pilot_presence p
      join mobility.pilot_profiles pp on pp.account_id = p.account_id and pp.verification = 'approved'
      join mobility.account_roles ar on ar.account_id = p.account_id and ar.role = 'pilot' and ar.status = 'active'
      join mobility.accounts a on a.id = p.account_id and a.status = 'active'
      join mobility.pilot_vehicles v on v.id = pp.active_vehicle_id and v.status = 'approved' and v.vehicle_type = r.vehicle_type
      where p.state = 'online'
        and p.updated_at > now() - make_interval(secs => cfg.stale_after_s)
        and p.account_id <> r.requester_id
        and case when r.kind = 'parcel' then pp.parcels_enabled and v.parcel_capable else pp.quick_ride_enabled end
        and extensions.st_dwithin(p.point, r.pickup_point, v_radius)
        and not exists (select 1 from mobility.request_offers o where o.request_id = r.id and o.pilot_id = p.account_id)
        and not exists (select 1 from mobility.request_offers o where o.pilot_id = p.account_id and o.status = 'pending')
      order by distance_m
      limit cfg.batch_size
    ), inserted as (
      insert into mobility.request_offers (request_id, pilot_id, batch, distance_m, expires_at)
      select r.id, c.account_id, v_batch, c.distance_m, now() + make_interval(secs => cfg.offer_seconds)
      from candidates c
      on conflict do nothing
      returning *
    )
    select * from inserted;
    get diagnostics v_count = row_count;
    exit when v_count > 0 or v_radius >= cfg.max_radius_m;
    v_radius := least(v_radius + greatest(cfg.radius_step_m, 1), cfg.max_radius_m);
  end loop;
  update mobility.ride_requests set search_radius_m = v_radius where id = r.id;
end $$;

-- Every searching request, oldest first. Run by the dispatch job (day 9).
create function mobility.dispatch_tick() returns setof mobility.request_offers
language plpgsql security definer set search_path = '' as $$
declare v_request bigint;
begin
  for v_request in
    select r.id from mobility.ride_requests r where r.status = 'searching' order by r.search_started_at limit 200
  loop
    return query select * from mobility.dispatch_request(v_request);
  end loop;
end $$;

-- What an offered pilot may see before accepting: no requester name, no receiver details.
create function mobility.my_offers() returns table (
  request_id bigint, kind mobility.request_kind, vehicle_type mobility.vehicle_type, pickup_name text,
  pickup_lat double precision, pickup_lng double precision, drop_name text, distance_m integer,
  est_km numeric, est_min integer, fare_paise integer, payment_method mobility.pay_method, expires_at timestamptz
) language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.vehicle_type, r.pickup_name,
         extensions.st_y(r.pickup_point::extensions.geometry), extensions.st_x(r.pickup_point::extensions.geometry),
         r.drop_name, o.distance_m, r.est_km, r.est_min, r.fare_paise, r.payment_method, o.expires_at
  from mobility.request_offers o join mobility.ride_requests r on r.id = o.request_id
  where o.pilot_id = (select auth.uid()) and o.status = 'pending' and o.expires_at > now() and r.status = 'searching';
$$;

-- Atomic: the request row is locked, so only the first pilot to accept wins.
create function mobility.accept_offer(p_request_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  r mobility.ride_requests;
  o mobility.request_offers;
  v_thread bigint;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id for update;
  if not found then raise exception 'not_found'; end if;
  select * into o from mobility.request_offers x where x.request_id = p_request_id and x.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'searching' then raise exception 'already_taken'; end if;
  if o.status <> 'pending' or o.expires_at <= now() then raise exception 'offer_expired'; end if;
  if exists (select 1 from mobility.pilot_presence p where p.account_id = v_id and p.state <> 'online') then
    raise exception 'invalid_state' using detail = 'Go online first.';
  end if;

  update mobility.ride_requests set status = 'accepted', pilot_id = v_id, accepted_at = now(),
    vehicle_id = (select p.active_vehicle_id from mobility.pilot_profiles p where p.account_id = v_id)
  where id = p_request_id;
  update mobility.request_offers set status = 'accepted', responded_at = now() where id = o.id;
  update mobility.request_offers set status = 'withdrawn', responded_at = now()
  where request_id = p_request_id and status = 'pending';
  perform mobility.set_presence(v_id, 'on_trip');

  v_thread := mobility.ensure_thread('request', p_request_id);
  perform mobility.add_participant(v_thread, r.requester_id, case when r.kind = 'parcel' then 'sender' else 'passenger' end::mobility.participant_role);
  perform mobility.add_participant(v_thread, v_id, 'pilot');
  perform mobility.audit('request_accept', 'ride_request', p_request_id::text);
end $$;

create function mobility.reject_offer(p_request_id bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  update mobility.request_offers set status = 'rejected', responded_at = now(), reject_reason = p_reason
  where request_id = p_request_id and pilot_id = v_id and status = 'pending';
  if not found then raise exception 'not_found'; end if;
end $$;

-- Arrived is only allowed within the city's arrive radius of the point.
create function mobility.require_near(p_pilot uuid, p_point extensions.geography, p_city smallint) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_radius integer := coalesce((select ds.arrive_radius_m from mobility.dispatch_settings ds where ds.city_id = p_city), 150);
begin
  if not exists (
    select 1 from mobility.pilot_presence p
    where p.account_id = p_pilot and p.point is not null and p.updated_at > now() - interval '2 minutes'
      and extensions.st_dwithin(p.point, p_point, v_radius)) then
    raise exception 'too_far';
  end if;
end $$;

create function mobility.arrived_pickup(p_request_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  r mobility.ride_requests;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id and x.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'accepted' then raise exception 'invalid_state'; end if;
  perform mobility.require_near(v_id, r.pickup_point, r.city_id);
  update mobility.ride_requests set status = 'arrived_pickup', arrived_at = now() where id = p_request_id;
  perform mobility.audit('request_arrived', 'ride_request', p_request_id::text);
end $$;

-- Pickup code (and, for a parcel, the pickup photo). Adds the waiting charge. {ok:false,...} on a wrong code.
create function mobility.start_request(p_request_id bigint, p_code text, p_photo_path text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  r mobility.ride_requests;
  fr mobility.fare_rules;
  v_result jsonb;
  v_wait_min integer;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id and x.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'arrived_pickup' then raise exception 'invalid_state'; end if;
  if r.kind = 'parcel' and (p_photo_path is null or p_photo_path not like 'requests/' || p_request_id || '/%') then
    raise exception 'photo_required';
  end if;
  v_result := mobility.check_code(p_request_id, null, 'pickup_otp', p_code);
  if not (v_result ->> 'ok')::boolean then return v_result; end if;

  select * into fr from mobility.fare_rules f where f.id = r.fare_rule_id;
  v_wait_min := greatest(0, floor(extract(epoch from now() - r.arrived_at) / 60)::integer - coalesce(fr.free_wait_min, 3));
  update mobility.ride_requests set status = 'in_progress', started_at = now(),
    wait_paise = v_wait_min * coalesce(fr.wait_per_min_paise, 0)
  where id = p_request_id;
  if r.kind = 'parcel' then
    update mobility.parcel_details set pickup_photo_path = p_photo_path where request_id = p_request_id;
  end if;
  perform mobility.audit('request_start', 'ride_request', p_request_id::text);
  return v_result;
end $$;

create function mobility.arrived_drop(p_request_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  r mobility.ride_requests;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id and x.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'in_progress' then raise exception 'invalid_state'; end if;
  perform mobility.require_near(v_id, r.drop_point, r.city_id);
  update mobility.ride_requests set status = 'arrived_drop', arrived_drop_at = now() where id = p_request_id;
  perform mobility.audit('request_arrived_drop', 'ride_request', p_request_id::text);
end $$;

-- Ride: in progress (or at drop) -> completed. Parcel: at drop, with the receiver's code and a photo.
-- Creates the payment as due. {ok:false,...} on a wrong code.
create function mobility.complete_request(p_request_id bigint, p_code text default null, p_photo_path text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_approved_pilot();
  r mobility.ride_requests;
  v_result jsonb := jsonb_build_object('ok', true);
  v_pct numeric;
  v_amount integer;
  v_payment bigint;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id and x.pilot_id = v_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.kind = 'parcel' then
    if r.status <> 'arrived_drop' then raise exception 'invalid_state'; end if;
    if p_photo_path is null or p_photo_path not like 'requests/' || p_request_id || '/%' then raise exception 'photo_required'; end if;
    v_result := mobility.check_code(p_request_id, null, 'drop_otp', p_code);
    if not (v_result ->> 'ok')::boolean then return v_result; end if;
    update mobility.parcel_details set delivery_photo_path = p_photo_path where request_id = p_request_id;
  elsif r.status not in ('in_progress', 'arrived_drop') then
    raise exception 'invalid_state';
  end if;

  update mobility.ride_requests set status = 'completed', completed_at = now() where id = p_request_id;
  select coalesce(fr.commission_pct, 0) into v_pct from mobility.fare_rules fr where fr.id = r.fare_rule_id;
  v_amount := r.fare_paise + r.wait_paise;
  insert into mobility.payments (request_id, payer_id, pilot_id, amount_paise, commission_paise, method)
  values (p_request_id, r.requester_id, v_id, v_amount, round(v_amount * coalesce(v_pct, 0) / 100), r.payment_method)
  returning id into v_payment;
  perform mobility.set_presence(v_id, 'online');
  perform mobility.close_thread('request', p_request_id);
  perform mobility.audit('request_complete', 'ride_request', p_request_id::text, jsonb_build_object('amount_paise', v_amount));
  return v_result || jsonb_build_object('payment_id', v_payment);
end $$;

create function mobility.cancel_request(p_request_id bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  r mobility.ride_requests;
  v_by mobility.party;
begin
  select * into r from mobility.ride_requests x where x.id = p_request_id for update;
  if not found then raise exception 'not_found'; end if;
  if mobility.is_trusted() then
    v_by := 'admin';
    if r.status in ('completed', 'cancelled', 'expired') then raise exception 'invalid_state'; end if;
  elsif r.requester_id = v_id then
    v_by := 'passenger';
    if r.status not in ('searching', 'accepted', 'arrived_pickup') then raise exception 'invalid_state'; end if;
  elsif r.pilot_id = v_id then
    v_by := 'pilot';
    if r.status not in ('accepted', 'arrived_pickup', 'arrived_drop') then raise exception 'invalid_state'; end if;
  else
    raise exception 'not_found';
  end if;
  if v_by <> 'passenger' and coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;

  update mobility.ride_requests set status = 'cancelled', cancelled_by = v_by, cancel_reason = p_reason, cancelled_at = now()
  where id = p_request_id;
  update mobility.request_offers set status = 'withdrawn', responded_at = now()
  where request_id = p_request_id and status = 'pending';
  if r.pilot_id is not null then perform mobility.set_presence(r.pilot_id, 'online'); end if;
  perform mobility.close_thread('request', p_request_id);
  perform mobility.audit('request_cancel', 'ride_request', p_request_id::text, jsonb_build_object('by', v_by, 'reason', p_reason));
end $$;

-- A new code for the rider (up to 3 times), e.g. after a reinstall or a lock.
create function mobility.new_code(p_request_id bigint default null, p_booking_id bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  v_kind mobility.secret_kind;
  v_resets smallint;
begin
  if p_request_id is not null then
    select case when r.status in ('in_progress', 'arrived_drop') and r.kind = 'parcel' then 'drop_otp' else 'pickup_otp' end
    into v_kind from mobility.ride_requests r
    where r.id = p_request_id and r.requester_id = v_id
      and r.status in ('searching', 'accepted', 'arrived_pickup', 'in_progress', 'arrived_drop')
      and not (r.kind = 'ride' and r.status in ('in_progress', 'arrived_drop'));
  elsif p_booking_id is not null then
    select 'pickup_otp' into v_kind from mobility.ride_bookings b
    where b.id = p_booking_id and b.passenger_id = v_id and b.status = 'confirmed';
  end if;
  if v_kind is null then raise exception 'not_found'; end if;

  select t.resets into v_resets from mobility.trip_secrets t
  where t.kind = v_kind and (t.request_id = p_request_id or t.booking_id = p_booking_id);
  if coalesce(v_resets, 0) >= 3 then raise exception 'too_many_codes'; end if;
  perform mobility.audit('code_new', coalesce(case when p_request_id is not null then 'ride_request' end, 'ride_booking'),
    coalesce(p_request_id, p_booking_id)::text, jsonb_build_object('kind', v_kind));
  return mobility.new_secret(p_request_id, p_booking_id, v_kind);
end $$;

-- Payments ----------------------------------------------------------------------------------------------
-- The pilot confirms cash or a UPI QR scan.
create function mobility.collect_payment(p_payment_id bigint, p_method mobility.pay_method) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := mobility.require_account();
begin
  update mobility.payments set status = 'collected', method = p_method, collected_at = now(), collected_by = v_id
  where id = p_payment_id and pilot_id = v_id and status = 'due';
  if not found then raise exception 'invalid_state'; end if;
  perform mobility.audit('payment_collect', 'payment', p_payment_id::text, jsonb_build_object('method', p_method));
end $$;

create function mobility.admin_set_payment(p_admin uuid, p_payment_id bigint, p_status mobility.payment_status, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('disputed', 'refunded', 'waived', 'collected') then raise exception 'invalid_state'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'reason_required'; end if;
  update mobility.payments set status = p_status, note = p_note where id = p_payment_id;
  if not found then raise exception 'not_found'; end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'payment_status', 'payment', p_payment_id::text, jsonb_build_object('status', p_status, 'note', p_note));
end $$;

-- Chat --------------------------------------------------------------------------------------------------
-- Masks anything that looks like a phone number (10+ digits, spaces and dashes allowed).
create function mobility.mask_phone_numbers(p_text text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p_text, '\+?[0-9][0-9 \-]{8,}[0-9]', '••••••••••', 'g');
$$;

create function mobility.send_message(p_thread_id bigint, p_kind mobility.message_kind, p_body text default null,
  p_lat double precision default null, p_lng double precision default null,
  p_voice_path text default null, p_voice_seconds smallint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (select auth.uid());
  v_message bigint;
begin
  if v_id is null then raise exception 'not_signed_in'; end if;
  if not mobility.is_participant(p_thread_id) then raise exception 'not_found'; end if;
  if exists (select 1 from mobility.chat_threads t where t.id = p_thread_id and t.closed_at is not null and t.closed_at < now()) then
    raise exception 'chat_closed';
  end if;
  if p_kind = 'voice' and (p_voice_path is null or p_voice_path not like 'threads/' || p_thread_id || '/%') then
    raise exception 'invalid_path';
  end if;
  insert into mobility.trip_messages (thread_id, sender_id, kind, body, point, voice_path, voice_seconds)
  values (p_thread_id, v_id, p_kind, mobility.mask_phone_numbers(nullif(btrim(p_body), '')),
    case when p_kind = 'location' then mobility.make_point(p_lat, p_lng) end,
    case when p_kind = 'voice' then p_voice_path end, case when p_kind = 'voice' then p_voice_seconds end)
  returning id into v_message;
  update mobility.chat_participants set last_read_at = now() where thread_id = p_thread_id and account_id = v_id;
  return v_message;
end $$;

create function mobility.mark_read(p_thread_id bigint) returns void
language sql security definer set search_path = '' as $$
  update mobility.chat_participants set last_read_at = now()
  where thread_id = p_thread_id and account_id = (select auth.uid());
$$;

-- Support -----------------------------------------------------------------------------------------------
create function mobility.create_ticket(p_category text, p_subject text, p_body text,
  p_request_id bigint default null, p_booking_id bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  v_ticket bigint;
begin
  if p_request_id is not null and not mobility.is_request_party(p_request_id) then raise exception 'not_found'; end if;
  if p_booking_id is not null and not exists (
    select 1 from mobility.ride_bookings b join mobility.scheduled_rides s on s.id = b.ride_id
    where b.id = p_booking_id and v_id in (b.passenger_id, s.pilot_id)) then
    raise exception 'not_found';
  end if;
  if (select count(*) from mobility.support_tickets t where t.account_id = v_id and t.created_at > now() - interval '1 day') >= 10 then
    raise exception 'rate_limited';
  end if;
  insert into mobility.support_tickets (account_id, request_id, booking_id, category, subject)
  values (v_id, p_request_id, p_booking_id, btrim(p_category), btrim(p_subject)) returning id into v_ticket;
  insert into mobility.support_messages (ticket_id, author_id, body) values (v_ticket, v_id, btrim(p_body));
  return v_ticket;
end $$;

create function mobility.add_ticket_message(p_ticket_id bigint, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := mobility.require_account();
  v_message bigint;
begin
  if not exists (select 1 from mobility.support_tickets t where t.id = p_ticket_id and t.account_id = v_id and t.status <> 'closed') then
    raise exception 'not_found';
  end if;
  insert into mobility.support_messages (ticket_id, author_id, body) values (p_ticket_id, v_id, btrim(p_body)) returning id into v_message;
  update mobility.support_tickets set status = 'open' where id = p_ticket_id;
  return v_message;
end $$;

create function mobility.admin_reply_ticket(p_admin uuid, p_ticket_id bigint, p_body text, p_close boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_message bigint;
begin
  insert into mobility.support_messages (ticket_id, author_id, from_admin, body)
  values (p_ticket_id, p_admin, true, btrim(p_body)) returning id into v_message;
  update mobility.support_tickets set status = case when p_close then 'closed' else 'answered' end::mobility.ticket_status
  where id = p_ticket_id;
  if not found then raise exception 'not_found'; end if;
  return v_message;
end $$;

-- Housekeeping (pg_cron) --------------------------------------------------------------------------------
create function mobility.expire_presence() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update mobility.pilot_presence set state = 'offline', updated_at = now()
  where state = 'online' and updated_at < now() - interval '10 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create function mobility.purge_positions() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from mobility.trip_positions where recorded_at < now() - interval '30 days';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

select cron.schedule('mobility-expire-presence', '* * * * *', 'select mobility.expire_presence()');
select cron.schedule('mobility-purge-positions', '17 3 * * *', 'select mobility.purge_positions()');

-- Grants ------------------------------------------------------------------------------------------------
-- See part 1: revoke everything, then grant only what apps may call. Admin, dispatch and housekeeping
-- functions stay service-role only (the platform API and pg_cron).
revoke all on all functions in schema mobility from public, anon, authenticated;
grant execute on all functions in schema mobility to service_role;
grant execute on function
  mobility.is_admin(), mobility.is_trusted(), mobility.has_role(mobility.mobility_role),
  mobility.is_request_party(bigint), mobility.is_ride_party(bigint), mobility.shares_trip_with(uuid),
  mobility.can_track_pilot(uuid), mobility.can_see_track(bigint, bigint), mobility.is_participant(bigint),
  mobility.onboard(text, text, smallint, text, text, mobility.mobility_role[]),
  mobility.add_role(mobility.mobility_role),
  mobility.update_profile(text, text, smallint, text, text, text),
  mobility.pilot_save_onboarding(text, date, mobility.vehicle_type, text, text, text, text, smallint, boolean),
  mobility.pilot_add_document(mobility.document_kind, text, bigint, date),
  mobility.pilot_submit(),
  mobility.set_availability(boolean, boolean, boolean, bigint),
  mobility.ping(double precision, double precision, smallint, numeric, numeric),
  mobility.publish_ride(uuid, timestamptz, smallint, integer, text),
  mobility.book_seats(bigint, smallint, mobility.pay_method),
  mobility.cancel_booking(bigint, text),
  mobility.start_ride(bigint),
  mobility.cancel_ride(bigint, text),
  mobility.pickup_booking(bigint, text),
  mobility.drop_booking(bigint),
  mobility.no_show_booking(bigint),
  mobility.create_request(uuid, mobility.vehicle_type, mobility.pay_method, jsonb),
  mobility.my_offers(),
  mobility.accept_offer(bigint),
  mobility.reject_offer(bigint, text),
  mobility.arrived_pickup(bigint),
  mobility.start_request(bigint, text, text),
  mobility.arrived_drop(bigint),
  mobility.complete_request(bigint, text, text),
  mobility.cancel_request(bigint, text),
  mobility.new_code(bigint, bigint),
  mobility.collect_payment(bigint, mobility.pay_method),
  mobility.send_message(bigint, mobility.message_kind, text, double precision, double precision, text, smallint),
  mobility.mark_read(bigint),
  mobility.create_ticket(text, text, text, bigint, bigint),
  mobility.add_ticket_message(bigint, text)
to authenticated;

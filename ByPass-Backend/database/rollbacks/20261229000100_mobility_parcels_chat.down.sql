-- Rollback for 20261229000100_mobility_parcels_chat.sql.
-- Puts can_listen back to the Day 9 version and removes the chat trigger and track_parcel. The `mobility-trips`
-- bucket is left in place (it may hold delivery photos); delete it by hand once it is confirmed empty.

drop view if exists mobility.trip_message_points;
drop trigger if exists trip_messages_notify on mobility.trip_messages;
drop function if exists mobility.on_message_insert();
drop function if exists mobility.track_parcel(text);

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
    else false
  end;
$$;

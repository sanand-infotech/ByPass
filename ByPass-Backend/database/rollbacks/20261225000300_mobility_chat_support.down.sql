-- Rollback for 20261225000300_mobility_chat_support.sql. Drops trip chat and mobility support tickets, with
-- their messages. Run 20261225000400's rollback first.
begin;
drop table if exists mobility.support_messages;
drop table if exists mobility.support_tickets;
drop table if exists mobility.trip_messages;
drop table if exists mobility.chat_participants;
drop table if exists mobility.chat_threads;
drop function if exists mobility.is_participant(bigint);
drop type if exists mobility.ticket_status;
drop type if exists mobility.message_kind;
drop type if exists mobility.participant_role;
drop type if exists mobility.thread_kind;
commit;

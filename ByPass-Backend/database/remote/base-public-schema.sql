


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE TYPE "public"."PullType" AS ENUM (
    'pullIn',
    'pullOut'
);


ALTER TYPE "public"."PullType" OWNER TO "postgres";


CREATE TYPE "public"."blood_group" AS ENUM (
    'A+',
    'A-',
    'B+',
    'B-',
    'AB+',
    'AB-',
    'O+',
    'O-'
);


ALTER TYPE "public"."blood_group" OWNER TO "postgres";


COMMENT ON TYPE "public"."blood_group" IS 'blood groups';



CREATE TYPE "public"."payment_distance_source" AS ENUM (
    'miles_covered',
    'miles',
    'customer_miles'
);


ALTER TYPE "public"."payment_distance_source" OWNER TO "postgres";


CREATE TYPE "public"."payment_distance_unit" AS ENUM (
    'mile',
    'km'
);


ALTER TYPE "public"."payment_distance_unit" OWNER TO "postgres";


CREATE TYPE "public"."payment_guarantee_basis" AS ENUM (
    'per_calendar_day',
    'per_working_shift'
);


ALTER TYPE "public"."payment_guarantee_basis" OWNER TO "postgres";


CREATE TYPE "public"."payment_period_frequency" AS ENUM (
    'daily',
    'weekly',
    'biweekly',
    'monthly',
    'custom'
);


ALTER TYPE "public"."payment_period_frequency" OWNER TO "postgres";


CREATE TYPE "public"."payment_period_status" AS ENUM (
    'draft',
    'generated',
    'approved',
    'paid',
    'closed'
);


ALTER TYPE "public"."payment_period_status" OWNER TO "postgres";


CREATE TYPE "public"."payment_profile_scope" AS ENUM (
    'default',
    'driver',
    'vehicle'
);


ALTER TYPE "public"."payment_profile_scope" OWNER TO "postgres";


CREATE TYPE "public"."payment_round_mode" AS ENUM (
    'none',
    'nearest',
    'up',
    'down'
);


ALTER TYPE "public"."payment_round_mode" OWNER TO "postgres";


CREATE TYPE "public"."spaceType" AS ENUM (
    'amb',
    'wch',
    'str',
    'brk'
);


ALTER TYPE "public"."spaceType" OWNER TO "postgres";


COMMENT ON TYPE "public"."spaceType" IS 'space type in trips';



CREATE TYPE "public"."tripStatus" AS ENUM (
    'pending',
    'started',
    'pickedUp',
    'dropping',
    'droppedOff',
    'completed',
    'cancelled'
);


ALTER TYPE "public"."tripStatus" OWNER TO "postgres";


CREATE TYPE "public"."tripType" AS ENUM (
    'one',
    'round'
);


ALTER TYPE "public"."tripType" OWNER TO "postgres";


COMMENT ON TYPE "public"."tripType" IS 'trip type, one way or round trip';



CREATE TYPE "public"."tripWay" AS ENUM (
    'appt',
    'return'
);


ALTER TYPE "public"."tripWay" OWNER TO "postgres";


COMMENT ON TYPE "public"."tripWay" IS 'applicable for one way trips';



CREATE TYPE "public"."user_type" AS ENUM (
    'desktop',
    'passenger',
    'driver'
);


ALTER TYPE "public"."user_type" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_desktop_org_id"() RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select u.org_id
  from public.users u
  where u.uuid = auth.uid()
    and u.user_type = 'desktop'
    and u.is_active is not false
  limit 1;
$$;


ALTER FUNCTION "public"."current_desktop_org_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_user_driver_ids"() RETURNS bigint[]
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce(array_agg(d.id), '{}'::bigint[])
  from public.drivers d
  where d.uuid = auth.uid()
    and d.is_inactive is not true;
$$;


ALTER FUNCTION "public"."current_user_driver_ids"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_user_org_id"() RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select u.org_id
  from public.users u
  where u.uuid = auth.uid()
    and u.is_active is not false
  limit 1;
$$;


ALTER FUNCTION "public"."current_user_org_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_user_vehicle_ids"() RETURNS bigint[]
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select coalesce(array_agg(v.id), '{}'::bigint[])
  from public.vehicles v
  where v.driver_id = any(public.current_user_driver_ids())
    and v.in_active is not true;
$$;


ALTER FUNCTION "public"."current_user_vehicle_ids"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_payment_period_status"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  -- draft/generated/approved are reachable during normal report work.
  -- paid/closed mean the money has been signed off.
  if new.status in ('paid', 'closed') then
    if tg_op = 'INSERT' then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may create a % payment period', new.status
          using errcode = '42501';
      end if;
    elsif new.status is distinct from old.status then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may move a payment period to %', new.status
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.approved_by is distinct from old.approved_by
     or new.closed_by is distinct from old.closed_by
     or new.approved_at is distinct from old.approved_at
     or new.closed_at is distinct from old.closed_at then
    if not public.is_payment_org_admin(new.org_id) then
      raise exception 'Only the organisation admin may approve or close a payment period'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;


ALTER FUNCTION "public"."guard_payment_period_status"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_payment_settlement_columns"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if tg_op = 'INSERT' then
    -- A brand new line must not arrive pre-settled.
    if new.is_paid or new.paid_at is not null or new.paid_by is not null
       or new.paid_amount <> 0 then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may create a settled payment line'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.is_paid is distinct from old.is_paid
     or new.paid_at is distinct from old.paid_at
     or new.paid_by is distinct from old.paid_by
     or new.paid_amount is distinct from old.paid_amount
     or new.payment_reference is distinct from old.payment_reference then
    if not public.is_payment_org_admin(new.org_id) then
      raise exception 'Only the organisation admin may mark a payment as paid'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;


ALTER FUNCTION "public"."guard_payment_settlement_columns"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_trip_payout_dispute_owner"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  if new.driver_id <> any(public.current_user_driver_ids()) then
    raise exception 'You can only report a payout for your own trip'
      using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.trips t
    where t.id = new.trip_id
      and t.driver_id = new.driver_id
      and t.org_id = new.org_id
  ) then
    raise exception 'That trip is not assigned to you'
      using errcode = '42501';
  end if;

  -- resolved_by / resolved_at are office-side; a driver insert must not
  -- arrive pre-answered.
  new.resolved_by := null;
  new.resolved_at := null;

  return new;
end;
$$;


ALTER FUNCTION "public"."guard_trip_payout_dispute_owner"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from public.users u
    join public.org o on o.id = u.org_id
    where u.uuid = auth.uid()
      and u.user_type = 'desktop'
      and u.is_active is not false
      and u.org_id = p_org_id
      and o.admin = u.uuid
  );
$$;


ALTER FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_trip_route"("p_trip_id" integer, "p_lat" double precision, "p_lon" double precision) RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- If trip_id is greater than 0, update the route for the trip
  IF p_trip_id > 0 THEN
    UPDATE trips
    SET route = COALESCE(route, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('lat', p_lat, 'lon', p_lon))
    WHERE id = p_trip_id;
  END IF;
END;
$$;


ALTER FUNCTION "public"."update_trip_route"("p_trip_id" integer, "p_lat" double precision, "p_lon" double precision) OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."org" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_name" character varying,
    "admin" "uuid",
    "logo" "text"
);


ALTER TABLE "public"."org" OWNER TO "postgres";


COMMENT ON TABLE "public"."org" IS 'Stores organization details';



COMMENT ON COLUMN "public"."org"."admin" IS 'uuid of admin-user for this org';



COMMENT ON COLUMN "public"."org"."logo" IS 'org logo image link';



ALTER TABLE "public"."org" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."Org_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."desktop" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint,
    "client_code" "text",
    "comment" "text",
    "uuid" "uuid",
    "full_passenger" boolean DEFAULT false,
    "full_vehicle" boolean DEFAULT false,
    "full_driver" boolean DEFAULT false,
    "full_dispatch" boolean DEFAULT false
);


ALTER TABLE "public"."desktop" OWNER TO "postgres";


COMMENT ON TABLE "public"."desktop" IS 'desktop users table';



ALTER TABLE "public"."desktop" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."desktop_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."drivers" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "on" "text",
    "mte" "text",
    "me" "text",
    "trips" "text",
    "underperformed" "text",
    "run" "text",
    "last_event" "text",
    "next_event" "text",
    "uuid" "uuid",
    "org_id" bigint,
    "client_code" "text",
    "comment" "text",
    "blood_group" "public"."blood_group",
    "organ_donor" boolean DEFAULT false,
    "license_no" "text",
    "license_class" "text",
    "license_issue_date" "date",
    "license_expiry_date" "date",
    "address" "text",
    "dob" "date",
    "emergency_contact_name" "text",
    "emergency_contact_number" "text",
    "current_location" "text",
    "is_inactive" boolean DEFAULT false,
    "last_location" "text",
    "pull_out_time" timestamp with time zone,
    "pull_in_time" timestamp with time zone,
    "on_break" boolean DEFAULT false,
    "speed" real
);


ALTER TABLE "public"."drivers" OWNER TO "postgres";


ALTER TABLE "public"."drivers" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."drivers_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."funding_sources" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "name" "text",
    "org_id" bigint,
    "is_active" boolean DEFAULT true,
    "org_name" "text",
    "contact_person" "text",
    "contact_number" "text",
    "email" "text",
    "comment" "text"
);


ALTER TABLE "public"."funding_sources" OWNER TO "postgres";


ALTER TABLE "public"."funding_sources" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."funding_sources_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."login_history" (
    "id" bigint NOT NULL,
    "login_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint,
    "ip_address" "text" DEFAULT '0.0.0.0'::"text",
    "location" "text" DEFAULT '0,0'::"text",
    "user_id" bigint
);


ALTER TABLE "public"."login_history" OWNER TO "postgres";


ALTER TABLE "public"."login_history" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."login_history_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."passengers" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "dob" "date",
    "home_address" "text",
    "drop_off_address" "text",
    "client_code" "text",
    "drop_off_phone" "text",
    "uuid" "uuid",
    "org_id" bigint,
    "comment" "text",
    "home_address_2" "text",
    "county" "text",
    "is_active" boolean DEFAULT true NOT NULL
);


ALTER TABLE "public"."passengers" OWNER TO "postgres";


COMMENT ON COLUMN "public"."passengers"."id" IS 'row id';



COMMENT ON COLUMN "public"."passengers"."dob" IS 'date of birth';



COMMENT ON COLUMN "public"."passengers"."home_address" IS 'house address';



COMMENT ON COLUMN "public"."passengers"."drop_off_address" IS 'destination''s address ';



COMMENT ON COLUMN "public"."passengers"."client_code" IS 'user code for client code';



COMMENT ON COLUMN "public"."passengers"."drop_off_phone" IS 'phone number at destination ';



ALTER TABLE "public"."passengers" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."passengers_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_adjustments" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "payment_period_id" bigint NOT NULL,
    "driver_id" bigint NOT NULL,
    "trip_id" bigint,
    "amount" numeric(14,2) NOT NULL,
    "reason" "text" NOT NULL,
    "is_deleted" boolean DEFAULT false NOT NULL,
    "created_by" bigint,
    "created_by_email" "text",
    CONSTRAINT "payment_adjustments_amount_check" CHECK (("amount" <> (0)::numeric))
);


ALTER TABLE "public"."payment_adjustments" OWNER TO "postgres";


ALTER TABLE "public"."payment_adjustments" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_adjustments_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_audit_log" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "payment_period_id" bigint,
    "run_item_id" bigint,
    "driver_id" bigint,
    "action" "text" NOT NULL,
    "actor_user_id" bigint,
    "actor_email" "text",
    "details" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL
);


ALTER TABLE "public"."payment_audit_log" OWNER TO "postgres";


ALTER TABLE "public"."payment_audit_log" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_audit_log_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_periods" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "label" "text" NOT NULL,
    "frequency" "public"."payment_period_frequency" DEFAULT 'weekly'::"public"."payment_period_frequency" NOT NULL,
    "period_start" "date" NOT NULL,
    "period_end" "date" NOT NULL,
    "status" "public"."payment_period_status" DEFAULT 'draft'::"public"."payment_period_status" NOT NULL,
    "currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "trip_count" integer DEFAULT 0 NOT NULL,
    "driver_count" integer DEFAULT 0 NOT NULL,
    "total_gross" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_adjustments" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_deductions" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_net" numeric(14,2) DEFAULT 0 NOT NULL,
    "total_paid" numeric(14,2) DEFAULT 0 NOT NULL,
    "generated_at" timestamp with time zone,
    "generated_by" bigint,
    "generation_count" integer DEFAULT 0 NOT NULL,
    "approved_at" timestamp with time zone,
    "approved_by" bigint,
    "closed_at" timestamp with time zone,
    "closed_by" bigint,
    "notes" "text",
    CONSTRAINT "payment_periods_range_check" CHECK (("period_end" >= "period_start"))
);


ALTER TABLE "public"."payment_periods" OWNER TO "postgres";


ALTER TABLE "public"."payment_periods" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_periods_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_profiles" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "scope" "public"."payment_profile_scope" DEFAULT 'default'::"public"."payment_profile_scope" NOT NULL,
    "driver_id" bigint,
    "vehicle_id" bigint,
    "priority" integer DEFAULT 100 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "effective_from" "date",
    "effective_to" "date",
    "currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "distance_unit" "public"."payment_distance_unit" DEFAULT 'mile'::"public"."payment_distance_unit" NOT NULL,
    "distance_source" "public"."payment_distance_source" DEFAULT 'miles_covered'::"public"."payment_distance_source" NOT NULL,
    "base_fare" numeric(12,2) DEFAULT 0 NOT NULL,
    "per_unit_rate" numeric(12,4) DEFAULT 0 NOT NULL,
    "per_minute_rate" numeric(12,4) DEFAULT 0 NOT NULL,
    "minimum_fare" numeric(12,2) DEFAULT 0 NOT NULL,
    "max_billable_distance" numeric(12,2),
    "max_billable_minutes" numeric(12,2),
    "delay_threshold_minutes" numeric(8,2) DEFAULT 0 NOT NULL,
    "delay_rate" numeric(12,4) DEFAULT 0 NOT NULL,
    "free_wait_minutes" numeric(8,2) DEFAULT 0 NOT NULL,
    "wait_time_rate" numeric(12,4) DEFAULT 0 NOT NULL,
    "deadhead_rate" numeric(12,4) DEFAULT 0 NOT NULL,
    "night_multiplier" numeric(8,3) DEFAULT 1 NOT NULL,
    "night_start" time without time zone DEFAULT '21:00:00'::time without time zone NOT NULL,
    "night_end" time without time zone DEFAULT '06:00:00'::time without time zone NOT NULL,
    "weekend_multiplier" numeric(8,3) DEFAULT 1 NOT NULL,
    "holiday_multiplier" numeric(8,3) DEFAULT 1 NOT NULL,
    "round_trip_multiplier" numeric(8,3) DEFAULT 1 NOT NULL,
    "accessible_surcharge" numeric(12,2) DEFAULT 0 NOT NULL,
    "stretcher_surcharge" numeric(12,2) DEFAULT 0 NOT NULL,
    "stretcher_replaces_accessible" boolean DEFAULT true NOT NULL,
    "extra_passenger_surcharge" numeric(12,2) DEFAULT 0 NOT NULL,
    "pay_cancelled_trips" boolean DEFAULT false NOT NULL,
    "cancellation_fee" numeric(12,2) DEFAULT 0 NOT NULL,
    "daily_guarantee" numeric(12,2) DEFAULT 0 NOT NULL,
    "guarantee_basis" "public"."payment_guarantee_basis" DEFAULT 'per_calendar_day'::"public"."payment_guarantee_basis" NOT NULL,
    "guarantee_shift_gap_minutes" integer DEFAULT 480 NOT NULL,
    "round_mode" "public"."payment_round_mode" DEFAULT 'nearest'::"public"."payment_round_mode" NOT NULL,
    "round_increment" numeric(12,2) DEFAULT 0.01 NOT NULL,
    "extra_params" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "notes" "text",
    "created_by" "uuid",
    "updated_by" "uuid",
    "included_distance" numeric(12,4) DEFAULT 0 NOT NULL,
    "auto_generate" boolean DEFAULT false NOT NULL,
    CONSTRAINT "payment_profiles_accessible_check" CHECK (("accessible_surcharge" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_base_fare_check" CHECK (("base_fare" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_cancellation_fee_check" CHECK (("cancellation_fee" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_daily_guarantee_check" CHECK (("daily_guarantee" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_deadhead_rate_check" CHECK (("deadhead_rate" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_delay_rate_check" CHECK (("delay_rate" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_delay_threshold_check" CHECK (("delay_threshold_minutes" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_effective_range_check" CHECK ((("effective_to" IS NULL) OR ("effective_from" IS NULL) OR ("effective_to" >= "effective_from"))),
    CONSTRAINT "payment_profiles_extra_passenger_check" CHECK (("extra_passenger_surcharge" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_free_wait_check" CHECK (("free_wait_minutes" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_guarantee_gap_check" CHECK (("guarantee_shift_gap_minutes" >= 0)),
    CONSTRAINT "payment_profiles_holiday_multiplier_check" CHECK (("holiday_multiplier" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_included_distance_check" CHECK (("included_distance" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_max_distance_check" CHECK ((("max_billable_distance" IS NULL) OR ("max_billable_distance" >= (0)::numeric))),
    CONSTRAINT "payment_profiles_max_minutes_check" CHECK ((("max_billable_minutes" IS NULL) OR ("max_billable_minutes" >= (0)::numeric))),
    CONSTRAINT "payment_profiles_minimum_fare_check" CHECK (("minimum_fare" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_night_multiplier_check" CHECK (("night_multiplier" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_per_minute_rate_check" CHECK (("per_minute_rate" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_per_unit_rate_check" CHECK (("per_unit_rate" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_round_increment_check" CHECK (("round_increment" > (0)::numeric)),
    CONSTRAINT "payment_profiles_round_trip_multiplier_check" CHECK (("round_trip_multiplier" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_scope_target_check" CHECK (((("scope" = 'default'::"public"."payment_profile_scope") AND ("driver_id" IS NULL) AND ("vehicle_id" IS NULL)) OR (("scope" = 'driver'::"public"."payment_profile_scope") AND ("driver_id" IS NOT NULL) AND ("vehicle_id" IS NULL)) OR (("scope" = 'vehicle'::"public"."payment_profile_scope") AND ("vehicle_id" IS NOT NULL) AND ("driver_id" IS NULL)))),
    CONSTRAINT "payment_profiles_stretcher_check" CHECK (("stretcher_surcharge" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_wait_rate_check" CHECK (("wait_time_rate" >= (0)::numeric)),
    CONSTRAINT "payment_profiles_weekend_multiplier_check" CHECK (("weekend_multiplier" >= (1)::numeric))
);


ALTER TABLE "public"."payment_profiles" OWNER TO "postgres";


COMMENT ON COLUMN "public"."payment_profiles"."included_distance" IS 'Distance (in this profile''s distance_unit) already covered by base_fare. per_unit_rate is charged only on distance beyond this band.';



COMMENT ON COLUMN "public"."payment_profiles"."auto_generate" IS 'Include this profile in unattended period generation. Manual generation always covers every profile. Generated lines are always unpaid.';



ALTER TABLE "public"."payment_profiles" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_profiles_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_run_items" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "payment_period_id" bigint NOT NULL,
    "trip_id" bigint,
    "driver_id" bigint NOT NULL,
    "vehicle_id" bigint,
    "profile_id" bigint,
    "profile_name" "text",
    "profile_scope" "public"."payment_profile_scope",
    "trip_date" "date",
    "trip_type" "text",
    "currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "distance_billed" numeric(12,4) DEFAULT 0 NOT NULL,
    "distance_unit" "public"."payment_distance_unit",
    "billable_minutes" numeric(10,2) DEFAULT 0 NOT NULL,
    "base_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "distance_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "time_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "wait_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "delay_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "surcharge_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "multiplier" numeric(10,4) DEFAULT 1 NOT NULL,
    "adjustment_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "gross_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "deduction_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "net_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "is_paid" boolean DEFAULT false NOT NULL,
    "paid_amount" numeric(14,2) DEFAULT 0 NOT NULL,
    "paid_at" timestamp with time zone,
    "paid_by" bigint,
    "payment_reference" "text",
    "payment_note" "text",
    "snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "deadhead_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT "payment_run_items_non_negative" CHECK ((("base_amount" >= (0)::numeric) AND ("distance_amount" >= (0)::numeric) AND ("time_amount" >= (0)::numeric) AND ("wait_amount" >= (0)::numeric) AND ("delay_amount" >= (0)::numeric) AND ("surcharge_amount" >= (0)::numeric) AND ("gross_amount" >= (0)::numeric) AND ("net_amount" >= (0)::numeric) AND ("paid_amount" >= (0)::numeric))),
    CONSTRAINT "payment_run_items_trip_type_check" CHECK ((("trip_type" IS NULL) OR ("trip_type" = ANY (ARRAY['one'::"text", 'round'::"text"]))))
);


ALTER TABLE "public"."payment_run_items" OWNER TO "postgres";


ALTER TABLE "public"."payment_run_items" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_run_items_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payment_settings" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "timezone" "text" DEFAULT 'UTC'::"text" NOT NULL,
    "week_start" smallint DEFAULT 1 NOT NULL,
    "default_frequency" "public"."payment_period_frequency" DEFAULT 'weekly'::"public"."payment_period_frequency" NOT NULL,
    "default_profile_id" bigint,
    "auto_generate" boolean DEFAULT false NOT NULL,
    "auto_generate_frequency" "public"."payment_period_frequency" DEFAULT 'weekly'::"public"."payment_period_frequency" NOT NULL,
    "auto_generate_weekday" smallint,
    "auto_generate_day_of_month" smallint,
    "created_by" "uuid",
    CONSTRAINT "payment_settings_auto_dom_check" CHECK ((("auto_generate_day_of_month" IS NULL) OR (("auto_generate_day_of_month" >= 1) AND ("auto_generate_day_of_month" <= 28)))),
    CONSTRAINT "payment_settings_auto_weekday_check" CHECK ((("auto_generate_weekday" IS NULL) OR (("auto_generate_weekday" >= 1) AND ("auto_generate_weekday" <= 7)))),
    CONSTRAINT "payment_settings_week_start_check" CHECK ((("week_start" >= 1) AND ("week_start" <= 7)))
);


ALTER TABLE "public"."payment_settings" OWNER TO "postgres";


ALTER TABLE "public"."payment_settings" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payment_settings_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."pull_in_out_history" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "driver_id" bigint,
    "org_id" bigint,
    "odometer_reading" "text",
    "pull_type" "public"."PullType",
    "unique_identifier" "text" NOT NULL,
    "time" timestamp with time zone,
    "lat_lon" "text"
);


ALTER TABLE "public"."pull_in_out_history" OWNER TO "postgres";


COMMENT ON COLUMN "public"."pull_in_out_history"."lat_lon" IS 'Where the driver pulled out or pulled in, as "lat,lon". NULL when the location could not be obtained. Used to anchor automatic driver assignment for offline drivers.';



ALTER TABLE "public"."pull_in_out_history" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."pull_in_out_history_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."trip_payout_disputes" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" bigint NOT NULL,
    "trip_id" bigint NOT NULL,
    "driver_id" bigint NOT NULL,
    "reason" "text" NOT NULL,
    "details" "text",
    "reported_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "reported_currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "reported_profile_id" bigint,
    "reported_profile_name" "text",
    "snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "confirmed_amount" numeric(12,2),
    "confirmed_run_item_id" bigint,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "resolution_note" "text",
    "resolved_by" "uuid",
    "resolved_at" timestamp with time zone,
    CONSTRAINT "trip_payout_disputes_details_check" CHECK ((("details" IS NULL) OR ("length"("details") <= 1000))),
    CONSTRAINT "trip_payout_disputes_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'under_review'::"text", 'resolved'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."trip_payout_disputes" OWNER TO "postgres";


ALTER TABLE "public"."trip_payout_disputes" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."trip_payout_disputes_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."trip_routes" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "trip_id" bigint,
    "lat_lon" "text"
);


ALTER TABLE "public"."trip_routes" OWNER TO "postgres";


ALTER TABLE "public"."trip_routes" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."trip_routes_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."trips" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "charges_per_mile" "text",
    "fixed_charges" "text",
    "passenger_id" bigint,
    "funding_source" bigint,
    "authorization" "text",
    "caller" "text",
    "extra_passengers" "jsonb",
    "trip_type" "public"."tripType" DEFAULT 'round'::"public"."tripType",
    "trip_way" "public"."tripWay" DEFAULT 'appt'::"public"."tripWay",
    "space_type" "public"."spaceType" DEFAULT 'amb'::"public"."spaceType",
    "org_id" bigint,
    "pickup_comment" "text",
    "drop_off_comment" "text",
    "destination_name" "text",
    "destination_phone" "text",
    "wheel_chair" boolean DEFAULT false,
    "driver_id" bigint,
    "order_index" smallint DEFAULT '0'::smallint,
    "pickup_latlong" "text" DEFAULT '0.0'::"text",
    "drop_latlong" "text" DEFAULT '0'::"text",
    "drop_off_address" "jsonb",
    "pick_up_address" "jsonb",
    "location_verified_by_user" boolean DEFAULT false,
    "return_pickup_comment" "text",
    "return_drop_off_comment" "text",
    "trip_status" "public"."tripStatus" DEFAULT 'pending'::"public"."tripStatus",
    "appt_completed" boolean DEFAULT false,
    "pick_up_otp" "text",
    "return_pick_up_otp" "text",
    "passenger_feedback" "jsonb",
    "last_event" "text",
    "last_event_for_driver" "text",
    "last_event_for_admin" "text",
    "driver_feedback" "jsonb",
    "cancelled_by_passenger" boolean DEFAULT false,
    "user_cancellation_reason" "text",
    "mileage" "jsonb" DEFAULT '{"pickup": {"miles": 0, "miles_covered": 0, "customer_miles": "0"}, "return": {"miles": 0, "miles_covered": 0, "customer_miles": "0"}}'::"jsonb",
    "actual_time" "jsonb" DEFAULT '{"pickup": {"drop": null, "pickup": null}, "return": {"drop": null, "pickup": null}}'::"jsonb",
    "trip_number" "text",
    "signature_timestamp" "jsonb" DEFAULT '{"pickup": null, "return": null}'::"jsonb",
    "appt_sign" bigint[],
    "return_sign" bigint[],
    "route" "jsonb"[],
    "unique_trip_number" "text",
    "return_date" timestamp with time zone,
    "trip_date" "date",
    "appointment_date" "date",
    "return_trip_date" "date",
    "return_appointment_date" "date",
    "trip_time_only" time without time zone,
    "appointment_time_only" time without time zone,
    "return_trip_time_only" time without time zone,
    "return_appointment_time_only" time without time zone
);


ALTER TABLE "public"."trips" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."trips_cancelled_by_users" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "cancelled_by" bigint,
    "accepted_by" bigint,
    "reason" "text",
    "org_id" bigint,
    "trip_id" bigint,
    "is_resolved" boolean DEFAULT false
);


ALTER TABLE "public"."trips_cancelled_by_users" OWNER TO "postgres";


ALTER TABLE "public"."trips_cancelled_by_users" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."trips_cancelled_by_users_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



ALTER TABLE "public"."trips" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."trips_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."users" (
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "email" "text",
    "org_id" bigint,
    "id" bigint NOT NULL,
    "uuid" "uuid",
    "mobile" "text",
    "user_type" "public"."user_type",
    "name" "text",
    "address" "jsonb",
    "fcmToken" "text",
    "signature" bigint[] DEFAULT '{}'::bigint[],
    "is_active" boolean DEFAULT true
);


ALTER TABLE "public"."users" OWNER TO "postgres";


COMMENT ON COLUMN "public"."users"."org_id" IS 'FK for org table (id)';



ALTER TABLE "public"."users" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."users_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."vehicles" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "name" "text",
    "make" "text",
    "model" "text",
    "color" "text",
    "year" "text",
    "smartphone_login" "text",
    "vin" "text",
    "others" "text",
    "license_plate" "text",
    "expiration" "date",
    "comment" "text",
    "in_active" boolean DEFAULT false,
    "logistic_care" "text",
    "org_id" bigint,
    "vehicle_group" "text",
    "capacity_type" "text",
    "mas_vehicle_type" "text",
    "driver_id" bigint
);


ALTER TABLE "public"."vehicles" OWNER TO "postgres";


ALTER TABLE "public"."vehicles" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."vehicles_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



ALTER TABLE ONLY "public"."org"
    ADD CONSTRAINT "Org_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."desktop"
    ADD CONSTRAINT "desktop_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."desktop"
    ADD CONSTRAINT "desktop_uuid_key" UNIQUE ("uuid");



ALTER TABLE ONLY "public"."drivers"
    ADD CONSTRAINT "drivers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."funding_sources"
    ADD CONSTRAINT "funding_sources_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."login_history"
    ADD CONSTRAINT "login_history_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."org"
    ADD CONSTRAINT "org_admin_key" UNIQUE ("admin");



ALTER TABLE ONLY "public"."passengers"
    ADD CONSTRAINT "passengers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_unique_range" UNIQUE ("org_id", "period_start", "period_end");



ALTER TABLE ONLY "public"."payment_profiles"
    ADD CONSTRAINT "payment_profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_period_trip_key" UNIQUE ("payment_period_id", "trip_id");



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payment_settings"
    ADD CONSTRAINT "payment_settings_org_id_key" UNIQUE ("org_id");



ALTER TABLE ONLY "public"."payment_settings"
    ADD CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."pull_in_out_history"
    ADD CONSTRAINT "pull_in_out_history_pkey" PRIMARY KEY ("id", "unique_identifier");



ALTER TABLE ONLY "public"."pull_in_out_history"
    ADD CONSTRAINT "pull_in_out_history_unique_identifier_key" UNIQUE ("unique_identifier");



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."trip_routes"
    ADD CONSTRAINT "trip_routes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."trips_cancelled_by_users"
    ADD CONSTRAINT "trips_cancelled_by_users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_unique_trip_number_key" UNIQUE ("unique_trip_number");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_uuid_key" UNIQUE ("uuid");



ALTER TABLE ONLY "public"."vehicles"
    ADD CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_payment_adjustments_period_driver" ON "public"."payment_adjustments" USING "btree" ("payment_period_id", "driver_id") WHERE ("is_deleted" = false);



CREATE INDEX "idx_payment_audit_org_time" ON "public"."payment_audit_log" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_payment_audit_period" ON "public"."payment_audit_log" USING "btree" ("payment_period_id", "created_at" DESC);



CREATE INDEX "idx_payment_audit_run_item" ON "public"."payment_audit_log" USING "btree" ("run_item_id") WHERE ("run_item_id" IS NOT NULL);



CREATE INDEX "idx_payment_periods_org_start" ON "public"."payment_periods" USING "btree" ("org_id", "period_start" DESC);



CREATE INDEX "idx_payment_periods_org_status" ON "public"."payment_periods" USING "btree" ("org_id", "status");



CREATE INDEX "idx_payment_profiles_auto" ON "public"."payment_profiles" USING "btree" ("org_id", "id") WHERE "auto_generate";



CREATE INDEX "idx_payment_profiles_org_driver" ON "public"."payment_profiles" USING "btree" ("org_id", "driver_id") WHERE ("driver_id" IS NOT NULL);



CREATE INDEX "idx_payment_profiles_org_scope" ON "public"."payment_profiles" USING "btree" ("org_id", "scope", "is_active");



CREATE INDEX "idx_payment_profiles_org_vehicle" ON "public"."payment_profiles" USING "btree" ("org_id", "vehicle_id") WHERE ("vehicle_id" IS NOT NULL);



CREATE INDEX "idx_payment_run_items_org_driver" ON "public"."payment_run_items" USING "btree" ("org_id", "driver_id");



CREATE INDEX "idx_payment_run_items_paid_by" ON "public"."payment_run_items" USING "btree" ("paid_by") WHERE ("paid_by" IS NOT NULL);



CREATE INDEX "idx_payment_run_items_period" ON "public"."payment_run_items" USING "btree" ("payment_period_id");



CREATE INDEX "idx_payment_run_items_period_paid" ON "public"."payment_run_items" USING "btree" ("payment_period_id", "is_paid");



CREATE INDEX "idx_payment_run_items_trip" ON "public"."payment_run_items" USING "btree" ("trip_id") WHERE ("trip_id" IS NOT NULL);



CREATE INDEX "idx_pull_in_out_history_driver_pulled" ON "public"."pull_in_out_history" USING "btree" ("driver_id", "time" DESC) WHERE ("lat_lon" IS NOT NULL);



CREATE INDEX "idx_pull_in_out_history_driver_time" ON "public"."pull_in_out_history" USING "btree" ("driver_id", "time" DESC);



CREATE INDEX "idx_trip_payout_disputes_driver" ON "public"."trip_payout_disputes" USING "btree" ("driver_id", "created_at" DESC);



CREATE INDEX "idx_trip_payout_disputes_open" ON "public"."trip_payout_disputes" USING "btree" ("org_id", "created_at" DESC) WHERE ("status" = ANY (ARRAY['open'::"text", 'under_review'::"text"]));



CREATE INDEX "idx_trip_payout_disputes_trip" ON "public"."trip_payout_disputes" USING "btree" ("trip_id");



CREATE INDEX "idx_trips_appointment_date" ON "public"."trips" USING "btree" ("appointment_date");



CREATE INDEX "idx_trips_return_appointment_date" ON "public"."trips" USING "btree" ("return_appointment_date");



CREATE INDEX "idx_trips_return_trip_date" ON "public"."trips" USING "btree" ("return_trip_date");



CREATE INDEX "idx_trips_trip_date" ON "public"."trips" USING "btree" ("trip_date");



CREATE UNIQUE INDEX "trip_payout_disputes_one_open_uidx" ON "public"."trip_payout_disputes" USING "btree" ("trip_id", "driver_id") WHERE ("status" = ANY (ARRAY['open'::"text", 'under_review'::"text"]));



CREATE UNIQUE INDEX "uq_payment_profiles_single_active_default" ON "public"."payment_profiles" USING "btree" ("org_id") WHERE (("scope" = 'default'::"public"."payment_profile_scope") AND "is_active");



CREATE OR REPLACE TRIGGER "trg_guard_payment_period_status" BEFORE INSERT OR UPDATE ON "public"."payment_periods" FOR EACH ROW EXECUTE FUNCTION "public"."guard_payment_period_status"();



CREATE OR REPLACE TRIGGER "trg_guard_payment_settlement" BEFORE INSERT OR UPDATE ON "public"."payment_run_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_payment_settlement_columns"();



CREATE OR REPLACE TRIGGER "trg_guard_trip_payout_dispute_owner" BEFORE INSERT ON "public"."trip_payout_disputes" FOR EACH ROW EXECUTE FUNCTION "public"."guard_trip_payout_dispute_owner"();



ALTER TABLE ONLY "public"."desktop"
    ADD CONSTRAINT "desktop_uuid_fkey" FOREIGN KEY ("uuid") REFERENCES "public"."users"("uuid");



ALTER TABLE ONLY "public"."funding_sources"
    ADD CONSTRAINT "funding_sources_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."login_history"
    ADD CONSTRAINT "login_history_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."login_history"
    ADD CONSTRAINT "login_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id");



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_driver_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_period_fkey" FOREIGN KEY ("payment_period_id") REFERENCES "public"."payment_periods"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_adjustments"
    ADD CONSTRAINT "payment_adjustments_trip_fkey" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_generated_by_fkey" FOREIGN KEY ("generated_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_periods"
    ADD CONSTRAINT "payment_periods_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_profiles"
    ADD CONSTRAINT "payment_profiles_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_profiles"
    ADD CONSTRAINT "payment_profiles_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_profiles"
    ADD CONSTRAINT "payment_profiles_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_driver_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_paid_by_fkey" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_period_fkey" FOREIGN KEY ("payment_period_id") REFERENCES "public"."payment_periods"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_profile_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."payment_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_trip_fkey" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_run_items"
    ADD CONSTRAINT "payment_run_items_vehicle_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_settings"
    ADD CONSTRAINT "payment_settings_default_profile_fkey" FOREIGN KEY ("default_profile_id") REFERENCES "public"."payment_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payment_settings"
    ADD CONSTRAINT "payment_settings_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."desktop"
    ADD CONSTRAINT "public_desktop_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."drivers"
    ADD CONSTRAINT "public_drivers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."drivers"
    ADD CONSTRAINT "public_drivers_uuid_fkey" FOREIGN KEY ("uuid") REFERENCES "public"."users"("uuid");



ALTER TABLE ONLY "public"."org"
    ADD CONSTRAINT "public_org_admin_fkey" FOREIGN KEY ("admin") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."passengers"
    ADD CONSTRAINT "public_passengers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."passengers"
    ADD CONSTRAINT "public_passengers_uuid_fkey" FOREIGN KEY ("uuid") REFERENCES "public"."users"("uuid");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "public_users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."vehicles"
    ADD CONSTRAINT "public_vehicles_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."pull_in_out_history"
    ADD CONSTRAINT "pull_in_out_history_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id");



ALTER TABLE ONLY "public"."pull_in_out_history"
    ADD CONSTRAINT "pull_in_out_history_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_driver_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_org_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_profile_fkey" FOREIGN KEY ("reported_profile_id") REFERENCES "public"."payment_profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_run_item_fkey" FOREIGN KEY ("confirmed_run_item_id") REFERENCES "public"."payment_run_items"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."trip_payout_disputes"
    ADD CONSTRAINT "trip_payout_disputes_trip_fkey" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."trip_routes"
    ADD CONSTRAINT "trip_routes_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id");



ALTER TABLE ONLY "public"."trips_cancelled_by_users"
    ADD CONSTRAINT "trips_cancelled_by_users_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "public"."drivers"("id");



ALTER TABLE ONLY "public"."trips_cancelled_by_users"
    ADD CONSTRAINT "trips_cancelled_by_users_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "public"."drivers"("id");



ALTER TABLE ONLY "public"."trips_cancelled_by_users"
    ADD CONSTRAINT "trips_cancelled_by_users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."trips_cancelled_by_users"
    ADD CONSTRAINT "trips_cancelled_by_users_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_funding_source_fkey" FOREIGN KEY ("funding_source") REFERENCES "public"."funding_sources"("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."org"("id");



ALTER TABLE ONLY "public"."trips"
    ADD CONSTRAINT "trips_passenger_id_fkey" FOREIGN KEY ("passenger_id") REFERENCES "public"."passengers"("id");



ALTER TABLE ONLY "public"."vehicles"
    ADD CONSTRAINT "vehicles_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id");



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



ALTER TABLE "public"."desktop" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."drivers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."funding_sources" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "insert for auth" ON "public"."drivers" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "insert for auth" ON "public"."passengers" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "insert for authenticated" ON "public"."vehicles" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "insert tor auth" ON "public"."desktop" FOR INSERT TO "authenticated" WITH CHECK (true);



ALTER TABLE "public"."login_history" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."org" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."passengers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payment_adjustments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payment_admin_write_adjustments" ON "public"."payment_adjustments" TO "authenticated" USING ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id"))) WITH CHECK ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id")));



CREATE POLICY "payment_admin_write_profiles" ON "public"."payment_profiles" TO "authenticated" USING ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id"))) WITH CHECK ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id")));



CREATE POLICY "payment_admin_write_settings" ON "public"."payment_settings" TO "authenticated" USING ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id"))) WITH CHECK ((("org_id" = "public"."current_desktop_org_id"()) AND "public"."is_payment_org_admin"("org_id")));



ALTER TABLE "public"."payment_audit_log" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payment_desktop_write_items" ON "public"."payment_run_items" TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"())) WITH CHECK (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_desktop_write_periods" ON "public"."payment_periods" TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"())) WITH CHECK (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_driver_read_profiles" ON "public"."payment_profiles" FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM "public"."users" "u"
  WHERE (("u"."uuid" = "auth"."uid"()) AND ("u"."user_type" = 'driver'::"public"."user_type") AND ("u"."is_active" IS NOT FALSE) AND ("u"."org_id" = "payment_profiles"."org_id")))) AND "is_active" AND (("scope" = 'default'::"public"."payment_profile_scope") OR (("scope" = 'driver'::"public"."payment_profile_scope") AND ("driver_id" = ANY ("public"."current_user_driver_ids"()))) OR (("scope" = 'vehicle'::"public"."payment_profile_scope") AND ("vehicle_id" = ANY ("public"."current_user_vehicle_ids"()))))));



CREATE POLICY "payment_driver_read_run_items" ON "public"."payment_run_items" FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM "public"."users" "u"
  WHERE (("u"."uuid" = "auth"."uid"()) AND ("u"."user_type" = 'driver'::"public"."user_type") AND ("u"."is_active" IS NOT FALSE) AND ("u"."org_id" = "payment_run_items"."org_id")))) AND ("driver_id" = ANY ("public"."current_user_driver_ids"()))));



CREATE POLICY "payment_insert_audit" ON "public"."payment_audit_log" FOR INSERT TO "authenticated" WITH CHECK (("org_id" = "public"."current_desktop_org_id"()));



ALTER TABLE "public"."payment_periods" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payment_profiles" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payment_run_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "payment_select_own_org" ON "public"."payment_adjustments" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_select_own_org" ON "public"."payment_audit_log" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_select_own_org" ON "public"."payment_periods" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_select_own_org" ON "public"."payment_profiles" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_select_own_org" ON "public"."payment_run_items" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "payment_select_own_org" ON "public"."payment_settings" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"()));



ALTER TABLE "public"."payment_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."pull_in_out_history" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "select for authenticated users" ON "public"."desktop" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "select for authenticated users" ON "public"."drivers" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "select for authenticated users" ON "public"."passengers" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "select for authenticated users" ON "public"."vehicles" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."trip_payout_disputes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "trip_payout_disputes_desktop_all" ON "public"."trip_payout_disputes" TO "authenticated" USING (("org_id" = "public"."current_desktop_org_id"())) WITH CHECK (("org_id" = "public"."current_desktop_org_id"()));



CREATE POLICY "trip_payout_disputes_driver_insert" ON "public"."trip_payout_disputes" FOR INSERT TO "authenticated" WITH CHECK (((EXISTS ( SELECT 1
   FROM "public"."users" "u"
  WHERE (("u"."uuid" = "auth"."uid"()) AND ("u"."user_type" = 'driver'::"public"."user_type") AND ("u"."is_active" IS NOT FALSE)))) AND ("driver_id" = ANY ("public"."current_user_driver_ids"())) AND (EXISTS ( SELECT 1
   FROM "public"."trips" "t"
  WHERE (("t"."id" = "trip_payout_disputes"."trip_id") AND ("t"."driver_id" = ANY ("public"."current_user_driver_ids"())) AND ("t"."org_id" = "trip_payout_disputes"."org_id"))))));



CREATE POLICY "trip_payout_disputes_driver_select" ON "public"."trip_payout_disputes" FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM "public"."users" "u"
  WHERE (("u"."uuid" = "auth"."uid"()) AND ("u"."user_type" = 'driver'::"public"."user_type") AND ("u"."is_active" IS NOT FALSE)))) AND ("driver_id" = ANY ("public"."current_user_driver_ids"()))));



ALTER TABLE "public"."trip_routes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."trips" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."trips_cancelled_by_users" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "udatae for authenticated" ON "public"."passengers" FOR UPDATE TO "authenticated" USING (true);



CREATE POLICY "update for authenticated" ON "public"."vehicles" FOR UPDATE TO "authenticated" USING (true);



CREATE POLICY "update for authenticated users" ON "public"."drivers" FOR UPDATE TO "authenticated" USING (true);



CREATE POLICY "update to authenticated" ON "public"."users" FOR UPDATE TO "authenticated" USING (true);



CREATE POLICY "update to authenticated " ON "public"."trips" FOR UPDATE TO "authenticated" USING (true);



CREATE POLICY "update to authnticated" ON "public"."desktop" FOR UPDATE TO "authenticated" USING (true);



ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."vehicles" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."current_desktop_org_id"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_desktop_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_desktop_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_desktop_org_id"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."current_user_driver_ids"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_user_driver_ids"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_user_driver_ids"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_user_driver_ids"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."current_user_org_id"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_user_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_user_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_user_org_id"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."current_user_vehicle_ids"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_user_vehicle_ids"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_user_vehicle_ids"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_user_vehicle_ids"() TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_payment_period_status"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_payment_period_status"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_payment_period_status"() TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_payment_settlement_columns"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_payment_settlement_columns"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_payment_settlement_columns"() TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_trip_payout_dispute_owner"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_trip_payout_dispute_owner"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_trip_payout_dispute_owner"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) TO "anon";
GRANT ALL ON FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_payment_org_admin"("p_org_id" bigint) TO "service_role";



GRANT ALL ON FUNCTION "public"."update_trip_route"("p_trip_id" integer, "p_lat" double precision, "p_lon" double precision) TO "anon";
GRANT ALL ON FUNCTION "public"."update_trip_route"("p_trip_id" integer, "p_lat" double precision, "p_lon" double precision) TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_trip_route"("p_trip_id" integer, "p_lat" double precision, "p_lon" double precision) TO "service_role";



GRANT ALL ON TABLE "public"."org" TO "anon";
GRANT ALL ON TABLE "public"."org" TO "authenticated";
GRANT ALL ON TABLE "public"."org" TO "service_role";



GRANT ALL ON SEQUENCE "public"."Org_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."Org_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."Org_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."desktop" TO "anon";
GRANT ALL ON TABLE "public"."desktop" TO "authenticated";
GRANT ALL ON TABLE "public"."desktop" TO "service_role";



GRANT ALL ON SEQUENCE "public"."desktop_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."desktop_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."desktop_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."drivers" TO "anon";
GRANT ALL ON TABLE "public"."drivers" TO "authenticated";
GRANT ALL ON TABLE "public"."drivers" TO "service_role";



GRANT ALL ON SEQUENCE "public"."drivers_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."drivers_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."drivers_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."funding_sources" TO "anon";
GRANT ALL ON TABLE "public"."funding_sources" TO "authenticated";
GRANT ALL ON TABLE "public"."funding_sources" TO "service_role";



GRANT ALL ON SEQUENCE "public"."funding_sources_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."funding_sources_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."funding_sources_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."login_history" TO "anon";
GRANT ALL ON TABLE "public"."login_history" TO "authenticated";
GRANT ALL ON TABLE "public"."login_history" TO "service_role";



GRANT ALL ON SEQUENCE "public"."login_history_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."login_history_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."login_history_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."passengers" TO "anon";
GRANT ALL ON TABLE "public"."passengers" TO "authenticated";
GRANT ALL ON TABLE "public"."passengers" TO "service_role";



GRANT ALL ON SEQUENCE "public"."passengers_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."passengers_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."passengers_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_adjustments" TO "anon";
GRANT ALL ON TABLE "public"."payment_adjustments" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_adjustments" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_adjustments_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_adjustments_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_adjustments_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_audit_log" TO "anon";
GRANT ALL ON TABLE "public"."payment_audit_log" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_audit_log" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_audit_log_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_audit_log_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_audit_log_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_periods" TO "anon";
GRANT ALL ON TABLE "public"."payment_periods" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_periods" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_periods_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_periods_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_periods_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_profiles" TO "anon";
GRANT ALL ON TABLE "public"."payment_profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_profiles" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_profiles_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_profiles_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_profiles_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_run_items" TO "anon";
GRANT ALL ON TABLE "public"."payment_run_items" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_run_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_run_items_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_run_items_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_run_items_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payment_settings" TO "anon";
GRANT ALL ON TABLE "public"."payment_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."payment_settings" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payment_settings_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payment_settings_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payment_settings_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."pull_in_out_history" TO "anon";
GRANT ALL ON TABLE "public"."pull_in_out_history" TO "authenticated";
GRANT ALL ON TABLE "public"."pull_in_out_history" TO "service_role";



GRANT ALL ON SEQUENCE "public"."pull_in_out_history_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."pull_in_out_history_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."pull_in_out_history_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."trip_payout_disputes" TO "anon";
GRANT ALL ON TABLE "public"."trip_payout_disputes" TO "authenticated";
GRANT ALL ON TABLE "public"."trip_payout_disputes" TO "service_role";



GRANT ALL ON SEQUENCE "public"."trip_payout_disputes_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."trip_payout_disputes_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."trip_payout_disputes_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."trip_routes" TO "anon";
GRANT ALL ON TABLE "public"."trip_routes" TO "authenticated";
GRANT ALL ON TABLE "public"."trip_routes" TO "service_role";



GRANT ALL ON SEQUENCE "public"."trip_routes_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."trip_routes_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."trip_routes_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."trips" TO "anon";
GRANT ALL ON TABLE "public"."trips" TO "authenticated";
GRANT ALL ON TABLE "public"."trips" TO "service_role";



GRANT ALL ON TABLE "public"."trips_cancelled_by_users" TO "anon";
GRANT ALL ON TABLE "public"."trips_cancelled_by_users" TO "authenticated";
GRANT ALL ON TABLE "public"."trips_cancelled_by_users" TO "service_role";



GRANT ALL ON SEQUENCE "public"."trips_cancelled_by_users_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."trips_cancelled_by_users_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."trips_cancelled_by_users_id_seq" TO "service_role";



GRANT ALL ON SEQUENCE "public"."trips_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."trips_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."trips_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."users" TO "anon";
GRANT ALL ON TABLE "public"."users" TO "authenticated";
GRANT ALL ON TABLE "public"."users" TO "service_role";



GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."vehicles" TO "anon";
GRANT ALL ON TABLE "public"."vehicles" TO "authenticated";
GRANT ALL ON TABLE "public"."vehicles" TO "service_role";



GRANT ALL ON SEQUENCE "public"."vehicles_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."vehicles_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."vehicles_id_seq" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";








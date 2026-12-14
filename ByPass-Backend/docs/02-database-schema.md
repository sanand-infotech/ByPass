# Database schema

> **Source and confidence.** Production's schema has not been dumped yet (that needs the database
> password). This page is assembled from the SQL files in the repos and checked against the live REST
> API where possible (see [00-audit-report.md](00-audit-report.md#database-confirmed-state-of-each-sql-change)).
> After `scripts/pull-remote.sh` runs, `database/remote/schema.sql` is the authoritative schema, and
> this page should be checked against it.

## Enums (from the notes in `schema.sql`)

| Type | Values |
|---|---|
| `blood_group` | A+, A-, B+, B-, AB+, AB-, O+, O- |
| `user_type` | desktop, passenger, driver |
| trip status (`trips.trip_status`) | pending, started, pickedUp, dropping, droppedOff, completed, cancelled |
| trip type (`trips.trip_type`) | one, round |
| trip way (`trips.trip_way`) | appt, return |
| space type (`trips.space_type`) | amb, wch, str, brk |
| pull type (`pull_in_out_history`) | pullIn, pullOut |

Payment enums (from `database_migration_payment.sql`):
- `payment_profile_scope`
- `payment_distance_unit`
- `payment_distance_source`
- `payment_period_frequency`
- `payment_period_status`
- `payment_round_mode`
- `payment_guarantee_basis`

## Relationships

```
org ─┬─ admin ─► auth.users
     ├─< users (org_id)          users.uuid = auth.users.id
     ├─< desktop    ── uuid ─► users.uuid
     ├─< drivers    ── uuid ─► users.uuid
     ├─< passengers ── uuid ─► users.uuid
     ├─< vehicles   ── driver_id ─► drivers
     ├─< funding_sources
     ├─< trips ── passenger_id ─► passengers, driver_id ─► drivers,
     │     │      funding_source ─► funding_sources        (no foreign key to vehicles)
     │     ├─< trip_routes (trip_id)
     │     ├─< trips_cancelled_by_users (trip_id; cancelled_by / accepted_by ─► drivers)
     │     └─< trip_payout_disputes, payment_run_items
     ├─< pull_in_out_history (driver_id ─► drivers)
     ├─< login_history (user_id ─► users)
     └─< payment_settings, payment_profiles, payment_periods ─< payment_run_items,
         payment_adjustments, payment_audit_log
```

## Core tables (Studio export, `database/reference/studio_export_schema.sql`)

Columns added later by migrations that are in production:
- `trips`: `trip_date`, `appointment_date`, `return_trip_date`, `return_appointment_date` and the
  `*_time_only` columns (`database_migration.sql`);
- `pull_in_out_history.lat_lon` (`database_migration_pull_location.sql`).

They may be missing from the tables below. Columns and tables added by `supabase/migrations` are listed in
[Migrations applied to production](#migrations-applied-to-production-supabasemigrations).

### `desktop`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `org_id` | bigint | yes |  |
| `client_code` | text | yes |  |
| `comment` | text | yes |  |
| `uuid` | uuid | yes |  |
| `full_passenger` | boolean | yes | `false` |
| `full_vehicle` | boolean | yes | `false` |
| `full_driver` | boolean | yes | `false` |
| `full_dispatch` | boolean | yes | `false` |

Keys and constraints:

- `primary key (id)`
- `unique (uuid)`
- `foreign KEY (uuid) references users (uuid)`
- `foreign KEY (org_id) references org (id)`

### `drivers`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `on` | text | yes |  |
| `mte` | text | yes |  |
| `me` | text | yes |  |
| `trips` | text | yes |  |
| `underperformed` | text | yes |  |
| `run` | text | yes |  |
| `last_event` | text | yes |  |
| `next_event` | text | yes |  |
| `uuid` | uuid | yes |  |
| `org_id` | bigint | yes |  |
| `client_code` | text | yes |  |
| `comment` | text | yes |  |
| `blood_group` | public.blood_group | yes |  |
| `organ_donor` | boolean | yes | `false` |
| `license_no` | text | yes |  |
| `license_class` | text | yes |  |
| `license_issue_date` | date | yes |  |
| `license_expiry_date` | date | yes |  |
| `address` | text | yes |  |
| `dob` | date | yes |  |
| `emergency_contact_name` | text | yes |  |
| `emergency_contact_number` | text | yes |  |
| `current_location` | text | yes |  |
| `is_inactive` | boolean | yes | `false` |
| `last_location` | text | yes |  |
| `pull_out_time` | timestamp with time zone | yes |  |
| `pull_in_time` | timestamp with time zone | yes |  |
| `on_break` | boolean | yes | `false` |
| `speed` | real | yes |  |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (uuid) references users (uuid)`

### `funding_sources`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `name` | text | yes |  |
| `org_id` | bigint | yes |  |
| `is_active` | boolean | yes | `true` |
| `org_name` | text | yes |  |
| `contact_person` | text | yes |  |
| `contact_number` | text | yes |  |
| `email` | text | yes |  |
| `comment` | text | yes |  |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (org_id) references org (id)`

### `login_history`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `login_at` | timestamp with time zone | no | `now()` |
| `org_id` | bigint | yes |  |
| `ip_address` | text | yes | `'0.0.0.0'::text` |
| `location` | text | yes | `'0,0'::text` |
| `user_id` | bigint | yes |  |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (user_id) references users (id)`

### `org`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `org_name` | character varying | yes |  |
| `admin` | uuid | yes |  |
| `logo` | text | yes |  |

Keys and constraints:

- `primary key (id)`
- `unique (admin)`
- `foreign KEY (admin) references auth.users (id)`

### `passengers`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `dob` | date | yes |  |
| `home_address` | text | yes |  |
| `drop_off_address` | text | yes |  |
| `client_code` | text | yes |  |
| `drop_off_phone` | text | yes |  |
| `uuid` | uuid | yes |  |
| `org_id` | bigint | yes |  |
| `comment` | text | yes |  |
| `home_address_2` | text | yes |  |
| `county` | text | yes |  |
| `is_active` | boolean | no | `true` |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (uuid) references users (uuid)`

### `pull_in_out_history`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `driver_id` | bigint | yes |  |
| `org_id` | bigint | yes |  |
| `odometer_reading` | text | yes |  |
| `pull_type` | public.PullType | yes |  |
| `unique_identifier` | text | no |  |
| `time` | timestamp with time zone | yes |  |

Keys and constraints:

- `primary key (id, unique_identifier)`
- `unique (unique_identifier)`
- `foreign KEY (driver_id) references drivers (id)`
- `foreign KEY (org_id) references org (id)`

### `trip_routes`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `trip_id` | bigint | yes |  |
| `lat_lon` | text | yes |  |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (trip_id) references trips (id)`

### `trips`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `charges_per_mile` | text | yes |  |
| `fixed_charges` | text | yes |  |
| `passenger_id` | bigint | yes |  |
| `funding_source` | bigint | yes |  |
| `authorization` | text | yes |  |
| `caller` | text | yes |  |
| `extra_passengers` | jsonb | yes |  |
| `trip_type` | public.tripType | yes | `'round'::"tripType"` |
| `trip_way` | public.tripWay | yes | `'appt'::"tripWay"` |
| `space_type` | public.spaceType | yes | `'amb'::"spaceType"` |
| `org_id` | bigint | yes |  |
| `pickup_comment` | text | yes |  |
| `drop_off_comment` | text | yes |  |
| `destination_name` | text | yes |  |
| `destination_phone` | text | yes |  |
| `wheel_chair` | boolean | yes | `false` |
| `driver_id` | bigint | yes |  |
| `order_index` | smallint | yes | `'0'::smallint` |
| `pickup_latlong` | text | yes | `'0.0'::text` |
| `drop_latlong` | text | yes | `'0'::text` |
| `drop_off_address` | jsonb | yes |  |
| `pick_up_address` | jsonb | yes |  |
| `location_verified_by_user` | boolean | yes | `false` |
| `return_pickup_comment` | text | yes |  |
| `return_drop_off_comment` | text | yes |  |
| `trip_status` | public.tripStatus | yes | `'pending'::"tripStatus"` |
| `appt_completed` | boolean | yes | `false` |
| `pick_up_otp` | text | yes |  |
| `return_pick_up_otp` | text | yes |  |
| `passenger_feedback` | jsonb | yes |  |
| `last_event` | text | yes |  |
| `last_event_for_driver` | text | yes |  |
| `last_event_for_admin` | text | yes |  |
| `driver_feedback` | jsonb | yes |  |
| `cancelled_by_passenger` | boolean | yes | `false` |
| `user_cancellation_reason` | text | yes |  |
| `mileage` | jsonb | yes | `'{"pickup": {"miles": 0, "miles_covered": 0, "customer_miles": "0"}, "return": {"miles": 0, "miles_covered": 0, "customer_miles": "0"}}'::jsonb` |
| `actual_time` | jsonb | yes | `'{"pickup": {"drop": null, "pickup": null}, "return": {"drop": null, "pickup": null}}'::jsonb` |
| `trip_number` | text | yes |  |
| `signature_timestamp` | jsonb | yes | `'{"pickup": null, "return": null}'::jsonb` |
| `appt_sign` | bigint[] | yes |  |
| `return_sign` | bigint[] | yes |  |
| `route` | jsonb[] | yes |  |
| `unique_trip_number` | text | yes |  |
| `return_date` | timestamp with time zone | yes |  |
| `trip_date` | date | yes |  |
| `appointment_date` | date | yes |  |
| `return_trip_date` | date | yes |  |
| `return_appointment_date` | date | yes |  |
| `trip_time_only` | time without time zone | yes |  |
| `appointment_time_only` | time without time zone | yes |  |
| `return_trip_time_only` | time without time zone | yes |  |
| `return_appointment_time_only` | time without time zone | yes |  |

Keys and constraints:

- `primary key (id)`
- `unique (unique_trip_number)`
- `foreign KEY (driver_id) references drivers (id)`
- `foreign KEY (funding_source) references funding_sources (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (passenger_id) references passengers (id)`

Indexes:

- `idx_trips_appointment_date (btree: appointment_date)`
- `idx_trips_return_appointment_date (btree: return_appointment_date)`
- `idx_trips_return_trip_date (btree: return_trip_date)`
- `idx_trips_trip_date (btree: trip_date)`

### `trips_cancelled_by_users`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `cancelled_by` | bigint | yes |  |
| `accepted_by` | bigint | yes |  |
| `reason` | text | yes |  |
| `org_id` | bigint | yes |  |
| `trip_id` | bigint | yes |  |
| `is_resolved` | boolean | yes | `false` |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (accepted_by) references drivers (id)`
- `foreign KEY (cancelled_by) references drivers (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (trip_id) references trips (id)`

### `users`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `created_at` | timestamp with time zone | no | `now()` |
| `email` | text | yes |  |
| `org_id` | bigint | yes |  |
| `id` | bigint (identity) | no |  |
| `uuid` | uuid | yes |  |
| `mobile` | text | yes |  |
| `user_type` | public.user_type | yes |  |
| `name` | text | yes |  |
| `address` | jsonb | yes |  |
| `fcmToken` | text | yes |  |
| `signature` | bigint[] | yes | `'{}'::bigint[]` |
| `is_active` | boolean | yes | `true` |

Keys and constraints:

- `primary key (id)`
- `unique (uuid)`
- `foreign KEY (org_id) references org (id)`

### `vehicles`

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | bigint (identity) | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `name` | text | yes |  |
| `make` | text | yes |  |
| `model` | text | yes |  |
| `color` | text | yes |  |
| `year` | text | yes |  |
| `smartphone_login` | text | yes |  |
| `vin` | text | yes |  |
| `others` | text | yes |  |
| `license_plate` | text | yes |  |
| `expiration` | date | yes |  |
| `comment` | text | yes |  |
| `in_active` | boolean | yes | `false` |
| `logistic_care` | text | yes |  |
| `org_id` | bigint | yes |  |
| `vehicle_group` | text | yes |  |
| `capacity_type` | text | yes |  |
| `mas_vehicle_type` | text | yes |  |
| `driver_id` | bigint | yes |  |

Keys and constraints:

- `primary key (id)`
- `foreign KEY (org_id) references org (id)`
- `foreign KEY (driver_id) references drivers (id)`

## Payment subsystem (in production)

Defined in `database/legacy/database_migration_payment*.sql`. Applied, per the REST checks.

| Object | Kind | Purpose |
|---|---|---|
| `payment_settings` | table | per-org pay settings (settlement schedule, …) |
| `payment_profiles` | table | pay rates by scope (org / driver / vehicle); `auto_generate`, `included_distance` |
| `payment_periods` | table | pay periods and their status |
| `payment_run_items` | table | per-trip pay lines in a period; `deadhead_amount` |
| `payment_adjustments` | table | manual bonuses / deductions |
| `payment_audit_log` | table | audit trail of payment changes |
| `trip_payout_disputes` | table | driver queries about a trip's pay |
| `current_user_org_id()`, `current_user_driver_ids()`, `current_user_vehicle_ids()` | SQL functions | RLS helpers for the driver's own rows |
| `current_desktop_org_id()`, `is_payment_org_admin()` | SQL functions | RLS helpers for desktop users |
| `guard_payment_settlement_columns`, `guard_payment_period_status`, `guard_trip_payout_dispute_owner` | trigger functions | stop drivers / non-admins changing protected columns |
| `payment_select_own_org`, `payment_admin_write_*`, `payment_desktop_write_*`, `payment_driver_read_*`, `trip_payout_disputes_*` | RLS policies | org-scoped read; admin-only writes; drivers read their own lines |

## Migrations applied to production (`supabase/migrations`)

All 16 files in `supabase/migrations` are live in production as of **2026-12-13**. They were applied by hand
in version order (see [08-migrations-and-rollback.md](08-migrations-and-rollback.md#production-state)), and
the read-only checks in each `database/deploy/<release>/verify_readonly.sql` pass. Each file has a rollback in
`database/rollbacks/`.

| Migration | Release | Adds |
|---|---|---|
| `20261130_driver_email_exists` | portal feature sync | `driver_email_exists(text)`: true for an active driver's email. Anon may call it. The driver apps' and portal's driver password reset use it |
| `20261209000100_pull_in_out_address` | portal feature sync | `pull_in_out_history.address` |
| `20261209000200_driver_support` | earlier, by hand | `drivers.alternate_phone`; `profile_change_requests`, `support_tickets`, `support_ticket_messages` with RLS, guard and notification triggers, and an apply-on-approval trigger |
| `20261209000300_payment_driver_settlement` | earlier, by hand | `early_settlement_requests` (RLS, overlap guard); a policy that lets drivers read `payment_settings` |
| `20261211000100_rls_tenant_isolation` | RLS hardening | org-scoped RLS policies on every core table, the `rls_*` helper functions, and the `guard_driver_review()` / `guard_drivers_update` guards |
| `20261211000200_storage_driver_documents_scope` | RLS hardening | restrictive Storage policies: `driver-documents` objects are visible only to their driver and that org's staff |
| `20261211000300_guard_driver_review_rejected` | RLS hardening | lets a driver resubmit a `rejected` document or vehicle record |
| `20261211000400_driver_payout_methods` | portal feature sync | `driver_payout_methods` and its functions (below) |
| `20261212000100_pull_in_out_vehicle_odometer` | portal feature sync | `pull_in_out_history.vehicle_id`; `vehicle_odometer_history()`, `vehicle_odometer_neighbours()`; a unique index that blocks duplicate pulls |
| `20261212000200_driver_location_history` | portal feature sync | `driver_location_history`, filled by a trigger on `drivers` |
| `20261213000100_passenger_trip_access` | passenger access | passenger booking policy `trips_insert_passenger`; `guard_trips_insert()`, a stricter `guard_trips_update()`; `current_org_time_zone()` |
| `20261213000200_notifications_inbox` | passenger access | `notifications` (in-app inbox) |
| `20261213000300_vehicle_paperwork_and_assignments` | portal feature sync | `vehicle_id` on `driver_vehicle_details` and `driver_documents`; `vehicle_driver_assignments`; read policies for the assigned driver |
| `20261213000400_dispatch_rules_and_trip_history` | portal feature sync | `dispatch_settings`, `trip_events`; passenger defaults; funding-source rules and rates; `trips.no_show_at`, `trips.billed_at` |
| `20261213000500_notifications_tracking_shifts` | portal feature sync | `trip_tracking_links` and `trip_tracking()`, `notification_templates`, `driver_shift_templates`; service levels and claim identifiers |
| `20261213000600_portal_email_exists` | portal feature sync | `portal_email_exists(text)`: true for an active portal (desktop) user's email. Anon may call it. The portal's Forgot password uses it |

Release folders: `database/deploy/20261211_rls_hardening`, `20261213_passenger_access`,
`20261213_portal_feature_sync`.

### New tables

"Staff" means the org admin or an active desktop user of the row's org (`rls_is_org_staff`). The service role
bypasses RLS.

| Table | Holds | Who can read / write |
|---|---|---|
| `driver_payout_methods` | a driver's bank account, Zelle, PayPal, Venmo, Cash App or other payout method; `is_default`, `archived_at`, generated `masked_detail` | the driver and staff manage them. `account_number` and `routing_number` are not readable by API roles: apps read `masked_detail`, and payment admins get full details only through `payout_method_full_details(id)`. "Remove" archives, never deletes |
| `driver_location_history` | every position a driver reports (`lat`, `lon`, `speed`, `on_break`, `recorded_at`), at most one per 10 s unless the break state changes | staff read their org's rows, a driver reads their own; only the trigger writes |
| `notifications` | in-app inbox: `user_id`, `trip_id`, `title`, `message`, `read_at` | a user reads their own rows and may set only `read_at`; only the service role inserts |
| `vehicle_driver_assignments` | one row per period a driver had a vehicle: `assigned_at` .. `unassigned_at`, `assigned_by`, `unassigned_by`, `source` (`portal`, `api`, `backfill`); one open period per vehicle | staff read and write; a driver reads their own |
| `dispatch_settings` | one row per org: late threshold, pickup calculation and lead time, average speed, return wait, will-call offset, auto-cancel return on no-show, default base and per-mile rates; `service_levels` (load / unload minutes per space type); `billing_npi`, `billing_tax_id`, `billing_address` | staff only |
| `trip_events` | trip change history: `at`, `actor_user_id`, `actor_name`, `source`, `action`, `changes` (jsonb), `note` | staff read; staff insert, and a driver may insert only for a trip assigned to them. Write the event **before** a change that unassigns the driver |
| `trip_tracking_links` | "Where's my ride" links: `token`, `expires_at`, `revoked_at` | staff only. Riders without an account read a trip through `trip_tracking(token)` |
| `notification_templates` | per-org message text per `event` and `channel`; `enabled` | staff only |
| `driver_shift_templates` | weekly shift pattern: `driver_id`, `weekday`, `start_time`, `end_time`, optional `vehicle_id` | staff write; staff and the driver read |

### Columns added to existing tables

| Table | Columns |
|---|---|
| `drivers` | `alternate_phone` |
| `pull_in_out_history` | `address`, `vehicle_id` (old rows keep `vehicle_id` NULL: who drove what back then is unknown) |
| `driver_vehicle_details`, `driver_documents` | `vehicle_id`: the vehicle the paperwork describes; `driver_id` is the driver who provided it. Uniqueness is now `(org_id, driver_id, vehicle_id)` and, for documents, `(org_id, driver_id, kind, vehicle_id)` |
| `passengers` | `default_space_type`, `default_funding_source_id`, `preferred_driver_id`, `home_phone`, `language` |
| `funding_sources` | `requires_authorization`, `base_rate`, `per_mile_rate`, `copay`, `lock_charges_after_billed`, `payer_id` |
| `trips` | `no_show_at`, `billed_at` |

### Functions the apps and the portal call

| Function | Who may call | Returns |
|---|---|---|
| `driver_email_exists(email)` | anon | true for an active driver account |
| `portal_email_exists(email)` | anon | true for an active portal (desktop) account |
| `trip_tracking(token)` | anon | a narrow view of one trip (status, times, cities, driver first name, vehicle, driver location) while the link is valid |
| `vehicle_odometer_history(vehicle_id, limit)`, `vehicle_odometer_neighbours(vehicle_id, time)` | signed-in users; only vehicles in the caller's org | a vehicle's odometer readings (history; the reading just before and just after a time) |
| `set_default_payout_method(id)`, `archive_payout_method(id)`, `payout_method_full_details(id)` | the driver / staff; full details for payment admins only | |
| `current_org_time_zone()` | signed-in users | the caller's org time zone |
| `purge_driver_location_history(keep_days)` | not granted to API roles; operators only | rows deleted (keeps at least 7 days) |

### Objects in production that no migration contains

Some objects were made by hand in production and are in no file here, so a database built from the
migrations differs from production. Known so far:

- **`guard_driver_review_update()`**, on triggers `trg_guard_driver_documents` and
  `trg_guard_driver_vehicle_details` (before update). It runs next to `guard_driver_review()`, but it has no
  exception for trusted callers: anyone who is not staff of the row's org is treated as the driver. It also
  stamps `updated_at`. A migration that updates these tables must pause these two triggers for its own
  updates, as `20261213000300` does. `tests/e2e/fixtures/zz_guard_driver_review_update.sql` copies it so local
  tests see it.

Before a release, compare production's triggers and functions with a local build (read-only), so a
hand-made object does not surprise the migration.

## Not recoverable from the repos

- The RLS policies on the 12 core tables. Anonymous callers see no rows in 11 of them; `trip_routes`
  is readable.
- Grants, views, extensions.
- The `update_trip_route(p_trip_id, p_lat, p_lon)` RPC (only described in a comment).
- Any other SQL functions or triggers created in the dashboard.

All of these come from the schema dump.

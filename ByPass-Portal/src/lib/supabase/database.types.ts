// Hand-authored Supabase types for the ByPass project.
//
// Source of truth: /routeme/schema.sql plus every
// /routeme/desktopadmin/database_migration_*.sql file (these add columns and
// tables on top of schema.sql — e.g. payment_profiles.included_distance and
// trips.trip_date/_time_only come from migrations, not schema.sql itself).
//
// There is no `supabase gen types` run against the live DB yet (no DB
// password / access token available in this environment) — once one is
// available, regenerate with:
//   supabase gen types typescript --project-id mnwsrhrzakuklllphvzv --schema public
// and reconcile against this file rather than discarding it, since this file
// also carries doc-comments ported from the Dart app and the SQL migrations
// that plain codegen won't produce.
//
// Design shortcut (deliberate): `Insert`/`Update` are `Partial<Row>` rather
// than precisely modelling which columns are NOT NULL-with-no-default. Real
// "is this required" validation belongs in zod schemas next to each form,
// not in the DB type — see src/lib/validations/*. Tightening these two per
// table later is additive and won't break callers.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

type Table<Row> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

// ---------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------

export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-"
export type PullType = "pullIn" | "pullOut"
export type SpaceType = "amb" | "wch" | "str" | "brk"
/** pending → started → pickedUp → dropping → droppedOff → completed, or cancelled at any point before completion. */
export type TripStatus =
  | "pending"
  | "started"
  | "pickedUp"
  | "dropping"
  | "droppedOff"
  | "completed"
  | "cancelled"
export type TripType = "one" | "round"
export type TripWay = "appt" | "return"
export type UserType = "desktop" | "passenger" | "driver"

export type PaymentProfileScope = "default" | "driver" | "vehicle"
export type PaymentDistanceUnit = "mile" | "km"
export type PaymentDistanceSource = "miles_covered" | "miles" | "customer_miles"
export type PaymentPeriodFrequency = "daily" | "weekly" | "biweekly" | "monthly" | "custom"
export type PaymentPeriodStatus = "draft" | "generated" | "approved" | "paid" | "closed"
export type PaymentRoundMode = "none" | "nearest" | "up" | "down"
export type PaymentGuaranteeBasis = "per_calendar_day" | "per_working_shift"
export type TripPayoutDisputeStatus = "open" | "under_review" | "resolved" | "rejected"

// ---------------------------------------------------------------------
// Core tables (schema.sql)
// ---------------------------------------------------------------------

export type OrgRow = {
  id: number
  created_at: string
  org_name: string | null
  /** uuid of the `users` row that is this org's single admin (auth.users.id). See extractOrgAdminPermissions in the Flutter app. */
  admin: string | null
  logo: string | null
  /** Organization profile (migration 20261217000100): IANA zone, and the place used for Home's weather. */
  time_zone?: string | null
  city?: string | null
  region?: string | null
  country?: string | null
  latitude?: number | null
  longitude?: number | null
  updated_at?: string | null
  /** ByPass root console (migration 20261219000100): run by Sanand ("managed") or by the org itself. */
  service_model?: OrgServiceModel
  /** Root console (migration 20261220000100): disabled or soft-deleted organisations can't sign in. */
  status?: OrgStatus
  status_reason?: string | null
  status_changed_at?: string | null
  deleted_at?: string | null
}

export type OrgServiceModel = "managed" | "portal_only"
export type OrgStatus = "active" | "disabled" | "deleted"

/** What Sanand charges an organisation (migration 20261220000100). Service role only. */
export type OrgBillingPlansRow = {
  org_id: number
  currency: string
  monthly_fee: number | string
  per_trip_fee: number | string
  included_trips: number
  tax_percent: number | string
  payment_terms_days: number
  billing_email: string | null
  gstin: string | null
  billing_address: string | null
  notes: string | null
  updated_at: string
  updated_by: string | null
}

export type OrgInvoiceStatus = "issued" | "paid" | "void"

/** Sanand's monthly invoice to an organisation (migration 20261220000100). Service role only. */
export type OrgInvoicesRow = {
  id: number
  created_at: string
  org_id: number
  invoice_number: string
  period_start: string
  period_end: string
  currency: string
  trip_count: number
  included_trips: number
  billable_trips: number
  monthly_fee: number | string
  per_trip_fee: number | string
  trip_amount: number | string
  subtotal: number | string
  tax_percent: number | string
  tax_amount: number | string
  total: number | string
  status: OrgInvoiceStatus
  due_date: string | null
  paid_at: string | null
  payment_reference: string | null
  notes: string | null
  bill_to: Record<string, unknown>
  created_by: string | null
}

export type PlatformTicketStatus = "open" | "answered" | "replied" | "closed"
export type PlatformTicketCategory = "billing" | "account" | "technical" | "feature" | "other"

/** An organisation's question to the ByPass team (migration 20261220000100). */
export type PlatformTicketsRow = {
  id: number
  created_at: string
  updated_at: string
  last_message_at: string
  org_id: number
  created_by: string | null
  created_by_name: string | null
  created_by_email: string | null
  category: PlatformTicketCategory
  subject: string
  status: PlatformTicketStatus
  closed_at: string | null
  closed_by: "org" | "platform" | null
}

export type PlatformTicketMessagesRow = {
  id: number
  created_at: string
  ticket_id: number
  author: "org" | "platform"
  author_uuid: string | null
  author_name: string | null
  body: string
}

/** Root console actions (migration 20261220000100). Kept after an organisation is erased. */
export type PlatformAuditLogRow = {
  id: number
  created_at: string
  actor_user_id: string | null
  actor_email: string | null
  org_id: number | null
  action: string
  details: Record<string, unknown>
}

/** Sanand staff who use the ByPass root console (migration 20261219000100). */
export type PlatformAdminsRow = {
  user_id: string
  created_at: string
  note: string | null
}

export type UsersRow = {
  id: number
  created_at: string
  email: string | null
  org_id: number | null
  /** auth.users.id. Not a FK to auth.users in this type layer (different schema). */
  uuid: string | null
  mobile: string | null
  user_type: UserType | null
  name: string | null
  address: Json | null
  fcmToken: string | null
  signature: number[] | null
  is_active: boolean | null
}

/** One row per desktop/admin console user, keyed by uuid -> users.uuid. Carries this console's own per-section permission flags (distinct from org-admin, which is `org.admin === users.uuid`). */
export type DesktopRow = {
  id: number
  created_at: string
  org_id: number | null
  client_code: string | null
  comment: string | null
  uuid: string | null
  full_passenger: boolean | null
  full_vehicle: boolean | null
  full_driver: boolean | null
  full_dispatch: boolean | null
  /** Per-feature access levels, e.g. {"dispatch":"edit","pay":"none"} (migration 20261217000100). See src/lib/auth/access.ts. */
  access?: Json | null
}

export type DriversRow = {
  id: number
  created_at: string
  on: string | null
  mte: string | null
  me: string | null
  trips: string | null
  underperformed: string | null
  run: string | null
  last_event: string | null
  next_event: string | null
  uuid: string | null
  org_id: number | null
  client_code: string | null
  comment: string | null
  blood_group: BloodGroup | null
  organ_donor: boolean | null
  license_no: string | null
  license_class: string | null
  license_issue_date: string | null
  license_expiry_date: string | null
  address: string | null
  dob: string | null
  emergency_contact_name: string | null
  emergency_contact_number: string | null
  current_location: string | null
  is_inactive: boolean | null
  /** "lat,lon" string, written every 10s/5m while Driving (see routeme/user README). Blank while the driver has never reported, not necessarily while offline. */
  last_location: string | null
  pull_out_time: string | null
  pull_in_time: string | null
  on_break: boolean | null
  speed: number | null
  alternate_phone?: string | null
}

export type VehiclesRow = {
  id: number
  created_at: string
  name: string | null
  make: string | null
  model: string | null
  color: string | null
  year: string | null
  smartphone_login: string | null
  vin: string | null
  others: string | null
  license_plate: string | null
  expiration: string | null
  comment: string | null
  in_active: boolean | null
  logistic_care: string | null
  org_id: number | null
  vehicle_group: string | null
  capacity_type: string | null
  mas_vehicle_type: string | null
  driver_id: number | null
}

export type PassengersRow = {
  id: number
  created_at: string
  dob: string | null
  home_address: string | null
  drop_off_address: string | null
  client_code: string | null
  drop_off_phone: string | null
  uuid: string | null
  org_id: number | null
  comment: string | null
  home_address_2: string | null
  county: string | null
  is_active: boolean
  default_space_type: SpaceType | null
  default_funding_source_id: number | null
  preferred_driver_id: number | null
  home_phone: string | null
  language: string | null
}

export type FundingSourcesRow = {
  id: number
  created_at: string
  name: string | null
  org_id: number | null
  is_active: boolean | null
  org_name: string | null
  contact_person: string | null
  contact_number: string | null
  email: string | null
  comment: string | null
  requires_authorization: boolean
  base_rate: number | null
  per_mile_rate: number | null
  copay: number | null
  lock_charges_after_billed: boolean
  payer_id: string | null
}

export type LoginHistoryRow = {
  id: number
  login_at: string
  org_id: number | null
  ip_address: string | null
  /** "lat,lon" string, default '0,0'. */
  location: string | null
  user_id: number | null
}

export type PullInOutHistoryRow = {
  id: number
  created_at: string
  driver_id: number | null
  org_id: number | null
  odometer_reading: string | null
  pull_type: PullType | null
  unique_identifier: string
  time: string | null
  /** "lat,lon", NULL when unknown. Anchors automatic driver assignment for offline drivers (migration: pull_location). */
  lat_lon: string | null
  address?: string | null
  /** Vehicle the pull was recorded in; odometer history is per vehicle (NULL for pre-migration rows). */
  vehicle_id?: number | null
}

/** Written only by the trg_drivers_record_location trigger (migration 20261212000200). */
export type DriverLocationHistoryRow = {
  id: number
  org_id: number
  driver_id: number
  recorded_at: string
  lat: number
  lon: number
  speed: number | null
  on_break: boolean
}

export type TripRoutesRow = {
  id: number
  created_at: string
  trip_id: number | null
  /** "lat,lon" breadcrumb. NEVER delete rows from this table — admin Track Record depends on full history, including gaps. */
  lat_lon: string | null
}

export type TripsRow = {
  id: number
  created_at: string
  charges_per_mile: string | null
  fixed_charges: string | null
  passenger_id: number | null
  funding_source: number | null
  authorization: string | null
  caller: string | null
  extra_passengers: Json | null
  trip_type: TripType | null
  trip_way: TripWay | null
  space_type: SpaceType | null
  org_id: number | null
  pickup_comment: string | null
  drop_off_comment: string | null
  destination_name: string | null
  destination_phone: string | null
  wheel_chair: boolean | null
  driver_id: number | null
  order_index: number | null
  pickup_latlong: string | null
  drop_latlong: string | null
  drop_off_address: Json | null
  pick_up_address: Json | null
  location_verified_by_user: boolean | null
  return_pickup_comment: string | null
  return_drop_off_comment: string | null
  trip_status: TripStatus | null
  appt_completed: boolean | null
  pick_up_otp: string | null
  return_pick_up_otp: string | null
  passenger_feedback: Json | null
  last_event: string | null
  last_event_for_driver: string | null
  last_event_for_admin: string | null
  driver_feedback: Json | null
  cancelled_by_passenger: boolean | null
  user_cancellation_reason: string | null
  /** `{ pickup: { miles, miles_covered, customer_miles }, return: {...} }`. `miles_covered` (Haversine over trip_routes breadcrumbs) is the only field payments bill on by default — see payment_distance_source. */
  mileage: Json | null
  /** `{ pickup: { pickup, drop }, return: { pickup, drop } }` timestamps. */
  actual_time: Json | null
  trip_number: string | null
  signature_timestamp: Json | null
  appt_sign: number[] | null
  return_sign: number[] | null
  route: Json[] | null
  unique_trip_number: string | null
  return_date: string | null
  trip_date: string | null
  appointment_date: string | null
  return_trip_date: string | null
  return_appointment_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  no_show_at: string | null
  billed_at: string | null
}

export type TripsCancelledByUsersRow = {
  id: number
  created_at: string
  cancelled_by: number | null
  accepted_by: number | null
  reason: string | null
  org_id: number | null
  trip_id: number | null
  is_resolved: boolean | null
}

// ---------------------------------------------------------------------
// Payment tables (database_migration_payment*.sql)
// ---------------------------------------------------------------------

export type PaymentSettingsRow = {
  id: number
  created_at: string
  org_id: number
  currency: string
  timezone: string
  /** 1 = Monday .. 7 = Sunday (ISO-8601). */
  week_start: number
  default_frequency: PaymentPeriodFrequency
  default_profile_id: number | null
  auto_generate: boolean
  auto_generate_frequency: PaymentPeriodFrequency
  auto_generate_weekday: number | null
  auto_generate_day_of_month: number | null
  created_by: string | null
  /** Display/entry unit for distances org-wide (migration 20261215000100). Stored distances stay in miles. Optional until that migration is applied. */
  distance_unit?: PaymentDistanceUnit
}

export type PaymentPayModel = "per_distance" | "revenue_share"

export type PaymentProfilesRow = {
  id: number
  created_at: string
  updated_at: string
  org_id: number
  name: string
  scope: PaymentProfileScope
  driver_id: number | null
  vehicle_id: number | null
  priority: number
  is_active: boolean
  effective_from: string | null
  effective_to: string | null
  currency: string
  distance_unit: PaymentDistanceUnit
  distance_source: PaymentDistanceSource
  base_fare: number
  /** Distance (in distance_unit) already covered by base_fare; per_unit_rate only bills distance beyond this. 0 preserves "bill every mile" behaviour. */
  included_distance: number
  per_unit_rate: number
  per_minute_rate: number
  minimum_fare: number
  max_billable_distance: number | null
  max_billable_minutes: number | null
  delay_threshold_minutes: number
  delay_rate: number
  free_wait_minutes: number
  wait_time_rate: number
  deadhead_rate: number
  night_multiplier: number
  night_start: string
  night_end: string
  weekend_multiplier: number
  holiday_multiplier: number
  round_trip_multiplier: number
  accessible_surcharge: number
  stretcher_surcharge: number
  stretcher_replaces_accessible: boolean
  extra_passenger_surcharge: number
  pay_cancelled_trips: boolean
  cancellation_fee: number
  /** Opt-in for *unattended* period generation; manual "Generate" always covers every profile regardless of this flag. */
  auto_generate: boolean
  /** Applied per driver per day/shift, never per trip — see PaymentCalculator.applyGuaranteeAcrossGroups in the Flutter app. */
  daily_guarantee: number
  guarantee_basis: PaymentGuaranteeBasis
  guarantee_shift_gap_minutes: number
  round_mode: PaymentRoundMode
  round_increment: number
  extra_params: Json
  notes: string | null
  created_by: string | null
  updated_by: string | null
  /** per_distance (default): base + rate x distance + extras. revenue_share: a percent of the trip revenue. Migration 20261215000100; optional until applied. */
  pay_model?: PaymentPayModel
  /** 0-100, used when pay_model = revenue_share. */
  revenue_share_percent?: number | null
}

export type PaymentPeriodsRow = {
  id: number
  created_at: string
  org_id: number
  label: string
  frequency: PaymentPeriodFrequency
  period_start: string
  period_end: string
  status: PaymentPeriodStatus
  currency: string
  trip_count: number
  driver_count: number
  total_gross: number
  total_adjustments: number
  total_deductions: number
  total_net: number
  total_paid: number
  generated_at: string | null
  generated_by: number | null
  generation_count: number
  approved_at: string | null
  approved_by: number | null
  closed_at: string | null
  closed_by: number | null
  notes: string | null
}

export type PaymentRunItemsRow = {
  id: number
  created_at: string
  updated_at: string
  org_id: number
  payment_period_id: number
  trip_id: number | null
  driver_id: number
  vehicle_id: number | null
  profile_id: number | null
  profile_name: string | null
  profile_scope: PaymentProfileScope | null
  trip_date: string | null
  trip_type: TripType | null
  currency: string
  distance_billed: number
  distance_unit: PaymentDistanceUnit | null
  billable_minutes: number
  base_amount: number
  distance_amount: number
  time_amount: number
  wait_amount: number
  delay_amount: number
  surcharge_amount: number
  /** From database_migration_payment_driver_earnings.sql. */
  deadhead_amount: number
  multiplier: number
  adjustment_amount: number
  gross_amount: number
  deduction_amount: number
  net_amount: number
  is_paid: boolean
  paid_amount: number
  paid_at: string | null
  paid_by: number | null
  payment_reference: string | null
  payment_note: string | null
  /** Full frozen per-trip breakdown, for audit / dispute resolution. */
  snapshot: Json
}

export type PaymentAdjustmentsRow = {
  id: number
  created_at: string
  org_id: number
  payment_period_id: number
  driver_id: number
  trip_id: number | null
  /** Positive = bonus, negative = deduction. */
  amount: number
  reason: string
  is_deleted: boolean
  created_by: number | null
  created_by_email: string | null
}

export type PaymentAuditLogRow = {
  id: number
  created_at: string
  org_id: number
  payment_period_id: number | null
  run_item_id: number | null
  driver_id: number | null
  /** generated | regenerated | reconciled | marked_paid | marked_unpaid | approved | closed | adjustment_created | adjustment_deleted | profile_created | profile_updated | profile_deleted | settings_updated */
  action: string
  actor_user_id: number | null
  actor_email: string | null
  details: Json
}

/** Driver-filed dispute over a trip's payout. RLS-protected: drivers see/insert only their own (see database_migration_payment_driver_earnings.sql). */
export type TripPayoutDisputesRow = {
  id: number
  created_at: string
  updated_at: string
  org_id: number
  trip_id: number
  driver_id: number
  reason: string
  details: string | null
  reported_amount: number
  reported_currency: string
  reported_profile_id: number | null
  reported_profile_name: string | null
  snapshot: Json
  confirmed_amount: number | null
  confirmed_run_item_id: number | null
  status: TripPayoutDisputeStatus
  resolution_note: string | null
  resolved_by: string | null
  resolved_at: string | null
}

export type EarlySettlementRequestsRow = {
  id: number
  created_at: string
  org_id: number
  driver_id: number
  scope: string
  trip_ids: number[]
  requested_amount: number
  currency: string
  status: string
  note: string | null
  snapshot: Json
  resolution_note: string | null
  payment_reference: string | null
  paid_at: string | null
}

export type SupportTicketsRow = {
  id: number
  created_at: string
  last_message_at: string
  org_id: number
  driver_id: number
  category: string
  subject: string
  description: string
  trip_id: number | null
  passenger_id: number | null
  details: Json
  status: string
  closed_by: string | null
  closed_at: string | null
  resolution_note: string | null
}

export type SupportTicketMessagesRow = {
  id: number
  created_at: string
  ticket_id: number
  author: string
  body: string
  author_uuid?: string | null
}

export type ProfileChangeRequestsRow = {
  id: number
  created_at: string
  org_id: number
  driver_id: number
  field: string
  current_value: string | null
  requested_value: string
  reason: string | null
  status: string
  resolution_note: string | null
  updated_at?: string
  reviewed_by?: string | null
  reviewed_at?: string | null
}

/** Document kind values match DriverDocumentKind on the mobile apps (snake_case). */
export type DriverDocumentKind =
  | "profile_photo"
  | "driving_licence"
  | "national_id"
  | "vehicle_registration"

export type DocumentReviewStatus =
  | "submitted"
  | "verified"
  | "rejected"
  | "change_requested"
  | "change_approved"

export type DriverDocumentsRow = {
  id: number
  created_at: string
  updated_at: string
  org_id: number
  driver_id: number
  kind: DriverDocumentKind
  storage_path: string
  /** Current backend review status for this document. */
  review_status: DocumentReviewStatus
  reviewed_at: string | null
  reviewed_by: number | null
  review_note: string | null
  /** Vehicle documents (vehicle_registration) belong to a vehicle; NULL for personal documents. */
  vehicle_id: number | null
}

/** Vehicle paperwork submitted by the driver through the mobile app. */
export type DriverVehicleDetailsRow = {
  id: number
  created_at: string
  updated_at: string
  org_id: number
  driver_id: number
  registration_number: string | null
  engine_number: string | null
  model: string | null
  insurance_policy_number: string | null
  insurer: string | null
  insurance_expiry: string | null
  review_status: DocumentReviewStatus
  reviewed_at: string | null
  reviewed_by: number | null
  review_note: string | null
  /** Vehicle this paperwork describes (migration 20261213000100). driver_id = who provided it. */
  vehicle_id: number | null
}

/** Which driver had which vehicle, and when (migration 20261213000100). */
export type DispatchSettingsRow = {
  org_id: number
  late_after_minutes: number
  pickup_calc: "fixed" | "distance" | "driver"
  pickup_lead_minutes: number
  average_speed_mph: number
  return_after_minutes: number
  will_call_offset_minutes: number
  auto_cancel_return_on_no_show: boolean
  default_base_rate: number
  default_per_mile_rate: number
  service_levels: Json
  billing_npi: string | null
  billing_tax_id: string | null
  billing_address: Json | null
  /** Migration 20261223000100 (pickup times from the closest driver). */
  arrive_early_minutes?: number
  garage_address?: string | null
  garage_latlong?: string | null
  updated_at: string
  updated_by: number | null
}

/** A billing rate profile for one contractor source (payer), migration 20261217000100. */
export type SourceBillingProfilesRow = {
  id: number
  org_id: number
  funding_source_id: number
  name: string
  is_active: boolean
  base_fare: number
  per_mile_rate: number
  included_miles: number
  minimum_fare: number
  wheelchair_surcharge: number
  stretcher_surcharge: number
  extra_passenger_surcharge: number
  /** True: the profile prices every unbilled trip from this source, even trips with typed rates. */
  override_trip_rates: boolean
  notes: string | null
  created_at: string
  updated_at: string
  updated_by: number | null
}

export type TripTrackingLinksRow = {
  id: number
  org_id: number
  trip_id: number
  token: string
  created_at: string
  created_by: number | null
  expires_at: string
  revoked_at: string | null
}

export type NotificationEvent = "trip_booked" | "driver_assigned" | "driver_on_the_way" | "trip_reminder" | "trip_cancelled"

export type NotificationTemplatesRow = {
  org_id: number
  event: NotificationEvent
  channel: "sms" | "email"
  subject: string | null
  body: string
  enabled: boolean
  updated_at: string
  updated_by: number | null
}

export type DriverShiftTemplatesRow = {
  id: number
  org_id: number
  driver_id: number
  weekday: number
  start_time: string
  end_time: string
  vehicle_id: number | null
  updated_at: string
}

export type TripEventAction =
  | "created"
  | "updated"
  | "assigned"
  | "unassigned"
  | "status"
  | "cancelled"
  | "uncancelled"
  | "no_show"
  | "will_call_activated"
  | "billed"
  | "unbilled"

export type TripEventsRow = {
  id: number
  org_id: number
  trip_id: number
  at: string
  actor_user_id: number | null
  actor_name: string | null
  source: "portal" | "api" | "import" | "platform"
  action: TripEventAction
  changes: Json
  note: string | null
}

export type VehicleDriverAssignmentsRow = {
  id: number
  org_id: number
  vehicle_id: number
  driver_id: number
  assigned_at: string
  unassigned_at: string | null
  assigned_by: number | null
  unassigned_by: number | null
  source: "portal" | "api" | "backfill"
}

// ---------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------

/** In-app inbox. Written by the trips_notifications edge function (service role); users read their own rows and set read_at. */
export type NotificationsRow = {
  id: number
  created_at: string
  org_id: number
  user_id: number
  trip_id: number | null
  title: string
  message: string
  read_at: string | null
}

/** Per-organization push controls (migration 20261222000100). Service role only. */
export type OrgPushSettingsRow = {
  org_id: number
  disabled_categories: string[]
  locked_categories: string[]
  updated_at: string
  updated_by: number | null
}

/** Categories one user muted in the app (migration 20261222000100). Service role only. */
export type UserPushPreferencesRow = {
  user_id: number
  org_id: number
  muted_categories: string[]
  updated_at: string
}

export type Database = {
  public: {
    Tables: {
      org: Table<OrgRow>
      users: Table<UsersRow>
      desktop: Table<DesktopRow>
      drivers: Table<DriversRow>
      vehicles: Table<VehiclesRow>
      passengers: Table<PassengersRow>
      funding_sources: Table<FundingSourcesRow>
      login_history: Table<LoginHistoryRow>
      pull_in_out_history: Table<PullInOutHistoryRow>
      trip_routes: Table<TripRoutesRow>
      driver_location_history: Table<DriverLocationHistoryRow>
      trips: Table<TripsRow>
      trips_cancelled_by_users: Table<TripsCancelledByUsersRow>
      payment_settings: Table<PaymentSettingsRow>
      payment_profiles: Table<PaymentProfilesRow>
      payment_periods: Table<PaymentPeriodsRow>
      payment_run_items: Table<PaymentRunItemsRow>
      payment_adjustments: Table<PaymentAdjustmentsRow>
      payment_audit_log: Table<PaymentAuditLogRow>
      trip_payout_disputes: Table<TripPayoutDisputesRow>
      early_settlement_requests: Table<EarlySettlementRequestsRow>
      support_tickets: Table<SupportTicketsRow>
      support_ticket_messages: Table<SupportTicketMessagesRow>
      profile_change_requests: Table<ProfileChangeRequestsRow>
      driver_documents: Table<DriverDocumentsRow>
      driver_vehicle_details: Table<DriverVehicleDetailsRow>
      vehicle_driver_assignments: Table<VehicleDriverAssignmentsRow>
      dispatch_settings: Table<DispatchSettingsRow>
      trip_events: Table<TripEventsRow>
      notifications: Table<NotificationsRow>
      org_push_settings: Table<OrgPushSettingsRow>
      user_push_preferences: Table<UserPushPreferencesRow>
      trip_tracking_links: Table<TripTrackingLinksRow>
      notification_templates: Table<NotificationTemplatesRow>
      driver_shift_templates: Table<DriverShiftTemplatesRow>
      source_billing_profiles: Table<SourceBillingProfilesRow>
      platform_admins: Table<PlatformAdminsRow>
      org_billing_plans: Table<OrgBillingPlansRow>
      org_invoices: Table<OrgInvoicesRow>
      platform_tickets: Table<PlatformTicketsRow>
      platform_ticket_messages: Table<PlatformTicketMessagesRow>
      platform_audit_log: Table<PlatformAuditLogRow>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      blood_group: BloodGroup
      PullType: PullType
      spaceType: SpaceType
      tripStatus: TripStatus
      tripType: TripType
      tripWay: TripWay
      user_type: UserType
      payment_profile_scope: PaymentProfileScope
      payment_distance_unit: PaymentDistanceUnit
      payment_distance_source: PaymentDistanceSource
      payment_period_frequency: PaymentPeriodFrequency
      payment_period_status: PaymentPeriodStatus
      payment_round_mode: PaymentRoundMode
      payment_guarantee_basis: PaymentGuaranteeBasis
    }
    CompositeTypes: Record<string, never>
  }
}

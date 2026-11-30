import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Conventions: money is integer paise; calendar dates are IST `date` strings (YYYY-MM-DD);
 * instants are timestamptz. Every table has RLS enabled with no policies so Supabase's
 * auto-generated REST API (anon/authenticated roles) cannot read anything; the app connects
 * as the database owner, which bypasses RLS.
 */
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const ROLES = ["owner", "manager", "front_desk", "trainer", "member"] as const;
export type Role = (typeof ROLES)[number];

export const branches = pgTable("branches", {
  id: id(),
  name: text("name").notNull(),
  code: text("code").notNull().default(""),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  capacity: integer("capacity").notNull().default(80),
  openHours: text("open_hours").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}).enableRLS();

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
}).enableRLS();

export const members = pgTable(
  "members",
  {
    id: id(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull().default(""),
    gender: text("gender").notNull().default(""),
    dob: date("dob"),
    address: text("address").notNull().default(""),
    emergencyName: text("emergency_name").notNull().default(""),
    emergencyPhone: text("emergency_phone").notNull().default(""),
    goal: text("goal").notNull().default("general_fitness"),
    experience: text("experience").notNull().default("beginner"),
    dietPref: text("diet_pref").notNull().default("veg"),
    heightCm: integer("height_cm"),
    source: text("source").notNull().default("walk_in"),
    referredBy: uuid("referred_by"),
    branchId: uuid("branch_id").references(() => branches.id),
    trainerId: uuid("trainer_id"),
    medicalNotes: text("medical_notes").notNull().default(""),
    notes: text("notes").notNull().default(""),
    photo: text("photo"),
    joinedOn: date("joined_on").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("members_code_uq").on(t.code),
    index("members_phone_idx").on(t.phone),
    index("members_branch_idx").on(t.branchId),
    index("members_trainer_idx").on(t.trainerId),
    index("members_name_idx").on(t.name),
  ],
).enableRLS();

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<Role>().notNull(),
    branchId: uuid("branch_id").references(() => branches.id),
    memberId: uuid("member_id").references(() => members.id),
    commissionPct: integer("commission_pct").notNull().default(50),
    specialties: text("specialties").notNull().default(""),
    active: boolean("active").notNull().default(true),
    sessionVersion: integer("session_version").notNull().default(1),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    uniqueIndex("users_phone_uq").on(t.phone),
    index("users_member_idx").on(t.memberId),
  ],
).enableRLS();

export const userSessions = pgTable(
  "user_sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    ip: text("ip").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
).enableRLS();

export const memberMeasurements = pgTable(
  "member_measurements",
  {
    id: id(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    date: date("date").notNull(),
    weightG: integer("weight_g"),
    bodyFatX10: integer("body_fat_x10"),
    chestMm: integer("chest_mm"),
    waistMm: integer("waist_mm"),
    hipsMm: integer("hips_mm"),
    armMm: integer("arm_mm"),
    thighMm: integer("thigh_mm"),
    notes: text("notes").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("measurements_member_idx").on(t.memberId, t.date)],
).enableRLS();

export const memberDocuments = pgTable(
  "member_documents",
  {
    id: id(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("other"),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: text("data").notNull(),
    uploadedBy: uuid("uploaded_by"),
    createdAt: createdAt(),
  },
  (t) => [index("documents_member_idx").on(t.memberId)],
).enableRLS();

export const PLAN_CATEGORIES = ["membership", "pt", "addon", "class_pack"] as const;
export type PlanCategory = (typeof PLAN_CATEGORIES)[number];

export const plans = pgTable("plans", {
  id: id(),
  name: text("name").notNull(),
  category: text("category").$type<PlanCategory>().notNull().default("membership"),
  months: integer("months").notNull().default(0),
  days: integer("days").notNull().default(0),
  bonusMonths: integer("bonus_months").notNull().default(0),
  bonusDays: integer("bonus_days").notNull().default(0),
  price: integer("price").notNull(),
  registrationFee: integer("registration_fee").notNull().default(0),
  taxRateBp: integer("tax_rate_bp").notNull().default(500), // basis points: 500 = 5%
  sac: text("sac").notNull().default("999723"),
  sessions: integer("sessions").notNull().default(0),
  freezeDays: integer("freeze_days").notNull().default(0),
  freezeCount: integer("freeze_count").notNull().default(0),
  transferable: boolean("transferable").notNull().default(false),
  branchId: uuid("branch_id").references(() => branches.id),
  description: text("description").notNull().default(""),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
  createdAt: createdAt(),
}).enableRLS();

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    number: text("number").notNull(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    branchId: uuid("branch_id").references(() => branches.id),
    date: date("date").notNull(),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull().default(0),
    taxable: integer("taxable").notNull(),
    cgst: integer("cgst").notNull().default(0),
    sgst: integer("sgst").notNull().default(0),
    igst: integer("igst").notNull().default(0),
    total: integer("total").notNull(),
    paid: integer("paid").notNull().default(0),
    refunded: integer("refunded").notNull().default(0),
    status: text("status").$type<"unpaid" | "partial" | "paid" | "cancelled" | "refunded">().notNull().default("unpaid"),
    taxInclusive: boolean("tax_inclusive").notNull().default(true),
    gstin: text("gstin").notNull().default(""),
    discountReason: text("discount_reason").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invoices_number_uq").on(t.number),
    index("invoices_member_idx").on(t.memberId),
    index("invoices_date_idx").on(t.date),
    index("invoices_status_idx").on(t.status),
  ],
).enableRLS();

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: id(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    kind: text("kind").notNull(), // membership | pt | registration | addon | product | fee | other
    refId: uuid("ref_id"),
    description: text("description").notNull(),
    sac: text("sac").notNull().default(""),
    qty: integer("qty").notNull().default(1),
    unitPrice: integer("unit_price").notNull(),
    discount: integer("discount").notNull().default(0),
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    taxable: integer("taxable").notNull(),
    tax: integer("tax").notNull(),
    total: integer("total").notNull(),
  },
  (t) => [index("items_invoice_idx").on(t.invoiceId)],
).enableRLS();

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    planId: uuid("plan_id").references(() => plans.id),
    planName: text("plan_name").notNull(),
    category: text("category").$type<PlanCategory>().notNull().default("membership"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    baseEndDate: date("base_end_date").notNull(),
    status: text("status").$type<"active" | "cancelled" | "transferred" | "upgraded">().notNull().default("active"),
    price: integer("price").notNull().default(0),
    freezeDaysAllowed: integer("freeze_days_allowed").notNull().default(0),
    freezeCountAllowed: integer("freeze_count_allowed").notNull().default(0),
    freezeDaysUsed: integer("freeze_days_used").notNull().default(0),
    freezeCountUsed: integer("freeze_count_used").notNull().default(0),
    frozenFrom: date("frozen_from"),
    frozenUntil: date("frozen_until"),
    transferable: boolean("transferable").notNull().default(false),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    transferredFromId: uuid("transferred_from_id"),
    upgradedFromId: uuid("upgraded_from_id"),
    trainerId: uuid("trainer_id"),
    sessionsTotal: integer("sessions_total").notNull().default(0),
    sessionsUsed: integer("sessions_used").notNull().default(0),
    commissionPct: integer("commission_pct").notNull().default(0),
    branchId: uuid("branch_id").references(() => branches.id),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("memberships_member_idx").on(t.memberId),
    index("memberships_end_idx").on(t.endDate),
    index("memberships_trainer_idx").on(t.trainerId),
    index("memberships_invoice_idx").on(t.invoiceId),
  ],
).enableRLS();

export const membershipFreezes = pgTable(
  "membership_freezes",
  {
    id: id(),
    membershipId: uuid("membership_id").notNull().references(() => memberships.id),
    startDate: date("start_date").notNull(),
    plannedDays: integer("planned_days").notNull(),
    endDate: date("end_date").notNull(), // last frozen day (inclusive)
    endedEarlyOn: date("ended_early_on"),
    reason: text("reason").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("freezes_membership_idx").on(t.membershipId)],
).enableRLS();

export const PAYMENT_MODES = ["cash", "upi", "card", "bank", "cheque"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const payments = pgTable(
  "payments",
  {
    id: id(),
    receiptNo: text("receipt_no").notNull(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    memberId: uuid("member_id").notNull().references(() => members.id),
    branchId: uuid("branch_id").references(() => branches.id),
    amount: integer("amount").notNull(),
    mode: text("mode").$type<PaymentMode>().notNull(),
    reference: text("reference").notNull().default(""),
    kind: text("kind").$type<"payment" | "refund">().notNull().default("payment"),
    date: date("date").notNull(),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_receipt_uq").on(t.receiptNo),
    index("payments_invoice_idx").on(t.invoiceId),
    index("payments_date_idx").on(t.date, t.branchId),
    index("payments_member_idx").on(t.memberId),
  ],
).enableRLS();

export const dayCloses = pgTable(
  "day_closes",
  {
    id: id(),
    branchId: uuid("branch_id").notNull().references(() => branches.id),
    date: date("date").notNull(),
    totals: jsonb("totals").$type<Record<string, number>>().notNull(),
    expectedCash: integer("expected_cash").notNull(),
    countedCash: integer("counted_cash").notNull(),
    variance: integer("variance").notNull(),
    note: text("note").notNull().default(""),
    closedBy: uuid("closed_by"),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("day_close_uq").on(t.branchId, t.date)],
).enableRLS();

export const checkIns = pgTable(
  "check_ins",
  {
    id: id(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    branchId: uuid("branch_id").references(() => branches.id),
    date: date("date").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    outAt: timestamp("out_at", { withTimezone: true }),
    method: text("method").$type<"qr" | "desk" | "biometric" | "personal_qr">().notNull(),
    byUser: uuid("by_user"),
    overrideReason: text("override_reason").notNull().default(""),
  },
  (t) => [
    uniqueIndex("check_in_daily_uq").on(t.memberId, t.date),
    index("check_ins_date_idx").on(t.date, t.branchId),
  ],
).enableRLS();

export const LEAD_STATUSES = ["new", "contacted", "trial", "negotiation", "won", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const leads = pgTable(
  "leads",
  {
    id: id(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull().default(""),
    gender: text("gender").notNull().default(""),
    source: text("source").notNull().default("walk_in"),
    interest: text("interest").notNull().default(""),
    goal: text("goal").notNull().default(""),
    status: text("status").$type<LeadStatus>().notNull().default("new"),
    nextFollowUp: date("next_follow_up"),
    trialDate: date("trial_date"),
    assignedTo: uuid("assigned_to"),
    lostReason: text("lost_reason").notNull().default(""),
    notes: text("notes").notNull().default(""),
    memberId: uuid("member_id"),
    branchId: uuid("branch_id").references(() => branches.id),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leads_status_idx").on(t.status),
    index("leads_follow_idx").on(t.nextFollowUp),
    index("leads_phone_idx").on(t.phone),
  ],
).enableRLS();

export const leadActivities = pgTable(
  "lead_activities",
  {
    id: id(),
    leadId: uuid("lead_id").notNull().references(() => leads.id),
    type: text("type").notNull(),
    note: text("note").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    byUser: uuid("by_user"),
  },
  (t) => [index("lead_acts_lead_idx").on(t.leadId)],
).enableRLS();

export const ptSessions = pgTable(
  "pt_sessions",
  {
    id: id(),
    membershipId: uuid("membership_id").notNull().references(() => memberships.id),
    memberId: uuid("member_id").notNull().references(() => members.id),
    trainerId: uuid("trainer_id").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: text("status").$type<"scheduled" | "completed" | "no_show" | "cancelled">().notNull().default("scheduled"),
    notes: text("notes").notNull().default(""),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    commission: integer("commission").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("pt_sessions_trainer_idx").on(t.trainerId, t.scheduledAt),
    index("pt_sessions_membership_idx").on(t.membershipId),
  ],
).enableRLS();

export const classTypes = pgTable("class_types", {
  id: id(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  durationMin: integer("duration_min").notNull().default(60),
  capacity: integer("capacity").notNull().default(20),
  color: text("color").notNull().default("#6366f1"),
  active: boolean("active").notNull().default(true),
}).enableRLS();

export const classSlots = pgTable("class_slots", {
  id: id(),
  classTypeId: uuid("class_type_id").notNull().references(() => classTypes.id),
  branchId: uuid("branch_id").references(() => branches.id),
  weekday: integer("weekday").notNull(), // 0 = Sunday
  startTime: text("start_time").notNull(), // HH:MM IST
  trainerId: uuid("trainer_id"),
  capacity: integer("capacity").notNull(),
  active: boolean("active").notNull().default(true),
}).enableRLS();

export const classSessions = pgTable(
  "class_sessions",
  {
    id: id(),
    classTypeId: uuid("class_type_id").notNull().references(() => classTypes.id),
    slotId: uuid("slot_id"),
    branchId: uuid("branch_id").references(() => branches.id),
    trainerId: uuid("trainer_id"),
    date: date("date").notNull(),
    startTime: text("start_time").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    capacity: integer("capacity").notNull(),
    status: text("status").$type<"scheduled" | "cancelled">().notNull().default("scheduled"),
  },
  (t) => [uniqueIndex("class_session_slot_uq").on(t.slotId, t.date), index("class_sessions_date_idx").on(t.date)],
).enableRLS();

export const classBookings = pgTable(
  "class_bookings",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => classSessions.id),
    memberId: uuid("member_id").notNull().references(() => members.id),
    status: text("status").$type<"booked" | "waitlist" | "cancelled" | "attended" | "no_show">().notNull().default("booked"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("class_booking_uq").on(t.sessionId, t.memberId), index("class_bookings_member_idx").on(t.memberId)],
).enableRLS();

export const fitnessPlans = pgTable(
  "fitness_plans",
  {
    id: id(),
    memberId: uuid("member_id").notNull().references(() => members.id),
    kind: text("kind").$type<"workout" | "diet">().notNull(),
    title: text("title").notNull(),
    content: jsonb("content").notNull(),
    source: text("source").$type<"manual" | "ai" | "template">().notNull().default("manual"),
    status: text("status").$type<"draft" | "active" | "archived">().notNull().default("draft"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("fitness_plans_member_idx").on(t.memberId, t.kind)],
).enableRLS();

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    branchId: uuid("branch_id").references(() => branches.id),
    date: date("date").notNull(),
    category: text("category").notNull(),
    amount: integer("amount").notNull(),
    mode: text("mode").notNull().default("cash"),
    vendor: text("vendor").notNull().default(""),
    note: text("note").notNull().default(""),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("expenses_date_idx").on(t.date)],
).enableRLS();

export const messageLog = pgTable(
  "message_log",
  {
    id: id(),
    memberId: uuid("member_id"),
    leadId: uuid("lead_id"),
    template: text("template").notNull(),
    channel: text("channel").notNull().default("whatsapp"),
    byUser: uuid("by_user"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("message_log_at_idx").on(t.at)],
).enableRLS();

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userId: uuid("user_id"),
    userName: text("user_name").notNull().default(""),
    action: text("action").notNull(),
    entity: text("entity").notNull().default(""),
    entityId: text("entity_id").notNull().default(""),
    details: jsonb("details").notNull().default({}),
    ip: text("ip").notNull().default(""),
  },
  (t) => [index("audit_at_idx").on(t.at)],
).enableRLS();

export const aiInteractions = pgTable("ai_interactions", {
  id: id(),
  feature: text("feature").notNull(),
  model: text("model").notNull(),
  inputRef: text("input_ref").notNull().default(""),
  output: text("output").notNull().default(""),
  decision: text("decision").notNull().default("pending"),
  latencyMs: integer("latency_ms").notNull().default(0),
  userId: uuid("user_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

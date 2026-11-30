import { eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { isValidVpa } from "./upi";
import { settings } from "@/db/schema";

/** Every gym-specific value lives here so the same build can be white-labelled for any gym. */
export const SETTINGS_SCHEMAS = {
  gym: z.object({
    name: z.string().min(2).max(80),
    shortName: z.string().min(1).max(20),
    tagline: z.string().max(120),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    phone: z.string().max(20),
    email: z.string().max(120),
    address: z.string().max(300),
    website: z.string().max(200),
    codePrefix: z.string().regex(/^[A-Z0-9]{1,6}$/),
  }),
  billing: z.object({
    gstRegistered: z.boolean(),
    gstin: z.string().max(15),
    legalName: z.string().max(120),
    stateCode: z.string().max(2),
    pricesIncludeTax: z.boolean(),
    invoicePrefix: z.string().regex(/^[A-Z0-9-]{1,10}$/),
    receiptPrefix: z.string().regex(/^[A-Z0-9-]{1,10}$/),
    deskMaxDiscountPct: z.number().int().min(0).max(100),
    productTaxRateBp: z.number().int().min(0).max(2800),
    invoiceFooter: z.string().max(500),
    upiId: z.string().trim().max(80).refine((v) => !v || isValidVpa(v), "Enter a UPI ID like gymname@okaxis"),
  }),
  rules: z.object({
    minFreezeDays: z.number().int().min(1).max(90),
    freezeFee: z.number().int().min(0),
    transferFee: z.number().int().min(0),
    allowTransfers: z.boolean(),
    renewalReminderDays: z.number().int().min(1).max(60),
    gracePeriodDays: z.number().int().min(0).max(30),
    blockCheckinWithoutMembership: z.boolean(),
    classCancelCutoffHours: z.number().int().min(0).max(72),
    classBookingWindowDays: z.number().int().min(1).max(30),
    inactiveAlertDays: z.number().int().min(3).max(60),
  }),
  whatsapp: z.object({
    renewal: z.string().max(600),
    expired: z.string().max(600),
    paymentDue: z.string().max(600),
    birthday: z.string().max(600),
    inactive: z.string().max(600),
    welcome: z.string().max(600),
    leadFollowUp: z.string().max(600),
  }),
  ai: z.object({
    enabled: z.boolean(),
    planDrafts: z.boolean(),
    messageDrafts: z.boolean(),
    analytics: z.boolean(),
  }),
  expenseCategories: z.array(z.string().min(1).max(40)).max(40),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS_SCHEMAS)[K]>;

export const DEFAULT_SETTINGS: { [K in SettingKey]: SettingValue<K> } = {
  gym: {
    name: "Fit Body Club Arena",
    shortName: "FBC Arena",
    tagline: "Train to live, live to train.",
    primaryColor: "#c2410c",
    accentColor: "#0f766e",
    phone: "",
    email: "",
    address: "Keshavpuram, Kalyanpur, Kanpur 208019",
    website: "",
    codePrefix: "FBC",
  },
  billing: {
    gstRegistered: true,
    gstin: "09AAAAA0000A1Z5",
    legalName: "Fit Body Club Arena (DEMO legal name)",
    stateCode: "09",
    pricesIncludeTax: true,
    invoicePrefix: "FBC",
    receiptPrefix: "RCT",
    deskMaxDiscountPct: 10,
    productTaxRateBp: 1800,
    invoiceFooter: "Fees once paid are non-refundable except as per gym policy. GST rate per GST 2.0 (SAC 999723) — confirm with your CA.",
    upiId: "",
  },
  rules: {
    minFreezeDays: 7,
    freezeFee: 0,
    transferFee: 50000,
    allowTransfers: true,
    renewalReminderDays: 7,
    gracePeriodDays: 0,
    blockCheckinWithoutMembership: true,
    classCancelCutoffHours: 2,
    classBookingWindowDays: 7,
    inactiveAlertDays: 7,
  },
  whatsapp: {
    renewal: "Hi {name}, your {plan} membership at {gym} ends on {end} ({days} days left). Renew now to keep your streak going! 💪",
    expired: "Hi {name}, we miss you at {gym}! Your membership ended on {end}. Reply here to renew — we'll keep your progress on track.",
    paymentDue: "Hi {name}, a balance of {due} is pending on invoice {invoice} at {gym}. You can pay at the desk or by UPI. Thank you!",
    birthday: "Happy birthday {name}! 🎉 Wishing you a strong and healthy year ahead — from all of us at {gym}.",
    inactive: "Hi {name}, we haven't seen you at {gym} for {days} days. Everything okay? Your trainer is ready when you are!",
    welcome: "Welcome to {gym}, {name}! Your member code is {code}. Log in to the member portal to check in by QR and book classes.",
    leadFollowUp: "Hi {name}, thanks for visiting {gym}! Would you like to book a free trial session this week?",
  },
  ai: { enabled: true, planDrafts: true, messageDrafts: true, analytics: true },
  expenseCategories: ["Rent", "Electricity", "Salaries", "Equipment", "Maintenance", "Housekeeping", "Marketing", "Supplements stock", "Water", "Internet", "Miscellaneous"],
};

const cache = new Map<SettingKey, { value: unknown; until: number }>();
const TTL = 30_000;

export async function getSetting<K extends SettingKey>(db: DB, key: K): Promise<SettingValue<K>> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as SettingValue<K>;
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  // Merge with defaults so new fields added in later versions always have a value.
  const def = DEFAULT_SETTINGS[key];
  const value = (row ? (Array.isArray(def) ? row.value : { ...(def as object), ...(row.value as object) }) : def) as SettingValue<K>;
  cache.set(key, { value, until: Date.now() + TTL });
  return value;
}

export async function getSettings<K extends SettingKey>(db: DB, keys: K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const values = await Promise.all(keys.map((k) => getSetting(db, k)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i]])) as { [P in K]: SettingValue<P> };
}

export async function saveSetting<K extends SettingKey>(db: DB, key: K, value: SettingValue<K>) {
  const parsed = SETTINGS_SCHEMAS[key].parse(value);
  await db
    .insert(settings)
    .values({ key, value: parsed })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed, updatedAt: new Date() } });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}

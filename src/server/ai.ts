import { generateText, Output } from "ai";
import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import { aiInteractions } from "@/db/schema";
import { DietSchema, WorkoutSchema, type Diet, type Workout } from "./fitness";

/**
 * All AI output is a DRAFT for staff to review; nothing is saved or sent automatically.
 * Provider: Vercel AI Gateway (OIDC on Vercel, AI_GATEWAY_API_KEY locally); model via AI_MODEL.
 * No names, phone numbers or medical text are sent — only goals, numbers and aggregates.
 * Every feature has a deterministic fallback, so the product works with zero AI credits.
 */
export const AI_MODEL = process.env.AI_MODEL || "openai/gpt-5-mini";
export const PROMPT_VERSION = "2026-11-30.1";

export function aiConfigured(): boolean {
  if (process.env.AI_DISABLED === "1") return false;
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

export class AiUnavailable extends Error {}

export function explainAiError(msg: string): string {
  if (/credit card|card on file|add a card|credits|billing|payment|quota|insufficient|402/i.test(msg))
    return "AI is paused: the Vercel AI Gateway for this gym has no active credits (the free monthly credit needs a card on file in Vercel). Template drafts are shown instead.";
  if (/auth|oidc|token|401|403/i.test(msg)) return "AI is paused: the AI Gateway rejected this deployment's credentials. Template drafts are shown instead.";
  return "AI is temporarily unavailable. Template drafts are shown instead.";
}

export type AiStatus = { ok: boolean; reason: string };
let statusCache: { value: AiStatus; until: number } | null = null;

export function markAiUnavailable(reason: string) {
  statusCache = { value: { ok: false, reason }, until: Date.now() + 5 * 60_000 };
}

/** Readiness probe (cached per instance) so the UI can say up-front whether AI is available. */
export async function aiStatus(): Promise<AiStatus> {
  if (statusCache && statusCache.until > Date.now()) return statusCache.value;
  let value: AiStatus;
  if (!aiConfigured()) value = { ok: false, reason: "AI is not configured on this deployment (no AI Gateway credentials). Template drafts are shown instead." };
  else {
    try {
      await generateText({ model: AI_MODEL, prompt: "Reply with OK.", maxOutputTokens: 5 });
      value = { ok: true, reason: "" };
    } catch (e) {
      value = { ok: false, reason: explainAiError((e as Error)?.message ?? "") };
    }
  }
  statusCache = { value, until: Date.now() + (value.ok ? 10 : 5) * 60_000 };
  return value;
}

export async function runAi<T>(db: DB, opts: { feature: string; userId: string; inputRef: string }, fn: () => Promise<{ value: T; outputText: string }>): Promise<{ value: T; interactionId: string }> {
  if (!aiConfigured()) throw new AiUnavailable("AI is not configured on this deployment. Template drafts are shown instead.");
  if (statusCache && !statusCache.value.ok && statusCache.until > Date.now()) throw new AiUnavailable(statusCache.value.reason);
  const t0 = Date.now();
  try {
    const { value, outputText } = await fn();
    const [r] = await db.insert(aiInteractions).values({ feature: opts.feature, model: AI_MODEL, inputRef: opts.inputRef, output: outputText.slice(0, 8000), latencyMs: Date.now() - t0, userId: opts.userId }).returning({ id: aiInteractions.id });
    return { value, interactionId: r.id };
  } catch (e) {
    const msg = (e as Error)?.message ?? "";
    await db.insert(aiInteractions).values({ feature: opts.feature, model: AI_MODEL, inputRef: opts.inputRef, output: `error: ${msg.replace(/\s+/g, " ").slice(0, 300)}`, decision: "error", latencyMs: Date.now() - t0, userId: opts.userId });
    const reason = explainAiError(msg);
    if (!/temporarily/.test(reason)) markAiUnavailable(reason);
    throw new AiUnavailable(reason);
  }
}

export async function setDecision(db: DB, id: string, decision: "accepted" | "edited" | "rejected") {
  await db.update(aiInteractions).set({ decision }).where(eq(aiInteractions.id, id));
}

const COACH = `You are an assistant for certified gym trainers in India. You draft plans that a trainer will review and edit.
Be practical and safe: no medical claims, no supplements beyond basic protein, no extreme diets. Use common gym equipment and Indian foods.`;

export async function aiWorkout(input: { goal: string; experience: string; daysPerWeek: number; gender: string; age: number | null; hasMedicalNotes: boolean }): Promise<{ value: Workout; outputText: string }> {
  const { output } = await generateText({
    model: AI_MODEL,
    system: COACH,
    output: Output.object({ schema: WorkoutSchema }),
    prompt: `Draft a ${input.daysPerWeek}-day weekly gym training plan. Goal: ${input.goal}. Experience: ${input.experience}. Gender: ${input.gender || "unspecified"}. Age: ${input.age ?? "unknown"}.
${input.hasMedicalNotes ? "The member has medical notes on file (not shared): keep it conservative and add a note that the trainer must review exercise selection." : ""}
Each day: 4-8 exercises with sets, reps (e.g. "8-12"), rest (e.g. "60-90 s"). Add 2-4 short notes (warm-up, progression, steps).`,
  });
  return { value: output, outputText: JSON.stringify(output) };
}

export async function aiDiet(input: { goal: string; dietPref: string; calories: number; proteinG: number; carbsG: number; fatG: number; hasMedicalNotes: boolean }): Promise<{ value: Diet; outputText: string }> {
  const { output } = await generateText({
    model: AI_MODEL,
    system: COACH,
    output: Output.object({ schema: DietSchema }),
    prompt: `Draft a one-day Indian meal plan. Goal: ${input.goal}. Preference: ${input.dietPref} (veg = no meat/egg, egg = eggetarian, non_veg, vegan, jain = no onion/garlic/root vegetables).
Targets: ${input.calories} kcal, protein ${input.proteinG} g, carbs ${input.carbsG} g, fat ${input.fatG} g — keep these exact numbers in the output fields.
5-7 meals with times (HH:MM) and simple home foods with portions. ${input.hasMedicalNotes ? "Member has medical notes on file: add a note to review with a doctor/dietitian." : ""}`,
  });
  return { value: output, outputText: JSON.stringify(output) };
}

export async function aiMessage(input: { purpose: string; context: string; gym: string; tone: string }): Promise<{ value: string; outputText: string }> {
  const { text } = await generateText({
    model: AI_MODEL,
    system: `You write short, warm WhatsApp messages from an Indian gym's front desk to a member. Max 60 words, 1 emoji at most, English (simple Hinglish words are fine). Use {name} as the placeholder for the member's first name. Never invent offers or prices that are not in the context.`,
    prompt: `Gym: ${input.gym}. Purpose: ${input.purpose}. Tone: ${input.tone}. Context: ${input.context || "none"}.`,
  });
  return { value: text.trim(), outputText: text };
}

export async function aiAnswer(question: string, stats: unknown): Promise<{ value: string; outputText: string }> {
  const { text } = await generateText({
    model: AI_MODEL,
    system: `You answer a gym owner's questions using ONLY the aggregated statistics JSON provided (money values are in rupees). If the data cannot answer the question, say so and name the report to open. Be concise, show the numbers, and suggest one practical action when useful. Never guess.`,
    prompt: `STATS JSON:\n${JSON.stringify(stats)}\n\nQUESTION: ${question}`,
  });
  return { value: text.trim(), outputText: text };
}

/** Status without a network call (for page renders): last probe/call result, else "configured". */
export function aiKnownStatus(): AiStatus {
  if (!aiConfigured()) return { ok: false, reason: "AI is not configured on this deployment (no AI Gateway credentials). Template drafts are shown instead." };
  if (statusCache && statusCache.until > Date.now()) return statusCache.value;
  return { ok: true, reason: "" };
}

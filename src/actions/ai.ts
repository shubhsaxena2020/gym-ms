"use server";

import { z } from "zod";
import { getDb } from "@/db";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { aiAnswer, aiMessage, AiUnavailable, runAi, setDecision } from "@/server/ai";
import { answerWithoutAi, gymStats } from "@/server/insights";

const PURPOSES: Record<string, string> = {
  renewal: "Remind the member their membership ends soon and invite them to renew",
  winback: "Win back a member whose membership expired; warm, no pressure",
  dues: "Politely remind about a pending balance",
  inactive: "Check in on a member who has not visited for a while; caring tone, offer help from a trainer",
  offer: "Announce an offer described in the context",
  festival: "Festival greeting with a light fitness touch",
};

export async function draftMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("messages.send");
    if (!rateLimit(`ai:${user.id}`, 20, 60_000).ok) throw new UserError("Too many drafts — wait a minute.");
    const purpose = z.enum(Object.keys(PURPOSES) as [string, ...string[]]).parse(fd.get("purpose"));
    const context = z.string().trim().max(300).parse(fd.get("context") ?? "");
    const tone = z.enum(["friendly", "formal", "energetic"]).parse(fd.get("tone") ?? "friendly");
    const db = await getDb();
    const cfg = await getSettings(db, ["gym", "whatsapp", "ai"]);
    const fallback = { renewal: cfg.whatsapp.renewal, winback: cfg.whatsapp.expired, dues: cfg.whatsapp.paymentDue, inactive: cfg.whatsapp.inactive, offer: `Hi {name}! ${context || "We have a special offer at {gym} this week."} Reply to know more.`, festival: `Happy festivities {name}! Wishing you health and strength — team {gym}.` }[purpose]!;
    if (!cfg.ai.enabled || !cfg.ai.messageDrafts) return { ok: true, message: "AI drafts are off — showing your template.", data: { text: fallback.replace(/\{gym\}/g, cfg.gym.shortName), source: "template" } };
    try {
      const r = await runAi(db, { feature: "message_draft", userId: user.id, inputRef: `purpose:${purpose}` }, () => aiMessage({ purpose: PURPOSES[purpose], context, gym: cfg.gym.shortName, tone }));
      return { ok: true, message: "AI draft ready — review before sending.", data: { text: r.value, source: "ai", id: r.interactionId } };
    } catch (e) {
      if (!(e instanceof AiUnavailable)) throw e;
      return { ok: true, message: e.message, data: { text: fallback.replace(/\{gym\}/g, cfg.gym.shortName), source: "template" } };
    }
  } catch (e) {
    return toActionError(e);
  }
}

export async function askDataAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("ai.analytics");
    if (!rateLimit(`ai:${user.id}`, 20, 60_000).ok) throw new UserError("Too many questions — wait a minute.");
    const question = z.string().trim().min(3, "Ask a question").max(300).parse(fd.get("question"));
    const db = await getDb();
    const [stats, cfg] = await Promise.all([gymStats(db, await activeBranch(user)), getSettings(db, ["ai"])]);
    const local = answerWithoutAi(question, stats);
    if (cfg.ai.enabled && cfg.ai.analytics) {
      try {
        const r = await runAi(db, { feature: "ask_data", userId: user.id, inputRef: "aggregates" }, () => aiAnswer(question, stats));
        return { ok: true, data: { answer: r.value, source: "ai", stats } };
      } catch (e) {
        if (!(e instanceof AiUnavailable)) throw e;
        return { ok: true, data: { answer: local ?? "I can answer questions about revenue, dues, renewals, churn, leads, busy hours, trainers, plans and members without AI. Try one of the suggestions.", source: "rules", note: e.message, stats } };
      }
    }
    return { ok: true, data: { answer: local ?? "AI is switched off. I can still answer questions about revenue, dues, renewals, churn, leads, busy hours, trainers, plans and members.", source: "rules", stats } };
  } catch (e) {
    return toActionError(e);
  }
}

export async function aiFeedbackAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePerm("messages.send");
    const id = z.string().uuid().parse(fd.get("id"));
    const decision = z.enum(["accepted", "edited", "rejected"]).parse(fd.get("decision"));
    await setDecision(await getDb(), id, decision);
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}

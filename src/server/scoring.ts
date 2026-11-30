/**
 * Explainable scoring models. These always work (no AI credits needed) and every point of the
 * score has a human-readable reason, so staff can trust and act on it.
 */

export type ChurnFeatures = {
  daysSinceLastVisit: number | null; // null = never visited
  visitsLast14: number;
  visitsPrev28: number; // days 15-42 before today
  daysToExpiry: number | null; // negative = expired that many days ago; null = no membership
  hasRenewal: boolean; // a future membership already exists
  frozen: boolean;
  duesPaise: number;
  tenureDays: number;
  previousMemberships: number;
  ptSessionsLeft: number;
  ptIdleDays: number | null;
};

export type Risk = { score: number; level: "high" | "medium" | "low"; reasons: string[]; action: string };

export function churnRisk(f: ChurnFeatures): Risk {
  let s = 0;
  const reasons: string[] = [];
  const add = (pts: number, why: string) => {
    s += pts;
    if (pts > 0) reasons.push(why);
  };
  if (f.frozen) return { score: 10, level: "low", reasons: ["Membership is frozen (planned pause)"], action: "Message them a few days before the freeze ends to plan their return." };
  const expired = f.daysToExpiry != null && f.daysToExpiry < 0;
  if (f.daysSinceLastVisit == null) {
    if (f.tenureDays > 7) add(30, "Has not visited even once since joining");
  } else if (f.daysSinceLastVisit >= 21) add(35, `No visit for ${f.daysSinceLastVisit} days`);
  else if (f.daysSinceLastVisit >= 14) add(25, `No visit for ${f.daysSinceLastVisit} days`);
  else if (f.daysSinceLastVisit >= 7) add(15, `No visit for ${f.daysSinceLastVisit} days`);

  const baseline = f.visitsPrev28 / 4; // visits per week, member's own normal
  const recent = f.visitsLast14 / 2;
  if (baseline >= 1 && recent < baseline * 0.5) add(20, `Visits dropped from ${baseline.toFixed(1)}/week to ${recent.toFixed(1)}/week`);
  else if (baseline >= 1 && recent < baseline * 0.75) add(10, `Visits down from ${baseline.toFixed(1)}/week to ${recent.toFixed(1)}/week`);

  if (!f.hasRenewal && f.daysToExpiry != null) {
    if (expired && f.daysToExpiry >= -30) add(25, `Membership expired ${-f.daysToExpiry} day(s) ago, not renewed`);
    else if (!expired && f.daysToExpiry <= 7) add(20, `Membership ends in ${f.daysToExpiry} day(s), no renewal yet`);
    else if (!expired && f.daysToExpiry <= 14) add(10, `Membership ends in ${f.daysToExpiry} days`);
  }
  if (f.duesPaise > 0) add(10, `Unpaid balance of ₹${Math.round(f.duesPaise / 100)}`);
  if (f.tenureDays < 30 && f.visitsLast14 < 4 && f.daysSinceLastVisit != null) add(10, "New member with few visits (onboarding risk)");
  if (f.ptSessionsLeft > 0 && f.ptIdleDays != null && f.ptIdleDays >= 10) add(10, `${f.ptSessionsLeft} PT session(s) unused, none in ${f.ptIdleDays} days`);
  if (f.previousMemberships >= 2) {
    s -= 10;
    reasons.push(`Loyal: renewed ${f.previousMemberships} time(s) before (−10)`);
  }
  const score = Math.max(0, Math.min(100, s));
  const level = score >= 60 ? "high" : score >= 35 ? "medium" : "low";
  let action = "No action needed — keep up the good work.";
  if (expired) action = "Send a win-back message with a renewal offer.";
  else if (f.daysToExpiry != null && f.daysToExpiry <= 14 && !f.hasRenewal) action = "Send a renewal reminder and offer an upgrade to a longer plan.";
  else if ((f.daysSinceLastVisit ?? 99) >= 7) action = "Check in personally (call or WhatsApp) — ask about schedule or injury, offer a trainer session.";
  else if (f.duesPaise > 0) action = "Remind them about the pending balance at their next visit.";
  else if (level !== "low") action = "Have their trainer reach out this week.";
  return { score, level, reasons: reasons.length ? reasons : ["Regular attendance, nothing unusual"], action };
}

export type LeadFeatures = {
  source: string;
  status: string;
  ageDays: number;
  activities: number;
  followUpOverdueDays: number | null; // > 0 = overdue
  trialDate: string | null;
  today: string;
  hasGoal: boolean;
};

export type LeadScore = { score: number; temperature: "hot" | "warm" | "cold"; reasons: string[]; nextAction: string };

const SOURCE_PTS: Record<string, number> = { referral: 25, walk_in: 20, phone: 12, website: 15, instagram: 10, google: 15, justdial: 8, other: 5 };

export function leadScore(f: LeadFeatures): LeadScore {
  if (f.status === "won") return { score: 100, temperature: "hot", reasons: ["Converted to member"], nextAction: "Send the welcome message." };
  if (f.status === "lost") return { score: 0, temperature: "cold", reasons: ["Marked as lost"], nextAction: "Try a win-back offer after 30 days." };
  let s = 0;
  const reasons: string[] = [];
  const src = SOURCE_PTS[f.source] ?? 5;
  s += src;
  reasons.push(`Source: ${f.source.replace("_", " ")} (+${src})`);
  if (f.ageDays <= 3) (s += 15), reasons.push("Enquired in the last 3 days (+15)");
  else if (f.ageDays <= 7) (s += 10), reasons.push("Enquired this week (+10)");
  else if (f.ageDays <= 30) (s += 5), reasons.push("Enquired this month (+5)");
  else reasons.push(`Enquiry is ${f.ageDays} days old (+0)`);
  const stPts: Record<string, number> = { new: 0, contacted: 10, trial: 20, negotiation: 25 };
  if (stPts[f.status]) (s += stPts[f.status]), reasons.push(`Stage: ${f.status} (+${stPts[f.status]})`);
  const act = Math.min(3, f.activities) * 5;
  if (act) (s += act), reasons.push(`${f.activities} interaction(s) (+${act})`);
  if (f.hasGoal) (s += 5), reasons.push("Shared a fitness goal (+5)");
  if (f.followUpOverdueDays != null && f.followUpOverdueDays > 0) (s -= 10), reasons.push(`Follow-up overdue by ${f.followUpOverdueDays} day(s) (−10)`);
  const score = Math.max(0, Math.min(100, s));
  const temperature = score >= 60 ? "hot" : score >= 35 ? "warm" : "cold";
  let nextAction: string;
  if (f.followUpOverdueDays != null && f.followUpOverdueDays > 0) nextAction = `Follow up today — overdue by ${f.followUpOverdueDays} day(s).`;
  else if (f.status === "new" && f.activities === 0) nextAction = "Call within the hour while interest is high; offer a free trial.";
  else if (f.status === "trial" && f.trialDate === f.today) nextAction = "Trial is today — confirm the time on WhatsApp and have a trainer ready to greet them.";
  else if (f.status === "trial" && f.trialDate && f.trialDate > f.today) nextAction = `Send a WhatsApp reminder the day before the trial (${f.trialDate}).`;
  else if (f.status === "trial") nextAction = "Ask how the trial went and offer the Half-Yearly plan with a joining deadline.";
  else if (f.status === "negotiation") nextAction = "Share the best-value offer (referral/couple/student) and set a decision date.";
  else if (f.status === "contacted") nextAction = "Invite them for a free trial session this week.";
  else nextAction = "Make first contact by call or WhatsApp.";
  return { score, temperature, reasons, nextAction };
}

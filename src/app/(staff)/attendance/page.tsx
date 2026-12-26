import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { QrCode } from "lucide-react";
import { getDb } from "@/db";
import { branches, checkIns, members } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { istTime, todayIST } from "@/lib/time";
import { Heatmap, Meter } from "@/components/charts";
import { DeskCheckIn } from "@/components/desk-checkin";
import { ActionForm, InlineAction, SubmitButton, TextField } from "@/components/form";
import { Avatar, PageHeader, Section, StatCard } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { checkOutAction, importBiometricAction } from "@/actions/attendance";
import { occupancy } from "@/server/attendance";
import { attendanceHeatmap } from "@/server/stats";

export const metadata: Metadata = { title: "Check-in desk" };

export default async function AttendancePage() {
  const user = await requirePage("attendance.view");
  const db = await getDb();
  const branchId = await activeBranch(user);
  const today = todayIST();
  const [log, onFloor, capRows, grid] = await Promise.all([
    db
      .select({ id: checkIns.id, at: checkIns.at, outAt: checkIns.outAt, method: checkIns.method, override: checkIns.overrideReason, name: members.name, code: members.code, photo: members.photo, memberId: members.id })
      .from(checkIns)
      .innerJoin(members, eq(members.id, checkIns.memberId))
      .where(and(eq(checkIns.date, today), branchId ? eq(checkIns.branchId, branchId) : undefined))
      .orderBy(desc(checkIns.at))
      .limit(300),
    occupancy(db, branchId),
    db.select({ capacity: branches.capacity, id: branches.id }).from(branches).where(eq(branches.active, true)),
    attendanceHeatmap(db, branchId),
  ]);
  const capacity = capRows.filter((b) => !branchId || b.id === branchId).reduce((s, b) => s + b.capacity, 0);
  const canCheckin = can(user.role, "attendance.checkin");
  return (
    <div>
      <PageHeader
        title="Check-in desk"
        description="Scan a member's QR, type their code/mobile, or search by name. Members can also scan the entrance QR from their phone."
        actions={
          canCheckin && (
            <Button asChild variant="outline">
              <Link href="/kiosk" target="_blank">
                <QrCode /> Open entrance QR screen
              </Link>
            </Button>
          )
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-6">
          {canCheckin && (
            <Section title="Check in a member">
              <DeskCheckIn canOverride={can(user.role, "attendance.override")} />
            </Section>
          )}
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Today" value={log.length} sub="check-ins" testId="today-count" />
            <StatCard label="On the floor" value={onFloor} sub="last 3 hours" />
          </div>
          <Section>
            <Meter value={onFloor} max={capacity || 1} label="Occupancy" />
          </Section>
          {can(user.role, "attendance.import") && (
            <Section title="Import biometric log" description='CSV exported from the device: "MEMBERCODE,YYYY-MM-DD HH:MM" per line (IST). Duplicates per day are skipped.'>
              <ActionForm action={importBiometricAction} resetOnSuccess className="grid gap-3">
                <input type="file" name="file" accept=".csv,text/csv,text/plain" className="text-sm" aria-label="CSV file" />
                <TextField label="…or paste lines" name="text" rows={3} placeholder={"FBC-0001,2026-11-30 06:45"} />
                <SubmitButton variant="outline">Import</SubmitButton>
              </ActionForm>
            </Section>
          )}
        </div>
        <div className="space-y-6">
          <Section title={`Today's log (${log.length})`}>
            {log.length === 0 ? (
              <p className="text-sm text-muted-foreground">No check-ins yet today.</p>
            ) : (
              <ul className="divide-y" data-testid="checkin-log">
                {log.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <Link href={`/members/${c.memberId}`} className="flex min-w-0 items-center gap-3">
                      <Avatar name={c.name} photo={c.photo} size={32} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {c.code} · {c.method.replace("_", " ")}
                          {c.override ? ` · override: ${c.override}` : ""}
                        </span>
                      </span>
                    </Link>
                    <span className="flex shrink-0 items-center gap-2 text-sm">
                      <span className="tabular text-muted-foreground">
                        {istTime(c.at)}
                        {c.outAt ? ` – ${istTime(c.outAt)}` : ""}
                      </span>
                      {!c.outAt && canCheckin && <InlineAction action={checkOutAction} fields={{ id: c.id }} label="Out" variant="ghost" />}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Busy hours" description="Average check-ins per weekday and hour, last 8 weeks">
            <Heatmap grid={grid} />
          </Section>
        </div>
      </div>
    </div>
  );
}

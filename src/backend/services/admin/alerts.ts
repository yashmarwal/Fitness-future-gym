import "server-only";
import { getDb } from "@/backend/db/client";
import type { AlertMember } from "@/types/admin";
import { getIstDateString, addIstDays } from "@/frontend/lib/date";

const RECENT_MISS_DAYS = 3;
// Exported so admin/inactiveMemberCleanup.ts measures "inactive" by the
// exact same rule as this page's own "Inactive 4+ Months" alert — no second,
// driftable copy of the threshold.
export const INACTIVE_DAYS = 120;
const TRIAL_DAYS = 2;
const UPCOMING_DUE_DAYS = 3;
const UPCOMING_BIRTHDAY_DAYS = 7;

// Plain UTC-based "N days ago" — fine against timestamptz columns
// (last_checked_in_at/checked_in_at), since those compare absolute instants
// and a timezone offset on the cutoff itself doesn't change what it means.
// Exported for the same reason as INACTIVE_DAYS above.
export function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

// IST calendar date, not UTC — fee_due_date/joined_at are plain `date`
// columns (no timezone), so comparing them against a UTC-rolled-over date
// string would be off by one day for the ~5.5 hours after UTC midnight
// (00:00–05:30 IST), same class of bug already fixed elsewhere via
// getIstDateString.
const today = () => getIstDateString();
const daysAhead = (days: number) => addIstDays(today(), days);
const dateDaysAgo = (days: number) => addIstDays(today(), -days);

export async function listOverdueFeeMembers(): Promise<AlertMember[]> {
  const db = getDb();
  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, fee_due_date")
    .eq("is_active", true)
    .not("fee_due_date", "is", null)
    .lt("fee_due_date", today());

  if (error) throw new Error(`Failed to load overdue members: ${error.message}`);
  return (data ?? []).map((m) => ({
    id: m.id,
    fullName: m.full_name,
    membershipNumber: m.membership_number,
    detail: `Due since ${m.fee_due_date}`,
  }));
}

export async function listUpcomingDueMembers(): Promise<AlertMember[]> {
  const db = getDb();
  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, fee_due_date")
    .eq("is_active", true)
    .not("fee_due_date", "is", null)
    .gte("fee_due_date", today())
    .lte("fee_due_date", daysAhead(UPCOMING_DUE_DAYS));

  if (error) throw new Error(`Failed to load upcoming due members: ${error.message}`);
  return (data ?? []).map((m) => ({
    id: m.id,
    fullName: m.full_name,
    membershipNumber: m.membership_number,
    detail: `Due ${m.fee_due_date}`,
  }));
}

// Short-term, actionable version of listInactiveMembers below — catches
// someone falling off within days, early enough to actually follow up
// before they quit for good, rather than waiting for the 4-month chronic
// alert. Deliberately allowed to overlap with that one (a 4-month-inactive
// member trivially also hasn't checked in recently) rather than trying to
// exclude them — simpler, and seeing them in both isn't confusing, just
// consistent.
export async function listRecentlyMissedMembers(): Promise<AlertMember[]> {
  const db = getDb();
  const cutoff = daysAgo(RECENT_MISS_DAYS);

  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, last_checked_in_at, joined_at")
    .eq("is_active", true)
    .lt("joined_at", cutoff.slice(0, 10))
    .or(`last_checked_in_at.is.null,last_checked_in_at.lt.${cutoff}`);

  if (error) throw new Error(`Failed to load recently-missed members: ${error.message}`);
  return (data ?? []).map((m) => ({
    id: m.id,
    fullName: m.full_name,
    membershipNumber: m.membership_number,
    detail: m.last_checked_in_at
      ? `Last visit ${new Date(m.last_checked_in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
      : `Never checked in (joined ${m.joined_at})`,
  }));
}

export async function listInactiveMembers(): Promise<AlertMember[]> {
  const db = getDb();
  const cutoff = daysAgo(INACTIVE_DAYS);

  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, last_checked_in_at, joined_at")
    .eq("is_active", true)
    .lt("joined_at", cutoff.slice(0, 10))
    .or(`last_checked_in_at.is.null,last_checked_in_at.lt.${cutoff}`);

  if (error) throw new Error(`Failed to load inactive members: ${error.message}`);
  return (data ?? []).map((m) => ({
    id: m.id,
    fullName: m.full_name,
    membershipNumber: m.membership_number,
    detail: m.last_checked_in_at
      ? `Last visit ${new Date(m.last_checked_in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
      : `Never checked in (joined ${m.joined_at})`,
  }));
}

export async function listTrialOverMembers(): Promise<AlertMember[]> {
  const db = getDb();
  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, joined_at")
    .eq("is_active", true)
    .is("plan", null)
    .lte("joined_at", dateDaysAgo(TRIAL_DAYS));

  if (error) throw new Error(`Failed to load trial-over members: ${error.message}`);
  return (data ?? []).map((m) => ({
    id: m.id,
    fullName: m.full_name,
    membershipNumber: m.membership_number,
    detail: `Joined ${m.joined_at}, no plan selected yet`,
  }));
}

export async function listUpcomingBirthdays(): Promise<AlertMember[]> {
  const db = getDb();
  const { data, error } = await db
    .from("members")
    .select("id, full_name, membership_number, date_of_birth")
    .eq("is_active", true)
    .not("date_of_birth", "is", null);

  if (error) throw new Error(`Failed to load birthdays: ${error.message}`);

  const now = new Date();
  const todayMidnight = new Date(now.toDateString());
  return (data ?? [])
    .filter((m) => {
      const dob = new Date(m.date_of_birth as string);
      let nextBirthday = new Date(now.getFullYear(), dob.getMonth(), dob.getDate());
      // This year's occurrence has already passed (e.g. checking in late
      // December for an early-January birthday) — roll to next year so it
      // still counts as "upcoming" instead of silently never showing.
      if (nextBirthday.getTime() < todayMidnight.getTime()) {
        nextBirthday = new Date(now.getFullYear() + 1, dob.getMonth(), dob.getDate());
      }
      const diffDays = (nextBirthday.getTime() - todayMidnight.getTime()) / 86400000;
      return diffDays >= 0 && diffDays <= UPCOMING_BIRTHDAY_DAYS;
    })
    .map((m) => ({
      id: m.id,
      fullName: m.full_name,
      membershipNumber: m.membership_number,
      detail: `Birthday: ${m.date_of_birth}`,
    }));
}

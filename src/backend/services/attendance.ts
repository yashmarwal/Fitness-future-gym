import "server-only";
import { cache } from "react";
import { after } from "next/server";
import { getDb } from "@/backend/db/client";
import { isMissingColumnError } from "@/backend/db/errors";
import { getIstDateString, getIstWeekday, daysBetweenIstDates } from "@/frontend/lib/date";
import { sendCheckInPrompt } from "@/backend/services/workoutPrompt";
import { isStreakMilestone } from "@/frontend/lib/streakTiers";
import { checkAndAwardBadges } from "@/backend/services/badges";
import { getTodayHoliday, isGapFullyRestDays } from "@/backend/services/gymCalendar";
import type { CheckInResult } from "@/types/member";

// Below this, a "please review us" ask feels premature — a 7 or 14-day
// streak is a good start, not yet the kind of loyalty that makes an
// unprompted 5-star review, so the first ask only ever fires at 30+.
const REVIEW_PROMPT_MIN_STREAK = 30;

const COOLDOWN_HOURS = 3;
const COOLDOWN_MS = COOLDOWN_HOURS * 60 * 60 * 1000;

// Same window getAttendanceStatus uses, exposed for callers that already
// have a member row in hand (playground.ts's live-member search) and would
// otherwise need a second query just to ask "is this member checked in
// right now" — last_checked_in_at is updated on every real check-in
// (checkInMemberRow), so it's equivalent without the extra round trip.
export function isRecentlyCheckedIn(lastCheckedInAt: string | null): boolean {
  if (!lastCheckedInAt) return false;
  return Date.now() - new Date(lastCheckedInAt).getTime() < COOLDOWN_MS;
}

// The gym floor's actual open windows. Computed in IST specifically (not
// server-local time) since Vercel's serverless functions run in UTC — using
// the server's own clock would silently gate attendance by the wrong hours
// in production even though it happened to look right in local dev on an
// IST machine.
const MORNING_START_MIN = 6 * 60; // 6:00 AM
const MORNING_END_MIN = 12 * 60; // 12:00 PM
const EVENING_START_MIN = 16 * 60; // 4:00 PM
const EVENING_END_MIN = 22 * 60 + 30; // 10:30 PM

export function isWithinAttendanceHours(): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const totalMinutes = hour * 60 + minute;

  return (
    (totalMinutes >= MORNING_START_MIN && totalMinutes <= MORNING_END_MIN) ||
    (totalMinutes >= EVENING_START_MIN && totalMinutes <= EVENING_END_MIN)
  );
}

// Same three checks applyCheckInConsequences uses below (Sunday, admin
// holiday, then the floor's actual hours) — pulled out so the TV feature
// can show a "closed" screen using the exact same definition of "open"
// members get at the door, instead of a second, driftable one.
export async function isGymOpenNow(): Promise<boolean> {
  if (getIstWeekday() === "Sunday") return false;
  if (await getTodayHoliday()) return false;
  return isWithinAttendanceHours();
}

export type MemberRow = {
  id: string;
  full_name: string;
  membership_number: string;
  is_active: boolean;
  is_frozen: boolean;
  last_checked_in_at: string | null;
  current_streak_days: number;
  longest_streak_days: number;
  review_prompted_at: string | null;
  total_checkins: number;
};

export type CheckInConsequences = {
  newStreak: number;
  shouldPromptReview: boolean;
};

// Everything that follows from a visit actually having happened — the
// streak counter, total_checkins, the one-time review prompt, the workout
// nudge, the badge re-check — shared by both a real self-check-in
// (checkInMemberRow below) and an admin-added entry (attendanceAdmin.ts::
// addManualAttendance, used when a member's outside self-check-in hours or
// the scanner failed). Deliberately has none of the GATES a self-check-in
// needs (hours, cooldown, frozen/active, Sunday/holiday) — those stay in
// checkInMemberRow alone, since an admin is meant to be able to override
// them; this function assumes the visit is already confirmed and just
// asks "was the gap before this a real miss, or fully rest days?" the same
// way every single time, regardless of which path recorded it.
export async function applyCheckInConsequences(member: MemberRow, checkedInAt: string): Promise<CheckInConsequences> {
  const db = getDb();

  // Permanent streak counter — computed here from the gap since the
  // member's LAST real check-in (member.last_checked_in_at, which — like
  // the counters themselves — lives on the member row and survives the
  // attendance log's 30-day purge), never by re-scanning the log itself.
  const today = getIstDateString(new Date(checkedInAt));
  let newStreak = 1;
  if (member.last_checked_in_at) {
    const lastCheckInDay = getIstDateString(new Date(member.last_checked_in_at));
    const gap = daysBetweenIstDates(lastCheckInDay, today);
    if (gap === 0) newStreak = member.current_streak_days || 1;
    // A gap of 1+ still continues the streak as long as every day strictly
    // in between was a Sunday or an admin-marked holiday (gymCalendar.ts) —
    // a gym-mandated closure isn't a member-side lapse, so it can't be what
    // breaks a streak. A gap bridged by even one real open day the member
    // just didn't show up for still resets to 1 below.
    else if (await isGapFullyRestDays(lastCheckInDay, today)) newStreak = member.current_streak_days + 1;
    // otherwise: a real missed day — streak restarts at 1 (the default above).
  }
  const newLongest = Math.max(member.longest_streak_days, newStreak);

  // A one-time-ever ask, not "every time a milestone happens again" — once
  // review_prompted_at is set, this member is never asked again regardless
  // of how many more milestones they hit. Real streak milestones only
  // (isStreakMilestone), not every day the streak happens to be >= 30, so
  // this fires exactly once at whichever named milestone comes first.
  const shouldPromptReview =
    !member.review_prompted_at && newStreak >= REVIEW_PROMPT_MIN_STREAK && isStreakMilestone(newStreak);

  // Kept on the member row (not just the attendance log) since attendance
  // rows are purged after 30 days but long-term inactivity — and now the
  // streak counters too — still need to be readable after that purge.
  const { error: updateError } = await db
    .from("members")
    .update({
      last_checked_in_at: checkedInAt,
      current_streak_days: newStreak,
      longest_streak_days: newLongest,
      total_checkins: (member.total_checkins ?? 0) + 1,
      ...(shouldPromptReview ? { review_prompted_at: checkedInAt } : {}),
    })
    .eq("id", member.id);

  if (updateError) {
    if (!isMissingColumnError(updateError)) throw new Error(`Failed to update member: ${updateError.message}`);
    // Migration not run yet — the visit itself still has to count; the
    // streak (and review-prompt tracking) just won't persist correctly
    // until it does.
    const { error: fallbackError } = await db
      .from("members")
      .update({ last_checked_in_at: checkedInAt })
      .eq("id", member.id);
    if (fallbackError) throw new Error(`Failed to update member: ${fallbackError.message}`);
  }

  // "Start logging your workout" nudge. Best-effort: a failure here must
  // never undo or fail a check-in that has already been recorded.
  await sendCheckInPrompt(member.id, { streak: newStreak }).catch((err) =>
    console.error("[check-in] workout prompt failed:", err instanceof Error ? err.message : err)
  );

  // Deferred via after() — re-evaluating every badge is a handful of extra
  // queries, no reason to make the member wait on it before the response
  // comes back. Safe here since this is only ever called from a Route
  // Handler (api/attendance/route.ts, api/dashboard/checkin/route.ts,
  // api/admin/attendance/route.ts), same reasoning as feesAdmin.ts's
  // deferred sends.
  after(() => checkAndAwardBadges(member.id).catch(() => {}));

  return { newStreak, shouldPromptReview };
}

// Shared by both self-check-in paths: the front-desk QR poster (looked up
// by membership number, no login needed) and the dashboard's own one-tap
// button (already-authenticated member, looked up by id) — same cooldown,
// same gates, same attendance row either way.
async function checkInMemberRow(member: MemberRow): Promise<CheckInResult> {
  const db = getDb();

  if (!member.is_active) {
    return { status: "inactive" };
  }

  // Blocked (fee-abuse tool, admin/feeAbuse.ts) takes priority over the
  // opening-hours check — a blocked member shouldn't see "come back at 5
  // AM," they should see the actual reason.
  if (member.is_frozen) {
    return { status: "blocked" };
  }

  // Standing weekly closure, no migration required — checked before the
  // admin-marked holiday lookup since it's pure day-of-week math with no DB
  // round-trip. Takes priority over the opening-hours check for the same
  // reason "blocked" does: a member showing up on a closed day shouldn't be
  // told "come back at 4 PM," they should be told the gym is shut all day.
  if (getIstWeekday() === "Sunday") {
    return { status: "gym_closed", reason: "It's Sunday — the gym is closed today." };
  }
  const holiday = await getTodayHoliday();
  if (holiday) {
    return { status: "gym_closed", reason: `Gym closed today — ${holiday.reason}.` };
  }

  if (!isWithinAttendanceHours()) {
    return { status: "outside_hours" };
  }

  const { data: lastVisit, error: attendanceError } = await db
    .from("attendance")
    .select("checked_in_at")
    .eq("member_id", member.id)
    .order("checked_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (attendanceError) {
    throw new Error(`Failed to check last attendance: ${attendanceError.message}`);
  }

  if (lastVisit) {
    const elapsedMs = Date.now() - new Date(lastVisit.checked_in_at).getTime();
    if (elapsedMs < COOLDOWN_MS) {
      const retryAfterMinutes = Math.ceil((COOLDOWN_MS - elapsedMs) / 60000);
      return { status: "cooldown", retryAfterMinutes };
    }
  }

  const checkedInAt = new Date().toISOString();

  const { error: insertError } = await db
    .from("attendance")
    .insert({ member_id: member.id, checked_in_at: checkedInAt });

  if (insertError) {
    throw new Error(`Failed to log attendance: ${insertError.message}`);
  }

  const { newStreak, shouldPromptReview } = await applyCheckInConsequences(member, checkedInAt);

  return {
    status: "success",
    member: {
      fullName: member.full_name,
      membershipNumber: member.membership_number,
    },
    streak: newStreak,
    reviewPrompt: shouldPromptReview,
  };
}

const CHECKIN_COLUMNS =
  "id, full_name, membership_number, is_active, is_frozen, last_checked_in_at, current_streak_days, longest_streak_days, review_prompted_at, total_checkins";
const CHECKIN_COLUMNS_BASE = "id, full_name, membership_number, is_active, is_frozen, last_checked_in_at";

// Falls back to a query without the streak columns if that migration
// hasn't landed yet — check-in is core, member-facing functionality, so it
// can't just throw and break for everyone until the migration runs.
// Exported for attendanceAdmin.ts::addManualAttendance, which needs the
// exact same member row shape to run applyCheckInConsequences too.
export async function fetchMemberForCheckIn(column: "membership_number" | "id", value: string): Promise<MemberRow | null> {
  const db = getDb();
  const { data, error } = await db.from("members").select(CHECKIN_COLUMNS).eq(column, value).maybeSingle();

  if (!error) return data as MemberRow | null;
  if (!isMissingColumnError(error)) throw new Error(`Failed to look up member: ${error.message}`);

  const { data: fallbackData, error: fallbackError } = await db
    .from("members")
    .select(CHECKIN_COLUMNS_BASE)
    .eq(column, value)
    .maybeSingle();
  if (fallbackError) throw new Error(`Failed to look up member: ${fallbackError.message}`);
  if (!fallbackData) return null;
  return {
    ...fallbackData,
    current_streak_days: 0,
    longest_streak_days: 0,
    review_prompted_at: null,
    total_checkins: 0,
  } as MemberRow;
}

export async function checkInMember(membershipNumber: string): Promise<CheckInResult> {
  const member = await fetchMemberForCheckIn("membership_number", membershipNumber);
  if (!member) {
    return { status: "not_found" };
  }

  return checkInMemberRow(member);
}

// Dashboard's one-tap button — the member is already authenticated, so no
// membership-number lookup or device-binding trick is needed at all, just
// check them in directly by their session's member id.
export async function checkInMemberById(memberId: string): Promise<CheckInResult> {
  const member = await fetchMemberForCheckIn("id", memberId);
  if (!member) {
    return { status: "not_found" };
  }

  return checkInMemberRow(member);
}

export type AttendanceStatus = {
  checkedIn: boolean;
  lastCheckedInAt: string | null;
  retryAfterMinutes: number | null;
};

// Powers both the dashboard's check-in button state (active vs. "marked,
// disabled for 3h") and the whole-dashboard attendance gate — same
// cooldown window as checkInMemberRow, read-only. Wrapped in React's
// cache() so dashboard/layout.tsx (the gate) and dashboard/page.tsx (the
// check-in button's initial state) share one Supabase call per request
// instead of each firing its own — same pattern as getMemberById.
export const getAttendanceStatus = cache(async function getAttendanceStatus(memberId: string): Promise<AttendanceStatus> {
  const db = getDb();
  const { data: lastVisit, error } = await db
    .from("attendance")
    .select("checked_in_at")
    .eq("member_id", memberId)
    .order("checked_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`Failed to check attendance status: ${error.message}`);
  if (!lastVisit) return { checkedIn: false, lastCheckedInAt: null, retryAfterMinutes: null };

  const elapsedMs = Date.now() - new Date(lastVisit.checked_in_at).getTime();
  const withinCooldown = elapsedMs < COOLDOWN_MS;

  return {
    checkedIn: withinCooldown,
    lastCheckedInAt: lastVisit.checked_in_at,
    retryAfterMinutes: withinCooldown ? Math.ceil((COOLDOWN_MS - elapsedMs) / 60000) : null,
  };
});

export async function getRecentAttendance(memberId: string, limit = 30): Promise<string[]> {
  const db = getDb();
  const { data, error } = await db
    .from("attendance")
    .select("checked_in_at")
    .eq("member_id", memberId)
    .order("checked_in_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`Failed to load attendance history: ${error.message}`);
  return (data ?? []).map((row) => row.checked_in_at as string);
}

const ATTENDANCE_RETENTION_DAYS = 30;

export async function deleteOldAttendance(): Promise<{ deleted: number }> {
  const db = getDb();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - ATTENDANCE_RETENTION_DAYS);

  const { data, error } = await db
    .from("attendance")
    .delete()
    .lt("checked_in_at", cutoff.toISOString())
    .select("id");

  if (error) throw new Error(`Failed to delete old attendance: ${error.message}`);
  return { deleted: data?.length ?? 0 };
}

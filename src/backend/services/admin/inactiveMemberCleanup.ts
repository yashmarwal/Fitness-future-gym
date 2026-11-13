import "server-only";
import { getDb } from "@/backend/db/client";
import { isMissingColumnError } from "@/backend/db/errors";
import { deleteMember } from "@/backend/services/admin/members";
import { sendWhatsAppTemplate } from "@/backend/services/whatsapp";
import { sendEmailTemplate } from "@/backend/services/email";
import { createNotification } from "@/backend/services/memberNotifications";
import { sendPushToMember } from "@/backend/services/pushNotifications";
import { INACTIVE_DAYS, daysAgo } from "@/backend/services/admin/alerts";

// Same "Inactive 4+ Months" definition the admin Overview/Alerts page
// already shows (INACTIVE_DAYS, imported from alerts.ts) — this just turns
// that existing alert into a two-step action instead of re-deriving the
// threshold: warn once, then delete 48h later if they're still inactive.
const DELETION_GRACE_HOURS = 48;

type InactiveCandidate = { id: string; full_name: string; phone: string | null; email: string | null };

async function findInactiveCandidates(onlyUnwarned: boolean): Promise<InactiveCandidate[]> {
  const db = getDb();
  const cutoff = daysAgo(INACTIVE_DAYS);

  let query = db
    .from("members")
    .select("id, full_name, phone, email")
    .eq("is_active", true)
    .lt("joined_at", cutoff.slice(0, 10))
    .or(`last_checked_in_at.is.null,last_checked_in_at.lt.${cutoff}`);
  if (onlyUnwarned) query = query.is("deletion_warned_at", null);

  const { data, error } = await query;
  // deletion_warned_at migration not run yet — skip entirely rather than
  // warn without any way to track it (would just re-warn the same people
  // forever) or guess at who's already been warned.
  if (error) {
    if (isMissingColumnError(error)) return [];
    throw new Error(`Failed to load inactive members: ${error.message}`);
  }
  return data ?? [];
}

async function notifyPendingDeletion(member: InactiveCandidate): Promise<void> {
  if (member.phone) {
    await sendWhatsAppTemplate({
      phone: member.phone,
      template: "account_deletion_warning",
      bodyParams: [member.full_name],
      memberId: member.id,
    }).catch(() => {});
  }
  if (member.email) {
    await sendEmailTemplate({
      to: member.email,
      template: "account_deletion_warning",
      bodyParams: [member.full_name],
      memberId: member.id,
    }).catch(() => {});
  }
  const body = "No check-in in over 4 months — your account will be permanently deleted in 48 hours unless you check in or contact the front desk.";
  await createNotification({
    memberId: member.id,
    type: "account_deletion_warning",
    title: "Account Scheduled For Deletion",
    body,
  }).catch(() => {});
  await sendPushToMember(member.id, { title: "Account Scheduled For Deletion", body, url: "/dashboard" }).catch(() => {});
}

// Step 1 (daily cron, piggybacks on fee-reminders — same reasoning as the
// auto-block sweeps in feeAbuse.ts, no new cron needed): find anyone
// inactive 4+ months who hasn't been warned yet, warn them on every channel
// we have, and start their 48h clock. Skips anyone with neither phone nor
// email on file — there'd be no way to warn them, so they just stay on the
// "Inactive 4+ Months" alert indefinitely instead of ever reaching deletion.
export async function warnInactiveMembersPendingDeletion(): Promise<{ warned: number }> {
  const db = getDb();
  const candidates = await findInactiveCandidates(true);
  const warnable = candidates.filter((m) => m.phone || m.email);

  for (const member of warnable) {
    // Awaited, not deferred via after() — this is a cron with no caller
    // waiting on response latency, so there's no reason to risk starting
    // the 48h deletion clock before the warning has actually gone out.
    await notifyPendingDeletion(member);
    const { error } = await db
      .from("members")
      .update({ deletion_warned_at: new Date().toISOString() })
      .eq("id", member.id);
    if (error) {
      if (isMissingColumnError(error)) return { warned: 0 };
      throw new Error(`Failed to record deletion warning: ${error.message}`);
    }
  }

  return { warned: warnable.length };
}

// Step 2 (same daily cron, runs after step 1): anyone warned 48+ hours ago
// gets permanently deleted (deleteMember cascades their attendance, fee
// payments, badges, workout logs, etc. — see schema.sql's `on delete
// cascade` foreign keys) UNLESS they've checked in since being warned, in
// which case the warning is cleared instead and they're left alone — the
// 48h clock is a deadline to come back, not a guarantee.
export async function deleteLongInactiveMembers(): Promise<{ deleted: number }> {
  const db = getDb();
  const warnedCutoff = new Date(Date.now() - DELETION_GRACE_HOURS * 60 * 60 * 1000).toISOString();

  const { data, error } = await db
    .from("members")
    .select("id, last_checked_in_at")
    .eq("is_active", true)
    .not("deletion_warned_at", "is", null)
    .lte("deletion_warned_at", warnedCutoff);
  if (error) {
    if (isMissingColumnError(error)) return { deleted: 0 };
    throw new Error(`Failed to load members pending deletion: ${error.message}`);
  }

  const inactiveCutoff = daysAgo(INACTIVE_DAYS);
  let deleted = 0;
  for (const member of data ?? []) {
    const stillInactive = !member.last_checked_in_at || (member.last_checked_in_at as string) < inactiveCutoff;
    if (!stillInactive) {
      await db.from("members").update({ deletion_warned_at: null }).eq("id", member.id);
      continue;
    }
    await deleteMember(member.id as string);
    deleted++;
  }

  return { deleted };
}

import { NextResponse } from "next/server";
import { runFeeReminderCheck } from "@/backend/services/notifications";
import {
  autoBlockOverdueMembers,
  autoBlockInactiveMembers,
  autoBlockNeverBilledMembers,
} from "@/backend/services/admin/feeAbuse";
import { verifyCronRequest } from "@/backend/lib/cronAuth";

// Four concurrency-limited sweeps running in parallel (see the Promise.all
// below) — matches the headroom already given to daily-summary/weekly-summary.
export const maxDuration = 60;

export async function GET(request: Request) {
  const unauthorized = verifyCronRequest(request);
  if (unauthorized) return unauthorized;

  // allSettled, not all — these four sweeps are independent (a different
  // member population each), so one throwing (e.g. a transient DB error)
  // must not also discard whichever of the other three already finished
  // successfully.
  const [reminders, overdue, inactive, neverBilled] = await Promise.allSettled([
    runFeeReminderCheck(),
    autoBlockOverdueMembers(),
    autoBlockInactiveMembers(),
    autoBlockNeverBilledMembers(),
  ]);

  const failures = [reminders, overdue, inactive, neverBilled]
    .filter((r) => r.status === "rejected")
    .map((r) => (r as PromiseRejectedResult).reason);
  if (failures.length > 0) {
    for (const reason of failures) console.error("[cron/fee-reminders]", reason);
  }

  return NextResponse.json({
    status: failures.length === 0 ? "ok" : "partial",
    ...(reminders.status === "fulfilled" ? reminders.value : { sent: null }),
    blockedOverdue: overdue.status === "fulfilled" ? overdue.value.blocked : null,
    blockedInactive: inactive.status === "fulfilled" ? inactive.value.blocked : null,
    blockedNeverBilled: neverBilled.status === "fulfilled" ? neverBilled.value.blocked : null,
  });
}

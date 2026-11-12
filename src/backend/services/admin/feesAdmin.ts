import "server-only";
import { after } from "next/server";
import { getDb } from "@/backend/db/client";
import { getIstDateString } from "@/frontend/lib/date";
import type { FeePaymentRow } from "@/types/admin";
import { deliverMembershipCard } from "@/backend/services/membershipCardDelivery";
import { deliverPaymentInvoice } from "@/backend/services/invoiceDelivery";
import { sendWhatsAppTemplate } from "@/backend/services/whatsapp";
import { unblockMember } from "@/backend/services/admin/feeAbuse";

const DUPLICATE_PAYMENT_WINDOW_SECONDS = 10;

export async function listFeePayments(limit = 100): Promise<FeePaymentRow[]> {
  const db = getDb();
  const { data, error } = await db
    .from("fee_payments")
    .select("id, amount, method, status, paid_at, created_at, members(full_name, membership_number)")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`Failed to load fee payments: ${error.message}`);

  return (data ?? []).map((row) => {
    const member = row.members as unknown as { full_name: string; membership_number: string } | null;
    return {
      id: row.id,
      memberName: member?.full_name ?? "Unknown",
      membershipNumber: member?.membership_number ?? "—",
      amount: row.amount,
      method: row.method,
      status: row.status,
      paidAt: row.paid_at,
      createdAt: row.created_at,
    };
  });
}

// The only durations the Record Payment form offers — keep the type and
// the UI's <select> options in lock-step (FeesManager.tsx).
export const PAYMENT_DURATION_MONTHS_OPTIONS = [1, 3, 6, 12] as const;
export type PaymentDurationMonths = (typeof PAYMENT_DURATION_MONTHS_OPTIONS)[number];

// Real bug this fixes: a member who signs up themselves never has `plan`/
// `fee_amount` set (nothing in the signup flow touches those columns —
// they're admin-only fields), and recordManualPayment previously only ever
// touched `fee_due_date`. That left plan/fee_amount permanently null for
// anyone whose payment was recorded before anyone happened to also visit
// Admin -> Members and type them in by hand — which in turn meant (a) they
// stayed stuck in the "Needs Review — No Paid-Up Fees" list forever
// despite genuinely being paid up, since that list's flag logic keyed off
// plan/fee_amount instead of the real signal, fee_due_date; and (b) their
// membership card silently never sent, since deliverMembershipCard
// requires both to be set. Backfilling them here — only when missing,
// never overwriting a real custom plan name — fixes both for good.
const DURATION_PLAN_LABELS: Record<PaymentDurationMonths, string> = {
  1: "Monthly",
  3: "Quarterly",
  6: "Half-Yearly",
  12: "Annual",
};

export async function recordManualPayment(
  memberId: string,
  amount: number,
  method: "upi" | "cash" | "manual",
  durationMonths: PaymentDurationMonths
): Promise<void> {
  const db = getDb();

  const { data: member, error: memberError } = await db
    .from("members")
    .select("full_name, membership_number, phone, email, plan, fee_amount, joined_at, fee_due_date")
    .eq("id", memberId)
    .maybeSingle();
  if (memberError) throw new Error(`Failed to load member: ${memberError.message}`);
  if (!member) throw new Error("Member not found.");

  // Double-click / retry-after-flaky-network guard: an identical payment
  // for the same member within a few seconds is almost certainly the same
  // submit landing twice, not two genuinely separate payments — same
  // "don't double up on a near-simultaneous resubmit" reasoning as
  // issueOtp's REISSUE_DEDUPE_SECONDS. A real second payment (different
  // amount/method, or even the same ones more than 10s apart) still goes
  // through normally.
  const dedupeCutoff = new Date(Date.now() - DUPLICATE_PAYMENT_WINDOW_SECONDS * 1000).toISOString();
  const { data: recentDuplicate, error: dupeError } = await db
    .from("fee_payments")
    .select("id")
    .eq("member_id", memberId)
    .eq("amount", amount)
    .eq("method", method)
    .eq("status", "paid")
    .gte("paid_at", dedupeCutoff)
    .limit(1)
    .maybeSingle();
  if (dupeError) throw new Error(`Failed to check for duplicate payment: ${dupeError.message}`);
  if (recentDuplicate) return;

  const { data: payment, error } = await db
    .from("fee_payments")
    .insert({
      member_id: memberId,
      amount,
      method,
      status: "paid",
      paid_at: new Date().toISOString(),
    })
    .select("id, paid_at")
    .single();
  if (error) throw new Error(`Failed to record payment: ${error.message}`);

  // Anchor the next due date to the CURRENT due date (the billing cycle),
  // not to today — paying late (e.g. 10 days after the due date) must not
  // push the whole cycle forward, and joined_at is never touched here.
  // Extend by whatever the admin actually collected (1/3/6/12 months) —
  // previously this was hardcoded to +1 month regardless of plan, so a
  // quarterly/annual payment would silently mark the member "due again" and
  // eventually auto-block them after just one month.
  //
  // For a member's very first payment there's no fee_due_date yet (it's
  // null until the first payment is ever recorded — see schema.sql), so the
  // anchor used to fall back to *today*, the day the admin happens to get
  // around to entering it — not the day the member actually joined. A
  // member who joined 6 days ago but only gets their first payment logged
  // today would silently get 6 extra free days, and every renewal after
  // that stays offset from their real join date. joined_at (always set,
  // defaults to signup date) is the correct anchor for that first payment;
  // `new Date()` is only a last-resort fallback for the case joined_at is
  // somehow missing too.
  const anchor = member.fee_due_date
    ? new Date(member.fee_due_date)
    : member.joined_at
      ? new Date(member.joined_at)
      : new Date();
  // monthsAgo (below) clamps the day-of-month, so an anchor on the 31st
  // doesn't silently drift into the next month (e.g. Jan 31 + 1 month used
  // to land on Mar 3, not Feb 28/29) — same helper deleteOldFeePayments
  // already relies on for its own cutoff math.
  const nextDueDateStr = monthsAgo(anchor, -durationMonths).toISOString().slice(0, 10);

  // Deliberately no "if this still lands in the past, start from today"
  // fallback — the owner's explicit call: the due date always stays
  // anchored to the billing cycle (same day-of-month, every time), even if
  // a payment that doesn't cover the full gap leaves the member still
  // showing overdue afterward. That's intentional — it's how paying for
  // fewer months than they're behind gets reflected, not a bug to paper
  // over. A member 2+ cycles behind has to pay enough months to actually
  // reach a future due date if they want to stop being blockable.

  // Member profile's plan/fee_amount always reflect this payment — not
  // just backfilled when empty. Admin -> Members shows these fields, and
  // the flagging logic reads the member row, so a payment recorded here
  // that DOESN'T update them there is exactly the class of bug this
  // already broke once (see the "Needs Review" fix). Amount is
  // unambiguous — whatever was actually just collected. Plan is derived
  // from the selected duration (matching the Record Payment form's own
  // options), overwriting whatever was there before — if a custom plan
  // name (e.g. "Quarterly + PT") needs to survive routine renewal
  // payments, that needs its own field, not this one.
  const effectivePlan = DURATION_PLAN_LABELS[durationMonths];
  const effectiveFeeAmount = amount;
  const patch: Record<string, unknown> = {
    fee_due_date: nextDueDateStr,
    plan: effectivePlan,
    fee_amount: effectiveFeeAmount,
  };

  const { error: memberUpdateError } = await db.from("members").update(patch).eq("id", memberId);
  if (memberUpdateError) {
    throw new Error(
      `Payment was recorded but updating the member's due date/plan failed: ${memberUpdateError.message}. Check member ${memberId} manually.`
    );
  }

  // Recording a payment is the "fees updated" signal that lifts a
  // fee-abuse block (admin/feeAbuse.ts) — unconditional, not just for
  // members the auto-block cron caught, since admin might also have
  // blocked someone manually for the same underlying reason. A harmless
  // no-op for a member who was never blocked in the first place.
  await unblockMember(memberId).catch(() => {});

  // Recording a payment is one of the two explicit triggers for re-sending
  // the membership card (the other is a plan change, in admin/members.ts) —
  // but only when it's actually a DIFFERENT plan/amount than what the
  // member already has, same guard as updateMember's cardRelevantChange.
  // Comparing against `member.plan`/`member.fee_amount` (the pre-update
  // row, fetched above) rather than effectivePlan/effectiveFeeAmount
  // themselves — a member on an identical monthly renewal would otherwise
  // get a fresh WhatsApp template send + card email every single month for
  // no reason, since effectivePlan/effectiveFeeAmount are recomputed from
  // this payment regardless of whether anything changed. A member whose
  // plan/fee_amount was never set yet (first-ever payment) always counts as
  // a change, so the card still goes out the first time.
  const cardRelevantChange =
    (member.plan || null) !== effectivePlan || (member.fee_amount ?? null) !== effectiveFeeAmount;

  // Both deliveries below are real network calls (WhatsApp Cloud API, Resend
  // x2) on top of PDF generation — awaiting them here used to make every
  // "Record Payment" click wait on 3 external round-trips after the DB write
  // had already succeeded. They're best-effort and don't affect what the
  // admin sees, so `after()` defers them until the response has already gone
  // back, instead of making the save itself pay for that latency. Safe here
  // because recordManualPayment is only ever called from a Route Handler
  // (never a cron/background job), which is exactly what `after()` needs.
  after(async () => {
    await Promise.all([
      cardRelevantChange
        ? deliverMembershipCard({
            id: memberId,
            fullName: member.full_name,
            membershipNumber: member.membership_number,
            phone: member.phone,
            email: member.email,
            plan: effectivePlan,
            feeAmount: effectiveFeeAmount,
            joinedAt: member.joined_at,
          }).catch(() => {})
        : // Not card-worthy (same plan/amount as before) — a routine renewal
          // still deserves its own WhatsApp confirmation, just the lighter
          // "payment received" template instead of resending the full card.
          member.phone
          ? sendWhatsAppTemplate({
              phone: member.phone,
              template: "fee_received",
              bodyParams: [member.full_name, `Rs. ${effectiveFeeAmount.toLocaleString("en-IN")}`, nextDueDateStr],
              memberId,
            }).catch(() => {})
          : Promise.resolve(),
      // Every recorded payment gets its own PDF receipt, separate from the
      // membership card above (which only re-sends when plan/fee actually
      // change, not on every routine renewal payment).
      deliverPaymentInvoice({
        memberId,
        memberName: member.full_name,
        membershipNumber: member.membership_number,
        email: member.email,
        phone: member.phone,
        paymentId: payment.id,
        paidAtIso: payment.paid_at,
        plan: effectivePlan,
        durationMonths,
        amount,
        method,
        nextDueDate: nextDueDateStr,
      }).catch(() => {}),
    ]);
  });
}

// Powers the member profile page's payment history — same shape as
// listFeePayments, just scoped to one member instead of the global feed.
export async function listFeePaymentsForMember(memberId: string): Promise<FeePaymentRow[]> {
  const db = getDb();
  const { data, error } = await db
    .from("fee_payments")
    .select("id, amount, method, status, paid_at, created_at, members(full_name, membership_number)")
    .eq("member_id", memberId)
    .order("created_at", { ascending: false });

  if (error) throw new Error(`Failed to load member's payments: ${error.message}`);

  return (data ?? []).map((row) => {
    const member = row.members as unknown as { full_name: string; membership_number: string } | null;
    return {
      id: row.id,
      memberName: member?.full_name ?? "Unknown",
      membershipNumber: member?.membership_number ?? "—",
      amount: row.amount,
      method: row.method,
      status: row.status,
      paidAt: row.paid_at,
      createdAt: row.created_at,
    };
  });
}

// A correction tool, not a re-derivation of the billing cycle — editing a
// payment's amount/method fixes a typo on the record itself, but
// deliberately does NOT touch the member's fee_due_date, plan, or
// fee_amount, and doesn't re-send the membership card or invoice.
// Recomputing those correctly would mean knowing what the due date would
// have been WITHOUT this payment's original contribution, which isn't
// something this table can reconstruct once later payments may have
// happened since. If a correction also needs the due date adjusted,
// that's a separate, deliberate edit from Admin → Members.
export async function updateFeePayment(
  id: string,
  input: { amount?: number; method?: "upi" | "cash" | "manual" }
): Promise<void> {
  const db = getDb();
  const patch: Record<string, unknown> = {};
  if (input.amount !== undefined) patch.amount = input.amount;
  if (input.method !== undefined) patch.method = input.method;
  if (Object.keys(patch).length === 0) return;

  const { error } = await db.from("fee_payments").update(patch).eq("id", id);
  if (error) throw new Error(`Failed to update payment: ${error.message}`);
}

// Same scope note as updateFeePayment above — removes only the payment
// record itself. It does not revert fee_due_date/plan/fee_amount, since
// those may already reflect other payments made since; if this payment
// was recorded in error, adjust the member's due date by hand from
// Admin → Members after deleting it here.
export async function deleteFeePayment(id: string): Promise<void> {
  const db = getDb();
  const { error } = await db.from("fee_payments").delete().eq("id", id);
  if (error) throw new Error(`Failed to delete payment: ${error.message}`);
}

export async function sumPaidThisMonth(): Promise<number> {
  const db = getDb();
  // IST-explicit "1st of this month" start, not server-local (Vercel runs
  // UTC) — a payment recorded in the first ~5.5 hours of an IST calendar
  // day could otherwise fall on the wrong side of the month boundary.
  const startOfMonthIso = `${getIstDateString().slice(0, 7)}-01T00:00:00+05:30`;

  const { data, error } = await db
    .from("fee_payments")
    .select("amount")
    .eq("status", "paid")
    .gte("paid_at", new Date(startOfMonthIso).toISOString());

  if (error) throw new Error(`Failed to sum payments: ${error.message}`);
  return (data ?? []).reduce((sum, row) => sum + Number(row.amount), 0);
}

export type MonthlyRevenue = { month: string; label: string; total: number };

// Pure integer month arithmetic, not Date-object rollover — month is
// 1-indexed (matches getIstDateString's slice), delta can be negative.
// Keeping this off real Date math (which in a non-UTC-fixed timezone can
// land on a different calendar day than intended) means the YYYY-MM key
// this produces is never at risk of silently drifting a month off.
function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12 + 12) % 12 + 1 };
}

function monthLabel(year: number, month: number): string {
  // Date is only ever used here to borrow Intl's month-name formatting —
  // pinned to UTC with a UTC-constructed date so there's no local-timezone
  // rollover risk turning "Jan 1" into "Dec 31" or vice versa.
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
}

// Powers the Overview page's "Total Revenue" card (12-month total, click
// through to the monthly breakdown) and the AI assistant's matching tool.
// Same "paid" filter and IST-explicit date handling as sumPaidThisMonth
// above, just grouped by calendar month instead of summed into one number.
export async function getRevenueLast12Months(): Promise<{ total: number; months: MonthlyRevenue[] }> {
  const db = getDb();
  const [curYear, curMonth] = getIstDateString().slice(0, 7).split("-").map(Number);
  const start = addMonths(curYear, curMonth, -11);
  const startIso = `${start.year}-${String(start.month).padStart(2, "0")}-01T00:00:00+05:30`;

  const { data, error } = await db.from("fee_payments").select("amount, paid_at").eq("status", "paid").gte("paid_at", new Date(startIso).toISOString());
  if (error) throw new Error(`Failed to load revenue: ${error.message}`);

  const totalsByMonth = new Map<string, number>();
  for (const row of data ?? []) {
    const key = getIstDateString(new Date(row.paid_at)).slice(0, 7);
    totalsByMonth.set(key, (totalsByMonth.get(key) ?? 0) + Number(row.amount));
  }

  const months: MonthlyRevenue[] = [];
  for (let i = 0; i < 12; i++) {
    const { year, month } = addMonths(start.year, start.month, i);
    const key = `${year}-${String(month).padStart(2, "0")}`;
    months.push({ month: key, label: monthLabel(year, month), total: totalsByMonth.get(key) ?? 0 });
  }

  return { total: months.reduce((sum, m) => sum + m.total, 0), months };
}

export async function countOverdueMembers(): Promise<number> {
  const db = getDb();
  const { count, error } = await db
    .from("members")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true)
    .lt("fee_due_date", getIstDateString());

  if (error) throw new Error(`Failed to count overdue members: ${error.message}`);
  return count ?? 0;
}

const FEE_PAYMENT_RETENTION_MONTHS = 18;

// Plain Date#setMonth overflows when today's day-of-month doesn't exist in
// the target month — e.g. March 31 minus 18 months should land on
// September 30, but setMonth alone rolls it into October 1 instead, which
// would quietly shrink the retention window by a few days. Clamping to the
// target month's actual last day (by going via the 1st, so setMonth itself
// can never overflow) avoids that.
function monthsAgo(date: Date, months: number): Date {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - months);
  const daysInTargetMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, daysInTargetMonth));
  return d;
}

// Payment records would otherwise be the one table nothing ever prunes —
// deliberately so, since they're the gym's financial history. This 18-month
// cutoff is a considered exception, not an oversight, and is only safe
// because the yearly owner archive (admin/feePaymentsArchive.ts) emails
// every payment in a financial year no later than 12 months after that
// payment was made — a 6-month margin always separates "archived" from
// "deleted," so nothing is ever removed before it's already been archived.
export async function deleteOldFeePayments(): Promise<{ deleted: number }> {
  const db = getDb();
  const cutoff = monthsAgo(new Date(), FEE_PAYMENT_RETENTION_MONTHS);

  const { data, error } = await db.from("fee_payments").delete().lt("created_at", cutoff.toISOString()).select("id");

  if (error) throw new Error(`Failed to delete old fee payments: ${error.message}`);
  return { deleted: data?.length ?? 0 };
}

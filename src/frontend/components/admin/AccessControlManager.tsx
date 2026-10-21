"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminMember } from "@/types/admin";
import type { UnpaidActiveMember } from "@/backend/services/admin/feeAbuse";
import { DashboardEmptyState } from "@/frontend/components/dashboard/Primitives";
import { GLASS_SHADOW } from "@/frontend/lib/glass";
import { vibrateSuccess } from "@/frontend/lib/beep";

function formatDate(iso: string | null): string {
  if (!iso) return "Never";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

// Categorizes a block reason into a small badge — only for the three
// automatic reasons feeAbuse.ts's blockMember calls actually produce
// ("Fee overdue N+ days (automatic)", "No check-in for N+ attendance days
// (automatic)", "Never billed — N+ days since joining (automatic)").
// Matched by keyword rather than exact string so it survives the "N" in
// each changing, and returns null for anything else (an admin's own
// free-typed reason from the manual Block flow below) rather than forcing
// a generic "Manual" pill onto text that's already self-explanatory.
type BlockReasonCategory = "never_billed" | "fee_due" | "not_checked_in";

function categorizeBlockReason(reason: string | null): BlockReasonCategory | null {
  if (!reason) return null;
  const r = reason.toLowerCase();
  if (r.includes("never billed")) return "never_billed";
  if (r.includes("overdue")) return "fee_due";
  if (r.includes("check-in") || r.includes("check in")) return "not_checked_in";
  return null;
}

const REASON_PILL: Record<BlockReasonCategory, { label: string; className: string }> = {
  never_billed: { label: "Never Billed", className: "bg-error/10 text-error border-error/40" },
  fee_due: { label: "Fee Due", className: "bg-primary-container/15 text-primary-container border-primary-container/40" },
  not_checked_in: { label: "Not Checked In", className: "bg-surface-container-high text-tertiary border-surface-variant" },
};

// "other" covers a block with no reason text at all, or one that doesn't
// match any of the three automatic categories (an admin's own free-typed
// reason from the manual Block flow) — same fallback categorizeBlockReason
// already uses, just given its own filterable bucket instead of silently
// showing no pill.
type ReasonFilter = "all" | BlockReasonCategory | "other";

const REASON_FILTER_OPTIONS: { value: ReasonFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "fee_due", label: "Fee Due" },
  { value: "never_billed", label: "Never Billed" },
  { value: "not_checked_in", label: "Not Checked In" },
  { value: "other", label: "Other" },
];

function BlockRow({ member, onBlocked }: { member: UnpaidActiveMember; onBlocked: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState(member.flagReason);
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirmBlock() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/members/${member.id}/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => null);
      if (data?.status === "ok") vibrateSuccess();
      onBlocked();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3 border-l-4 border-l-primary-container hover:bg-white/5 transition-colors">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-label text-sm uppercase text-on-surface">{member.fullName}</p>
          <p className="font-body text-xs text-tertiary">
            {member.membershipNumber} • Last check-in {formatDate(member.lastCheckedInAt)}
          </p>
          <p className="font-body text-xs text-primary-container mt-0.5">{member.flagReason}</p>
        </div>
        {!expanded ? (
          <button
            onClick={() => setExpanded(true)}
            className="flex items-center gap-1 font-label text-[10px] uppercase px-3 py-2 rounded-lg bg-error-container/40 text-error hover:bg-error-container/60 transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-sm leading-none">block</span>
            Block
          </button>
        ) : (
          <button
            onClick={() => setExpanded(false)}
            className="font-label text-[10px] uppercase text-tertiary hover:text-on-surface transition-colors shrink-0"
          >
            Cancel
          </button>
        )}
      </div>

      {expanded && (
        <div className="flex flex-wrap items-center gap-2 bg-surface-container p-3 rounded-xl">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (shown to the member)"
            className="flex-1 min-w-48 rounded-lg bg-surface-container-low border border-surface-variant text-on-surface font-body text-sm px-3 py-2 outline-none focus:border-error"
          />
          <button
            onClick={handleConfirmBlock}
            disabled={submitting}
            className="rounded-lg bg-error-container/70 hover:bg-error-container text-error font-label text-xs uppercase font-bold px-4 py-2 shadow-soft disabled:opacity-60 transition-colors"
          >
            {submitting ? "Blocking..." : "Confirm Block"}
          </button>
        </div>
      )}
    </div>
  );
}

function BlockedRow({ member, onUnblocked }: { member: AdminMember; onUnblocked: () => void }) {
  const [submitting, setSubmitting] = useState(false);
  const category = categorizeBlockReason(member.blockedReason);
  const pill = category ? REASON_PILL[category] : null;

  async function handleUnblock() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/members/${member.id}/unblock`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (data?.status === "ok") vibrateSuccess();
      onUnblocked();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 border-l-4 border-l-error hover:bg-white/5 transition-colors">
      <div>
        <p className="font-label text-sm uppercase text-on-surface">{member.fullName}</p>
        <p className="font-body text-xs text-tertiary">{member.membershipNumber}</p>
        {member.blockedReason && (
          <div className="flex items-center flex-wrap gap-2 mt-1">
            {pill && (
              <span className={`shrink-0 font-label text-[9px] uppercase tracking-wide px-2 py-0.5 rounded-full border ${pill.className}`}>
                {pill.label}
              </span>
            )}
            <p className="font-body text-xs text-error">{member.blockedReason}</p>
          </div>
        )}
      </div>
      <button
        onClick={handleUnblock}
        disabled={submitting}
        className="flex items-center gap-1 font-label text-[10px] uppercase px-3 py-2 rounded-lg bg-primary-container/15 text-primary-container hover:bg-primary-container/25 transition-colors shrink-0 disabled:opacity-60"
      >
        <span className="material-symbols-outlined text-sm leading-none">lock_open</span>
        {submitting ? "Unblocking..." : "Unblock"}
      </button>
    </div>
  );
}

export default function AccessControlManager({
  unpaidActive,
  blocked,
}: {
  unpaidActive: UnpaidActiveMember[];
  blocked: AdminMember[];
}) {
  const router = useRouter();
  const [reasonFilter, setReasonFilter] = useState<ReasonFilter>("all");

  const blockedCategories = blocked.map((m) => categorizeBlockReason(m.blockedReason));
  const countFor = (value: ReasonFilter) =>
    value === "all"
      ? blocked.length
      : blockedCategories.filter((c) => (value === "other" ? c === null : c === value)).length;
  const filteredBlocked =
    reasonFilter === "all"
      ? blocked
      : blocked.filter((m) => {
          const category = categorizeBlockReason(m.blockedReason);
          return reasonFilter === "other" ? category === null : category === reasonFilter;
        });

  return (
    // grid lg:grid-cols-2 — matches this page's own loading.tsx skeleton,
    // which already promised two side-by-side columns on desktop that this
    // component never actually delivered (it was flex-col at every
    // breakpoint). gap-10 preserved as the vertical gap between the two
    // sections when stacked below lg.
    <div className="grid gap-10 lg:grid-cols-2 lg:gap-x-6 lg:items-start">
      <div>
        <div className="flex items-center gap-3 mb-3">
          <span className="material-symbols-outlined text-lg leading-none text-primary-container">warning</span>
          <h2 className="font-label text-sm uppercase tracking-widest text-on-surface font-bold">
            Needs Review — Active, No Paid-Up Fees
          </h2>
          <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-full border border-primary-container text-primary-container">
            {unpaidActive.length}
          </span>
        </div>
        {unpaidActive.length === 0 ? (
          <DashboardEmptyState icon="check_circle">
            Nobody&apos;s flagged — every active, recently-checked-in member has a paid-up fee status.
          </DashboardEmptyState>
        ) : (
          <div
            className={`flex flex-col divide-y divide-white/10 bg-white/4 backdrop-blur-xl backdrop-saturate-150 ${GLASS_SHADOW} rounded-2xl overflow-hidden`}
          >
            {unpaidActive.map((m) => (
              <BlockRow key={m.id} member={m} onBlocked={() => router.refresh()} />
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center gap-3 mb-3">
          <span className="material-symbols-outlined text-lg leading-none text-error">block</span>
          <h2 className="font-label text-sm uppercase tracking-widest text-on-surface font-bold">
            Currently Blocked
          </h2>
          <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-full border border-error text-error">
            {blocked.length}
          </span>
        </div>
        {blocked.length === 0 ? (
          <DashboardEmptyState icon="lock_open">No one&apos;s currently blocked.</DashboardEmptyState>
        ) : (
          <>
            {/* Filter by why — "Other" only shows up once there's actually
                a block with no automatic category to put it in. */}
            <div className="flex flex-wrap gap-2 mb-3">
              {REASON_FILTER_OPTIONS.filter((opt) => opt.value === "all" || countFor(opt.value) > 0).map((opt) => {
                const count = countFor(opt.value);
                const active = reasonFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setReasonFilter(opt.value)}
                    className={`flex items-center gap-1.5 font-label text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-full border transition-colors ${
                      active
                        ? "bg-error-container/70 text-error border-error"
                        : "bg-white/4 border-white/10 text-tertiary hover:border-error/40 hover:text-on-surface"
                    }`}
                  >
                    {opt.label}
                    <span className={active ? "text-error/80" : "text-outline"}>{count}</span>
                  </button>
                );
              })}
            </div>
            {filteredBlocked.length === 0 ? (
              <DashboardEmptyState icon="search">No blocked members match this filter.</DashboardEmptyState>
            ) : (
              <div
                className={`flex flex-col divide-y divide-white/10 bg-white/4 backdrop-blur-xl backdrop-saturate-150 ${GLASS_SHADOW} rounded-2xl overflow-hidden`}
              >
                {filteredBlocked.map((m) => (
                  <BlockedRow key={m.id} member={m} onUnblocked={() => router.refresh()} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

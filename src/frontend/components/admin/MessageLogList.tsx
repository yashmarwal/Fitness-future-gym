"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { MessageLogEntry } from "@/backend/services/admin/activity";
import { DashboardEmptyState } from "@/frontend/components/dashboard/Primitives";

const TEMPLATE_LABEL: Record<string, string> = {
  otp: "Login Code",
  fee_reminder: "Fee Reminder",
  fee_received: "Payment Received",
  payment_receipt: "Payment Receipt",
  payment_receipt_pdf: "Payment Receipt (PDF)",
  birthday: "Birthday Wish",
  announcement: "Broadcast",
  welcome_card: "Welcome Card",
  welcome_card_pdf: "Welcome Card (PDF)",
  trial_pass: "Trial Pass",
  trial_reminder: "Trial Reminder",
  account_blocked: "Account Blocked",
  account_unblocked: "Account Unblocked",
  account_deletion_warning: "Deletion Warning",
  auto_reply_contact_info: "Auto-Reply",
  daily_summary: "Daily Summary",
  weekly_summary: "Weekly Summary",
  fee_payments_archive: "Fee Payments Archive",
};

function templateLabel(template: string): string {
  return TEMPLATE_LABEL[template] ?? template;
}

const STATUS_META: Record<MessageLogEntry["status"], { label: string; tone: string }> = {
  sent: { label: "Sent", tone: "bg-primary-container/20 text-primary-container" },
  failed: { label: "Failed", tone: "bg-error-container/40 text-error" },
  dev_mode: { label: "Dev Mode", tone: "bg-surface-container-high text-tertiary" },
};

const STATUS_FILTERS: { key: "all" | MessageLogEntry["status"]; label: string }[] = [
  { key: "all", label: "All" },
  { key: "sent", label: "Sent" },
  { key: "failed", label: "Failed" },
  { key: "dev_mode", label: "Dev Mode" },
];

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function MessageLogList({ entries }: { entries: MessageLogEntry[] }) {
  const [filter, setFilter] = useState<"all" | MessageLogEntry["status"]>("all");

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: entries.length, sent: 0, failed: 0, dev_mode: 0 };
    for (const e of entries) c[e.status] += 1;
    return c;
  }, [entries]);

  const filtered = filter === "all" ? entries : entries.filter((e) => e.status === filter);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`flex items-center justify-center gap-1.5 font-label text-[10px] sm:text-xs uppercase font-bold px-2 sm:px-4 py-2 rounded-xl transition-colors truncate ${
              filter === f.key
                ? "bg-primary-container text-on-primary-container"
                : "bg-surface-container-low text-tertiary hover:text-on-surface"
            }`}
          >
            <span className="truncate">{f.label}</span>
            <span className={filter === f.key ? "opacity-80" : "opacity-60"}>({counts[f.key]})</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <DashboardEmptyState icon="forum">
          {entries.length === 0 ? "No messages sent yet." : "Nothing matches this filter."}
        </DashboardEmptyState>
      ) : (
        <div className="flex flex-col divide-y divide-surface-variant/40 bg-surface-container-low rounded-2xl shadow-soft overflow-hidden">
          {filtered.map((entry) => {
            const status = STATUS_META[entry.status];
            return (
              <div key={`${entry.channel}-${entry.id}`} className="flex items-start gap-3 px-5 py-3.5">
                <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-surface-container-high text-on-surface">
                  <span className="material-symbols-outlined text-base leading-none">
                    {entry.channel === "whatsapp" ? "chat" : "mail"}
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-body text-sm text-on-surface truncate">
                      {templateLabel(entry.template)}
                      {entry.memberId && entry.memberName ? (
                        <>
                          {" — "}
                          <Link href={`/admin-2G/members/${entry.memberId}`} className="text-primary-container hover:underline">
                            {entry.memberName}
                          </Link>
                        </>
                      ) : (
                        <span className="text-tertiary"> — {entry.to}</span>
                      )}
                    </p>
                    <span className={`shrink-0 font-label text-[9px] uppercase px-2 py-0.5 rounded-full ${status.tone}`}>
                      {status.label}
                    </span>
                  </div>
                  <p className="font-label text-[9px] uppercase tracking-wider text-outline mt-0.5">
                    {entry.channel === "whatsapp" ? "WhatsApp" : "Email"} · {entry.to} · {formatWhen(entry.createdAt)}
                  </p>
                  {entry.error && (
                    <p className="font-body text-xs text-error mt-1 break-words">{entry.error}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

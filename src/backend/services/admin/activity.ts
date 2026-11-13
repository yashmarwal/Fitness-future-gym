import "server-only";
import { getDb } from "@/backend/db/client";

const LIMIT = 200;

type EmbeddedMember = { full_name: string; membership_number: string } | null;

export type MessageLogEntry = {
  id: string;
  channel: "whatsapp" | "email";
  to: string;
  memberId: string | null;
  memberName: string | null;
  membershipNumber: string | null;
  template: string;
  status: "sent" | "failed" | "dev_mode";
  error: string | null;
  createdAt: string;
};

// Every WhatsApp/email send this app has ever attempted (fee reminders,
// birthdays, blocks/unblocks, broadcasts, welcome cards, receipts, trial
// passes, the deletion warning) — previously logged to whatsapp_messages/
// email_messages with zero admin-facing view of any of it, so a silent
// delivery failure (bad template, Meta API hiccup, no WHATSAPP_ACCESS_TOKEN
// configured) was invisible unless the member complained. Both tables are
// already purged after 7 days (see WHATSAPP_LOG_RETENTION_DAYS/
// EMAIL_LOG_RETENTION_DAYS), so LIMIT here is generous headroom, not a real
// cap on what's available.
export async function listMessageLog(): Promise<MessageLogEntry[]> {
  const db = getDb();
  const [wa, em] = await Promise.all([
    db
      .from("whatsapp_messages")
      .select("id, phone, member_id, template, status, error, created_at, members(full_name, membership_number)")
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    db
      .from("email_messages")
      .select("id, email, member_id, template, status, error, created_at, members(full_name, membership_number)")
      .order("created_at", { ascending: false })
      .limit(LIMIT),
  ]);
  if (wa.error) throw new Error(`Failed to load WhatsApp log: ${wa.error.message}`);
  if (em.error) throw new Error(`Failed to load email log: ${em.error.message}`);

  const mapRow = (row: Record<string, unknown>, channel: "whatsapp" | "email", toField: "phone" | "email"): MessageLogEntry => {
    const member = row.members as EmbeddedMember;
    return {
      id: row.id as string,
      channel,
      to: row[toField] as string,
      memberId: (row.member_id as string | null) ?? null,
      memberName: member?.full_name ?? null,
      membershipNumber: member?.membership_number ?? null,
      template: row.template as string,
      status: row.status as MessageLogEntry["status"],
      error: (row.error as string | null) ?? null,
      createdAt: row.created_at as string,
    };
  };

  const combined = [
    ...(wa.data ?? []).map((r) => mapRow(r, "whatsapp", "phone")),
    ...(em.data ?? []).map((r) => mapRow(r, "email", "email")),
  ];
  combined.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return combined.slice(0, LIMIT);
}

export type NotificationLogEntry = {
  id: string;
  memberId: string;
  memberName: string | null;
  membershipNumber: string | null;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

// The in-app dashboard bell-icon history (member_notifications) — same gap
// as the message log above: every member sees their own, but admin has no
// way to see what a specific member was actually told. Purged after 7 days
// (NOTIFICATION_RETENTION_DAYS), same reasoning on LIMIT as above.
export async function listNotificationLog(): Promise<NotificationLogEntry[]> {
  const db = getDb();
  const { data, error } = await db
    .from("member_notifications")
    .select("id, member_id, type, title, body, read_at, created_at, members(full_name, membership_number)")
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error(`Failed to load notification log: ${error.message}`);

  return (data ?? []).map((row) => {
    const member = row.members as unknown as EmbeddedMember;
    return {
      id: row.id as string,
      memberId: row.member_id as string,
      memberName: member?.full_name ?? null,
      membershipNumber: member?.membership_number ?? null,
      type: row.type as string,
      title: row.title as string,
      body: row.body as string,
      readAt: (row.read_at as string | null) ?? null,
      createdAt: row.created_at as string,
    };
  });
}

import "server-only";
import { getDb } from "@/backend/db/client";
import { sendWhatsAppTemplate } from "@/backend/services/whatsapp";
import { createNotification } from "@/backend/services/memberNotifications";
import { sendPushToMember } from "@/backend/services/pushNotifications";
import { mapWithConcurrency } from "@/backend/lib/concurrency";
import { getIstDateString } from "@/frontend/lib/date";
import type { BroadcastSegment } from "@/types/admin";

// A broadcast to "all" can mean every active member in the gym — sending
// one at a time used to mean the admin's request had to survive N
// sequential WhatsApp round-trips (easily minutes for a few hundred
// members), almost certainly past this route's serverless timeout, with no
// way to tell how many had actually gone out or to resume. See
// backend/lib/concurrency.ts.
const SEND_CONCURRENCY = 8;

const HAS_CONTACT_INFO = "phone.not.is.null,email.not.is.null";

async function resolveRecipients(segment: BroadcastSegment, memberIds?: string[]) {
  const db = getDb();

  if (segment === "selected") {
    if (!memberIds || memberIds.length === 0) return [];
    // No is_active / contact-info filter here, unlike every segment below —
    // this is a deliberately hand-picked list from the Members page (see
    // MembersManager.tsx's checkbox selection), not a broad blast, so even
    // a member with no phone/email on file should still get the in-app/push
    // legs instead of being silently dropped from the recipient list.
    const { data, error } = await db.from("members").select("id, phone, email, full_name").in("id", memberIds);
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  if (segment === "overdue") {
    const { data, error } = await db
      .from("members")
      .select("id, phone, email, full_name")
      .eq("is_active", true)
      .or(HAS_CONTACT_INFO)
      .lt("fee_due_date", getIstDateString());
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  if (segment === "inactive_14d") {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 14);

    // members.last_checked_in_at is maintained on every check-in (both the
    // self-service and admin-manual paths — see attendance.ts) specifically
    // so inactivity can be read straight off the members row instead of
    // querying the attendance log per member (which used to run one extra
    // query per active member here) — alerts.ts already does it this way.
    const { data, error } = await db
      .from("members")
      .select("id, phone, email, full_name")
      .eq("is_active", true)
      .or(HAS_CONTACT_INFO)
      .or(`last_checked_in_at.is.null,last_checked_in_at.lt.${cutoff.toISOString()}`);
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  const { data, error } = await db
    .from("members")
    .select("id, phone, email, full_name")
    .eq("is_active", true)
    .or(HAS_CONTACT_INFO);
  if (error) throw new Error(error.message);
  return data ?? [];
}

// Broadcasts go over WhatsApp only now (explicit ask: admin updates/offers
// should never land in a member's inbox) — the in-app bell and push still
// fire regardless of phone, so an email-only member isn't left with nothing,
// just not emailed. Every other WhatsApp-triggered message (OTP, fee
// reminders, the welcome card, etc.) is untouched; this only removes the
// email leg of admin broadcasts specifically. `subject`, when set, is still
// used as the in-app/push notification's title — it just no longer doubles
// as an email subject line since there's no email to have one.
export async function sendBroadcast(
  segment: BroadcastSegment,
  message: string,
  subject?: string,
  memberIds?: string[]
): Promise<{ sent: number }> {
  const recipients = await resolveRecipients(segment, memberIds);

  await mapWithConcurrency(recipients, SEND_CONCURRENCY, async (recipient) => {
    if (recipient.phone) {
      await sendWhatsAppTemplate({
        phone: recipient.phone,
        template: "announcement",
        bodyParams: [message],
        memberId: recipient.id,
      }).catch(() => {});
    }
    await createNotification({
      memberId: recipient.id,
      type: "broadcast",
      title: subject || "Gym Update",
      body: message,
    }).catch(() => {});
    await sendPushToMember(recipient.id, {
      title: subject || "Gym Update",
      body: message,
    }).catch(() => {});
  });

  return { sent: recipients.length };
}

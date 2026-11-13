import "server-only";
import { getDb } from "@/backend/db/client";

// Deliberately narrow: WhatsApp only fires for signup, fee reminders,
// account_blocked (fee-abuse tool, admin/feeAbuse.ts), and admin-sent
// offers/gym updates (the "announcement" broadcast) — not for every
// profile edit or payment, which was over-broad in an earlier pass.
// trial_pass/trial_reminder are the one exception, for leads who aren't
// members yet (the marketing site's 2-day free trial claim).
//
// fee_received is the one deliberate exception to "not for every payment":
// welcome_card only re-sends when a payment is the member's first ever, or
// changes their plan/amount (see feesAdmin.ts::recordManualPayment) — a
// routine same-plan renewal used to get no WhatsApp confirmation at all,
// just a payment-receipt email. fee_received fills that gap with a short
// "payment received, here's your next due date" message instead of
// resending the whole card every month.
// welcome_card_pdf/payment_receipt_pdf are the document-header counterparts
// of welcome_card/payment_receipt (the latter an email-only template, see
// invoiceDelivery.ts) — sent via sendWhatsAppDocumentTemplate below, which
// actually attaches the PDF instead of just announcing it in text. Each
// needs its own template created + approved in Meta Business Manager with a
// Document header component before it'll do anything; until then sends just
// fail (caught, logged "failed") with zero effect on the existing flows.
// account_deletion_warning is the same situation — a brand new template
// name that needs creating + approving in Meta Business Manager before it
// actually delivers (see admin/inactiveMemberCleanup.ts); until then it
// fails the same safe way.
export type WhatsAppTemplate =
  | "otp"
  | "fee_reminder"
  | "fee_received"
  | "birthday"
  | "announcement"
  | "welcome_card"
  | "welcome_card_pdf"
  | "payment_receipt_pdf"
  | "trial_pass"
  | "trial_reminder"
  | "account_blocked"
  | "account_unblocked"
  | "account_deletion_warning";

const TEMPLATE_NAME_ENV: Record<WhatsAppTemplate, string> = {
  otp: "WHATSAPP_TEMPLATE_OTP",
  fee_reminder: "WHATSAPP_TEMPLATE_FEE_REMINDER",
  fee_received: "WHATSAPP_TEMPLATE_FEE_RECEIVED",
  birthday: "WHATSAPP_TEMPLATE_BIRTHDAY",
  announcement: "WHATSAPP_TEMPLATE_ANNOUNCEMENT",
  welcome_card: "WHATSAPP_TEMPLATE_WELCOME_CARD",
  welcome_card_pdf: "WHATSAPP_TEMPLATE_WELCOME_CARD_PDF",
  payment_receipt_pdf: "WHATSAPP_TEMPLATE_PAYMENT_RECEIPT_PDF",
  trial_pass: "WHATSAPP_TEMPLATE_TRIAL_PASS",
  trial_reminder: "WHATSAPP_TEMPLATE_TRIAL_REMINDER",
  account_blocked: "WHATSAPP_TEMPLATE_ACCOUNT_BLOCKED",
  account_unblocked: "WHATSAPP_TEMPLATE_ACCOUNT_UNBLOCKED",
  account_deletion_warning: "WHATSAPP_TEMPLATE_ACCOUNT_DELETION_WARNING",
};

const TEMPLATE_NAME_DEFAULT: Record<WhatsAppTemplate, string> = {
  otp: "ff_login_otp",
  fee_reminder: "ff_fee_reminder",
  fee_received: "ff_fee_received",
  birthday: "ff_birthday",
  announcement: "ff_announcement",
  welcome_card: "ff_welcome_card",
  welcome_card_pdf: "ff_welcome_card_pdf",
  payment_receipt_pdf: "ff_payment_receipt_pdf",
  trial_pass: "ff_trial_pass",
  trial_reminder: "ff_trial_reminder",
  account_blocked: "ff_account_blocked",
  account_unblocked: "ff_account_unblocked",
  account_deletion_warning: "ff_account_deletion_warning",
};

function isConfigured() {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

// Meta rejects template variables containing newlines, tabs or runs of 4+
// spaces (error 132018), and caps their length. Admin broadcasts are free text,
// so flatten them here instead of letting a multi-line offer fail every send.
function cleanParam(text: string): string {
  return text.replace(/\s*[\r\n\t]+\s*/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 1024);
}

async function sendViaCloudApi(phone: string, templateName: string, bodyParams: string[], isAuthTemplate: boolean) {
  const url = `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: templateName,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en_US" },
        components: [
          {
            type: "body",
            parameters: bodyParams.map((text) => ({ type: "text", text: cleanParam(text) })),
          },
          // Authentication (OTP) templates carry a "Copy code" button, and Meta
          // requires the code to be passed to it as well as to the body.
          ...(isAuthTemplate
            ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: cleanParam(bodyParams[0]) }] }]
            : []),
        ],
      },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`WhatsApp Cloud API error (${res.status}): ${body}`);
  }
}

// Meta requires a document (or any media) HEADER component to reference an
// uploaded media id, not raw bytes or a data URL — this is that upload step.
// A fresh id is fetched per send rather than cached, since media ids expire
// after ~30 days and these sends are infrequent enough that re-uploading is
// simpler than tracking expiry.
async function uploadMediaToCloudApi(bytes: Uint8Array, filename: string): Promise<string> {
  const url = `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("file", new Blob([Buffer.from(bytes)], { type: "application/pdf" }), filename);

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
    body: form,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`WhatsApp media upload error (${res.status}): ${body}`);
  }
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new Error("WhatsApp media upload returned no media id");
  return data.id;
}

async function sendDocumentViaCloudApi(
  phone: string,
  templateName: string,
  mediaId: string,
  filename: string,
  bodyParams: string[]
) {
  const url = `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: templateName,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en_US" },
        components: [
          { type: "header", parameters: [{ type: "document", document: { id: mediaId, filename } }] },
          { type: "body", parameters: bodyParams.map((text) => ({ type: "text", text: cleanParam(text) })) },
        ],
      },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`WhatsApp Cloud API error (${res.status}): ${body}`);
  }
}

async function sendTextViaCloudApi(phone: string, body: string) {
  const url = `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body } }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`WhatsApp Cloud API error (${res.status}): ${errBody}`);
  }
}

// Free-form text, not a template — Meta only allows this within the 24h
// customer-service window a user opens by messaging the business first
// (rejected outside it with error 131047), so this exists solely for
// whatsappInbound.ts's webhook auto-reply, never for anything
// business-initiated. Logged into whatsapp_messages the same way a template
// send is, under the synthetic "auto_reply_contact_info" template name, so
// the table stays a complete record and whatsappInbound.ts can query it to
// dedupe repeat replies to the same sender.
export async function sendWhatsAppReplyText(params: { phone: string; body: string }): Promise<void> {
  const { phone, body } = params;
  // "dev_mode" is its own status, not "sent" — no credentials configured
  // means nothing actually reaches Meta at all, just a console.log below.
  // This used to default to "sent" and never get corrected in the no-op
  // branch, which made whatsapp_messages lie about local/unconfigured
  // sends actually having gone out.
  let status: "sent" | "failed" | "dev_mode" = "sent";
  let error: string | undefined;

  if (!isConfigured()) {
    status = "dev_mode";
    console.log(`[whatsapp:dev-mode] reply to=${phone} body=${body}`);
  } else {
    try {
      await sendTextViaCloudApi(phone, body);
    } catch (err) {
      status = "failed";
      error = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp] reply send failed:", error);
    }
  }

  const db = getDb();
  const { error: logError } = await db.from("whatsapp_messages").insert({
    member_id: null,
    phone,
    template: "auto_reply_contact_info",
    status,
    error: error ?? null,
  });
  if (logError) console.error("[whatsapp] failed to log auto-reply:", logError.message);

  if (status === "failed") throw new Error(error);
}

export async function sendWhatsAppTemplate(params: {
  phone: string;
  template: WhatsAppTemplate;
  bodyParams: string[];
  memberId?: string;
}): Promise<void> {
  const { phone, template, bodyParams, memberId } = params;
  // `??` only falls back on null/undefined, not on an empty string — an env
  // var that exists in Vercel with a blank value (the key added, nothing
  // typed into the value field) would silently send an empty template name
  // to Meta, which fails every single send with "The parameter template.name
  // is required" and no obvious cause. `|| ` (falsy) catches that case too.
  const templateName = process.env[TEMPLATE_NAME_ENV[template]] || TEMPLATE_NAME_DEFAULT[template];

  // "dev_mode" is its own status, not "sent" — see sendWhatsAppReplyText
  // above for why this used to be a false positive in whatsapp_messages
  // whenever WHATSAPP_ACCESS_TOKEN/WHATSAPP_PHONE_NUMBER_ID aren't set
  // (e.g. local dev), silently claiming a template was delivered when
  // nothing left the server at all.
  let status: "sent" | "failed" | "dev_mode" = "sent";
  let error: string | undefined;

  if (!isConfigured()) {
    status = "dev_mode";
    console.log(
      `[whatsapp:dev-mode] to=${phone} template=${templateName} params=${JSON.stringify(bodyParams)}`
    );
  } else {
    try {
      await sendViaCloudApi(phone, templateName, bodyParams, template === "otp");
    } catch (err) {
      status = "failed";
      error = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp] send failed:", error);
    }
  }

  const db = getDb();
  const { error: logError } = await db.from("whatsapp_messages").insert({
    member_id: memberId ?? null,
    phone,
    template,
    status,
    error: error ?? null,
  });
  // Never let a logging failure hide the real send result — but do surface
  // it, since a silently-failing insert here (a migration not run, a schema
  // mismatch) means the whatsapp_messages table stops reflecting reality
  // with nothing pointing at why.
  if (logError) console.error("[whatsapp] failed to log message:", logError.message);

  if (status === "failed") {
    throw new Error(error);
  }
}

// Same shape as sendWhatsAppTemplate (dev_mode/sent/failed, logged to
// whatsapp_messages, throws on failure so callers can .catch(() => {})) —
// just carries a PDF via a document-header template instead of a plain text
// body. `template` must name one of the *_pdf entries above, each needing
// its own Meta-approved template with a Document header; until that exists
// this just fails per-send like any other unconfigured template.
export async function sendWhatsAppDocumentTemplate(params: {
  phone: string;
  template: WhatsAppTemplate;
  pdfBytes: Uint8Array;
  pdfFilename: string;
  bodyParams: string[];
  memberId?: string;
}): Promise<void> {
  const { phone, template, pdfBytes, pdfFilename, bodyParams, memberId } = params;
  const templateName = process.env[TEMPLATE_NAME_ENV[template]] || TEMPLATE_NAME_DEFAULT[template];

  let status: "sent" | "failed" | "dev_mode" = "sent";
  let error: string | undefined;

  if (!isConfigured()) {
    status = "dev_mode";
    console.log(`[whatsapp:dev-mode] document to=${phone} template=${templateName} file=${pdfFilename}`);
  } else {
    try {
      const mediaId = await uploadMediaToCloudApi(pdfBytes, pdfFilename);
      await sendDocumentViaCloudApi(phone, templateName, mediaId, pdfFilename, bodyParams);
    } catch (err) {
      status = "failed";
      error = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp] document send failed:", error);
    }
  }

  const db = getDb();
  const { error: logError } = await db.from("whatsapp_messages").insert({
    member_id: memberId ?? null,
    phone,
    template,
    status,
    error: error ?? null,
  });
  if (logError) console.error("[whatsapp] failed to log message:", logError.message);

  if (status === "failed") {
    throw new Error(error);
  }
}

const WHATSAPP_LOG_RETENTION_DAYS = 7;

export async function deleteOldWhatsAppMessages(): Promise<{ deleted: number }> {
  const db = getDb();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - WHATSAPP_LOG_RETENTION_DAYS);

  const { data, error } = await db.from("whatsapp_messages").delete().lt("created_at", cutoff.toISOString()).select("id");

  if (error) throw new Error(`Failed to delete old WhatsApp messages: ${error.message}`);
  return { deleted: data?.length ?? 0 };
}

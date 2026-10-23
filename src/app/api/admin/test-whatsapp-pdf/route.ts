// TEMP TEST ROUTE — not committed, delete before next push.
// Triggers a live WhatsApp PDF send (card + receipt) for one member by
// membership number, with zero DB writes (no fake payment row, no plan/fee
// change) — purely exercises deliverMembershipCard/deliverPaymentInvoice
// against real production WhatsApp credentials for a manual test.
import { NextResponse } from "next/server";
import { getAdminSession } from "@/backend/auth/session";
import { getDb } from "@/backend/db/client";
import { deliverMembershipCard } from "@/backend/services/membershipCardDelivery";
import { deliverPaymentInvoice } from "@/backend/services/invoiceDelivery";

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ status: "error" }, { status: 401 });

  const mn = new URL(request.url).searchParams.get("mn");
  if (!mn) return NextResponse.json({ status: "error", message: "?mn=FF-1001 required" }, { status: 400 });

  const db = getDb();
  const { data: member, error } = await db
    .from("members")
    .select("id, full_name, membership_number, phone, email, plan, fee_amount, joined_at")
    .eq("membership_number", mn)
    .single();

  if (error || !member) {
    return NextResponse.json({ status: "error", message: error?.message ?? "Member not found" }, { status: 404 });
  }

  await deliverMembershipCard({
    id: member.id,
    fullName: member.full_name,
    membershipNumber: member.membership_number,
    phone: member.phone,
    email: member.email,
    plan: member.plan,
    feeAmount: member.fee_amount,
    joinedAt: member.joined_at,
  });

  await deliverPaymentInvoice({
    memberId: member.id,
    memberName: member.full_name,
    membershipNumber: member.membership_number,
    email: member.email,
    phone: member.phone,
    paymentId: "test00000000",
    paidAtIso: new Date().toISOString(),
    plan: member.plan ?? "Monthly",
    durationMonths: 1,
    amount: member.fee_amount ?? 999,
    method: "manual",
    nextDueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });

  return NextResponse.json({ status: "ok", sentTo: { phone: member.phone, email: member.email } });
}

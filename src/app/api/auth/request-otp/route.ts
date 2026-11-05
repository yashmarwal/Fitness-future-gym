import { NextResponse } from "next/server";
import { requestMemberOtp } from "@/backend/services/memberAuth";
import { clientIp, isRateLimited } from "@/backend/lib/rateLimit";

// 8 per hour per IP — generous enough for several real members sharing one
// gym WiFi connection, while capping the previous unlimited-resend
// potential (up to ~180 real WhatsApp/email sends/hour, each with a real
// per-message cost) well down (security audit, 2026-11-04).
const MAX_REQUESTS = 8;
const WINDOW_SECONDS = 60 * 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  // "identifier" so the login form can accept either a phone number or an
  // email — kept as a separate field name from signup's `phone` so this
  // route's contract is explicit about accepting either.
  const identifier = (body?.identifier ?? body?.phone)?.trim();

  if (!identifier) {
    return NextResponse.json({ status: "error", message: "Phone number or email is required." }, { status: 400 });
  }

  if (await isRateLimited("request_otp", clientIp(request), MAX_REQUESTS, WINDOW_SECONDS)) {
    return NextResponse.json(
      { status: "error", message: "Too many requests. Try again in a while." },
      { status: 429 }
    );
  }

  try {
    const result = await requestMemberOtp(identifier);
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Something went wrong." }, { status: 500 });
  }
}

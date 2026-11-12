import { NextResponse } from "next/server";
import { verifyMemberOtpAndLogin, verifySignupOtpAndLogin } from "@/backend/services/memberAuth";
import { clientIp, checkRateLimit, recordHit } from "@/backend/lib/rateLimit";

// The per-OTP-row attempt_count (otp.ts) already locks a single code out
// after 5 wrong guesses — this is a second, IP-scoped layer so the same
// caller can't just keep requesting fresh codes to get a fresh 5-guess
// budget each time. Only wrong-code attempts count (same split as the
// admin-login limiter), so a member who types it right after one or two
// typos never gets blocked.
const MAX_ATTEMPTS = 10;
const WINDOW_SECONDS = 15 * 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const phone = body?.phone?.trim();
  const code = body?.code?.trim();
  const isSignup = body?.isSignup === true;

  if (!phone || !code) {
    return NextResponse.json({ status: "error", message: "Phone and code are required." }, { status: 400 });
  }

  const ip = clientIp(request);
  if (await checkRateLimit("verify_otp", ip, MAX_ATTEMPTS, WINDOW_SECONDS)) {
    return NextResponse.json({ status: "error", message: "Too many attempts. Try again in a while." }, { status: 429 });
  }

  try {
    const result = isSignup
      ? await verifySignupOtpAndLogin(phone, code)
      : await verifyMemberOtpAndLogin(phone, code);
    if (result.status === "invalid") await recordHit("verify_otp", ip);
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Something went wrong." }, { status: 500 });
  }
}

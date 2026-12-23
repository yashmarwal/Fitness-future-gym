import { NextResponse } from "next/server";
import { listLiveRoomsForTv } from "@/backend/services/playground";
import { getMemberSession, getAdminSession } from "@/backend/auth/session";
import { isGymOpenNow } from "@/backend/services/attendance";

// Gated to signed-in members/admins — the /tv page itself is gated in
// proxy.ts, but that doesn't cover direct API calls, so this checks too.
export const dynamic = "force-dynamic";

export async function GET() {
  const [member, admin] = await Promise.all([getMemberSession(), getAdminSession()]);
  if (!member && !admin) {
    return NextResponse.json({ status: "error", rooms: [] }, { status: 401 });
  }

  const open = await isGymOpenNow();
  if (!open) {
    return NextResponse.json({ status: "ok", rooms: [], open: false });
  }

  try {
    const rooms = await listLiveRoomsForTv();
    return NextResponse.json({ status: "ok", rooms, open: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", rooms: [], open: true }, { status: 500 });
  }
}

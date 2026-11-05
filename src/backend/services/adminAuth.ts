import "server-only";
import bcrypt from "bcryptjs";
import { getDb } from "@/backend/db/client";
import { createAdminSession } from "@/backend/auth/session";

export type AdminLoginResult = { status: "success" } | { status: "invalid" };

// A real bcrypt hash (same cost factor scripts/seed-admin.mjs uses, 10) that
// nothing will ever match — computed once at module load, not per-request.
// Compared against on a "no such username" lookup so that path costs the
// same bcrypt time as a real-username-wrong-password one; without this, a
// nonexistent username returned near-instantly (one DB lookup) while a real
// one additionally paid bcrypt's deliberate ~50-150ms, a timing gap that
// reliably reveals which usernames are real even though both paths return
// the identical response body (security audit, 2026-11-04).
const DUMMY_HASH = bcrypt.hashSync("no-such-admin-timing-equaliser", 10);

export async function loginAdmin(username: string, password: string): Promise<AdminLoginResult> {
  const db = getDb();
  const { data: admin, error } = await db
    .from("admin_users")
    .select("id, username, password_hash")
    .eq("username", username)
    .maybeSingle();

  if (error) throw new Error(`Failed to look up admin: ${error.message}`);

  const matches = await bcrypt.compare(password, admin?.password_hash ?? DUMMY_HASH);
  if (!admin || !matches) return { status: "invalid" };

  await createAdminSession(admin.id, admin.username);
  return { status: "success" };
}

import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import {
  ADMIN_USERNAME,
  getAdminSession,
  getConvexClient,
  hashPassword,
  verifyPassword,
} from "@/lib/adminAuth";
import { PASSWORD_MAX_LENGTH, passwordRules } from "@/convex/settingsCatalog";

// POST /api/admin/change-password - administrator account (custom admin login,
// not Clerk). The current password is re-verified, the M10 Security Settings
// password policy is enforced here (server side), only the PBKDF2 salt + hash
// reach Convex, and every other admin session is signed out on success.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

  if (!currentPassword) {
    return NextResponse.json({ error: "Enter your current password." }, { status: 400 });
  }
  if (newPassword.length > PASSWORD_MAX_LENGTH) {
    return NextResponse.json({ error: `New password must be ${PASSWORD_MAX_LENGTH} characters or fewer.` }, { status: 400 });
  }

  const convex = getConvexClient();
  const policy = await convex.query(api.adminSettings.GetAdminPasswordPolicy, { token: session.token });
  const unmet = passwordRules(policy, newPassword).filter((r) => !r.met);
  if (unmet.length > 0) {
    return NextResponse.json(
      { error: "New password does not meet all policy requirements.", unmet: unmet.map((r) => r.label) },
      { status: 400 }
    );
  }
  if (newPassword === currentPassword) {
    return NextResponse.json({ error: "New password must be different from your current password." }, { status: 400 });
  }

  const credentials = await convex.query(api.admin.GetAdminCredentials, {
    username: ADMIN_USERNAME,
  });
  if (!credentials) {
    return NextResponse.json({ error: "Admin account not found." }, { status: 400 });
  }
  if (!verifyPassword(currentPassword, credentials.passwordSalt, credentials.passwordHash)) {
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
  }

  const next = hashPassword(newPassword);
  await convex.mutation(api.admin.UpdateAdminPassword, {
    token: session.token,
    passwordHash: next.hash,
    passwordSalt: next.salt,
  });

  return NextResponse.json({ ok: true });
}

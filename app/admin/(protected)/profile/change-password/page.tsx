import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { SECURITY_DEFAULTS } from "@/convex/settingsCatalog";
import ChangePassword from "../../../_components/profile/ChangePassword";

export const dynamic = "force-dynamic";

// Change Password (M10, approved design wisely-dawn-6457) for the admin
// panel's own administrator account. The admin login is not a Clerk account,
// so Clerk's password flow doesn't apply; the existing PBKDF2 flow is kept
// (current password re-verified, only salt + hash stored).
export default async function AdminChangePasswordPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  let policy = SECURITY_DEFAULTS;
  try {
    policy = await getConvexClient().query(api.adminSettings.GetAdminPasswordPolicy, { token: session.token });
  } catch {
    // The server enforces the stored policy on submit either way.
  }
  return <ChangePassword policy={policy} mustChangePassword={session.mustChangePassword} />;
}

import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import MyProfile from "../../_components/profile/MyProfile";
import { ConfigLoadError } from "../../_components/settings/ui";
import { loadSection } from "../../_components/settings/load";

export const dynamic = "force-dynamic";

// My Profile (M10, approved design sparklingly-cave-4763) for the signed-in
// administrator account (the admin panel's own login, not Clerk).
export default async function AdminProfilePage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const loaded = await loadSection(() => getConvexClient().query(api.adminSettings.AdminGetMyProfile, { token: session.token }));

  if (!loaded.ok) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">My Profile</h1>
          <p className="mt-1 text-sm text-muted-foreground">Personal information, security and account preferences.</p>
        </div>
        <ConfigLoadError message={loaded.message || "Your profile couldn't be loaded. Try again."} />
      </div>
    );
  }
  return <MyProfile profile={loaded.data} />;
}

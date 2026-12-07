import { redirect } from "next/navigation";

// Change Password moved under My Profile (M10, approved design breadcrumb
// Admin / Account / My Profile / Change Password). Old links keep working.
export default function AdminChangePasswordRedirect() {
  redirect("/admin/profile/change-password");
}

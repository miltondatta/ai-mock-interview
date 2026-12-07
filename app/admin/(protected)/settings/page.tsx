import { redirect } from "next/navigation";

// /admin/settings lands on the first settings section (General).
export default function AdminSettingsPage() {
  redirect("/admin/settings/general");
}

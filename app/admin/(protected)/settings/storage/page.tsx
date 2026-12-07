import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import { getStorageOverview } from "@/lib/adminSettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { Card, ConfigLoadError, Notice, ReadOnlyRow, SourceBadge } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";
import { formatBytes } from "../../../_lib/format";

export const dynamic = "force-dynamic";

const FILE_TYPES = [
  { ext: "PDF", where: "Resumes", allowed: true },
  { ext: "PNG / JPG / WEBP / GIF", where: "Organization logos, profile images", allowed: true },
  { ext: "MP3 (generated)", where: "Practice Coach narration", allowed: true },
  { ext: "DOC / DOCX", where: "Resumes", allowed: false },
  { ext: "Other types", where: "All uploads", allowed: false },
];

// Storage Management (M10, approved design warmly-star-9717). Usage comes
// from real sources only: ImageKit's account usage API and the files the
// application records (resume sizes, Convex file storage). Capacity isn't
// exposed by either provider API, so no percentage is invented. Upload limits
// and allowed types are hard-coded in the upload routes and shown read-only.
// Nothing here deletes files or changes storage paths.
export default async function AdminStorageSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("storage-management");
  const loaded = await loadSection(() => getStorageOverview(session.token));

  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      {!loaded.ok ? (
        <ConfigLoadError message={loaded.message} />
      ) : (
        (() => {
          const { stats, imagekit, imagekitConfigured } = loaded.data;
          const ikSet = imagekitConfigured.every((c) => c.set);
          return (
            <>
              <Card
                title="Storage Usage"
                action={<SourceBadge tone={ikSet ? "success" : "warning"}>ImageKit {ikSet ? "configured" : "not configured"}</SourceBadge>}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border p-4">
                    <p className="text-xs text-muted-foreground">ImageKit media library</p>
                    {imagekit.available ? (
                      <>
                        <p className="mt-1 text-xl font-bold text-foreground">{formatBytes(imagekit.storageBytes)}</p>
                        <p className="text-xs text-muted-foreground">
                          Bandwidth {formatBytes(imagekit.bandwidthBytes)} · reported for {imagekit.startDate} – {imagekit.endDate}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-1 text-xl font-bold text-muted-foreground">Unavailable</p>
                        <p className="text-xs text-muted-foreground">{imagekit.reason}</p>
                      </>
                    )}
                  </div>
                  <div className="rounded-xl border border-border p-4">
                    <p className="text-xs text-muted-foreground">Convex file storage</p>
                    <p className="mt-1 text-xl font-bold text-foreground">{formatBytes(stats.convexFiles.bytes)}</p>
                    <p className="text-xs text-muted-foreground">
                      {stats.convexFiles.count.toLocaleString()} file{stats.convexFiles.count === 1 ? "" : "s"} (organization logos, profile images)
                      {stats.convexFiles.truncated ? " · first 20,000 counted" : ""}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-col divide-y divide-border">
                  <ReadOnlyRow
                    label="Resumes (resume library)"
                    value={`${stats.resumes.count.toLocaleString()} files · ${formatBytes(stats.resumes.bytes)}`}
                    source="ImageKit"
                    description={
                      (stats.resumes.withoutSize ? `${stats.resumes.withoutSize} older file(s) have no recorded size. ` : "") +
                      (stats.resumes.truncated ? "First 20,000 counted." : "")
                    }
                  />
                  <ReadOnlyRow
                    label="Practice Coach narration"
                    value={`${stats.practiceCoachAudio.count.toLocaleString()} files`}
                    source="ImageKit"
                    description="File sizes aren't recorded for generated audio."
                  />
                  <ReadOnlyRow label="Available Capacity" value="Not available" source="Provider plan" description="Neither ImageKit nor Convex exposes the plan quota through the APIs used here; check each provider's dashboard." />
                </div>
              </Card>

              <Card title="Upload Limits">
                <div className="flex flex-col divide-y divide-border">
                  <ReadOnlyRow label="Max Resume Size" value="1 MB" source="Application code (upload routes)" />
                  <ReadOnlyRow label="Max Organization Logo / Profile Image Size" value="2 MB" source="Application code" />
                  <ReadOnlyRow label="Max Recording Size" value="Not applicable" source="Not stored" description="Interview recordings aren't stored by the application." />
                </div>
              </Card>

              <Card title="File Management Policies">
                <div className="flex flex-col divide-y divide-border">
                  <ReadOnlyRow label="Auto-Delete Expired Files" value="Off — not implemented" source="Not implemented" description="Files are kept until the owner deletes them (e.g. removing a resume from the library deletes its ImageKit file)." />
                  <ReadOnlyRow label="Retention Period" value="Indefinite" source="Not implemented" />
                </div>
              </Card>

              <Card title="File Type Restrictions" description="Allowed file types for uploads, as enforced by the upload routes.">
                <div className="flex flex-wrap gap-2">
                  {FILE_TYPES.map((t) => (
                    <span
                      key={t.ext}
                      title={t.where}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold ${t.allowed ? "border-success/30 bg-success/10 text-success" : "border-border bg-muted/30 text-muted-foreground"}`}
                    >
                      {t.ext} · {t.allowed ? "Allowed" : "Blocked"}
                    </span>
                  ))}
                </div>
              </Card>
              <Notice>Storage credentials are never shown. Limits and allowed types change only with a code change.</Notice>
            </>
          );
        })()
      )}
    </SettingsSection>
  );
}

// Server-side load wrapper for settings pages (M10): turns a failed load into
// the approved Configuration Error State instead of an error page, without
// exposing internal details.

export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };

export async function loadSection<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const data = (e as { data?: { code?: string } })?.data;
    if (data?.code === "FORBIDDEN") {
      return { ok: false, message: "You don't have permission to view this configuration (settings.view)." };
    }
    console.error("Settings load failed:", e instanceof Error ? e.message : e);
    return { ok: false, message: "" };
  }
}

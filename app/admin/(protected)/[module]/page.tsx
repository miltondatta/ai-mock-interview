import { notFound } from "next/navigation";
import { Construction } from "lucide-react";
import { ADMIN_NAV, PLACEHOLDER_MODULES } from "../../_components/adminNav";

// Placeholder for admin modules that are in the navigation but delivered in a
// later milestone. Only the slugs in PLACEHOLDER_MODULES resolve; anything else
// 404s. Existing static admin routes (users, subscription, jobs, settings)
// take precedence over this dynamic segment and are unaffected.

export default async function AdminModulePlaceholderPage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module: slug } = await params;
  const info = PLACEHOLDER_MODULES[slug];
  if (!info) notFound();

  const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.path === `/admin/${slug}`);
  const title = item?.name ?? "Module";
  const Icon = item?.icon ?? Construction;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{info.description}</p>
      </div>
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-6" />
        </span>
        <p className="mt-4 text-base font-semibold text-foreground">Not available yet</p>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          {title} will be delivered in {info.milestone}. This page is a placeholder so the navigation is complete.
        </p>
      </div>
    </div>
  );
}

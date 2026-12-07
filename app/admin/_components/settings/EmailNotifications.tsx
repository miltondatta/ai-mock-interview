"use client";

import React, { useState } from "react";
import { cn } from "@/lib/utils";
import SettingsSection from "./SettingsSection";
import { Card, Notice, SourceBadge } from "./ui";
import { getSettingsSection } from "./sections";

const TABS = ["Email Templates", "Account Notifications", "Subscription Notifications", "System Notifications"] as const;

type Row = { label: string; desc: string; status: string; tone: "success" | "warning" | "muted"; source: string };

// What each message really does today. VivaLoops has no email/notification
// provider; the only emails come from Clerk.
const TEMPLATES: { name: string; category: string; sender: string; tone: Row["tone"] }[] = [
  { name: "User & organization invitation", category: "Invitation", sender: "Sent by Clerk — template in the Clerk Dashboard", tone: "success" },
  { name: "Sign-up verification & password reset", category: "Account", sender: "Sent by Clerk — template in the Clerk Dashboard", tone: "success" },
  { name: "Support ticket response", category: "Support", sender: "Not sent — stored in the ticket only", tone: "warning" },
];

const ROWS: Record<Exclude<(typeof TABS)[number], "Email Templates">, Row[]> = {
  "Account Notifications": [
    { label: "Welcome Email", desc: "When a new candidate account is created.", status: "Not sent", tone: "muted", source: "No email provider" },
    { label: "Password Reset", desc: "Candidate password reset and verification codes.", status: "Clerk", tone: "success", source: "Clerk Dashboard" },
    { label: "Profile Change Alerts", desc: "When sensitive profile fields change.", status: "Not sent", tone: "muted", source: "No email provider" },
  ],
  "Subscription Notifications": [
    { label: "Renewal Reminders", desc: "Before a subscription renews.", status: "Not sent by VivaLoops", tone: "muted", source: "Clerk Billing settings" },
    { label: "Payment Failure Alerts", desc: "When a charge fails.", status: "Not sent by VivaLoops", tone: "muted", source: "Clerk Billing settings" },
    { label: "Plan Change Confirmations", desc: "When a plan is upgraded, downgraded or cancelled.", status: "Not sent by VivaLoops", tone: "muted", source: "Clerk Billing settings" },
  ],
  "System Notifications": [
    { label: "Scheduled Maintenance Notices", desc: "Ahead of planned downtime.", status: "Not sent", tone: "muted", source: "No email provider" },
    { label: "Incident Alerts", desc: "To administrators during a System Health incident.", status: "Not sent", tone: "muted", source: "No email provider" },
    { label: "Admin header notifications", desc: "The bell menu in the admin header.", status: "Sample entries only", tone: "warning", source: "No notification backend" },
  ],
};

// Email & Notifications (M10, approved design calm-shore-5967), read-only:
// no provider exists, so there are no templates or toggles to manage, and
// nothing is shown as sent unless a provider really sends it.
export default function EmailNotifications() {
  const section = getSettingsSection("email-notifications");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Email Templates");
  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      <Notice tone="warning">
        No email or notification provider is integrated, so VivaLoops itself sends no email. Invitations and candidate account emails are
        sent by Clerk and are configured in the Clerk Dashboard. Adding a provider is separate work.
      </Notice>
      <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn("rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors", tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Email Templates" ? (
        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">Email</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Delivery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {TEMPLATES.map((t) => (
                  <tr key={t.name}>
                    <td className="px-4 py-3 font-semibold text-foreground">{t.name}</td>
                    <td className="px-3 py-3 text-foreground/80">{t.category}</td>
                    <td className="px-3 py-3">
                      <SourceBadge tone={t.tone}>{t.sender}</SourceBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
            No templates are stored in VivaLoops, so there is nothing to edit here.
          </p>
        </section>
      ) : (
        <Card title={tab}>
          <div className="flex flex-col divide-y divide-border">
            {ROWS[tab].map((r) => (
              <div key={r.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">{r.label}</p>
                  <p className="text-xs text-muted-foreground">{r.desc}</p>
                </div>
                <div className="flex flex-wrap gap-1.5 sm:justify-end">
                  <SourceBadge tone={r.tone}>{r.status}</SourceBadge>
                  <SourceBadge>{r.source}</SourceBadge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </SettingsSection>
  );
}

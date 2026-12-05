"use client";

import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { Show, SignUpButton } from "@clerk/nextjs";
import { usePlans } from "@clerk/nextjs/experimental";
import AuthAwareLink from "./AuthAwareLink";

function formatFee(fee: { amount: number; amountFormatted: string; currencySymbol: string } | null) {
  if (!fee || fee.amount === 0) return "$0";
  return `${fee.currencySymbol}${fee.amountFormatted}`;
}

const CUSTOM_PLAN = {
  name: "Enterprise",
  price: "Contact Us",
  description: "For teams and organizations.",
  features: ["Custom interview & analysis limits", "Team seats for your organization", "Dedicated onboarding & support", "Flexible, volume-based billing"],
};

export default function PricingSection() {
  const { data: plans, isLoading: plansLoading } = usePlans({ for: "user" });

  const sortedPlans = [...plans].sort((a, b) => (a.fee?.amount ?? 0) - (b.fee?.amount ?? 0));
  const freePlan = sortedPlans.find((plan) => plan.isDefault) ?? sortedPlans[0];
  const proPlan = sortedPlans.find((plan) => plan.id !== freePlan?.id) ?? sortedPlans[1];
  const plansReady = !plansLoading && !!freePlan && !!proPlan;

  const displayPlans = plansReady
    ? [
        {
          name: freePlan.name,
          price: formatFee(freePlan.fee),
          period: "/month",
          description: freePlan.description ?? "Get started with the basics of interview preparation.",
          cta: "Get Started Free",
          action: "signup" as const,
          highlighted: false,
          features: freePlan.features.map((feature) => feature.name),
        },
        {
          name: proPlan.name,
          price: formatFee(proPlan.fee),
          period: "/month",
          description: proPlan.description ?? "For job seekers actively interviewing.",
          cta: `View ${proPlan.name} Plan`,
          action: "upgrade" as const,
          highlighted: true,
          features: proPlan.features.map((feature) => feature.name),
        },
        {
          name: CUSTOM_PLAN.name,
          price: CUSTOM_PLAN.price,
          period: "",
          description: CUSTOM_PLAN.description,
          cta: "Contact Sales",
          action: "contact" as const,
          highlighted: false,
          features: CUSTOM_PLAN.features,
        },
      ]
    : [];

  return (
    <section id="pricing" className="bg-stone-50 py-20 sm:py-28 scroll-mt-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center rounded-full border border-orange-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-orange-700">
            Pricing
          </span>
          <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            Choose the Right Plan for Your Preparation
          </h2>
          <p className="mt-4 text-sm text-stone-500">
            Simple, transparent pricing. Sign in and visit the Upgrade page any time to manage your plan.
          </p>
        </div>

        {plansReady ? (
          <div className="mx-auto mt-14 grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-3">
            {displayPlans.map((plan) => {
              const cardClass = plan.highlighted
                ? "border-orange-600 bg-stone-900 shadow-xl shadow-orange-600/10"
                : "border-stone-200 bg-white shadow-sm";
              const buttonClass = plan.highlighted
                ? "bg-orange-600 text-white hover:bg-orange-700"
                : "bg-stone-900 text-white hover:bg-stone-800";

              return (
                <div key={plan.name} className={`relative flex flex-col rounded-2xl border p-7 ${cardClass}`}>
                  {plan.highlighted && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-orange-600 px-3 py-1 text-[11px] font-semibold text-white">
                      Most Popular
                    </span>
                  )}
                  <h3 className={`text-sm font-semibold ${plan.highlighted ? "text-white" : "text-stone-900"}`}>
                    {plan.name}
                  </h3>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className={`text-3xl font-extrabold ${plan.highlighted ? "text-white" : "text-stone-900"}`}>
                      {plan.price}
                    </span>
                    {plan.period && (
                      <span className={plan.highlighted ? "text-sm text-white/50" : "text-sm text-stone-500"}>
                        {plan.period}
                      </span>
                    )}
                  </div>
                  <p className={`mt-2 text-sm ${plan.highlighted ? "text-white/60" : "text-stone-600"}`}>
                    {plan.description}
                  </p>

                  <ul className="mt-6 flex-1 space-y-3">
                    {plan.features.map((feature) => (
                      <li
                        key={feature}
                        className={`flex items-start gap-2.5 text-sm ${
                          plan.highlighted ? "text-white/80" : "text-stone-700"
                        }`}
                      >
                        <Check className={`mt-0.5 size-4 shrink-0 ${plan.highlighted ? "text-orange-400" : "text-orange-600"}`} />
                        {feature}
                      </li>
                    ))}
                  </ul>

                  {plan.action === "signup" && (
                    <>
                      <Show when="signed-out">
                        <SignUpButton mode="modal">
                          <button type="button" className={`mt-8 rounded-xl px-5 py-3 text-center text-sm font-semibold transition-colors ${buttonClass}`}>
                            {plan.cta}
                          </button>
                        </SignUpButton>
                      </Show>
                      <Show when="signed-in">
                        <Link href="/dashboard" className={`mt-8 rounded-xl px-5 py-3 text-center text-sm font-semibold transition-colors ${buttonClass}`}>
                          Go to Dashboard
                        </Link>
                      </Show>
                    </>
                  )}

                  {plan.action === "upgrade" && (
                    <AuthAwareLink href="/upgrade" className={`mt-8 rounded-xl px-5 py-3 text-center text-sm font-semibold transition-colors ${buttonClass}`}>
                      {plan.cta}
                    </AuthAwareLink>
                  )}

                  {plan.action === "contact" && (
                    <a href="#contact" className={`mt-8 rounded-xl px-5 py-3 text-center text-sm font-semibold transition-colors ${buttonClass}`}>
                      {plan.cta}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mx-auto mt-14 flex max-w-5xl items-center justify-center rounded-2xl border border-stone-200 bg-white p-16">
            <Loader2 className="size-6 animate-spin text-stone-400" />
          </div>
        )}
      </div>
    </section>
  );
}

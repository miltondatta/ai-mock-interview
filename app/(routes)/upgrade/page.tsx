"use client"

import React from "react"
import Link from "next/link"
import { CheckoutButton, SubscriptionDetailsButton, usePlans, useSubscription } from "@clerk/nextjs/experimental"
import { BarChart3, Check, Crown, FileText, Loader2, Mail, Sparkles, User, Zap } from "lucide-react"
import { cn } from "@/lib/utils"

const BUTTON_CLASSES = {
  dark: "inline-flex w-full items-center justify-center rounded-lg bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800",
  orange: "inline-flex w-full items-center justify-center rounded-lg bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600",
} as const

function formatFee(fee: { amount: number; amountFormatted: string; currencySymbol: string } | null) {
  if (!fee || fee.amount === 0) return "$0"
  return `${fee.currencySymbol}${fee.amountFormatted}`
}

const TRUST_POINTS = ["No long-term contract", "Cancel anytime", "Secure payment"]

const CUSTOM_PLAN_FEATURES = [
  "Custom interview & analysis limits",
  "Team seats for your organization",
  "Dedicated onboarding & support",
  "Flexible, volume-based billing",
]

const WHY_UPGRADE = [
  {
    icon: Zap,
    tone: "bg-destructive/10 text-destructive",
    title: "More Interviews",
    description: "Generate 2 AI mock interviews every day.",
  },
  {
    icon: BarChart3,
    tone: "bg-violet-500/10 text-violet-500",
    title: "Advanced Analytics",
    description: "Get deeper insights into your resume and performance.",
  },
  {
    icon: Crown,
    tone: "bg-primary/10 text-primary",
    title: "Full Feature Access",
    description: "Unlock all premium tools and upcoming features.",
  },
  {
    icon: Mail,
    tone: "bg-blue-500/10 text-blue-500",
    title: "Priority Support",
    description: "Get faster responses from our support team.",
  },
] as const

function Upgrade() {
  const { data: plans, isLoading: plansLoading } = usePlans({ for: "user" })
  const { data: subscription, isLoading: subscriptionLoading } = useSubscription()

  const sortedPlans = [...plans].sort((a, b) => (a.fee?.amount ?? 0) - (b.fee?.amount ?? 0))
  const freePlan = sortedPlans.find((plan) => plan.isDefault) ?? sortedPlans[0]
  const proPlan = sortedPlans.find((plan) => plan.id !== freePlan?.id) ?? sortedPlans[1]
  const activePlanId = subscription?.subscriptionItems.find((item) => item.status === "active")?.plan.id
  const plansReady = !plansLoading && !subscriptionLoading && !!freePlan && !!proPlan

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 md:px-10 md:py-14">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-card via-card to-primary/15 p-6 md:p-10">
        <div className="pointer-events-none absolute -top-20 right-[-5%] size-96 rounded-full bg-primary/25 blur-[100px]" />

        {/* Decorative icon cluster */}
        <div className="pointer-events-none absolute right-6 top-1/2 hidden h-56 w-72 -translate-y-1/2 lg:block xl:right-14">
          <DecorationIcon icon={BarChart3} className="absolute top-2 left-0" />
          <DecorationIcon icon={User} className="absolute bottom-6 left-10 size-11" iconClassName="size-4" />
          <DecorationIcon icon={FileText} className="absolute right-0 top-10" />
          <span className="absolute bottom-0 left-1/2 h-20 w-28 -translate-x-1/2 rounded-t-full bg-primary/20" />
          <span className="absolute bottom-16 left-1/2 flex size-16 -translate-x-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-primary/40">
            <Crown className="size-7" />
          </span>
          <Sparkles className="absolute top-6 left-1/2 size-4 -translate-x-8 text-primary" />
          <Sparkles className="absolute top-16 left-1/2 size-3 translate-x-10 text-primary/70" />
        </div>

        <div className="relative max-w-xl">
          <span className="inline-flex items-center rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-primary">
            Upgrade Plan
          </span>
          <h1 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">
            Choose the plan that fits you
          </h1>
          <p className="mt-3 text-sm text-muted-foreground md:text-base">
            Unlock the full power of AI to prepare smarter, match better, and land your dream job.
            Start free or upgrade for unlimited access and advanced features.
          </p>
          <ul className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-foreground/80">
            {TRUST_POINTS.map((point) => (
              <li key={point} className="flex items-center gap-1.5">
                <span className="flex size-4 items-center justify-center rounded-full bg-success text-white">
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Plans */}
      {plansReady ? (
        <div className="mt-10 grid grid-cols-1 items-stretch gap-6 md:grid-cols-3">
          <PlanCard
            variant="light"
            name={freePlan.name}
            price={formatFee(freePlan.fee)}
            priceSuffix="/month"
            description={freePlan.description ?? "Get started with the basics of interview preparation."}
            features={freePlan.features.map((feature) => feature.name)}
            footer={
              <Link href="/dashboard" className={BUTTON_CLASSES.dark}>
                Go to Dashboard
              </Link>
            }
          />

          <PlanCard
            variant="dark"
            badge="Most Popular"
            name={proPlan.name}
            price={formatFee(proPlan.fee)}
            priceSuffix="/month"
            description={proPlan.description ?? "For job seekers actively interviewing."}
            features={proPlan.features.map((feature) => feature.name)}
            footer={
              activePlanId === proPlan.id ? (
                <SubscriptionDetailsButton>
                  <button type="button" className={BUTTON_CLASSES.orange}>
                    Manage Plan
                  </button>
                </SubscriptionDetailsButton>
              ) : (
                <CheckoutButton planId={proPlan.id} planPeriod="month">
                  <button type="button" className={BUTTON_CLASSES.orange}>
                    View {proPlan.name} Plan
                  </button>
                </CheckoutButton>
              )
            }
          />

          <PlanCard
            variant="light"
            name="Custom"
            price="Contact us"
            description="Custom limits, team seats, and dedicated support tailored to your organization."
            features={CUSTOM_PLAN_FEATURES}
            footer={
              <Link href="/#contact" className={BUTTON_CLASSES.dark}>
                Contact Sales
              </Link>
            }
          />
        </div>
      ) : (
        <div className="mt-10 flex items-center justify-center rounded-2xl border border-border bg-card p-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {/* Why upgrade */}
      <div className="mt-10 rounded-2xl border border-border bg-card p-6 shadow-xs md:p-8">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Why Upgrade to Pro?</h2>
            <p className="text-sm text-muted-foreground">Get more value, more features, and better results with Pro.</p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {WHY_UPGRADE.map(({ icon: Icon, tone, title, description }) => (
            <div key={title} className="flex items-start gap-3">
              <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                <Icon className="size-4.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function PlanCard({
  variant,
  badge,
  name,
  price,
  priceSuffix,
  description,
  features,
  footer,
}: {
  variant: "light" | "dark"
  badge?: string
  name: string
  price: string
  priceSuffix?: string
  description: string
  features: string[]
  footer: React.ReactNode
}) {
  const isDark = variant === "dark"
  return (
    <div
      className={cn(
        "relative flex h-full flex-col rounded-2xl border p-6",
        isDark ? "border-orange-500 bg-neutral-900 text-white" : "border-neutral-900 bg-white text-neutral-900"
      )}
    >
      {badge && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-orange-500 px-3 py-1 text-xs font-semibold text-white">
          {badge}
        </span>
      )}

      <h3 className="text-base font-semibold">{name}</h3>

      <p className="mt-4 flex items-baseline gap-1">
        <span className="text-3xl font-bold tracking-tight">{price}</span>
        {priceSuffix && (
          <span className={cn("text-sm", isDark ? "text-neutral-400" : "text-muted-foreground")}>
            {priceSuffix}
          </span>
        )}
      </p>

      <p className={cn("mt-3 text-sm", isDark ? "text-neutral-300" : "text-muted-foreground")}>
        {description}
      </p>

      <ul className="mt-5 flex flex-1 flex-col gap-2.5">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-orange-500" strokeWidth={3} />
            <span className={isDark ? "text-neutral-200" : "text-foreground/80"}>{feature}</span>
          </li>
        ))}
      </ul>

      <div className="mt-6">{footer}</div>
    </div>
  )
}

function DecorationIcon({
  icon: Icon,
  className = "",
  iconClassName = "size-5",
}: {
  icon: React.ElementType
  className?: string
  iconClassName?: string
}) {
  return (
    <span
      className={`flex size-12 items-center justify-center rounded-2xl border border-border bg-card/90 text-primary shadow-md backdrop-blur-sm ${className}`}
    >
      <Icon className={iconClassName} />
    </span>
  )
}

export default Upgrade

"use client";

import Image from "next/image";
import Link from "next/link";
import { trialDaysLeft as computeTrialDaysLeft } from "@/lib/trial-days";
import { ArrowUpRight, Smartphone } from "lucide-react";
import { motion } from "motion/react";

interface CommunityCardProps {
  id: string;
  name: string;
  community_code?: string;
  city: string | null;
  state: string | null;
  unit_count: number | null;
  property_type: string | null;
  status: string;
  trial_ends_at: string | null;
  primary_color: string | null;
  street_address?: string | null;
  index?: number;
}

type Tone = "success" | "warning" | "error" | "neutral";

const TONE_DOT: Record<Tone, string> = {
  success: "#34D399",
  warning: "#FBBF24",
  error: "#F87171",
  neutral: "#8A9DB5",
};

// One pill that says where the subscription stands. For trials it carries the
// countdown, so the card doesn't need a second "Trial ended" line.
function statusPill(
  status: string,
  trialEndsAt: string | null,
): { label: string; tone: Tone } {
  if (status === "trial") {
    if (!trialEndsAt) return { label: "Trial", tone: "warning" };
    const left = Math.max(0, computeTrialDaysLeft(trialEndsAt));
    if (left === 0) return { label: "Trial ended", tone: "error" };
    return {
      label: `Trial, ${left} ${left === 1 ? "day" : "days"} left`,
      tone: left <= 3 ? "error" : "warning",
    };
  }
  if (status === "active") return { label: "Active", tone: "success" };
  if (status === "suspended") return { label: "Suspended", tone: "error" };
  if (status === "cancelled") return { label: "Cancelled", tone: "error" };
  return {
    label: status.charAt(0).toUpperCase() + status.slice(1),
    tone: "neutral",
  };
}

function Pill({
  label,
  tone,
  icon,
}: {
  label: string;
  tone: Tone;
  icon?: React.ReactNode;
}) {
  // Dark glass so the label stays readable on any community color.
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium backdrop-blur-md"
      style={{
        backgroundColor: "rgba(8, 15, 26, 0.62)",
        color: "var(--nly-text-primary)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)",
      }}
    >
      {icon ?? (
        <span
          aria-hidden
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: TONE_DOT[tone] }}
        />
      )}
      {label}
    </span>
  );
}

// Stock building photos (public/images/communities, credits in CREDITS.md),
// used until communities have photos of their own. Cycled by grid position so
// neighbouring cards never repeat.
const STOCK_PHOTOS = [
  "/images/communities/building-1.jpg",
  "/images/communities/building-2.jpg",
  "/images/communities/building-3.jpg",
  "/images/communities/building-4.jpg",
];

function CardMedia({
  index,
  children,
}: {
  index: number;
  children: React.ReactNode;
}) {
  return (
    <div
      className="relative aspect-[16/9] overflow-hidden rounded-xl"
      style={{ backgroundColor: "var(--nly-surface-elevated)" }}
    >
      <Image
        src={STOCK_PHOTOS[index % STOCK_PHOTOS.length]}
        alt=""
        fill
        sizes="(min-width: 1280px) 33vw, (min-width: 768px) 50vw, 100vw"
        className="object-cover"
      />
      <div className="absolute left-3 top-3 flex flex-wrap gap-2 pr-3">
        {children}
      </div>
    </div>
  );
}

export function CommunityCard({
  id,
  name,
  community_code,
  city,
  state,
  unit_count,
  property_type,
  status,
  trial_ends_at,
  street_address,
  index = 0,
}: CommunityCardProps) {
  const isMigrated = !city && !street_address && unit_count == null;

  const cityState = [city, state].filter(Boolean).join(", ");
  const address = [street_address, cityState].filter(Boolean).join(", ");

  const href = isMigrated
    ? `/dashboard/communities/${id}/complete-setup`
    : `/dashboard/communities/${id}`;
  const pill = statusPill(status, trial_ends_at);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.4,
        delay: index * 0.06,
        ease: [0.25, 0.46, 0.45, 0.94],
      }}
      className="min-w-0"
    >
      <Link
        href={href}
        className="nly-card-hover group flex h-full flex-col gap-4 rounded-2xl border p-2.5 pb-4 focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{
          backgroundColor: "var(--nly-surface)",
          borderColor: isMigrated ? "var(--nly-warning)" : "var(--nly-border)",
          borderStyle: isMigrated ? "dashed" : "solid",
          outlineColor: "var(--nly-brand)",
        }}
      >
        <CardMedia index={index}>
          {isMigrated ? (
            <>
              <Pill label="Setup incomplete" tone="warning" />
              <Pill
                label="From mobile app"
                tone="neutral"
                icon={<Smartphone size={12} aria-hidden />}
              />
            </>
          ) : (
            <Pill label={pill.label} tone={pill.tone} />
          )}
        </CardMedia>

        <div className="min-w-0 px-2.5">
          <h3
            className="truncate text-xl font-semibold"
            style={{
              color: "var(--nly-text-primary)",
              letterSpacing: "-0.01em",
            }}
          >
            {name}
          </h3>
          <p
            className="mt-1 truncate text-sm"
            style={{ color: "var(--nly-text-tertiary)" }}
          >
            {isMigrated
              ? community_code
                ? `Community code ${community_code}`
                : "Add an address to finish setup"
              : address || "No address yet"}
          </p>
        </div>

        <div className="mt-auto flex flex-wrap items-end justify-between gap-3 px-2.5">
          {!isMigrated && (
            <p className="min-w-0 leading-none">
              <span
                className="text-3xl font-semibold tabular-nums"
                style={{
                  color: "var(--nly-text-primary)",
                  letterSpacing: "-0.02em",
                }}
              >
                {unit_count != null ? unit_count.toLocaleString() : "—"}
              </span>
              <span
                className="text-lg"
                style={{ color: "var(--nly-text-tertiary)" }}
              >
                {" "}
                {unit_count === 1 ? "unit" : "units"}
              </span>
              {property_type && (
                <span
                  className="mt-1.5 block text-xs capitalize"
                  style={{ color: "var(--nly-text-tertiary)" }}
                >
                  {property_type}
                </span>
              )}
            </p>
          )}

          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-medium transition-opacity group-hover:opacity-90"
            style={{
              backgroundColor: "var(--nly-brand)",
              color: "var(--nly-brand-text)",
            }}
          >
            {isMigrated ? "Complete setup" : "Open"}
            <ArrowUpRight
              size={16}
              aria-hidden
              className="transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </span>
        </div>
      </Link>
    </motion.div>
  );
}

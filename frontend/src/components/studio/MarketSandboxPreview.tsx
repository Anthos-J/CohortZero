"use client";

import {
  BrainCircuit,
  DollarSign,
  Gauge,
  IndianRupee,
  Layers,
  ShieldAlert,
  Users,
} from "lucide-react";
import TiltedCard from "@/components/TiltedCard";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { CATEGORY_OPTIONS, formatCurrency } from "@/lib/api";
import type { Currency } from "@/lib/types";
import type { AdFormVariant } from "./AdUploaderCard";

interface MarketSandboxPreviewProps {
  mode: "single" | "ab";
  productCategory: number;
  ageMin: number;
  ageMax: number;
  genderMix: string;
  incomeTier: string;
  currency: Currency;
  skepticism: string;
  brandFamiliarity: string;
  crowdSize: number;
  adA: AdFormVariant;
  adB: AdFormVariant;
}

const SKEPTICISM_TEXT: Record<string, { label: string; delta: string; tone: string }> = {
  low: { label: "Early Adopters", delta: "+8% receptivity", tone: "text-[#22C55E]" },
  realistic: { label: "Realistic Market", delta: "0% baseline", tone: "text-[#A8A298]" },
  brutal: { label: "Brutally Skeptical", delta: "-15% harsh filter", tone: "text-[#EF4444]" },
};

const BRAND_TIER_PREVIEW: Record<string, string> = {
  auto: "Auto-Detect via Web Search",
  unknown: "Unknown Brand (10% warm)",
  emerging: "Emerging D2C (35% warm)",
  established: "Established Tier-1 (75% warm)",
};

function estimatedBudgetRange(incomeTier: string, currency: Currency): string {
  if (currency === "INR") {
    if (incomeTier === "budget") return "₹6.5K – ₹15K / mo";
    if (incomeTier === "middle") return "₹14K – ₹36K / mo";
    if (incomeTier === "affluent") return "₹35K – ₹88K / mo";
    return "₹6.5K – ₹88K / mo";
  }
  if (incomeTier === "budget") return "$420 – $1,050 / mo";
  if (incomeTier === "middle") return "$950 – $2,100 / mo";
  if (incomeTier === "affluent") return "$1,850 – $3,400 / mo";
  return "$420 – $3,400 / mo";
}

export function MarketSandboxPreview({
  mode,
  productCategory,
  ageMin,
  ageMax,
  genderMix,
  incomeTier,
  currency,
  skepticism,
  brandFamiliarity,
  crowdSize,
  adA,
  adB,
}: MarketSandboxPreviewProps) {
  const categoryLabel =
    CATEGORY_OPTIONS.find((c) => c.id === productCategory)?.label ||
    "Electronics & Gadgets";
  const skepMeta = SKEPTICISM_TEXT[skepticism] || SKEPTICISM_TEXT.realistic;
  const vocalCount = Math.max(2, Math.round(crowdSize * 0.15));
  const followerCount = crowdSize - vocalCount;

  const renderAdMiniCard = (label: "A" | "B", ad: AdFormVariant) => {
    const listPrice = Number.parseFloat(ad.price) || 0;
    const netPrice = listPrice * (1 - ad.discountPercent / 100);
    return (
      <div className="space-y-2.5 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
        {ad.previewUrl && (
          <div className="flex justify-center">
            <TiltedCard
              imageSrc={ad.previewUrl}
              altText={`Variant ${label} Poster`}
              captionText={`Variant ${label} · 3D Physical Poster`}
              containerWidth="100%"
              containerHeight="170px"
              imageWidth="100%"
              imageHeight="170px"
              rotateAmplitude={11}
              scaleOnHover={1.03}
              glare={0.42}
              radius="10px"
              showTooltip={true}
            />
          </div>
        )}

        <div className="flex items-start gap-3">
          {!ad.previewUrl && (
            <div className="flex size-12 shrink-0 items-center justify-center rounded-lg border border-[#2B2823] bg-[#141311]">
              <span className="font-mono text-xs font-bold text-[#A8A298]">
                {label}
              </span>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#D6B472]">
                Variant {label}
              </span>
              <span className="tabular-nums-mono text-xs font-bold text-[#22C55E]">
                {formatCurrency(netPrice, currency)}
                {ad.discountPercent > 0 && (
                  <span className="ml-1 text-[10px] font-medium text-[#787268]">
                    (-{ad.discountPercent}%)
                  </span>
                )}
              </span>
            </div>
            <p className="mt-1 truncate text-xs font-semibold text-[#F4F1EA]">
              {ad.headline.trim() || `Untitled Variant ${label} Headline`}
            </p>
            <p className="mt-0.5 line-clamp-1 text-[11px] text-[#A8A298]">
              {ad.copy.trim() || "No body copy entered yet"}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="lg:sticky lg:top-20">
      <div className="editorial-card-elevated overflow-hidden rounded-2xl">
        {/* Precision Champagne Hairline Top Strip */}
        <div className="h-1 w-full bg-gradient-to-r from-[#D6B472] via-[#E4C586] to-[#2B2823]" />

        <div className="space-y-5 p-5">
          <div className="flex items-center justify-between border-b border-[#2B2823] pb-3.5">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#D6B472]">
                Campaign Dossier
              </p>
              <h2 className="font-display mt-0.5 text-xl font-bold tracking-[-0.025em] text-[#F4F1EA]">
                Market Sandbox Brief
              </h2>
            </div>
            <span className="rounded-md border border-[#2B2823] bg-[#1C1A17] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#F4F1EA]">
              {mode === "ab" ? "A/B Battle" : "Single Test"}
            </span>
          </div>

          {/* Crowd Metrics Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#A8A298]">
                <Users className="size-3.5 text-[#D6B472]" />
                Synthetic Crowd
              </div>
              <p className="mt-1 text-xl font-bold text-[#F4F1EA]">
                <KineticMetric value={crowdSize} decimals={0} />{" "}
                <span className="text-xs font-normal text-[#787268]">agents</span>
              </p>
              <p className="tabular-nums-mono mt-0.5 font-mono text-[10px] text-[#787268]">
                {vocalCount} vocal · {followerCount} followers
              </p>
            </div>

            <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#A8A298]">
                {currency === "INR" ? (
                  <IndianRupee className="size-3.5 text-[#22C55E]" />
                ) : (
                  <DollarSign className="size-3.5 text-[#22C55E]" />
                )}
                Monthly Budget Band
              </div>
              <p className="tabular-nums-mono mt-1 text-sm font-bold text-[#22C55E]">
                {estimatedBudgetRange(incomeTier, currency)}
              </p>
              <p className="mt-1 font-mono text-[10px] text-[#787268]">
                Calibrated to XGBoost scale
              </p>
            </div>
          </div>

          {/* Cohort Parameters Summary */}
          <div className="space-y-2.5 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[#A8A298]">
                <Layers className="size-3.5 text-[#D6B472]" />
                Category
              </span>
              <span className="font-semibold text-[#F4F1EA]">{categoryLabel}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#A8A298]">Age &amp; Gender</span>
              <span className="tabular-nums-mono font-medium text-[#F4F1EA]">
                {ageMin}–{ageMax} yrs ·{" "}
                {genderMix === "female_skew"
                  ? "Female-Skewed"
                  : genderMix === "male_skew"
                    ? "Male-Skewed"
                    : "Balanced"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[#A8A298]">
                <ShieldAlert className="size-3.5 text-[#EAB308]" />
                Skepticism
              </span>
              <span className={`font-mono text-[11px] font-semibold ${skepMeta.tone}`}>
                {skepMeta.label} ({skepMeta.delta})
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[#A8A298]">
                <Gauge className="size-3.5 text-[#22C55E]" />
                Brand Familiarity
              </span>
              <span className="font-mono text-[11px] font-medium text-[#F4F1EA]">
                {BRAND_TIER_PREVIEW[brandFamiliarity] || BRAND_TIER_PREVIEW.auto}
              </span>
            </div>
          </div>

          {/* Creative Cards */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-[#A8A298]">
              <span>Stimulus Queue</span>
              <span className="flex items-center gap-1 font-mono text-[#D6B472]">
                <BrainCircuit className="size-3" />
                6-Stage Pipeline
              </span>
            </div>
            {renderAdMiniCard("A", adA)}
            {mode === "ab" && renderAdMiniCard("B", adB)}
          </div>
        </div>
      </div>
    </div>
  );
}

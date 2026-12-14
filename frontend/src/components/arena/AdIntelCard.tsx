"use client";

import React from "react";
import {
  AlertTriangle,
  Globe2,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "@/lib/api";
import type { AdIntel, BrandTier, Currency } from "@/lib/types";

interface AdIntelCardProps {
  intel: AdIntel | null;
  activeVariant: "A" | "B";
  adPrice: number;
  currency: Currency;
}

const BRAND_TIER_STYLES: Record<BrandTier, { label: string; cls: string }> = {
  established: {
    label: "Established Brand",
    cls: "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]",
  },
  emerging: {
    label: "Emerging D2C",
    cls: "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[#D6B472]",
  },
  unknown: {
    label: "Unknown New Brand",
    cls: "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]",
  },
};

const PRICE_POS_STYLES: Record<AdIntel["price_positioning"], string> = {
  budget: "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]",
  fair: "border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]",
  premium: "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]",
  overpriced: "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]",
};

const SOURCE_MODE_LABEL: Record<AdIntel["source_mode"], string> = {
  gemini_search: "Gemini + Google Search",
  groq_text_fallback: "Groq Market Fallback",
  local_heuristic: "Local Category Heuristic",
};

export function AdIntelCard({
  intel,
  activeVariant,
  adPrice,
  currency,
}: AdIntelCardProps) {
  if (!intel) {
    return (
      <div className="editorial-card rounded-2xl p-4">
        <div className="flex items-center gap-2 text-xs font-medium text-[#A8A298]">
          <Globe2 className="h-4 w-4 animate-pulse text-[#D6B472]" />
          <span>
            Running Step 0 Web Search &amp; Ad Intel analyst for Variant {activeVariant}...
          </span>
        </div>
      </div>
    );
  }

  const tier = BRAND_TIER_STYLES[intel.brand_tier] || BRAND_TIER_STYLES.unknown;
  const priceStyle =
    PRICE_POS_STYLES[intel.price_positioning] || PRICE_POS_STYLES.fair;

  return (
    <div className="editorial-card rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D6B472]">
              <Globe2 className="h-3.5 w-3.5" />
              Step 0 Market Intel · Ad {activeVariant}
            </span>
            <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${tier.cls}`}>
              {tier.label}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold capitalize ${priceStyle}`}
            >
              {intel.price_positioning}
            </span>
          </div>
          <h3 className="mt-1.5 text-sm font-bold text-[#F4F1EA]">
            {intel.brand_name}{" "}
            <span className="font-normal text-[#A8A298]">
              · {intel.detected_category}
            </span>
          </h3>
        </div>

        <div className="flex items-center gap-3 text-right">
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 py-1.5">
            <p className="text-[10px] font-medium uppercase tracking-wider text-[#787268]">
              Ad vs. Market Avg
            </p>
            <p className="tabular-nums-mono text-xs font-bold text-[#F4F1EA]">
              {formatCurrency(adPrice, currency)} vs.{" "}
              <span className="text-[#D6B472]">
                {formatCurrency(intel.market_avg_price, intel.currency || currency)}
              </span>
            </p>
          </div>
          <span className="hidden rounded-md border border-[#2B2823] bg-[#1C1A17] px-2 py-1 font-mono text-[10px] font-medium text-[#A8A298] sm:inline-flex">
            {SOURCE_MODE_LABEL[intel.source_mode] || intel.source_mode}
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-[#A8A298]">
        {intel.analyst_summary}
      </p>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
          <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#A8A298]">
            <TrendingUp className="h-3 w-3 text-[#D6B472]" />
            Competitor Price Benchmarks
          </p>
          {intel.competitor_benchmarks.length > 0 ? (
            <div className="space-y-1.5">
              {intel.competitor_benchmarks.slice(0, 3).map((comp, idx) => (
                <div
                  key={`${comp.name}-${idx}`}
                  className="flex items-baseline justify-between gap-2 text-[11px]"
                >
                  <span className="font-semibold text-[#F4F1EA]">{comp.name}</span>
                  <span className="tabular-nums-mono shrink-0 font-semibold text-[#D6B472]">
                    {comp.price_range}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#787268]">No direct competitors listed.</p>
          )}
        </div>

        <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
          <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#A8A298]">
            Trust Signal Audit
          </p>
          <div className="flex flex-wrap gap-1.5">
            {intel.detected_trust_signals.slice(0, 4).map((sig) => (
              <span
                key={`det-${sig}`}
                className="inline-flex items-center gap-1 rounded-md border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-2 py-0.5 text-[10px] font-medium text-[#22C55E]"
              >
                <ShieldCheck className="h-2.5 w-2.5" />
                {sig}
              </span>
            ))}
            {intel.missing_trust_signals.slice(0, 4).map((sig) => (
              <span
                key={`miss-${sig}`}
                className="inline-flex items-center gap-1 rounded-md border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[10px] font-medium text-[#EF4444]"
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                Missing: {sig}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

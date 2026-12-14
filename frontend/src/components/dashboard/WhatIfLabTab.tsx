"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  TrendingUp,
  Wand2,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ClickSpark from "@/components/ClickSpark";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  fetchWhatIfRuns,
  formatCurrency,
  runWhatIfExperiment,
} from "@/lib/api";
import { playClick, playShock, playSpark } from "@/lib/soundLab";
import type {
  SimulationDetail,
  Verdict,
  WhatIfRunResult,
} from "@/lib/types";

interface WhatIfLabTabProps {
  detail: SimulationDetail;
  onInterviewPersona: (personaId: string) => void;
}

const PRESET_TRUST_SIGNALS = [
  "Cash on Delivery",
  "Easy 7-Day Returns",
  "Verified Customer Reviews",
  "Free Shipping",
  "1-Year Warranty",
] as const;

function verdictChipClass(verdict: Verdict) {
  if (verdict === "BUY") return "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]";
  if (verdict === "CLICK") return "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]";
  return "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]";
}

function formatDeltaBadge(val: number, invertGood = false) {
  const positiveGood = invertGood ? val < 0 : val > 0;
  const cls =
    val === 0
      ? "border-[#2B2823] bg-[#1C1A17] text-[#A8A298]"
      : positiveGood
        ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
        : "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]";
  const sign = val > 0 ? "+" : "";
  return { cls, text: `${sign}${val.toFixed(1)}%` };
}

function formatShortTime(iso: string) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

function WhatIfChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipEntry>;
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-[#2B2823] bg-[#141311] px-3 py-2 text-xs text-[#F4F1EA] shadow-[0_16px_40px_-8px_rgba(0,0,0,0.8)]">
      {label !== undefined && (
        <p className="mb-1.5 font-semibold text-[#F4F1EA]">{String(label)}</p>
      )}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-[#A8A298]">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.color || "#D6B472" }}
            />
            {entry.name}
          </span>
          <span className="tabular-nums-mono font-semibold text-[#F4F1EA]">
            {entry.value}%
          </span>
        </div>
      ))}
    </div>
  );
}

export function WhatIfLabTab({ detail, onInterviewPersona }: WhatIfLabTabProps) {
  const initialVariant: "A" | "B" = detail.summary?.winner_variant || "A";
  const getAd = (v: "A" | "B") => (v === "B" && detail.ad_b ? detail.ad_b : detail.ad_a);
  const startAd = getAd(initialVariant);

  const [runs, setRuns] = useState<WhatIfRunResult[]>(detail.what_if_runs || []);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    detail.what_if_runs?.[0]?.what_if_id ?? null
  );

  const [variant, setVariant] = useState<"A" | "B">(initialVariant);
  const [newPrice, setNewPrice] = useState<string>(String(startAd.price));
  const [newDiscount, setNewDiscount] = useState<number>(
    Math.min(60, Math.max(0, Math.round(startAd.discount_percent || 0)))
  );
  const [trustSignals, setTrustSignals] = useState<string[]>([
    "Cash on Delivery",
    "Easy 7-Day Returns",
  ]);
  const [customSignal, setCustomSignal] = useState("");
  const [newHeadline, setNewHeadline] = useState("");
  const [brandTierOverride, setBrandTierOverride] = useState<
    "auto" | "unknown" | "emerging" | "established"
  >("auto");
  const [shockPrompt, setShockPrompt] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchWhatIfRuns(detail.id)
      .then((rows) => {
        if (!active) return;
        setRuns(rows);
        if (rows.length > 0) {
          setSelectedRunId((curr) => curr || rows[0].what_if_id);
        }
      })
      .catch(() => {
        // Keep hydrated runs if refresh fails silently
      });
    return () => {
      active = false;
    };
  }, [detail.id]);

  const handleVariantSwitch = (nextVariant: "A" | "B") => {
    playClick();
    setVariant(nextVariant);
    const ad = getAd(nextVariant);
    setNewPrice(String(ad.price));
    setNewDiscount(Math.min(60, Math.max(0, Math.round(ad.discount_percent || 0))));
  };

  const toggleTrustSignal = (sig: string) => {
    playClick();
    setTrustSignals((prev) =>
      prev.includes(sig) ? prev.filter((s) => s !== sig) : [...prev, sig]
    );
  };

  const addCustomSignal = () => {
    const clean = customSignal.trim();
    if (!clean) return;
    playClick();
    if (!trustSignals.includes(clean)) {
      setTrustSignals((prev) => [...prev, clean]);
    }
    setCustomSignal("");
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedPrice = Number(newPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError("Please enter a valid positive product price.");
      return;
    }

    setSubmitting(true);
    playShock();
    try {
      const res = await runWhatIfExperiment(detail.id, {
        variant,
        new_price: parsedPrice,
        new_discount_pct: newDiscount,
        added_trust_signals: trustSignals,
        new_headline: newHeadline.trim() || null,
        brand_tier_override: brandTierOverride === "auto" ? null : brandTierOverride,
        shock_prompt: shockPrompt.trim() || null,
      });
      setRuns((prev) => [res, ...prev.filter((r) => r.what_if_id !== res.what_if_id)]);
      setSelectedRunId(res.what_if_id);
      playSpark();
      const buyDelta = res.deltas.buy_rate_delta;
      toast.success("What-If shock completed", {
        description: `BUY Rate ${buyDelta >= 0 ? "+" : ""}${buyDelta.toFixed(1)}% · ${
          res.deltas.net_conversions >= 0 ? "+" : ""
        }${res.deltas.net_conversions} net buyers`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "What-If experiment failed.";
      setError(msg);
      toast.error("What-If experiment failed", { description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const activeRun =
    runs.find((r) => r.what_if_id === selectedRunId) || runs[0] || null;

  const parsedPricePreview = Number(newPrice) || getAd(variant).price;
  const effectivePreview = parsedPricePreview * (1 - newDiscount / 100);

  const comparisonData = activeRun
    ? [
        {
          outcome: "BUY",
          Original: activeRun.before.buy_pct,
          "What-If": activeRun.after.buy_pct,
        },
        {
          outcome: "CLICK",
          Original: activeRun.before.click_pct,
          "What-If": activeRun.after.click_pct,
        },
        {
          outcome: "IGNORE",
          Original: activeRun.before.ignore_pct,
          "What-If": activeRun.after.ignore_pct,
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Saved Experiments Strip */}
      {runs.length > 0 && (
        <div className="editorial-card flex flex-wrap items-center gap-2 rounded-2xl p-3">
          <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
            <Clock className="h-3.5 w-3.5 text-[#D6B472]" />
            Saved Experiments ({runs.length}):
          </span>
          {runs.map((run) => {
            const selected = activeRun?.what_if_id === run.what_if_id;
            const delta = run.deltas.buy_rate_delta;
            return (
              <button
                key={run.what_if_id}
                type="button"
                onClick={() => {
                  playClick();
                  setSelectedRunId(run.what_if_id);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition ${
                  selected
                    ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)] font-medium text-[#F4F1EA]"
                    : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:border-[#3D3830] hover:bg-[#221F1B]"
                }`}
              >
                <span className="tabular-nums-mono text-[11px] text-[#787268]">
                  {formatShortTime(run.created_at)}
                </span>
                <span>
                  Ad {run.variant} ·{" "}
                  {run.request.new_price
                    ? formatCurrency(run.request.new_price, detail.currency)
                    : "Base"}
                  {run.request.new_discount_pct !== null &&
                  run.request.new_discount_pct !== undefined
                    ? ` (${run.request.new_discount_pct}% off)`
                    : ""}
                </span>
                <span
                  className={`tabular-nums-mono font-semibold ${
                    delta > 0
                      ? "text-[#22C55E]"
                      : delta < 0
                        ? "text-[#EF4444]"
                        : "text-[#787268]"
                  }`}
                >
                  {delta >= 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Panel: Inject Market Fix */}
        <form
          onSubmit={handleRun}
          className="editorial-card space-y-4 rounded-2xl p-5 lg:col-span-5"
        >
          <div>
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[#D6B472]" />
              <h2 className="font-display text-xl font-bold text-[#F4F1EA]">
                Inject Market Fix
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#A8A298]">
              Re-simulate all <strong className="text-[#F4F1EA]">{detail.crowd_size}</strong>{" "}
              exact saved shoppers with updated pricing, trust guarantees, or shock messaging.
            </p>
          </div>

          {detail.mode === "ab" && detail.ad_b && (
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
                Target Ad Variant
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
                {(["A", "B"] as const).map((v) => {
                  const isActive = variant === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handleVariantSwitch(v)}
                      className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        isActive
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="whatif-variant-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <span className="relative z-10">Variant {v}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Price + Discount Row */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="whatif-price"
                className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
              >
                New Listed Price ({detail.currency})
              </label>
              <input
                id="whatif-price"
                type="number"
                min="1"
                step="any"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="tabular-nums-mono h-10 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-sm text-[#F4F1EA] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold uppercase tracking-wider text-[#787268]">
                  Discount %
                </span>
                <span className="tabular-nums-mono font-semibold text-[#D6B472]">
                  {newDiscount}% ({formatCurrency(effectivePreview, detail.currency)} net)
                </span>
              </div>
              <Slider
                value={[newDiscount]}
                min={0}
                max={60}
                step={5}
                onValueChange={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  setNewDiscount(Number(next) || 0);
                }}
              />
            </div>
          </div>

          {/* Trust Signal Toggles */}
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
              Add / Enforce Trust Signals
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TRUST_SIGNALS.map((sig) => {
                const active = trustSignals.includes(sig);
                return (
                  <button
                    key={sig}
                    type="button"
                    onClick={() => toggleTrustSignal(sig)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? "border-[rgba(34,197,94,0.32)] bg-[rgba(34,197,94,0.14)] text-[#22C55E]"
                        : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:border-[#3D3830] hover:text-[#F4F1EA]"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {sig}
                  </button>
                );
              })}
              {trustSignals
                .filter(
                  (s) =>
                    !(PRESET_TRUST_SIGNALS as readonly string[]).includes(s)
                )
                .map((custom) => (
                  <button
                    key={custom}
                    type="button"
                    onClick={() => toggleTrustSignal(custom)}
                    className="rounded-lg border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-2.5 py-1 text-[11px] font-medium text-[#D6B472]"
                  >
                    ✓ {custom} ×
                  </button>
                ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={customSignal}
                onChange={(e) => setCustomSignal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomSignal();
                  }
                }}
                placeholder="Custom trust badge (e.g., ISO Certified)"
                className="h-8 flex-1 rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2.5 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addCustomSignal}
                className="h-8 border-[#2B2823] bg-[#1C1A17] px-2.5 text-xs text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Brand Tier Override + New Headline */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
                Brand Trust Simulation Override
              </label>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
                {(
                  [
                    { id: "auto", label: "Keep" },
                    { id: "unknown", label: "Unknown" },
                    { id: "emerging", label: "Emerging" },
                    { id: "established", label: "Tier-1" },
                  ] as const
                ).map((opt) => {
                  const isActive = brandTierOverride === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        setBrandTierOverride(opt.id);
                      }}
                      className={`relative rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        isActive
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="whatif-tier-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <span className="relative z-10">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="whatif-headline"
                className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
              >
                Headline Override (Optional)
              </label>
              <input
                id="whatif-headline"
                type="text"
                value={newHeadline}
                onChange={(e) => setNewHeadline(e.target.value)}
                placeholder={getAd(variant).headline}
                className="h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="whatif-shock"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
                >
                  God&rsquo;s-Eye Shock Prompt
                </label>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setShockPrompt(
                      "Add 4.8-star verified rating from 2,400+ buyers and free doorstep size exchange"
                    );
                  }}
                  className="text-[10px] font-medium text-[#D6B472] hover:text-[#E4C586]"
                >
                  Insert Social Proof Preset
                </button>
              </div>
              <textarea
                id="whatif-shock"
                rows={2}
                value={shockPrompt}
                onChange={(e) => setShockPrompt(e.target.value)}
                placeholder="e.g. Add 4.8★ rating from 2,400 buyers and offer free size exchange..."
                className="w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 py-2 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-3 py-2 text-xs text-[#EF4444]">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{error}</span>
            </div>
          )}

          <ClickSpark sparkColor="#D6B472" sparkCount={10} sparkRadius={20}>
            <Button
              type="submit"
              disabled={submitting}
              className="h-10 w-full bg-[#D6B472] text-xs font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Re-simulating {detail.crowd_size} shoppers...
                </>
              ) : (
                <>
                  <Zap className="mr-1.5 h-4 w-4 text-[#14120E]" />
                  Run What-If on Exact Same Cohort
                </>
              )}
            </Button>
          </ClickSpark>

          {submitting && (
            <p className="rounded-xl border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.10)] px-3 py-2 text-[11px] leading-relaxed text-[#D6B472]">
              Re-simulating {detail.crowd_size} shoppers across XGBoost, batched LLM
              reactions, MiniLM SSR scoring, and K-Means clustering. Larger cohorts
              (75–150) may take 10–35 seconds.
            </p>
          )}
        </form>

        {/* Right Panel: Before vs After Impact */}
        <div className="space-y-4 lg:col-span-7">
          {!activeRun ? (
            <div className="editorial-card flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border-dashed border-[#3D3830] bg-[#141311] p-8 text-center">
              <TrendingUp className="h-10 w-10 text-[#D6B472]" />
              <h3 className="font-display mt-3 text-xl font-bold text-[#F4F1EA]">
                Counterfactual Market Sandbox Ready
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#A8A298]">
                Adjust price, discount, or trust badges on the left and click{" "}
                <strong className="text-[#F4F1EA]">Run What-If on Exact Same Cohort</strong>{" "}
                to see how these exact shoppers change their verdicts.
              </p>
            </div>
          ) : (
            <>
              {/* Before -> After Delta Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(() => {
                  const buyBadge = formatDeltaBadge(activeRun.deltas.buy_rate_delta);
                  const clickBadge = formatDeltaBadge(activeRun.deltas.click_rate_delta);
                  const ignBadge = formatDeltaBadge(activeRun.deltas.ignore_rate_delta, true);
                  const netConv = activeRun.deltas.net_conversions;
                  return (
                    <>
                      <div className="editorial-card rounded-2xl p-3.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[#787268]">BUY Rate</span>
                          <Badge variant="outline" className={`tabular-nums-mono text-[10px] ${buyBadge.cls}`}>
                            {buyBadge.text}
                          </Badge>
                        </div>
                        <p className="tabular-nums-mono mt-1.5 text-lg font-bold text-[#F4F1EA]">
                          <span className="text-[#787268]">
                            <KineticMetric value={activeRun.before.buy_pct} decimals={1} suffix="%" />
                          </span>
                          <ArrowRight className="mx-1 inline h-3.5 w-3.5 text-[#787268]" />
                          <span className="text-[#22C55E]">
                            <KineticMetric value={activeRun.after.buy_pct} decimals={1} suffix="%" />
                          </span>
                        </p>
                      </div>

                      <div className="editorial-card rounded-2xl p-3.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[#787268]">CLICK Rate</span>
                          <Badge variant="outline" className={`tabular-nums-mono text-[10px] ${clickBadge.cls}`}>
                            {clickBadge.text}
                          </Badge>
                        </div>
                        <p className="tabular-nums-mono mt-1.5 text-lg font-bold text-[#F4F1EA]">
                          <span className="text-[#787268]">
                            <KineticMetric value={activeRun.before.click_pct} decimals={1} suffix="%" />
                          </span>
                          <ArrowRight className="mx-1 inline h-3.5 w-3.5 text-[#787268]" />
                          <span className="text-[#EAB308]">
                            <KineticMetric value={activeRun.after.click_pct} decimals={1} suffix="%" />
                          </span>
                        </p>
                      </div>

                      <div className="editorial-card rounded-2xl p-3.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[#787268]">IGNORE Rate</span>
                          <Badge variant="outline" className={`tabular-nums-mono text-[10px] ${ignBadge.cls}`}>
                            {ignBadge.text}
                          </Badge>
                        </div>
                        <p className="tabular-nums-mono mt-1.5 text-lg font-bold text-[#F4F1EA]">
                          <span className="text-[#787268]">
                            <KineticMetric value={activeRun.before.ignore_pct} decimals={1} suffix="%" />
                          </span>
                          <ArrowRight className="mx-1 inline h-3.5 w-3.5 text-[#787268]" />
                          <span className="text-[#EF4444]">
                            <KineticMetric value={activeRun.after.ignore_pct} decimals={1} suffix="%" />
                          </span>
                        </p>
                      </div>

                      <div className="editorial-card rounded-2xl p-3.5">
                        <span className="text-[11px] font-medium text-[#787268]">Net New Buyers</span>
                        <p
                          className={`tabular-nums-mono mt-1.5 text-xl font-bold ${
                            netConv > 0
                              ? "text-[#22C55E]"
                              : netConv < 0
                                ? "text-[#EF4444]"
                                : "text-[#A8A298]"
                          }`}
                        >
                          <KineticMetric
                            value={netConv}
                            decimals={0}
                            prefix={netConv > 0 ? "+" : ""}
                          />
                        </p>
                        <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
                          Avg Prob {activeRun.before.avg_buy_prob.toFixed(1)}% →{" "}
                          {activeRun.after.avg_buy_prob.toFixed(1)}%
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Side-by-Side Comparison Chart */}
              <div className="editorial-card rounded-2xl p-4">
                <h3 className="mb-3 text-sm font-semibold text-[#F4F1EA]">
                  Before vs. After Outcome Shift (Exact Same Cohort)
                </h3>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonData} barGap={8}>
                      <CartesianGrid stroke="#24211D" vertical={false} />
                      <XAxis
                        dataKey="outcome"
                        tick={{ fill: "#A8A298", fontSize: 11 }}
                        axisLine={{ stroke: "#2B2823" }}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fill: "#A8A298", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        unit="%"
                      />
                      <Tooltip content={<WhatIfChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 11, color: "#F4F1EA" }} />
                      <Bar dataKey="Original" fill="#787268" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="What-If" fill="#D6B472" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Converted Shoppers Feed & Updated K-Means Clusters */}
              <div className="grid gap-4 md:grid-cols-2">
                {/* Converted Shoppers */}
                <div className="editorial-card rounded-2xl p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4F1EA]">
                      <Sparkles className="h-3.5 w-3.5 text-[#22C55E]" />
                      Converted Shoppers ({activeRun.converted_personas.length})
                    </span>
                  </div>
                  {activeRun.converted_personas.length > 0 ? (
                    <div
                      data-lenis-prevent
                      className="max-h-72 space-y-2 overflow-y-auto pr-1"
                    >
                      {activeRun.converted_personas.map((cp, idx) => (
                        <motion.div
                          key={cp.persona_id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.25, delay: Math.min(idx * 0.03, 0.35) }}
                          className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                            <span className="font-semibold text-[#F4F1EA]">
                              {cp.name}, {cp.age} · {cp.city}
                            </span>
                            <div className="flex items-center gap-1">
                              <Badge
                                variant="outline"
                                className={`px-1.5 py-0 text-[9px] ${verdictChipClass(
                                  cp.old_verdict
                                )}`}
                              >
                                {cp.old_verdict} {cp.old_prob.toFixed(1)}%
                              </Badge>
                              <ArrowRight className="h-3 w-3 text-[#787268]" />
                              <Badge
                                variant="outline"
                                className={`px-1.5 py-0 text-[9px] ${verdictChipClass(
                                  cp.new_verdict
                                )}`}
                              >
                                {cp.new_verdict} {cp.new_prob.toFixed(1)}%
                              </Badge>
                            </div>
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-[#A8A298]">
                            &ldquo;{cp.monologue}&rdquo;
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              onInterviewPersona(cp.persona_id);
                            }}
                            className="mt-1.5 text-[10px] font-medium text-[#D6B472] hover:text-[#E4C586]"
                          >
                            Ask {cp.name.split(" ")[0]} directly →
                          </button>
                        </motion.div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-[#3D3830] p-4 text-center text-xs text-[#787268]">
                      No tier-crossings yet — try lowering price further or adding stronger returns/reviews.
                    </p>
                  )}
                </div>

                {/* Updated K-Means Objection Clusters */}
                <div className="editorial-card rounded-2xl p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#F4F1EA]">
                    <Layers className="h-3.5 w-3.5 text-[#EF4444]" />
                    Remaining Friction ({activeRun.updated_objection_clusters.total_objections} shoppers)
                  </div>
                  {activeRun.updated_objection_clusters.clusters.length > 0 ? (
                    <div
                      data-lenis-prevent
                      className="max-h-72 space-y-2 overflow-y-auto pr-1"
                    >
                      {activeRun.updated_objection_clusters.clusters.map((c) => (
                        <div
                          key={c.group_id}
                          className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#F4F1EA]">{c.title}</span>
                            <span className="tabular-nums-mono shrink-0 font-medium text-[#EF4444]">
                              {c.percentage}% ({c.count})
                            </span>
                          </div>
                          <p className="mt-1 text-[10.5px] text-[#A8A298]">
                            {c.fix_recommendation}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] p-4 text-center text-xs font-medium text-[#22C55E]">
                      Remaining objections cleared below clustering threshold!
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Award,
  ExternalLink,
  Flame,
  Globe2,
  Layers,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import BlurText from "@/components/BlurText";
import TiltedCard from "@/components/TiltedCard";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SafeAdImage } from "@/components/SafeAdImage";
import { formatCurrency, getMediaUrl } from "@/lib/api";
import { playClick } from "@/lib/soundLab";
import type {
  AdIntel,
  AdVariantConfig,
  ObjectionCluster,
  SegmentBreakdownItem,
  SimulationDetail,
  VariantSummary,
} from "@/lib/types";

interface ExecutiveReportTabProps {
  detail: SimulationDetail;
  onInterviewPersona: (personaId: string) => void;
  onOpenWhatIf: () => void;
}

type SegmentDimension = "age" | "income" | "familiarity";

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

function GlassChartTooltip({
  active,
  payload,
  label,
  suffix = "%",
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipEntry>;
  label?: string | number;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-[#2B2823] bg-[#141311] px-3 py-2 text-xs text-[#F4F1EA] shadow-[0_16px_40px_-8px_rgba(0,0,0,0.8)]">
      {label !== undefined && (
        <p className="mb-1.5 font-semibold text-[#F4F1EA]">{String(label)}</p>
      )}
      <div className="space-y-1">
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
              {entry.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function getReadinessGrade(buyPct: number, engagePct: number) {
  if (buyPct >= 45 || engagePct >= 72) {
    return {
      label: "High Potential",
      cls: "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]",
      bannerCls:
        "border-[rgba(34,197,94,0.28)] bg-gradient-to-br from-[#141311] via-[#141311] to-[rgba(34,197,94,0.08)]",
    };
  }
  if (buyPct >= 20 || engagePct >= 45) {
    return {
      label: "Needs Iteration",
      cls: "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]",
      bannerCls:
        "border-[rgba(234,179,8,0.28)] bg-gradient-to-br from-[#141311] via-[#141311] to-[rgba(234,179,8,0.08)]",
    };
  }
  return {
    label: "High Friction",
    cls: "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]",
    bannerCls:
      "border-[rgba(239,68,68,0.28)] bg-gradient-to-br from-[#141311] via-[#141311] to-[rgba(239,68,68,0.08)]",
  };
}

function computeFallbackSegments(
  detail: SimulationDetail,
  variant: "A" | "B",
  dimension: SegmentDimension
): SegmentBreakdownItem[] {
  const buckets = new Map<string, { total: number; buy: number; click: number; ignore: number }>();

  for (const p of detail.personas) {
    const r1 = p.responses.find((r) => r.variant === variant && r.round === 1);
    if (!r1) continue;

    let label = "Other";
    if (dimension === "age") {
      if (p.age <= 25) label = "18-25";
      else if (p.age <= 35) label = "26-35";
      else if (p.age <= 45) label = "36-45";
      else label = "46+";
    } else if (dimension === "income") {
      if (p.annual_income < 52000) label = "Budget";
      else if (p.annual_income < 98000) label = "Middle";
      else label = "Affluent";
    } else {
      label = p.loyalty_program === 1 ? "Warm (Familiar)" : "Cold (First-Time)";
    }

    const row = buckets.get(label) || { total: 0, buy: 0, click: 0, ignore: 0 };
    row.total += 1;
    if (r1.verdict === "BUY") row.buy += 1;
    else if (r1.verdict === "CLICK") row.click += 1;
    else row.ignore += 1;
    buckets.set(label, row);
  }

  return Array.from(buckets.entries()).map(([segment, counts]) => ({
    segment,
    ...counts,
    conversion_percent: Number(((counts.buy / Math.max(1, counts.total)) * 100).toFixed(1)),
    ignore_percent: Number(((counts.ignore / Math.max(1, counts.total)) * 100).toFixed(1)),
  }));
}

function AdMiniPreview({
  ad,
  label,
  isWinner,
  currency,
  buyRate,
}: {
  ad: AdVariantConfig;
  label: string;
  isWinner?: boolean;
  currency: string;
  buyRate?: number;
}) {
  const imgUrl = getMediaUrl(ad.image_url);
  const effPrice = ad.price * (1 - (ad.discount_percent || 0) / 100);
  return (
    <div
      className={`flex items-center gap-3.5 rounded-xl border p-3 transition ${
        isWinner
          ? "border-[rgba(34,197,94,0.32)] bg-[rgba(34,197,94,0.08)]"
          : "border-[#2B2823] bg-[#1C1A17]"
      }`}
    >
      <div className="shrink-0">
        {imgUrl ? (
          <TiltedCard
            imageSrc={imgUrl}
            altText={ad.headline}
            containerWidth="64px"
            containerHeight="64px"
            imageWidth="64px"
            imageHeight="64px"
            rotateAmplitude={12}
            scaleOnHover={1.06}
            glare={0.35}
            radius="10px"
            showTooltip={false}
          />
        ) : (
          <div className="h-16 w-16 overflow-hidden rounded-[10px] border border-[#2B2823] bg-[#100F0D]">
            <SafeAdImage
              src={null}
              alt={ad.headline}
              fallbackLabel="Text Ad"
              className="h-full w-full object-cover"
            />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787268]">
            {label}
          </span>
          {isWinner && (
            <Badge
              variant="outline"
              className="border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-1.5 py-0 text-[10px] text-[#22C55E]"
            >
              Winner
            </Badge>
          )}
        </div>
        <p className="truncate text-xs font-semibold text-[#F4F1EA]">{ad.headline}</p>
        <p className="tabular-nums-mono mt-0.5 text-[11px] text-[#A8A298]">
          {formatCurrency(effPrice, currency)}
          {ad.discount_percent > 0 && (
            <span className="ml-1.5 font-medium text-[#22C55E]">
              (-{ad.discount_percent}%)
            </span>
          )}
          {buyRate !== undefined && (
            <span className="ml-2 font-semibold text-[#F4F1EA]">
              · {buyRate.toFixed(1)}% BUY
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

export function ExecutiveReportTab({
  detail,
  onInterviewPersona,
  onOpenWhatIf,
}: ExecutiveReportTabProps) {
  const summary = detail.summary;
  const winnerVariant = summary?.winner_variant || "A";
  const [activeVariant, setActiveVariant] = useState<"A" | "B">(winnerVariant);
  const [segmentDim, setSegmentDim] = useState<SegmentDimension>("age");
  const [expandedClusterId, setExpandedClusterId] = useState<number | null>(1);

  const variantA: VariantSummary | undefined = summary?.variants?.A;
  const variantB: VariantSummary | undefined = summary?.variants?.B;
  const currentStats: VariantSummary | undefined =
    summary?.variants?.[activeVariant] || variantA;

  const activeIntel: AdIntel | null =
    detail.ad_intel?.by_variant?.[activeVariant] ||
    detail.ad_intel?.primary ||
    null;

  const activeClusters: ObjectionCluster[] = useMemo(() => {
    const byVar = detail.clusters?.by_variant?.[activeVariant]?.clusters;
    if (byVar && byVar.length > 0) return byVar;
    return detail.clusters?.clusters || [];
  }, [detail.clusters, activeVariant]);

  const activeHotComments = useMemo(() => {
    return (
      detail.hot_comments?.by_variant?.[activeVariant] ||
      detail.hot_comments?.top ||
      currentStats?.hot_comments ||
      []
    );
  }, [detail.hot_comments, activeVariant, currentStats]);

  // Count how many Round 2 responses each hot commenter influenced
  const influenceCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of detail.personas) {
      const r2 = p.responses.find(
        (r) => r.variant === activeVariant && r.round === 2
      );
      if (r2?.influenced_by_persona_id) {
        counts[r2.influenced_by_persona_id] =
          (counts[r2.influenced_by_persona_id] || 0) + 1;
      }
    }
    return counts;
  }, [detail.personas, activeVariant]);

  // Map objection monologue quotes back to concrete personas for click-to-interview
  const quoteToPersonaId = useMemo(() => {
    const map = new Map<string, { id: string; name: string; city: string }>();
    for (const p of detail.personas) {
      const r1 = p.responses.find(
        (r) => r.variant === activeVariant && r.round === 1
      );
      if (r1?.monologue) {
        map.set(r1.monologue.trim(), { id: p.id, name: p.name, city: p.city });
      }
    }
    return map;
  }, [detail.personas, activeVariant]);

  const abChartData = useMemo(() => {
    if (detail.mode !== "ab" || !variantA || !variantB) return [];
    const aTotal = Math.max(1, variantA.total_personas);
    const bTotal = Math.max(1, variantB.total_personas);
    return [
      {
        metric: "BUY Rate",
        "Ad A": variantA.round2?.conversion_percent ?? variantA.predicted_conversion_percent,
        "Ad B": variantB.round2?.conversion_percent ?? variantB.predicted_conversion_percent,
      },
      {
        metric: "Engage / Click",
        "Ad A": variantA.round2?.click_rate_percent ?? variantA.predicted_click_rate_percent,
        "Ad B": variantB.round2?.click_rate_percent ?? variantB.predicted_click_rate_percent,
      },
      {
        metric: "IGNORE Rate",
        "Ad A": Number(
          (((variantA.round2?.ignore_count ?? variantA.ignore_count) / aTotal) * 100).toFixed(1)
        ),
        "Ad B": Number(
          (((variantB.round2?.ignore_count ?? variantB.ignore_count) / bTotal) * 100).toFixed(1)
        ),
      },
      {
        metric: "Avg SSR",
        "Ad A": Number((variantA.mean_ssr_score ?? 0).toFixed(1)),
        "Ad B": Number((variantB.mean_ssr_score ?? 0).toFixed(1)),
      },
    ];
  }, [detail.mode, variantA, variantB]);

  const singleOutcomeChartData = useMemo(() => {
    if (!currentStats) return [];
    const n = Math.max(1, currentStats.total_personas || detail.crowd_size);
    return [
      {
        outcome: "BUY",
        "Round 1": Number(((currentStats.buy_count / n) * 100).toFixed(1)),
        "Round 2 Final":
          currentStats.round2?.conversion_percent ?? currentStats.predicted_conversion_percent,
      },
      {
        outcome: "CLICK",
        "Round 1": currentStats.click_only_percent,
        "Round 2 Final": Number(
          (((currentStats.round2?.click_count ?? currentStats.click_count) / n) * 100).toFixed(1)
        ),
      },
      {
        outcome: "IGNORE",
        "Round 1": currentStats.ignore_rate_percent,
        "Round 2 Final": Number(
          (((currentStats.round2?.ignore_count ?? currentStats.ignore_count) / n) * 100).toFixed(1)
        ),
      },
    ];
  }, [currentStats, detail.crowd_size]);

  const segmentData = useMemo(() => {
    if (!currentStats) return [];
    const fromBackend =
      segmentDim === "age"
        ? currentStats.segments_by_age
        : segmentDim === "income"
          ? currentStats.segments_by_income
          : currentStats.segments_by_familiarity;
    if (fromBackend && fromBackend.length > 0) return fromBackend;
    return computeFallbackSegments(detail, activeVariant, segmentDim);
  }, [currentStats, segmentDim, detail, activeVariant]);

  if (!summary || !currentStats) {
    return (
      <div className="editorial-card rounded-2xl p-8 text-center text-sm text-[#A8A298]">
        Complete the simulation stream to unlock the Executive Intelligence Report.
      </div>
    );
  }

  const totalN = Math.max(1, currentStats.total_personas || detail.crowd_size);
  const finalBuyPct =
    currentStats.round2?.conversion_percent ?? currentStats.predicted_conversion_percent;
  const finalEngagePct =
    currentStats.round2?.click_rate_percent ?? currentStats.predicted_click_rate_percent;
  const finalClickOnlyPct = Number(
    (((currentStats.round2?.click_count ?? currentStats.click_count) / totalN) * 100).toFixed(1)
  );
  const finalIgnorePct = Number(
    (((currentStats.round2?.ignore_count ?? currentStats.ignore_count) / totalN) * 100).toFixed(1)
  );
  const avgFinalProb =
    currentStats.round2?.avg_adjusted_prob ?? currentStats.avg_adjusted_prob;
  const meanSsr = currentStats.mean_ssr_score ?? summary.ai_pipeline_meta?.mean_ssr_score ?? 0;
  const shiftCount = currentStats.round2?.changed_mind_count ?? 0;
  const shiftDelta = currentStats.round2?.net_conversion_delta ?? 0;

  const readiness = getReadinessGrade(finalBuyPct, finalEngagePct);

  const abLift =
    detail.mode === "ab" && variantA && variantB
      ? Number(
          (
            (winnerVariant === "A"
              ? variantA.round2.conversion_percent - variantB.round2.conversion_percent
              : variantB.round2.conversion_percent - variantA.round2.conversion_percent)
          ).toFixed(1)
        )
      : 0;

  const maxClusterPct = Math.max(
    1,
    ...activeClusters.map((c) => c.percentage || 0)
  );

  const bannerSurfaceCls =
    detail.mode === "ab"
      ? "border-[rgba(214,180,114,0.34)] bg-gradient-to-br from-[#141311] via-[#141311] to-[rgba(214,180,114,0.10)]"
      : readiness.bannerCls;

  const verdictHeadline =
    detail.mode === "ab"
      ? `Variant ${winnerVariant} outperformed with ${finalBuyPct.toFixed(1)}% projected conversion`
      : `${finalBuyPct.toFixed(1)}% projected conversion (${finalEngagePct.toFixed(1)}% total ad engagement) across ${totalN} consumers`;

  return (
    <div className="space-y-5">
      {/* 1. Verdict / Winner Banner */}
      <div
        className={`rounded-2xl border p-5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.85)] ${bannerSurfaceCls}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {detail.mode === "ab" ? (
                <Badge
                  variant="outline"
                  className="border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-xs font-medium text-[#D6B472]"
                >
                  <Award className="mr-1.5 h-3.5 w-3.5" />
                  Winner: Variant {winnerVariant} (+{abLift.toFixed(1)}% BUY Lift)
                </Badge>
              ) : (
                <Badge variant="outline" className={`text-xs font-medium ${readiness.cls}`}>
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  Market Readiness: {readiness.label}
                </Badge>
              )}

              {summary.loyalty_split && (
                <Badge
                  variant="outline"
                  className="border-[#2B2823] bg-[#1C1A17] text-[11px] text-[#A8A298]"
                >
                  {summary.loyalty_split.warm_percent}% Warm /{" "}
                  {(100 - summary.loyalty_split.warm_percent).toFixed(1)}% Cold Split
                </Badge>
              )}
            </div>

            <BlurText
              text={verdictHeadline}
              trigger="load"
              animateBy="words"
              direction="bottom"
              blur={6}
              distance={14}
              delay={30}
              className="font-display text-xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-2xl"
            />

            {activeIntel?.analyst_summary && (
              <p className="text-xs leading-relaxed text-[#A8A298]">
                {activeIntel.analyst_summary}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {detail.mode === "ab" && (
              <div className="flex items-center rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
                {(["A", "B"] as const).map((v) => {
                  const isActive = activeVariant === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        playClick();
                        setActiveVariant(v);
                      }}
                      className={`relative rounded-lg px-3 py-1 text-xs font-medium transition ${
                        isActive
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="report-ab-variant"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <span className="relative z-10">Inspect Ad {v}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <Button
              type="button"
              size="sm"
              onClick={() => {
                playClick();
                onOpenWhatIf();
              }}
              className="bg-[#D6B472] text-xs font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
            >
              <TrendingUp className="mr-1.5 h-3.5 w-3.5 text-[#14120E]" />
              Test Fix in What-If Lab
            </Button>
          </div>
        </div>

        {/* Ad Creative Previews */}
        <div
          className={`mt-4 grid gap-3 ${
            detail.mode === "ab" && detail.ad_b ? "md:grid-cols-2" : "md:grid-cols-1"
          }`}
        >
          <AdMiniPreview
            ad={detail.ad_a}
            label="Ad Variant A"
            isWinner={detail.mode === "ab" && winnerVariant === "A"}
            currency={detail.currency}
            buyRate={variantA?.round2?.conversion_percent ?? variantA?.predicted_conversion_percent}
          />
          {detail.mode === "ab" && detail.ad_b && (
            <AdMiniPreview
              ad={detail.ad_b}
              label="Ad Variant B"
              isWinner={winnerVariant === "B"}
              currency={detail.currency}
              buyRate={variantB?.round2?.conversion_percent ?? variantB?.predicted_conversion_percent}
            />
          )}
        </div>
      </div>

      {/* 2. Executive KPI Row */}
      <div className="print-card-avoid grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div className="editorial-card rounded-2xl border-[rgba(34,197,94,0.28)] p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Projected Buy Rate</p>
          <p className="mt-1 text-2xl font-bold text-[#22C55E]">
            <KineticMetric value={finalBuyPct} decimals={1} suffix="%" />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            R1 {currentStats.predicted_conversion_percent.toFixed(1)}% ·{" "}
            {currentStats.round2?.buy_count ?? currentStats.buy_count}/{totalN} buyers
          </p>
        </div>

        <div className="editorial-card rounded-2xl border-[rgba(234,179,8,0.28)] p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Click / Curiosity</p>
          <p className="mt-1 text-2xl font-bold text-[#EAB308]">
            <KineticMetric value={finalClickOnlyPct} decimals={1} suffix="%" />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            {finalEngagePct.toFixed(1)}% total CTR (Buy+Click)
          </p>
        </div>

        <div className="editorial-card rounded-2xl border-[rgba(239,68,68,0.28)] p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Ignore / Scroll</p>
          <p className="mt-1 text-2xl font-bold text-[#EF4444]">
            <KineticMetric value={finalIgnorePct} decimals={1} suffix="%" />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            {currentStats.round2?.ignore_count ?? currentStats.ignore_count} dismissed
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Avg Final Buy Prob</p>
          <p className="mt-1 text-2xl font-bold text-[#F4F1EA]">
            <KineticMetric value={avgFinalProb} decimals={1} suffix="%" />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            Raw XGBoost {currentStats.avg_raw_ml_prob.toFixed(1)}%
          </p>
        </div>

        <div className="editorial-card rounded-2xl border-[rgba(214,180,114,0.32)] p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Avg SSR (MiniLM)</p>
          <p className="mt-1 text-2xl font-bold text-[#D6B472]">
            <KineticMetric value={meanSsr} decimals={1} />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            Likert semantic intent
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-3.5">
          <p className="text-[11px] font-medium text-[#787268]">Round 2 Mind-Shifts</p>
          <p className="mt-1 text-2xl font-bold text-[#F4F1EA]">
            <KineticMetric value={shiftCount} decimals={0} />
          </p>
          <p className="tabular-nums-mono mt-0.5 text-[10px] text-[#A8A298]">
            Net BUY {shiftDelta >= 0 ? `+${shiftDelta.toFixed(1)}` : shiftDelta.toFixed(1)} pts
          </p>
        </div>
      </div>

      {/* 3. Recharts Visualizations Row */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Outcome Funnel / A-B Comparison */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                {detail.mode === "ab"
                  ? "Variant A vs. Variant B Performance"
                  : "Round 1 vs. Round 2 Outcome Funnel"}
              </h3>
              <p className="text-[11px] text-[#787268]">
                {detail.mode === "ab"
                  ? "Percentage share and semantic intent score comparison"
                  : "How social comment contagion shifted verdicts"}
              </p>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {detail.mode === "ab" ? (
                <BarChart data={abChartData} barGap={6}>
                  <CartesianGrid stroke="#24211D" vertical={false} />
                  <XAxis
                    dataKey="metric"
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
                  <Tooltip content={<GlassChartTooltip suffix="%" />} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#F4F1EA" }} />
                  <Bar dataKey="Ad A" fill="#A8A298" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Ad B" fill="#D6B472" radius={[6, 6, 0, 0]} />
                </BarChart>
              ) : (
                <BarChart data={singleOutcomeChartData} barGap={8}>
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
                  <Tooltip content={<GlassChartTooltip suffix="%" />} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#F4F1EA" }} />
                  <Bar dataKey="Round 1" fill="#787268" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Round 2 Final" radius={[6, 6, 0, 0]}>
                    {singleOutcomeChartData.map((row) => (
                      <Cell
                        key={row.outcome}
                        fill={
                          row.outcome === "BUY"
                            ? "#22C55E"
                            : row.outcome === "CLICK"
                              ? "#EAB308"
                              : "#EF4444"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Demographic Segment Breakdown */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                Demographic Segment Conversion
              </h3>
              <p className="text-[11px] text-[#787268]">
                Pinpoint which cohorts converted vs. resisted
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
              {(
                [
                  { id: "age", label: "Age" },
                  { id: "income", label: "Income" },
                  { id: "familiarity", label: "Warm/Cold" },
                ] as const
              ).map((tab) => {
                const isActive = segmentDim === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      setSegmentDim(tab.id);
                    }}
                    className={`relative rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      isActive
                        ? "text-[#F4F1EA]"
                        : "text-[#A8A298] hover:text-[#F4F1EA]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="report-segment-dim"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={segmentData} barGap={6}>
                <CartesianGrid stroke="#24211D" vertical={false} />
                <XAxis
                  dataKey="segment"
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
                <Tooltip content={<GlassChartTooltip suffix="%" />} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#F4F1EA" }} />
                <Bar
                  dataKey="conversion_percent"
                  name="BUY Rate"
                  fill="#22C55E"
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  dataKey="ignore_percent"
                  name="IGNORE Rate"
                  fill="#EF4444"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 4. Friction Heatmap & OASIS Hot Comments Row */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Brain #2 K-Means Friction Heatmap */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#EF4444]" />
              <div>
                <h3 className="text-sm font-semibold text-[#F4F1EA]">
                  Brain #2 · K-Means Friction Heatmap
                </h3>
                <p className="text-[11px] text-[#787268]">
                  Clustered IGNORE & hesitant CLICK monologues (click quote to interview)
                </p>
              </div>
            </div>
          </div>

          {activeClusters.length > 0 ? (
            <div className="space-y-3">
              {activeClusters.map((cluster) => {
                const isExpanded = expandedClusterId === cluster.group_id;
                const heatWidth = Math.max(
                  12,
                  Math.round((cluster.percentage / maxClusterPct) * 100)
                );
                return (
                  <div
                    key={cluster.group_id}
                    className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setExpandedClusterId(isExpanded ? null : cluster.group_id);
                      }}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F4F1EA]">
                          {cluster.title}
                        </span>
                        <span className="tabular-nums-mono shrink-0 text-xs font-semibold text-[#EF4444]">
                          {cluster.percentage}% ({cluster.count} shoppers)
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#100F0D]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${heatWidth}%` }}
                          transition={{ duration: 0.65, ease: "easeOut" }}
                          className="h-full rounded-full bg-gradient-to-r from-[#D6B472] to-[#EF4444]"
                        />
                      </div>
                      <p className="mt-2 text-[11px] font-medium text-[#22C55E]">
                        Recommended Fix: {cluster.fix_recommendation}
                      </p>
                    </button>

                    {isExpanded && cluster.comments.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-[#2B2823] pt-2.5">
                        {cluster.comments.slice(0, 4).map((quote, idx) => {
                          const match = quoteToPersonaId.get(quote.trim());
                          return (
                            <div
                              key={`${cluster.group_id}-q-${idx}`}
                              className="flex items-start justify-between gap-2 rounded-lg border border-[#2B2823] border-l-2 border-l-[#D6B472] bg-[#100F0D] px-2.5 py-2 text-[11px]"
                            >
                              <p className="text-[#A8A298]">
                                {match && (
                                  <span className="mr-1.5 font-semibold text-[#F4F1EA]">
                                    {match.name}:
                                  </span>
                                )}
                                &ldquo;{quote}&rdquo;
                              </p>
                              {match && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    onInterviewPersona(match.id);
                                  }}
                                  className="shrink-0 rounded-md border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-2 py-0.5 text-[10px] font-medium text-[#D6B472] transition hover:bg-[rgba(214,180,114,0.22)]"
                                >
                                  Interview
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-[#3D3830] p-6 text-center text-xs text-[#787268]">
              No major objection clusters generated for this variant.
            </p>
          )}
        </div>

        {/* OASIS Hot Comments Leaderboard */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#D6B472]" />
            <div>
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                OASIS Top Comment Threads (Round 2 Seed)
              </h3>
              <p className="text-[11px] text-[#787268]">
                Highest-salience Round 1 voices shaping peer sentiment
              </p>
            </div>
          </div>

          {activeHotComments.length > 0 ? (
            <div className="space-y-2.5">
              {activeHotComments.slice(0, 6).map((hc) => {
                const influencedCount = influenceCounts[hc.persona_id] || 0;
                return (
                  <div
                    key={hc.persona_id}
                    className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-semibold text-[#F4F1EA]">{hc.name}</span>
                        <span className="text-[#787268]">· {hc.city}</span>
                        <Badge
                          variant="outline"
                          className="border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] px-1.5 py-0 text-[10px] text-[#EAB308]"
                        >
                          {hc.network_role === "vocal_influencer" ? "Vocal" : "Skeptic"}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className="tabular-nums-mono border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-1.5 py-0 text-[10px] text-[#D6B472]"
                        >
                          Hot {hc.hot_score.toFixed(2)}
                        </Badge>
                        {influencedCount > 0 && (
                          <Badge
                            variant="outline"
                            className="tabular-nums-mono border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-1.5 py-0 text-[10px] text-[#22C55E]"
                          >
                            Swayed {influencedCount}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 text-xs leading-relaxed text-[#A8A298]">
                      &ldquo;{hc.monologue}&rdquo;
                    </p>

                    <div className="mt-2 flex items-center justify-between text-[10px] text-[#787268]">
                      <span className="tabular-nums-mono">
                        Verdict: {hc.verdict} ({hc.adjusted_prob.toFixed(1)}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          onInterviewPersona(hc.persona_id);
                        }}
                        className="inline-flex items-center gap-1 font-medium text-[#D6B472] hover:text-[#E4C586]"
                      >
                        <MessageCircle className="h-3 w-3" />
                        Chat with {hc.name.split(" ")[0]}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-[#3D3830] p-6 text-center text-xs text-[#787268]">
              No OASIS hot comments recorded.
            </p>
          )}
        </div>
      </div>

      {/* 5. Step 0 Ad Intelligence & Grounding Card */}
      {activeIntel && (
        <div className="editorial-card rounded-2xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-[#D6B472]">
                <Globe2 className="h-3.5 w-3.5" />
                Step 0 Market Intelligence & Competitor Audit
              </span>
              <h3 className="mt-1 text-base font-semibold text-[#F4F1EA]">
                {activeIntel.brand_name}{" "}
                <span className="text-sm font-normal text-[#A8A298]">
                  · {activeIntel.detected_category} ({activeIntel.brand_tier} tier)
                </span>
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-xs capitalize text-[#D6B472]"
              >
                Positioning: {activeIntel.price_positioning}
              </Badge>
              <Badge
                variant="outline"
                className="tabular-nums-mono border-[#2B2823] bg-[#1C1A17] text-xs text-[#F4F1EA]"
              >
                Market Avg:{" "}
                {formatCurrency(
                  activeIntel.market_avg_price,
                  activeIntel.currency || detail.currency
                )}
              </Badge>
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {/* Competitor Benchmarks Table */}
            <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3.5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
                Competitor Price Benchmarks
              </p>
              {activeIntel.competitor_benchmarks.length > 0 ? (
                <div className="divide-y divide-[#2B2823]">
                  {activeIntel.competitor_benchmarks.map((c, idx) => (
                    <div key={`${c.name}-${idx}`} className="py-2 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F4F1EA]">{c.name}</span>
                        <span className="tabular-nums-mono font-medium text-[#D6B472]">
                          {c.price_range}
                        </span>
                      </div>
                      {c.note && (
                        <p className="mt-0.5 text-[11px] text-[#A8A298]">{c.note}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#787268]">No competitor benchmarks extracted.</p>
              )}
            </div>

            {/* Trust Audit & Grounding Sources */}
            <div className="space-y-3 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3.5">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
                  Trust Signals Audit
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {activeIntel.detected_trust_signals.map((sig) => (
                    <span
                      key={`det-${sig}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-2 py-0.5 text-[11px] font-medium text-[#22C55E]"
                    >
                      <ShieldCheck className="h-3 w-3" />
                      {sig}
                    </span>
                  ))}
                  {activeIntel.missing_trust_signals.map((sig) => (
                    <span
                      key={`miss-${sig}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[11px] font-medium text-[#EF4444]"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      Missing: {sig}
                    </span>
                  ))}
                </div>
              </div>

              {activeIntel.grounding_sources.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#787268]">
                    Google Search Grounding Sources
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {activeIntel.grounding_sources.map((src, idx) => (
                      <a
                        key={`${src.url}-${idx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#2B2823] bg-[#141311] px-2.5 py-1 text-[11px] font-medium text-[#D6B472] transition hover:border-[#D6B472] hover:bg-[#221F1B]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span className="max-w-[200px] truncate">{src.title || src.url}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

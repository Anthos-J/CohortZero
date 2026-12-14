"use client";

import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  Brain,
  CheckCircle2,
  Eye,
  Gauge,
  Globe2,
  Layers,
  Loader2,
  SlidersHorizontal,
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
import DecryptedText from "@/components/DecryptedText";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SafeAdImage } from "@/components/SafeAdImage";
import { getFeatureDisplayName, getMediaUrl, saveSimulationCalibration } from "@/lib/api";
import { playClick, playSpark } from "@/lib/soundLab";
import type { CalibrationResponse, SimulationDetail } from "@/lib/types";

interface AiPipelineTabProps {
  detail: SimulationDetail;
  onCalibrationSaved?: (cal: CalibrationResponse) => void;
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: {
    featureKey?: string;
    label?: string;
  };
}

function PipelineTooltip({
  active,
  payload,
  label,
  suffix = "",
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipEntry>;
  label?: string | number;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const rawKey = payload[0]?.payload?.featureKey;
  return (
    <div className="rounded-xl border border-[#2B2823] bg-[#141311] px-3 py-2 text-xs text-[#F4F1EA] shadow-[0_16px_40px_-8px_rgba(0,0,0,0.8)]">
      {label !== undefined && (
        <div className="mb-1.5">
          <p className="font-semibold text-[#F4F1EA]">{String(label)}</p>
          {rawKey && (
            <p className="font-mono text-[10px] text-[#787268]">{rawKey}</p>
          )}
        </div>
      )}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
          <span className="text-[#A8A298]">{entry.name}</span>
          <span className="tabular-nums-mono font-semibold text-[#F4F1EA]">
            {entry.value}
            {suffix}
          </span>
        </div>
      ))}
    </div>
  );
}

export function AiPipelineTab({
  detail,
  onCalibrationSaved,
}: AiPipelineTabProps) {
  const summary = detail.summary;
  const meta = summary?.ai_pipeline_meta;
  const winnerVariant = summary?.winner_variant || "A";
  const winnerSummary = summary?.variants?.[winnerVariant] || summary?.variants?.A;
  const clipResults = detail.clip_results || meta?.clip_scores || {};
  const primaryClip = clipResults[winnerVariant] || clipResults.A;
  const primaryIntel =
    detail.ad_intel?.by_variant?.[winnerVariant] || detail.ad_intel?.primary;

  // Calibration state
  const [actualCtr, setActualCtr] = useState(
    detail.actual_ctr !== null && detail.actual_ctr !== undefined
      ? String(detail.actual_ctr)
      : ""
  );
  const [actualRoas, setActualRoas] = useState(
    detail.actual_roas !== null && detail.actual_roas !== undefined
      ? String(detail.actual_roas)
      : ""
  );
  const [actualNotes, setActualNotes] = useState(detail.actual_notes || "");
  const [savingCal, setSavingCal] = useState(false);
  const [calSaved, setCalSaved] = useState<CalibrationResponse | null>(
    detail.actual_ctr !== null && detail.actual_ctr !== undefined
      ? {
          simulation_id: detail.id,
          actual_ctr: detail.actual_ctr ?? null,
          actual_roas: detail.actual_roas ?? null,
          actual_notes: detail.actual_notes ?? null,
          predicted_ctr: winnerSummary?.predicted_click_rate_percent ?? null,
          ctr_delta:
            winnerSummary?.predicted_click_rate_percent !== undefined
              ? Number(
                  (
                    (detail.actual_ctr ?? 0) -
                    winnerSummary.predicted_click_rate_percent
                  ).toFixed(2)
                )
              : null,
        }
      : null
  );
  const [calError, setCalError] = useState<string | null>(null);

  const importanceData = useMemo(() => {
    const raw =
      meta?.xgboost_feature_importances ||
      winnerSummary?.xgboost_pipeline?.feature_importances ||
      {};
    return Object.entries(raw)
      .map(([featureKey, weight]) => ({
        featureKey,
        label: getFeatureDisplayName(featureKey),
        importance: Number((weight * 100).toFixed(1)),
      }))
      .sort((a, b) => a.importance - b.importance);
  }, [meta, winnerSummary]);

  const modelVersion =
    meta?.model_version || winnerSummary?.xgboost_pipeline?.model_version;
  const isV2Model =
    modelVersion === "v2_ad_native" ||
    importanceData.some((item) => item.featureKey === "price_to_budget_ratio");

  const histogramData = useMemo(() => {
    return winnerSummary?.xgboost_pipeline?.histogram || [];
  }, [winnerSummary]);

  const ssrRange = meta?.ssr_range || winnerSummary?.ssr_range;
  const blendWeights = meta?.blend_weights ||
    summary?.ai_pipeline?.ssr?.[winnerVariant]?.blend_weights || {
      quant_prior: 0.55,
      ssr_minilm: 0.45,
    };
  const clusterStats = meta?.kmeans_cluster_stats?.[winnerVariant];

  const handleSaveCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    setCalError(null);
    const ctrVal = actualCtr.trim() ? Number(actualCtr) : null;
    const roasVal = actualRoas.trim() ? Number(actualRoas) : null;
    if (ctrVal !== null && (!Number.isFinite(ctrVal) || ctrVal < 0 || ctrVal > 100)) {
      setCalError("Actual CTR must be between 0 and 100%.");
      return;
    }
    if (roasVal !== null && (!Number.isFinite(roasVal) || roasVal < 0)) {
      setCalError("Actual ROAS must be 0 or greater.");
      return;
    }

    setSavingCal(true);
    playClick();
    try {
      const res = await saveSimulationCalibration(detail.id, {
        actual_ctr: ctrVal,
        actual_roas: roasVal,
        actual_notes: actualNotes.trim() || null,
      });
      setCalSaved(res);
      onCalibrationSaved?.(res);
      playSpark();
      toast.success("Calibration metrics saved", {
        description:
          res.ctr_delta !== null
            ? `Live vs. Predicted delta: ${res.ctr_delta >= 0 ? "+" : ""}${res.ctr_delta}%`
            : "Stored in SQLite simulation log.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save calibration.";
      setCalError(msg);
      toast.error("Failed to save calibration", { description: msg });
    } finally {
      setSavingCal(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Row 1: Step 0 Intel Logic + Brain #3 CLIP + Brain #2 MiniLM SSR */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Step 0 Vision + Web Search */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-[#D6B472]" />
            <h3 className="text-sm font-semibold text-[#F4F1EA]">
              <DecryptedText
                text="Step 0 · Ad Intel & Cohort Calibration"
                animateOn="hover"
                speed={24}
                scrambleColor="#D6B472"
              />
            </h3>
          </div>
          <div className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
              <span className="text-[#A8A298]">Intel Source Mode</span>
              <Badge
                variant="outline"
                className="border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[10px] font-medium text-[#D6B472]"
              >
                {primaryIntel?.source_mode ||
                  meta?.ad_intel_summary?.[winnerVariant]?.source_mode ||
                  "local_heuristic"}
              </Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
              <span className="text-[#A8A298]">Detected Category</span>
              <span className="font-medium text-[#F4F1EA]">
                {primaryIntel?.detected_category || "General"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
              <span className="text-[#A8A298]">Brand Familiarity Split</span>
              <span className="tabular-nums-mono font-medium text-[#22C55E]">
                {summary?.loyalty_split
                  ? `${summary.loyalty_split.warm_1} Warm / ${summary.loyalty_split.cold_0} Cold (${summary.loyalty_split.warm_percent}%)`
                  : "Dynamic"}
              </span>
            </div>
            {meta?.batch_stats && (
              <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
                <span className="text-[#A8A298]">LLM Batch Stats</span>
                <span className="tabular-nums-mono font-medium text-[#F4F1EA]">
                  {meta.batch_stats.groq_calls} Groq calls · {meta.batch_stats.retries} retries
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Brain #3 CLIP ViT-B/32 */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#D6B472]" />
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                <DecryptedText
                  text="Brain #3 · CLIP ViT-B/32"
                  animateOn="hover"
                  speed={24}
                  scrambleColor="#D6B472"
                />
              </h3>
            </div>
            {primaryClip && (
              <Badge
                variant="outline"
                className={`tabular-nums-mono text-[10px] font-medium ${
                  primaryClip.visual_modifier >= 0
                    ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
                    : "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]"
                }`}
              >
                {primaryClip.visual_modifier >= 0 ? "+" : ""}
                {(primaryClip.visual_modifier * 100).toFixed(1)}% Modifier
              </Badge>
            )}
          </div>

          {primaryClip ? (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center gap-3">
                {getMediaUrl(primaryClip.image_url) && (
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[#2B2823] bg-[#1C1A17]">
                    <SafeAdImage
                      src={getMediaUrl(primaryClip.image_url)}
                      alt="CLIP input"
                      fallbackLabel="No Poster"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                <p className="text-xs text-[#A8A298]">
                  Dominant Signal:{" "}
                  <strong className="text-[#D6B472]">
                    {primaryClip.analyzed ? primaryClip.top_vibe : "No image uploaded"}
                  </strong>
                </p>
              </div>
              {primaryClip.vibes.slice(0, 4).map((v) => (
                <div key={v.vibe} className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#A8A298]">
                    <span className="truncate">{v.vibe}</span>
                    <span className="tabular-nums-mono font-semibold text-[#F4F1EA]">
                      {v.match_percent.toFixed(1)}%
                    </span>
                  </div>
                  <Progress value={Math.min(100, v.match_percent)} className="w-full" />
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-[#787268]">CLIP metadata unavailable.</p>
          )}
        </div>

        {/* Brain #2 MiniLM PyMC-Style SSR + K-Means */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#22C55E]" />
            <h3 className="text-sm font-semibold text-[#F4F1EA]">
              <DecryptedText
                text="Brain #2 · MiniLM SSR & K-Means"
                animateOn="hover"
                speed={24}
                scrambleColor="#22C55E"
              />
            </h3>
          </div>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="rounded-xl border border-[#2B2823] bg-[#100F0D] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#787268]">
                PyMC-Style Semantic Similarity Rating (SSR)
              </p>
              <div className="tabular-nums-mono mt-1.5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-[#2B2823] bg-[#141311] py-1.5">
                  <p className="text-[10px] text-[#787268]">Min</p>
                  <p className="font-semibold text-[#EF4444]">
                    {ssrRange?.min !== undefined && ssrRange?.min !== null ? (
                      <KineticMetric value={ssrRange.min} decimals={1} />
                    ) : (
                      "—"
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-[#2B2823] bg-[#141311] py-1.5">
                  <p className="text-[10px] text-[#787268]">Mean</p>
                  <p className="font-bold text-[#D6B472]">
                    {ssrRange?.mean !== undefined && ssrRange?.mean !== null ? (
                      <KineticMetric value={ssrRange.mean} decimals={1} />
                    ) : (
                      "—"
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-[#2B2823] bg-[#141311] py-1.5">
                  <p className="text-[10px] text-[#787268]">Max</p>
                  <p className="font-semibold text-[#22C55E]">
                    {ssrRange?.max !== undefined && ssrRange?.max !== null ? (
                      <KineticMetric value={ssrRange.max} decimals={1} />
                    ) : (
                      "—"
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#2B2823] bg-[#100F0D] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#787268]">
                Calibration Blend Formula
              </p>
              <p className="tabular-nums-mono mt-1 text-xs font-medium text-[#F4F1EA]">
                Final Prob ={" "}
                <span className="font-semibold text-[#F4F1EA]">
                  {Math.round(blendWeights.quant_prior * 100)}%
                </span>{" "}
                Quant Prior +{" "}
                <span className="font-semibold text-[#D6B472]">
                  {Math.round(blendWeights.ssr_minilm * 100)}%
                </span>{" "}
                MiniLM SSR
              </p>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
              <span className="text-[#A8A298]">K-Means Objections</span>
              <span className="tabular-nums-mono font-medium text-[#F4F1EA]">
                {clusterStats?.total_objections ?? detail.clusters?.total_objections ?? 0}{" "}
                quotes → {clusterStats?.num_clusters ?? detail.clusters?.clusters?.length ?? 0} clusters
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Brain #1 XGBoost Feature Importances & Probability Distribution */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-[#D6B472]" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F4F1EA]">
                    <DecryptedText
                      text="Brain #1 · XGBoost Feature Importances"
                      animateOn="hover"
                      speed={24}
                      scrambleColor="#D6B472"
                    />
                  </h3>
                  <Badge
                    variant="outline"
                    className="border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] font-mono text-[10px] font-semibold text-[#D6B472]"
                  >
                    {isV2Model ? "V2 Ad-Native" : "V1 Legacy"}
                  </Badge>
                </div>
                <p className="text-[11px] text-[#787268]">
                  Real trained weights from synthmarket_brain.joblib ({importanceData.length} features)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <Badge
                variant="outline"
                className="tabular-nums-mono border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]"
              >
                Mean Quant:{" "}
                {meta?.mean_quant_prob !== undefined && meta?.mean_quant_prob !== null ? (
                  <KineticMetric value={meta.mean_quant_prob} decimals={1} suffix="%" />
                ) : (
                  "—"
                )}
              </Badge>
              <Badge
                variant="outline"
                className="tabular-nums-mono border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]"
              >
                {isV2Model ? "Guardrail Delta:" : "Avg Budget Mod:"}{" "}
                {meta?.mean_budget_modifier !== undefined
                  ? `${(meta.mean_budget_modifier * 100).toFixed(1)}%`
                  : "—"}
              </Badge>
            </div>
          </div>

          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={importanceData} layout="vertical" margin={{ left: 10, right: 12 }}>
                <CartesianGrid stroke="#24211D" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: "#A8A298", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  unit="%"
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={185}
                  tick={{ fill: "#F4F1EA", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<PipelineTooltip suffix="%" />} />
                <Bar
                  dataKey="importance"
                  name="Feature Importance"
                  fill="#D6B472"
                  radius={[0, 6, 6, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Probability Histogram */}
        <div className="editorial-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#22C55E]" />
            <div>
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                Probability Calibration Distribution
              </h3>
              <p className="text-[11px] text-[#787268]">
                {isV2Model
                  ? "Raw V2 Ad-Native XGBoost Prior vs. MiniLM SSR Blended Score"
                  : "Raw XGBoost vs. Budget + CLIP + SSR Final Blended Score"}
              </p>
            </div>
          </div>

          {histogramData.length > 0 ? (
            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={histogramData} barGap={4}>
                  <CartesianGrid stroke="#24211D" vertical={false} />
                  <XAxis
                    dataKey="bucket"
                    tick={{ fill: "#A8A298", fontSize: 10 }}
                    axisLine={{ stroke: "#2B2823" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#A8A298", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<PipelineTooltip suffix=" consumers" />} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#F4F1EA" }} />
                  <Bar dataKey="raw_count" name="Raw XGBoost" fill="#787268" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="adjusted_count" name="Final Blended" fill="#22C55E" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-[250px] items-center justify-center rounded-xl border border-dashed border-[#3D3830] text-xs text-[#787268]">
              Probability histogram not available for this run.
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Real-World Calibration Logger */}
      <div className="editorial-card rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[#D6B472]" />
            <div>
              <h3 className="text-sm font-semibold text-[#F4F1EA]">
                Real-World Campaign Calibration Logger
              </h3>
              <p className="text-xs text-[#A8A298]">
                Log actual Meta / Instagram ad metrics after launch to benchmark CohortZero predictions
              </p>
            </div>
          </div>

          {calSaved && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="tabular-nums-mono border-[#2B2823] bg-[#1C1A17] text-xs text-[#F4F1EA]"
              >
                Predicted Engage/CTR: {calSaved.predicted_ctr ?? "—"}%
              </Badge>
              {calSaved.ctr_delta !== null && (
                <Badge
                  variant="outline"
                  className="tabular-nums-mono border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-xs font-medium text-[#22C55E]"
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  Actual Delta: {calSaved.ctr_delta >= 0 ? "+" : ""}
                  {calSaved.ctr_delta}%
                </Badge>
              )}
            </div>
          )}
        </div>

        <form
          onSubmit={handleSaveCalibration}
          className="mt-4 grid gap-3 sm:grid-cols-4 sm:items-end"
        >
          <div className="space-y-1">
            <label
              htmlFor="cal-ctr"
              className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
            >
              Actual Live CTR (%)
            </label>
            <input
              id="cal-ctr"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={actualCtr}
              onChange={(e) => setActualCtr(e.target.value)}
              placeholder="e.g. 2.85"
              className="tabular-nums-mono h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="cal-roas"
              className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
            >
              Actual ROAS (x)
            </label>
            <input
              id="cal-roas"
              type="number"
              min="0"
              step="0.01"
              value={actualRoas}
              onChange={(e) => setActualRoas(e.target.value)}
              placeholder="e.g. 3.4"
              className="tabular-nums-mono h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="cal-notes"
              className="text-[11px] font-semibold uppercase tracking-wider text-[#787268]"
            >
              Campaign Notes
            </label>
            <input
              id="cal-notes"
              type="text"
              value={actualNotes}
              onChange={(e) => setActualNotes(e.target.value)}
              placeholder="e.g. 7-day Meta Reels test"
              className="h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
            />
          </div>

          <Button
            type="submit"
            disabled={savingCal}
            className="h-9 bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
          >
            {savingCal ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Gauge className="mr-1.5 h-3.5 w-3.5 text-[#14120E]" />
            )}
            Save Calibration
          </Button>
        </form>

        {calError && <p className="mt-2 text-xs font-medium text-[#EF4444]">{calError}</p>}
      </div>
    </div>
  );
}

"use client";

import React from "react";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Flame,
  Layers,
  MessageSquareText,
  UserCheck,
  X,
} from "lucide-react";
import AnimatedList, { type AnimatedListEntry } from "@/components/AnimatedList";
import { SafeAdImage } from "@/components/SafeAdImage";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatCurrency, getMediaUrl } from "@/lib/api";
import { playClick } from "@/lib/soundLab";
import type {
  ClipResult,
  ClustersPayload,
  Currency,
  HotComment,
  SimulationSummary,
  Verdict,
} from "@/lib/types";
import type { CanvasPersonaNode, MonologueFeedItem } from "./arenaTypes";

interface TelemetryPanelProps {
  mode: "single" | "ab";
  status: "pending" | "running" | "completed" | "failed";
  activeVariant: "A" | "B";
  totalCrowd: number;
  currency: Currency;
  nodes: CanvasPersonaNode[];
  clipResult: ClipResult | null;
  feedItems: MonologueFeedItem[];
  hotComments: HotComment[];
  summary: SimulationSummary | null;
  clusters: ClustersPayload | null;
  selectedNode: CanvasPersonaNode | null;
  onClearSelectedNode: () => void;
  onOpenReport?: () => void;
  onInterviewPersona?: (personaId: string) => void;
}

function verdictPillClass(verdict: Verdict) {
  if (verdict === "BUY") return "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]";
  if (verdict === "CLICK") return "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]";
  return "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]";
}

function verdictLeftBorderClass(verdict: Verdict) {
  if (verdict === "BUY") return "border-l-[#22C55E]";
  if (verdict === "CLICK") return "border-l-[#EAB308]";
  return "border-l-[#EF4444]";
}

export function TelemetryPanel({
  mode,
  status,
  activeVariant,
  totalCrowd,
  currency,
  nodes,
  clipResult,
  feedItems,
  hotComments,
  summary,
  clusters,
  selectedNode,
  onClearSelectedNode,
  onOpenReport,
  onInterviewPersona,
}: TelemetryPanelProps) {
  const variantNodes = nodes.filter((n) => n.variant === activeVariant);
  const evaluatedNodes = variantNodes.filter((n) => n.verdict !== null);
  const processedCount = evaluatedNodes.length;

  const buyCount = evaluatedNodes.filter((n) => n.verdict === "BUY").length;
  const clickCount = evaluatedNodes.filter((n) => n.verdict === "CLICK").length;
  const ignoreCount = evaluatedNodes.filter((n) => n.verdict === "IGNORE").length;
  const shiftCount = evaluatedNodes.filter((n) => n.changed_mind).length;

  const denom = Math.max(processedCount, 1);
  const buyPctNum = Number(((buyCount / denom) * 100).toFixed(1));
  const clickPctNum = Number(((clickCount / denom) * 100).toFixed(1));
  const ignorePctNum = Number(((ignoreCount / denom) * 100).toFixed(1));

  const ssrValues = evaluatedNodes
    .map((n) => n.ssr_buy_score)
    .filter((v): v is number => typeof v === "number");
  const avgSsrNum =
    ssrValues.length > 0
      ? Number((ssrValues.reduce((a, b) => a + b, 0) / ssrValues.length).toFixed(1))
      : null;

  const activeVariantClusters =
    clusters?.by_variant?.[activeVariant]?.clusters || clusters?.clusters || [];

  const variantSummary = summary?.variants?.[activeVariant];
  const clipImgUrl = getMediaUrl(clipResult?.image_url);

  const sortedFeed = feedItems
    .filter((item) => item.variant === activeVariant || mode === "single")
    .slice(0, 60);
  const feedById = new Map<string, MonologueFeedItem>(
    sortedFeed.map((item) => [item.id, item])
  );

  return (
    <div className="flex flex-col gap-3.5">
      {/* Live Rolling Tabular KPI Counters */}
      <div className="editorial-card rounded-2xl p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A8A298]">
            Live Telemetry {mode === "ab" ? `· Ad ${activeVariant}` : ""}
          </span>
          <span className="tabular-nums-mono text-[11px] text-[#A8A298]">
            Processed{" "}
            <strong className="text-[#F4F1EA]">
              {processedCount}/{totalCrowd || variantNodes.length || "—"}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2">
            <p className="text-[10px] font-medium text-[#787268]">BUY</p>
            <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-[#22C55E]">
              {processedCount > 0 ? (
                <KineticMetric value={buyPctNum} decimals={1} suffix="%" />
              ) : (
                "—"
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2">
            <p className="text-[10px] font-medium text-[#787268]">CLICK</p>
            <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-[#EAB308]">
              {processedCount > 0 ? (
                <KineticMetric value={clickPctNum} decimals={1} suffix="%" />
              ) : (
                "—"
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2">
            <p className="text-[10px] font-medium text-[#787268]">IGNORE</p>
            <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-[#EF4444]">
              {processedCount > 0 ? (
                <KineticMetric value={ignorePctNum} decimals={1} suffix="%" />
              ) : (
                "—"
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2">
            <p className="text-[10px] font-medium text-[#787268]">Avg SSR</p>
            <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-[#F4F1EA]">
              {avgSsrNum !== null ? (
                <KineticMetric value={avgSsrNum} decimals={1} />
              ) : (
                "—"
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-2">
            <p className="text-[10px] font-medium text-[#787268]">R2 Flips</p>
            <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-[#D6B472]">
              <KineticMetric value={shiftCount} decimals={0} />
            </p>
          </div>
        </div>
      </div>

      {/* Selected Persona Pin Card */}
      {selectedNode && (
        <div className="editorial-card-elevated rounded-2xl border-[rgba(214,180,114,0.42)] p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <UserCheck className="h-3.5 w-3.5 text-[#D6B472]" />
                <span className="text-xs font-bold text-[#F4F1EA]">
                  {selectedNode.name}, {selectedNode.age} · {selectedNode.city}
                </span>
                {selectedNode.verdict && (
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${verdictPillClass(
                      selectedNode.verdict
                    )}`}
                  >
                    {selectedNode.verdict}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-[#A8A298]">
                {selectedNode.archetype} ·{" "}
                {selectedNode.loyalty_program === 1 ? "Warm Trust" : "Cold Visitor"}
                {selectedNode.monthly_disposable_budget
                  ? ` · Est. Budget ${formatCurrency(
                      selectedNode.monthly_disposable_budget,
                      currency
                    )}/mo`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearSelectedNode}
              className="rounded-md p-1 text-[#787268] hover:bg-[#1C1A17] hover:text-[#F4F1EA]"
              aria-label="Close selected persona"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px]">
            <div className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2 py-1">
              <span className="text-[#787268]">Quant: </span>
              <span className="tabular-nums-mono font-semibold text-[#F4F1EA]">
                {selectedNode.quant_buy_prob !== null &&
                selectedNode.quant_buy_prob !== undefined
                  ? `${Math.round(selectedNode.quant_buy_prob * 100)}%`
                  : "—"}
              </span>
            </div>
            <div className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2 py-1">
              <span className="text-[#787268]">SSR: </span>
              <span className="tabular-nums-mono font-semibold text-[#D6B472]">
                {selectedNode.ssr_buy_score !== null &&
                selectedNode.ssr_buy_score !== undefined
                  ? selectedNode.ssr_buy_score.toFixed(1)
                  : "—"}
              </span>
            </div>
            <div className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2 py-1">
              <span className="text-[#787268]">Final: </span>
              <span className="tabular-nums-mono font-bold text-[#F4F1EA]">
                {selectedNode.adjusted_prob !== null
                  ? `${selectedNode.adjusted_prob.toFixed(1)}%`
                  : "—"}
              </span>
            </div>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#F4F1EA]">
            &ldquo;{selectedNode.monologue || "Pending monologue..."}&rdquo;
          </p>
          {selectedNode.changed_mind && selectedNode.influenced_by && (
            <p className="mt-1 text-[11px] font-medium text-[#D6B472]">
              Switched {selectedNode.from_verdict} → {selectedNode.verdict} after seeing{" "}
              {selectedNode.influenced_by}&rsquo;s comment.
            </p>
          )}
          {status === "completed" && onInterviewPersona && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                playClick();
                onInterviewPersona(selectedNode.persona_id);
              }}
              className="mt-2.5 h-8 w-full bg-[#D6B472] text-[11px] font-semibold text-[#14120E] hover:bg-[#E4C586]"
            >
              Interview {selectedNode.name} in Focus Group
              <ArrowRight className="ml-1.5 h-3 w-3 text-[#14120E]" />
            </Button>
          )}
        </div>
      )}

      {/* Brain #3 CLIP Visual Vibe */}
      <div className="editorial-card rounded-2xl p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A8A298]">
            <Eye className="h-3.5 w-3.5 text-[#D6B472]" />
            Brain #3 · CLIP Visual Vibe
          </span>
          {clipResult && (
            <span
              className={`tabular-nums-mono rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                clipResult.visual_modifier >= 0
                  ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
                  : "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]"
              }`}
            >
              {clipResult.visual_modifier >= 0 ? "+" : ""}
              <KineticMetric
                value={Number((clipResult.visual_modifier * 100).toFixed(1))}
                decimals={1}
                suffix="% Modifier"
              />
            </span>
          )}
        </div>

        {clipResult ? (
          <div className="flex gap-3">
            {clipImgUrl && (
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#2B2823] bg-[#1C1A17]">
                <SafeAdImage
                  src={clipImgUrl}
                  alt={`Ad ${activeVariant} creative`}
                  fallbackLabel="No Poster"
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="truncate text-xs font-semibold text-[#F4F1EA]">
                Top Vibe:{" "}
                <span className="font-semibold text-[#D6B472]">
                  {clipResult.analyzed ? clipResult.top_vibe : "Text-Only Ad (No Image)"}
                </span>
              </p>
              {clipResult.analyzed && clipResult.vibes.length > 0 ? (
                clipResult.vibes.slice(0, 3).map((v) => (
                  <div key={v.vibe} className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#A8A298]">
                      <span className="truncate">{v.vibe}</span>
                      <span className="tabular-nums-mono font-semibold text-[#F4F1EA]">
                        {v.match_percent.toFixed(1)}%
                      </span>
                    </div>
                    <Progress value={Math.min(100, v.match_percent)} className="w-full" />
                  </div>
                ))
              ) : (
                <p className="text-[11px] text-[#787268]">
                  {clipResult.error || "Upload an ad creative to score CLIP visual aesthetics."}
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#787268]">Waiting for CLIP visual scan...</p>
        )}
      </div>

      {/* Live Monologue Stream */}
      <div className="editorial-card rounded-2xl p-3.5" data-lenis-prevent>
        <div className="mb-2 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A8A298]">
            <MessageSquareText className="h-3.5 w-3.5 text-[#D6B472]" />
            Live Consumer Stream
          </span>
          {hotComments.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#EAB308]">
              <Flame className="h-3 w-3" />
              {hotComments.length} OASIS Voices
            </span>
          )}
        </div>

        {sortedFeed.length > 0 ? (
          <AnimatedList
            items={sortedFeed.map(
              (item): AnimatedListEntry => ({
                id: item.id,
                title: item.name,
              })
            )}
            theme="dark"
            frame={false}
            width="100%"
            maxHeight={300}
            gap={8}
            animation="slide"
            showGradients={false}
            enableArrowNavigation={false}
            renderItem={(entry) => {
              const id = typeof entry === "string" ? entry : String(entry.id || "");
              const item = feedById.get(id);
              if (!item) return null;
              return (
                <div
                  className={`rounded-xl border border-[#2B2823] border-l-[3px] bg-[#1C1A17] p-2.5 ${verdictLeftBorderClass(
                    item.verdict
                  )}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-[#F4F1EA]">{item.name}</span>
                      <span className="text-[#787268]">· {item.city}</span>
                      {item.network_role === "vocal_influencer" && (
                        <span className="rounded border border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] px-1.5 py-0 text-[9px] font-semibold text-[#EAB308]">
                          Vocal
                        </span>
                      )}
                      {item.round === 2 && (
                        <span className="rounded border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-1.5 py-0 text-[9px] font-semibold text-[#D6B472]">
                          {item.changed_mind
                            ? `R2 Flip (${item.from_verdict}→${item.verdict})`
                            : "R2 Echo"}
                        </span>
                      )}
                    </div>
                    <span
                      className={`tabular-nums-mono rounded border px-1.5 py-0 text-[10px] font-semibold ${verdictPillClass(
                        item.verdict
                      )}`}
                    >
                      {item.verdict} {item.adjusted_prob.toFixed(1)}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#F4F1EA]">
                    &ldquo;{item.monologue}&rdquo;
                  </p>
                  {item.round === 2 && item.influenced_by && (
                    <p className="mt-1 text-[10px] font-medium text-[#D6B472]">
                      Triggered by {item.influenced_by}
                    </p>
                  )}
                </div>
              );
            }}
          />
        ) : (
          <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-[#3D3830] bg-[#100F0D] text-xs text-[#787268]">
            Monologues stream here as personas evaluate the ad...
          </div>
        )}
      </div>

      {/* Completion Summary & Top K-Means Clusters */}
      {status === "completed" && summary && (
        <div className="editorial-card-elevated rounded-2xl border-[rgba(34,197,94,0.28)] bg-[#141311] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#22C55E]">
                <CheckCircle2 className="h-4 w-4" />
                Simulation Complete
                {mode === "ab" && (
                  <span className="ml-1 rounded-md border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-1.5 py-0 text-[10px] font-semibold text-[#22C55E]">
                    Winner: Variant {summary.winner_variant}
                  </span>
                )}
              </div>
              {variantSummary && (
                <p className="tabular-nums-mono mt-1 text-xs text-[#A8A298]">
                  R2 BUY:{" "}
                  <strong className="text-[#22C55E]">
                    {variantSummary.round2.conversion_percent.toFixed(1)}%
                  </strong>{" "}
                  · Click:{" "}
                  <strong className="text-[#EAB308]">
                    {variantSummary.round2.click_rate_percent.toFixed(1)}%
                  </strong>{" "}
                  · Shifts:{" "}
                  <strong className="text-[#D6B472]">
                    {variantSummary.round2.changed_mind_count}
                  </strong>
                </p>
              )}
            </div>
            {summary.loyalty_split && (
              <span className="rounded-md border border-[#2B2823] bg-[#1C1A17] px-2 py-0.5 font-mono text-[10px] font-medium text-[#A8A298]">
                {summary.loyalty_split.warm_percent}% Warm Trust
              </span>
            )}
          </div>

          <div className="mt-3 space-y-2">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A8A298]">
              <Layers className="h-3 w-3 text-[#EF4444]" />
              Brain #2 · Top K-Means Objection Clusters
            </p>
            {activeVariantClusters.length > 0 ? (
              <div className="space-y-1.5">
                {activeVariantClusters.slice(0, 3).map((c) => (
                  <div
                    key={c.group_id}
                    className="rounded-xl border border-[#2B2823] bg-[#1C1A17] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#F4F1EA]">{c.title}</span>
                      <span className="tabular-nums-mono shrink-0 font-bold text-[#EF4444]">
                        {c.percentage}% ({c.count})
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-[#A8A298]">
                      Fix: {c.fix_recommendation}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[#A8A298]">
                Minimal objections detected across this cohort.
              </p>
            )}
          </div>

          {onOpenReport && (
            <Button
              type="button"
              onClick={() => {
                playClick();
                onOpenReport();
              }}
              className="mt-3.5 h-9 w-full bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
            >
              Explore Full Intelligence Report
              <ArrowRight className="ml-1.5 h-3.5 w-3.5 text-[#14120E]" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

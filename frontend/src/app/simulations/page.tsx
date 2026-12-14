"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Clock,
  Cpu,
  History,
  Plus,
  Search,
  Sparkles,
  Swords,
  Users,
} from "lucide-react";
import SpotlightCard from "@/components/SpotlightCard";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { buttonVariants } from "@/components/ui/button";
import { CATEGORY_OPTIONS, fetchSimulations } from "@/lib/api";
import { playClick } from "@/lib/soundLab";
import type { BrandTier, SimulationListItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const TIER_BADGE: Record<BrandTier, { label: string; cls: string }> = {
  established: {
    label: "Established",
    cls: "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]",
  },
  emerging: {
    label: "Emerging",
    cls: "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[#D6B472]",
  },
  unknown: {
    label: "Unknown Brand",
    cls: "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]",
  },
};

function formatTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

function extractMetrics(sim: SimulationListItem) {
  const summary = sim.summary;
  if (!summary || !summary.variants) return null;
  const key = summary.winner_variant || "A";
  const v = summary.variants[key] || summary.variants.A;
  if (!v) return null;

  const total = Math.max(v.total_personas || sim.crowd_size || 1, 1);
  const useR2 = Boolean(v.round2);
  const buy = useR2 ? v.round2.buy_count : v.buy_count;
  const click = useR2 ? v.round2.click_count : v.click_count;
  const ignore = useR2 ? v.round2.ignore_count : v.ignore_count;

  const buyPct = Number(((buy / total) * 100).toFixed(1));
  const clickPct = Number(((click / total) * 100).toFixed(1));
  const ignorePct = Number(((ignore / total) * 100).toFixed(1));

  const intelSummary = summary.ai_pipeline_meta?.ad_intel_summary;
  const brandTier =
    intelSummary?.[key]?.brand_tier || intelSummary?.A?.brand_tier || null;
  const brandName =
    intelSummary?.[key]?.brand_name || intelSummary?.A?.brand_name || null;

  return {
    winner: summary.winner_variant,
    buyPct,
    clickPct,
    ignorePct,
    brandTier,
    brandName,
    meanSsr: summary.ai_pipeline_meta?.mean_ssr_score ?? v.mean_ssr_score ?? null,
  };
}

export default function SimulationsHistoryPage() {
  const [items, setItems] = useState<SimulationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "single" | "ab">("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "completed" | "running" | "failed"
  >("all");

  useEffect(() => {
    let cancelled = false;
    fetchSimulations()
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load simulations.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (modeFilter !== "all" && item.mode !== modeFilter) return false;
      if (statusFilter === "completed" && item.status !== "completed") return false;
      if (
        statusFilter === "running" &&
        item.status !== "running" &&
        item.status !== "pending"
      ) {
        return false;
      }
      if (statusFilter === "failed" && item.status !== "failed") return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.currency.toLowerCase().includes(q)
      );
    });
  }, [items, query, modeFilter, statusFilter]);

  return (
    <main className="mx-auto max-w-7xl space-y-6 overflow-x-hidden px-4 py-10 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-3 py-1 font-mono text-[11px] font-semibold text-[#D6B472]">
            <History className="h-3.5 w-3.5" />
            RESEARCH ARCHIVE
          </span>
          <h1 className="font-display mt-2.5 text-4xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-5xl">
            Simulation History
          </h1>
          <p className="mt-1 text-sm text-[#A8A298]">
            Inspect past synthetic focus groups, verdict splits, and Round 2 social contagion.
          </p>
        </div>

        <Link
          href="/studio/new"
          onClick={() => playClick()}
          className={cn(
            buttonVariants(),
            "rounded-xl bg-[#D6B472] px-4 text-xs font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
          )}
        >
          <Plus className="mr-1.5 h-4 w-4 text-[#14120E]" />
          New Simulation
        </Link>
      </div>

      {/* Search & Filters Bar */}
      <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#787268]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by headline, brand, or ID..."
            className="h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] pl-9 pr-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:outline-none focus:ring-1 focus:ring-[#D6B472]/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
            {(["all", "single", "ab"] as const).map((m) => {
              const active = modeFilter === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    playClick();
                    setModeFilter(m);
                  }}
                  className="relative rounded-lg px-3 py-1 text-xs font-medium transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="history-mode-pill"
                      transition={{ type: "spring", stiffness: 440, damping: 34 }}
                      className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                    />
                  )}
                  <span
                    className={cn(
                      "relative z-10",
                      active ? "font-semibold text-[#F4F1EA]" : "text-[#A8A298]"
                    )}
                  >
                    {m === "all" ? "All" : m === "single" ? "Single" : "A/B Battle"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
            {(["all", "completed", "running", "failed"] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    playClick();
                    setStatusFilter(st);
                  }}
                  className="relative rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="history-status-pill"
                      transition={{ type: "spring", stiffness: 440, damping: 34 }}
                      className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                    />
                  )}
                  <span
                    className={cn(
                      "relative z-10",
                      active ? "font-semibold text-[#F4F1EA]" : "text-[#A8A298]"
                    )}
                  >
                    {st}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] p-4 text-sm text-[#EF4444]">
          {error}
        </div>
      )}

      {loading && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-52 animate-pulse rounded-2xl border border-[#2B2823] bg-[#141311] p-5"
            />
          ))}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="editorial-card rounded-2xl border-dashed border-[#3D3830] px-6 py-16 text-center">
          <Sparkles className="mx-auto h-7 w-7 text-[#D6B472]" />
          <h2 className="font-display mt-3 text-xl font-bold text-[#F4F1EA]">
            {items.length === 0 ? "No simulations yet" : "No matching simulations"}
          </h2>
          <p className="mt-1 text-xs text-[#A8A298]">
            {items.length === 0
              ? "Launch your first synthetic market focus group in the Studio."
              : "Try clearing your search or switching filters."}
          </p>
          <Link
            href="/studio/new"
            className={cn(
              buttonVariants({ size: "sm" }),
              "mt-5 bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
            )}
          >
            Open Simulation Studio
          </Link>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((sim, idx) => {
            const metrics = extractMetrics(sim);
            const category =
              CATEGORY_OPTIONS.find((c) => c.id === sim.product_category)?.short ||
              "General";
            const tierMeta = metrics?.brandTier
              ? TIER_BADGE[metrics.brandTier]
              : null;

            return (
              <motion.div
                key={sim.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, delay: Math.min(idx * 0.04, 0.25) }}
              >
                <Link
                  href={`/simulations/${sim.id}`}
                  onClick={() => playClick()}
                  className="block h-full"
                >
                  <SpotlightCard
                    theme="dark"
                    spotlightColor="#D6B472"
                    intensity={0.12}
                    borderGlow={0.45}
                    className="group flex h-full flex-col justify-between rounded-2xl p-5 transition hover:-translate-y-0.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                              sim.mode === "ab"
                                ? "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[#D6B472]"
                                : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298]"
                            )}
                          >
                            {sim.mode === "ab" ? (
                              <>
                                <Swords className="mr-1 h-2.5 w-2.5" /> A/B
                              </>
                            ) : (
                              "Single"
                            )}
                          </span>

                          {tierMeta && (
                            <span
                              className={cn(
                                "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium",
                                tierMeta.cls
                              )}
                            >
                              {tierMeta.label}
                            </span>
                          )}

                          <span
                            className={cn(
                              "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium capitalize",
                              sim.status === "completed"
                                ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
                                : sim.status === "failed"
                                  ? "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]"
                                  : "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]"
                            )}
                          >
                            {sim.status}
                          </span>
                        </div>

                        <span className="tabular-nums-mono inline-flex items-center gap-1 text-[11px] font-medium text-[#787268]">
                          <Users className="h-3 w-3" />
                          {sim.crowd_size}
                        </span>
                      </div>

                      <h2 className="mt-3 line-clamp-2 text-sm font-semibold text-[#F4F1EA] transition group-hover:text-[#D6B472]">
                        {sim.title}
                      </h2>
                      <p className="mt-1 text-[11px] text-[#787268]">
                        {category} · {sim.currency}
                        {metrics?.brandName ? ` · ${metrics.brandName}` : ""}
                      </p>

                      <div className="mt-4">
                        {metrics ? (
                          <>
                            <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1C1A17]">
                              <div
                                style={{ width: `${metrics.buyPct}%` }}
                                className="bg-[#22C55E] transition-all"
                                title={`BUY ${metrics.buyPct}%`}
                              />
                              <div
                                style={{ width: `${metrics.clickPct}%` }}
                                className="bg-[#EAB308] transition-all"
                                title={`CLICK ${metrics.clickPct}%`}
                              />
                              <div
                                style={{ width: `${metrics.ignorePct}%` }}
                                className="bg-[#EF4444] transition-all"
                                title={`IGNORE ${metrics.ignorePct}%`}
                              />
                            </div>

                            <div className="tabular-nums-mono mt-2 flex items-center justify-between text-[11px] font-medium">
                              <span className="text-[#22C55E]">
                                BUY{" "}
                                <KineticMetric
                                  value={metrics.buyPct}
                                  decimals={1}
                                  suffix="%"
                                />
                              </span>
                              <span className="text-[#EAB308]">
                                CLICK {metrics.clickPct}%
                              </span>
                              <span className="text-[#EF4444]">
                                IGNORE {metrics.ignorePct}%
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2 text-[11px] text-[#787268]">
                            {sim.status === "running" || sim.status === "pending"
                              ? "Click to watch live stream..."
                              : "No summary metrics saved."}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#2B2823] pt-3 text-[11px] text-[#A8A298]">
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums-mono inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#787268]" />
                          {formatTimestamp(sim.created_at)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#787268]">
                          <Cpu className="h-3 w-3" />
                          {sim.reasoning_provider || sim.reasoning_mode}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#D6B472] transition group-hover:translate-x-0.5">
                        Inspect
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </SpotlightCard>
                </Link>
              </motion.div>
            );
          })}
        </div>
      )}
    </main>
  );
}

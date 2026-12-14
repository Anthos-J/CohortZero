"use client";

import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Brain,
  Clock,
  Eye,
  FlaskConical,
  Globe2,
  History,
  Radio,
  RefreshCw,
  Sparkles,
  Swords,
  Users,
} from "lucide-react";
import AnimatedContent from "@/components/AnimatedContent";
import BlurText from "@/components/BlurText";
import ClickSpark from "@/components/ClickSpark";
import DecryptedText from "@/components/DecryptedText";
import SpotlightCard from "@/components/SpotlightCard";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Button, buttonVariants } from "@/components/ui/button";
import { CATEGORY_OPTIONS, fetchHealthModels, fetchSimulations } from "@/lib/api";
import { playClick } from "@/lib/soundLab";
import type {
  BrandTier,
  ModelsHealthResponse,
  SimulationListItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { MiniSwarmHero } from "./MiniSwarmHero";

const CAPABILITY_TICKER = [
  "CLIP ViT-B/32 VISION SCORER",
  "XGBOOST V2 AD-NATIVE ENGINE",
  "PYMC-STYLE MINILM SSR",
  "OASIS ROUND 2 CONTAGION",
  "GEMINI 2.5 FLASH WEB GROUNDING",
  "GROQ BATCHED SHOPPER SWARMS",
  "GOD'S-EYE WHAT-IF SANDBOX",
  "K-MEANS FRICTION CLUSTERING",
];

function StepMicroVisualizer({ kind }: { kind: "intel" | "clip" | "xgb" | "ssr" }) {
  if (kind === "intel") {
    return (
      <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#2B2823] bg-[#1C1A17]">
        <span className="absolute h-5 w-5 animate-ping rounded-full bg-[#D6B472]/20" />
        <Globe2 className="relative size-4 text-[#D6B472]" />
      </div>
    );
  }
  if (kind === "clip") {
    return (
      <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#2B2823] bg-[#1C1A17]">
        <span className="pointer-events-none absolute inset-1.5 rounded-sm border border-dashed border-[#D6B472]/60" />
        <Eye className="relative size-4 text-[#F4F1EA]" />
      </div>
    );
  }
  if (kind === "xgb") {
    return (
      <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#2B2823] bg-[#1C1A17]">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3 15C7 15 8 5 17 5"
            stroke="#F4F1EA"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="11" cy="9.5" r="2.2" fill="#D6B472" />
        </svg>
      </div>
    );
  }
  return (
    <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#2B2823] bg-[#1C1A17]">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <line x1="5" y1="6" x2="15" y2="10" stroke="#D6B472" strokeWidth="1.3" />
        <line x1="5" y1="14" x2="15" y2="10" stroke="#F4F1EA" strokeWidth="1.3" strokeOpacity="0.4" />
        <circle cx="5" cy="6" r="2" fill="#F4F1EA" />
        <circle cx="5" cy="14" r="2" fill="#22C55E" />
        <circle cx="15" cy="10" r="2.3" fill="#D6B472" />
      </svg>
    </div>
  );
}

const ENGINE_CARDS = [
  {
    index: "00",
    step: "Step 0",
    kind: "intel" as const,
    title: "Vision + Web Search Analyst",
    description:
      "Inspects ad creative & copy via Gemini + Google Search grounding to auto-detect brand tier, live competitor prices, and missing trust signals (COD, returns).",
  },
  {
    index: "01",
    step: "Brain #3",
    kind: "clip" as const,
    title: "CLIP Visual Scorer (ViT-B/32)",
    description:
      "Zero-shot neural vision scoring measuring creative craft, visual clarity, and scroll-stop appeal against cluttered or low-trust ad patterns.",
  },
  {
    index: "02",
    step: "Brain #1",
    kind: "xgb" as const,
    title: "XGBoost + Budget Physics",
    description:
      "Trained tabular purchase classifier calibrated with dynamic brand familiarity and strict monthly disposable-budget constraints.",
  },
  {
    index: "03",
    step: "Brain #2",
    kind: "ssr" as const,
    title: "MiniLM SSR & OASIS Contagion",
    description:
      "PyMC Labs-inspired Semantic Similarity Rating, K-Means objection clustering, and Round 2 hot-comment peer contagion via all-MiniLM-L6-v2.",
  },
];

const TIER_STYLES: Record<BrandTier, { label: string; cls: string }> = {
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

function extractQuickMetrics(sim: SimulationListItem) {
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

  const intelSummary = summary.ai_pipeline_meta?.ad_intel_summary;
  const brandTier =
    intelSummary?.[key]?.brand_tier || intelSummary?.A?.brand_tier || null;

  return {
    buyPct: Number(((buy / total) * 100).toFixed(1)),
    clickPct: Number(((click / total) * 100).toFixed(1)),
    ignorePct: Number(((ignore / total) * 100).toFixed(1)),
    brandTier,
  };
}

function formatDateClient(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
}

export function LandingCommandCenter() {
  const [health, setHealth] = useState<ModelsHealthResponse | null>(null);
  const [healthOffline, setHealthOffline] = useState(false);

  const [recentSims, setRecentSims] = useState<SimulationListItem[]>([]);
  const [simsLoading, setSimsLoading] = useState(true);
  const [simsError, setSimsError] = useState<string | null>(null);
  const mounted = useHydrated();

  const loadRecent = useCallback(() => {
    setSimsLoading(true);
    setSimsError(null);
    fetchSimulations()
      .then((rows) => {
        setRecentSims(rows.slice(0, 3));
      })
      .catch((err) => {
        setSimsError(
          err instanceof Error ? err.message : "Unable to load recent simulations."
        );
      })
      .finally(() => {
        setSimsLoading(false);
      });
  }, []);

  useEffect(() => {
    let active = true;

    fetchHealthModels()
      .then((res) => {
        if (active) {
          setHealth(res);
          setHealthOffline(false);
        }
      })
      .catch(() => {
        if (active) {
          setHealth(null);
          setHealthOffline(true);
        }
      });

    fetchSimulations()
      .then((rows) => {
        if (active) {
          setRecentSims(rows.slice(0, 3));
        }
      })
      .catch((err) => {
        if (active) {
          setSimsError(
            err instanceof Error ? err.message : "Unable to load recent simulations."
          );
        }
      })
      .finally(() => {
        if (active) {
          setSimsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const engineBadgeText = (() => {
    if (healthOffline) return "ENGINE OFFLINE // INSPECT DIAGNOSTICS";
    if (!health) return "HYBRID ENGINE ONLINE // 3 ML BRAINS + LIVE WEB SEARCH";
    const mode = health.llm_routing?.active_mode;
    if (mode === "hybrid_cloud") {
      return "HYBRID ENGINE ONLINE // 3 ML BRAINS + LIVE WEB GROUNDING";
    }
    if (mode === "groq_only") {
      return "GROQ CLOUD ONLINE // 3 LOCAL ML BRAINS READY";
    }
    return "LOCAL ML ENGINE READY // 3 PRE-TRAINED BRAINS ACTIVE";
  })();

  return (
    <div className="min-h-[calc(100vh-3.5rem)] overflow-x-hidden text-[#F4F1EA]">
      <main className="mx-auto w-full max-w-7xl space-y-14 px-4 py-12 sm:px-6 lg:py-16">
        {/* Hero Section */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-6 lg:col-span-6">
            <Link
              href="/diagnostics"
              onClick={() => playClick()}
              className="inline-flex items-center gap-2 rounded-full border border-[#2B2823] bg-[#141311] px-3.5 py-1.5 font-mono text-[11px] font-medium tracking-wide text-[#A8A298] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition hover:border-[#D6B472]/50 hover:text-[#F4F1EA]"
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  healthOffline ? "bg-[#EF4444]" : "animate-pulse bg-[#D6B472]"
                )}
              />
              <DecryptedText
                text={engineBadgeText}
                animateOn="inViewHover"
                speed={26}
                maxIterations={6}
                sequential={true}
                scrambleColor="#D6B472"
                characters="01ABCDEFGHXYZ+/"
              />
            </Link>

            <div className="space-y-4">
              <h1 className="font-display text-5xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-6xl lg:text-[62px] lg:leading-[1.03]">
                <BlurText
                  text="Stress-test your ad before spending a"
                  trigger="load"
                  animateBy="words"
                  direction="bottom"
                  blur={8}
                  distance={22}
                  delay={55}
                  stepDuration={0.3}
                  className="inline-flex flex-wrap text-left"
                />{" "}
                <motion.span
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.35 }}
                  className="inline-block text-[#D6B472]"
                >
                  single rupee.
                </motion.span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[#A8A298]">
                CohortZero runs your ad creative, pricing, and offer guarantees
                through calibrated synthetic consumer crowds powered by{" "}
                <span className="font-semibold text-[#F4F1EA]">
                  CLIP Vision, XGBoost, PyMC-style SSR, and live competitor search
                </span>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ClickSpark
                sparkColor={["#D6B472", "#F4F1EA"]}
                sparkSize={11}
                sparkRadius={28}
                sparkCount={8}
                duration={420}
              >
                <Link
                  href="/studio/new"
                  onClick={() => playClick()}
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    "group h-11 rounded-xl bg-[#D6B472] px-6 text-sm font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
                  )}
                >
                  Launch New Simulation
                  <ArrowRight className="ml-2 h-4 w-4 text-[#14120E] transition-transform group-hover:translate-x-0.5" />
                </Link>
              </ClickSpark>

              <Link
                href="/simulations"
                onClick={() => playClick()}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "h-11 rounded-xl border-[#2B2823] bg-[#1C1A17] px-5 text-sm font-medium text-[#F4F1EA] transition hover:border-[#3D3830] hover:bg-[#221F1B]"
                )}
              >
                <History className="mr-2 h-4 w-4 text-[#A8A298]" />
                Browse Past Runs
              </Link>
            </div>

            {/* Quiet Horizontal Architectural Proof Strip */}
            <div className="tabular-nums-mono flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#2B2823] pt-5 text-xs whitespace-nowrap text-[#787268]">
              <span className="inline-flex items-center gap-1.5">
                <Brain className="h-3.5 w-3.5 shrink-0 text-[#D6B472]" />
                4-Brain Hybrid Pipeline
              </span>
              <span
                className="hidden h-3 w-px bg-[#2B2823] sm:inline-block"
                aria-hidden="true"
              />
              <span className="inline-flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                60fps Crowd Arena
              </span>
              <span
                className="hidden h-3 w-px bg-[#2B2823] sm:inline-block"
                aria-hidden="true"
              />
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#EAB308]" />
                God&rsquo;s-Eye What-If Lab
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <AnimatedContent trigger="mount" distance={16} duration={0.45}>
              <MiniSwarmHero />
            </AnimatedContent>
          </div>
        </section>

        {/* Kinetic Pipeline Capability Marquee */}
        <section
          aria-label="Hybrid Engine Capabilities"
          className="overflow-hidden rounded-xl border border-[#2B2823] bg-[#141311] py-2.5"
        >
          <div className="animate-marquee flex w-max items-center gap-6 whitespace-nowrap">
            {[...CAPABILITY_TICKER, ...CAPABILITY_TICKER].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="inline-flex items-center gap-3 font-mono text-[11px] font-medium tracking-[0.14em] text-[#A8A298]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#D6B472]" />
                <span>{item}</span>
              </span>
            ))}
          </div>
        </section>

        {/* 4-Stage Hybrid Engine Bento Grid */}
        <section className="space-y-5 pt-2">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D6B472]">
                Research Architecture
              </span>
              <h2 className="font-display mt-1 text-3xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-4xl">
                Four-Stage Hybrid Decision Engine
              </h2>
            </div>
            <Link
              href="/diagnostics"
              onClick={() => playClick()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#D6B472] hover:text-[#E4C586]"
            >
              Inspect live model weights
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {ENGINE_CARDS.map((card, i) => (
              <AnimatedContent
                key={card.step}
                trigger="scroll"
                distance={20}
                delay={i * 0.06}
                duration={0.45}
              >
                <SpotlightCard
                  theme="dark"
                  spotlightColor="#D6B472"
                  intensity={0.14}
                  borderGlow={0.55}
                  className="h-full rounded-2xl p-6 transition hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <StepMicroVisualizer kind={card.kind} />
                    <div className="text-right">
                      <span className="tabular-nums-mono block text-[11px] font-bold text-[#D6B472]">
                        {card.index}
                      </span>
                      <span className="font-mono text-[10px] text-[#787268]">
                        {card.step}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-5 text-sm font-semibold text-[#F4F1EA]">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#A8A298]">
                    {card.description}
                  </p>
                </SpotlightCard>
              </AnimatedContent>
            ))}
          </div>
        </section>

        {/* Recent Simulations Quick-Launch Section */}
        <section className="space-y-5 border-t border-[#2B2823] pt-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#787268]">
                Recent Field Runs
              </span>
              <h2 className="font-display mt-1 text-3xl font-bold tracking-[-0.03em] text-[#F4F1EA]">
                Resume Focus Group Studies
              </h2>
            </div>
            <Link
              href="/simulations"
              onClick={() => playClick()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A8A298] hover:text-[#F4F1EA]"
            >
              View full archive
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {simsError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-4 py-3 text-xs text-[#EF4444]">
              <span className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4" />
                {simsError}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={loadRecent}
                className="h-7 border-[rgba(239,68,68,0.3)] bg-[#1C1A17] text-[11px] text-[#EF4444] hover:bg-[#221F1B]"
              >
                <RefreshCw className="mr-1.5 h-3 w-3" />
                Retry
              </Button>
            </div>
          )}

          {simsLoading && (
            <div className="grid gap-4 md:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-44 animate-pulse rounded-2xl border border-[#2B2823] bg-[#141311] p-5"
                />
              ))}
            </div>
          )}

          {!simsLoading && !simsError && recentSims.length === 0 && (
            <div className="editorial-card rounded-2xl border-dashed border-[#3D3830] px-6 py-12 text-center">
              <Sparkles className="mx-auto h-7 w-7 text-[#D6B472]" />
              <h3 className="font-display mt-3 text-xl font-bold text-[#F4F1EA]">
                No simulations saved yet
              </h3>
              <p className="mt-1 text-xs text-[#A8A298]">
                Run your first synthetic market focus group to inspect audience verdicts.
              </p>
              <Link
                href="/studio/new"
                onClick={() => playClick()}
                className={cn(
                  buttonVariants({ size: "sm" }),
                  "mt-5 bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
                )}
              >
                Run Your First Ad Test
                <ArrowRight className="ml-1.5 h-3.5 w-3.5 text-[#14120E]" />
              </Link>
            </div>
          )}

          {!simsLoading && recentSims.length > 0 && (
            <div className="grid gap-4 md:grid-cols-3">
              {recentSims.map((sim, idx) => {
                const m = extractQuickMetrics(sim);
                const cat =
                  CATEGORY_OPTIONS.find((c) => c.id === sim.product_category)
                    ?.short || "General";
                const tier = m?.brandTier ? TIER_STYLES[m.brandTier] : null;
                return (
                  <AnimatedContent
                    key={sim.id}
                    trigger="scroll"
                    distance={18}
                    delay={idx * 0.07}
                    duration={0.4}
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
                                    <Swords className="mr-1 h-2.5 w-2.5" /> A/B Battle
                                  </>
                                ) : (
                                  "Single"
                                )}
                              </span>
                              {tier && (
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium",
                                    tier.cls
                                  )}
                                >
                                  {tier.label}
                                </span>
                              )}
                            </div>
                            <span className="tabular-nums-mono inline-flex items-center gap-1 text-[11px] text-[#787268]">
                              <Users className="h-3 w-3" />
                              {sim.crowd_size}
                            </span>
                          </div>

                          <h3 className="mt-3 line-clamp-2 text-sm font-semibold text-[#F4F1EA] transition group-hover:text-[#D6B472]">
                            {sim.title}
                          </h3>
                          <p className="mt-1 text-[11px] text-[#787268]">
                            {cat} · {sim.currency}
                          </p>

                          {m ? (
                            <div className="mt-4">
                              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#1C1A17]">
                                <div
                                  style={{ width: `${m.buyPct}%` }}
                                  className="bg-[#22C55E]"
                                />
                                <div
                                  style={{ width: `${m.clickPct}%` }}
                                  className="bg-[#EAB308]"
                                />
                                <div
                                  style={{ width: `${m.ignorePct}%` }}
                                  className="bg-[#EF4444]"
                                />
                              </div>
                              <div className="tabular-nums-mono mt-2 flex justify-between text-[11px] font-medium">
                                <span className="text-[#22C55E]">
                                  BUY{" "}
                                  <KineticMetric
                                    value={m.buyPct}
                                    decimals={1}
                                    suffix="%"
                                  />
                                </span>
                                <span className="text-[#EAB308]">
                                  CLICK {m.clickPct}%
                                </span>
                                <span className="text-[#EF4444]">
                                  IGNORE {m.ignorePct}%
                                </span>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-4 text-[11px] text-[#787268]">
                              Status: {sim.status}
                            </p>
                          )}
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-[#2B2823] pt-3 text-[11px] text-[#A8A298]">
                          <span className="tabular-nums-mono inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-[#787268]" />
                            {mounted
                              ? formatDateClient(sim.created_at)
                              : sim.created_at.slice(0, 10)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#D6B472] transition group-hover:translate-x-0.5">
                            Open Dossier
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </SpotlightCard>
                    </Link>
                  </AnimatedContent>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Cpu,
  Download,
  FileJson,
  FlaskConical,
  MessageSquareText,
  Plus,
  Printer,
  Radio,
  Sparkles,
  Swords,
} from "lucide-react";
import { AdIntelCard } from "@/components/arena/AdIntelCard";
import {
  DEFAULT_PIPELINE_STAGES,
  StageStepper,
} from "@/components/arena/StageStepper";
import { SwarmCanvas } from "@/components/arena/SwarmCanvas";
import { TelemetryPanel } from "@/components/arena/TelemetryPanel";
import type {
  CanvasPersonaNode,
  InfluenceArcEvent,
  MonologueFeedItem,
  StageState,
} from "@/components/arena/arenaTypes";
import { AiPipelineTab } from "@/components/dashboard/AiPipelineTab";
import { DualChatTab } from "@/components/dashboard/DualChatTab";
import { ExecutiveReportTab } from "@/components/dashboard/ExecutiveReportTab";
import { WhatIfLabTab } from "@/components/dashboard/WhatIfLabTab";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  CATEGORY_OPTIONS,
  fetchSimulationDetail,
  fetchWhatIfRuns,
  formatCurrency,
  getStreamUrl,
} from "@/lib/api";
import { playClick, playSpark } from "@/lib/soundLab";
import type {
  AdIntel,
  ClipResult,
  ClustersPayload,
  HotComment,
  SimulationDetail,
  SimulationSummary,
  SseEvent,
} from "@/lib/types";
import { cn } from "@/lib/utils";

function makeNodeKey(personaId: string, variant: "A" | "B") {
  return `${personaId}:${variant}`;
}

function LiveSwarmArenaContent() {
  const params = useParams<{ id: string }>();
  const simulationId = params?.id || "";

  const [detail, setDetail] = useState<SimulationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const [stages, setStages] = useState<StageState[]>(DEFAULT_PIPELINE_STAGES);
  const [adIntelByVariant, setAdIntelByVariant] = useState<Record<string, AdIntel>>({});
  const [clipByVariant, setClipByVariant] = useState<Record<string, ClipResult>>({});
  const [hotCommentsByVariant, setHotCommentsByVariant] = useState<
    Record<string, HotComment[]>
  >({});
  const [summary, setSummary] = useState<SimulationSummary | null>(null);
  const [clusters, setClusters] = useState<ClustersPayload | null>(null);
  const [status, setStatus] = useState<"pending" | "running" | "completed" | "failed">(
    "pending"
  );
  const [reasoningProvider, setReasoningProvider] = useState<string>("groq");

  const [nodesByKey, setNodesByKey] = useState<Record<string, CanvasPersonaNode>>({});
  const [feedItems, setFeedItems] = useState<MonologueFeedItem[]>([]);
  const [influenceArcs, setInfluenceArcs] = useState<InfluenceArcEvent[]>([]);

  const [canvasView, setCanvasView] = useState<"A" | "B" | "SPLIT">("A");
  const [telemetryVariant, setTelemetryVariant] = useState<"A" | "B">("A");
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);

  const [workspaceTab, setWorkspaceTab] = useState<
    "swarm" | "report" | "whatif" | "chat" | "pipeline"
  >("swarm");
  const [chatSubTab, setChatSubTab] = useState<"focus" | "analyst">("focus");
  const [selectedChatPersonaId, setSelectedChatPersonaId] = useState<string | null>(
    null
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [exportMenuOpen]);

  const handleDownloadJson = async () => {
    if (!detail || exportingJson) return;
    setExportingJson(true);
    playClick();
    try {
      let whatIfRuns = detail.what_if_runs || [];
      try {
        whatIfRuns = await fetchWhatIfRuns(detail.id);
      } catch {
        // fallback to existing detail runs
      }
      const bundle = {
        exported_at: new Date().toISOString(),
        simulation: detail,
        what_if_runs: whatIfRuns,
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cohortzero-${detail.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      playSpark();
      toast.success("Simulation JSON bundled", {
        description: `Downloaded cohortzero-${detail.id}.json`,
      });
    } catch {
      toast.error("Failed to export simulation JSON");
    } finally {
      setExportingJson(false);
      setExportMenuOpen(false);
    }
  };

  const handlePrintPdf = () => {
    setExportMenuOpen(false);
    playClick();
    if (workspaceTab !== "report") {
      setWorkspaceTab("report");
    }
    toast.message("Preparing print layout…");
    window.setTimeout(() => {
      window.print();
    }, 180);
  };

  const eventSourceRef = useRef<EventSource | null>(null);
  const seenFeedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!simulationId) return;

    let cancelled = false;
    seenFeedIdsRef.current = new Set();

    const hydrateCompletedSimulation = (sim: SimulationDetail) => {
      setStatus(sim.status);
      setReasoningProvider(sim.reasoning_provider || sim.reasoning_mode);
      if (sim.mode === "ab") {
        setCanvasView("SPLIT");
      } else {
        setCanvasView("A");
      }

      if (sim.status === "completed") {
        setStages(
          DEFAULT_PIPELINE_STAGES.map((st) => ({ ...st, status: "completed" }))
        );
      }

      if (sim.ad_intel?.by_variant) {
        setAdIntelByVariant(sim.ad_intel.by_variant);
      } else if (sim.ad_intel?.primary) {
        setAdIntelByVariant({ A: sim.ad_intel.primary });
      }

      if (sim.clip_results) {
        setClipByVariant(sim.clip_results);
      }
      if (sim.hot_comments?.by_variant) {
        setHotCommentsByVariant(sim.hot_comments.by_variant);
      }
      if (sim.summary) {
        setSummary(sim.summary);
      }
      if (sim.clusters) {
        setClusters(sim.clusters);
      }

      const hotIdsByVar: Record<string, Set<string>> = {};
      if (sim.hot_comments?.by_variant) {
        for (const [v, list] of Object.entries(sim.hot_comments.by_variant)) {
          hotIdsByVar[v] = new Set(list.map((h) => h.persona_id));
        }
      }

      const hydratedNodes: Record<string, CanvasPersonaNode> = {};
      const hydratedFeed: MonologueFeedItem[] = [];
      const variants: Array<"A" | "B"> = sim.mode === "ab" ? ["A", "B"] : ["A"];

      for (const persona of sim.personas || []) {
        for (const variant of variants) {
          const r1 = persona.responses.find(
            (r) => r.variant === variant && r.round === 1
          );
          const r2 = persona.responses.find(
            (r) => r.variant === variant && r.round === 2
          );
          const finalResp = r2 || r1;
          const key = makeNodeKey(persona.id, variant);

          hydratedNodes[key] = {
            key,
            persona_id: persona.id,
            variant,
            idx: persona.idx,
            name: persona.name,
            city: persona.city,
            age: persona.age,
            archetype: persona.archetype,
            network_role: persona.network_role,
            loyalty_program: persona.loyalty_program,
            display_income: persona.display_income,
            monthly_disposable_budget: persona.monthly_disposable_budget,
            status: r2 ? "r2_shifted" : r1 ? "r1_done" : "evaluating",
            verdict: finalResp?.verdict ?? null,
            from_verdict: r1?.verdict ?? null,
            changed_mind: Boolean(r2?.changed_mind),
            adjusted_prob: finalResp?.adjusted_prob ?? null,
            quant_buy_prob: r1?.quant_buy_prob ?? null,
            ssr_buy_score: r1?.ssr_buy_score ?? null,
            raw_ml_prob: r1?.raw_ml_prob ?? null,
            visual_modifier: r1?.visual_modifier ?? null,
            budget_fit_modifier: r1?.budget_fit_modifier ?? null,
            hot_score: r1?.hot_score ?? null,
            monologue: finalResp?.monologue || "",
            round1_monologue: r1?.monologue || "",
            influenced_by_persona_id: r2?.influenced_by_persona_id ?? null,
            influenced_by: r2?.influenced_by ?? null,
            is_hot_commenter: Boolean(hotIdsByVar[variant]?.has(persona.id)),
          };

          if (r2) {
            const feedId = `${persona.id}-${variant}-r2`;
            seenFeedIdsRef.current.add(feedId);
            hydratedFeed.push({
              id: feedId,
              persona_id: persona.id,
              idx: persona.idx,
              name: persona.name,
              city: persona.city,
              network_role: persona.network_role,
              variant,
              round: 2,
              verdict: r2.verdict,
              from_verdict: r1?.verdict,
              changed_mind: r2.changed_mind,
              adjusted_prob: r2.adjusted_prob,
              ssr_buy_score: r1?.ssr_buy_score ?? null,
              influenced_by: r2.influenced_by ?? null,
              monologue: r2.monologue,
            });
          } else if (r1) {
            const feedId = `${persona.id}-${variant}-r1`;
            seenFeedIdsRef.current.add(feedId);
            hydratedFeed.push({
              id: feedId,
              persona_id: persona.id,
              idx: persona.idx,
              name: persona.name,
              city: persona.city,
              network_role: persona.network_role,
              variant,
              round: 1,
              verdict: r1.verdict,
              adjusted_prob: r1.adjusted_prob,
              ssr_buy_score: r1.ssr_buy_score ?? null,
              monologue: r1.monologue,
            });
          }
        }
      }

      hydratedFeed.sort((a, b) => {
        if (a.changed_mind && !b.changed_mind) return -1;
        if (!a.changed_mind && b.changed_mind) return 1;
        return a.idx - b.idx;
      });

      setNodesByKey(hydratedNodes);
      setFeedItems(hydratedFeed);
    };

    const connectStream = (sim: SimulationDetail) => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      setIsStreaming(true);
      setStatus("running");
      setCanvasView(sim.mode === "ab" ? "SPLIT" : "A");

      const es = new EventSource(getStreamUrl(simulationId));
      eventSourceRef.current = es;

      es.onmessage = (msg) => {
        if (cancelled) return;
        let evt: SseEvent;
        try {
          evt = JSON.parse(msg.data) as SseEvent;
        } catch {
          return;
        }

        if (evt.type === "stage_update") {
          setStages((prev) =>
            prev.map((st) => {
              if (st.stage === evt.stage) {
                return { ...st, name: evt.name || st.name, status: evt.status };
              }
              if (evt.status === "running" && st.stage < evt.stage && st.status !== "completed") {
                return { ...st, status: "completed" };
              }
              return st;
            })
          );
          return;
        }

        if (evt.type === "ad_intel_ready") {
          setAdIntelByVariant(evt.by_variant || { A: evt.primary });
          return;
        }

        if (evt.type === "clip_result") {
          setClipByVariant((prev) => ({
            ...prev,
            [evt.variant]: evt,
          }));
          return;
        }

        if (evt.type === "cohort_generated") {
          const variants: Array<"A" | "B"> = sim.mode === "ab" ? ["A", "B"] : ["A"];
          setNodesByKey((prev) => {
            const next = { ...prev };
            for (const p of evt.personas) {
              for (const variant of variants) {
                const key = makeNodeKey(p.id, variant);
                if (!next[key]) {
                  next[key] = {
                    key,
                    persona_id: p.id,
                    variant,
                    idx: p.idx,
                    name: p.name,
                    city: p.city,
                    age: p.age,
                    archetype: p.archetype,
                    network_role: p.network_role,
                    loyalty_program: p.loyalty_program,
                    display_income: p.display_income,
                    monthly_disposable_budget: p.monthly_disposable_budget,
                    status: "evaluating",
                    verdict: null,
                    changed_mind: false,
                    adjusted_prob: null,
                    monologue: "",
                  };
                }
              }
            }
            return next;
          });
          return;
        }

        if (evt.type === "persona_evaluated") {
          const key = makeNodeKey(evt.persona_id, evt.variant);
          setNodesByKey((prev) => {
            const existing = prev[key];
            return {
              ...prev,
              [key]: {
                ...(existing || {
                  key,
                  persona_id: evt.persona_id,
                  variant: evt.variant,
                  idx: evt.idx,
                  name: evt.name,
                  city: evt.city,
                  age: evt.age,
                  archetype: evt.archetype,
                  network_role: evt.network_role,
                  loyalty_program: evt.loyalty_program,
                  changed_mind: false,
                }),
                status: "r1_done",
                verdict: evt.verdict,
                from_verdict: evt.verdict,
                adjusted_prob: evt.adjusted_prob,
                quant_buy_prob: evt.quant_buy_prob,
                ssr_buy_score: evt.ssr_buy_score,
                raw_ml_prob: evt.raw_ml_prob,
                visual_modifier: evt.visual_modifier,
                budget_fit_modifier: evt.budget_fit_modifier,
                hot_score: evt.hot_score,
                monologue: evt.monologue,
                round1_monologue: evt.monologue,
              },
            };
          });

          const feedId = `${evt.persona_id}-${evt.variant}-r1`;
          if (!seenFeedIdsRef.current.has(feedId)) {
            seenFeedIdsRef.current.add(feedId);
            setFeedItems((prev) => [
              {
                id: feedId,
                persona_id: evt.persona_id,
                idx: evt.idx,
                name: evt.name,
                city: evt.city,
                network_role: evt.network_role,
                variant: evt.variant,
                round: 1,
                verdict: evt.verdict,
                adjusted_prob: evt.adjusted_prob,
                ssr_buy_score: evt.ssr_buy_score,
                monologue: evt.monologue,
              },
              ...prev.slice(0, 90),
            ]);
          }
          return;
        }

        if (evt.type === "hot_comments_ready") {
          setHotCommentsByVariant((prev) => ({
            ...prev,
            [evt.variant]: evt.hot_comments,
          }));
          const hotIds = new Set(evt.hot_comments.map((h) => h.persona_id));
          setNodesByKey((prev) => {
            const next = { ...prev };
            for (const key of Object.keys(next)) {
              const node = next[key];
              if (node.variant === evt.variant && hotIds.has(node.persona_id)) {
                next[key] = { ...node, is_hot_commenter: true };
              }
            }
            return next;
          });
          return;
        }

        if (evt.type === "round_2_shift") {
          const key = makeNodeKey(evt.persona_id, evt.variant);
          setNodesByKey((prev) => {
            const existing = prev[key];
            if (!existing) return prev;
            return {
              ...prev,
              [key]: {
                ...existing,
                status: "r2_shifted",
                from_verdict: evt.from_verdict,
                verdict: evt.to_verdict,
                changed_mind: evt.changed_mind,
                adjusted_prob: evt.adjusted_prob,
                influenced_by_persona_id: evt.influenced_by_persona_id,
                influenced_by: evt.influenced_by,
                monologue: evt.monologue,
              },
            };
          });

          if (evt.influenced_by_persona_id) {
            const now = performance.now();
            setInfluenceArcs((prev) => [
              ...prev.filter((a) => now - a.createdAt < 4800),
              {
                id: `${evt.persona_id}-${evt.variant}-${now}`,
                variant: evt.variant,
                fromPersonaId: evt.influenced_by_persona_id!,
                toPersonaId: evt.persona_id,
                fromVerdict: evt.from_verdict,
                toVerdict: evt.to_verdict,
                changedMind: evt.changed_mind,
                createdAt: now,
              },
            ]);
          }

          const feedId = `${evt.persona_id}-${evt.variant}-r2`;
          if (!seenFeedIdsRef.current.has(feedId)) {
            seenFeedIdsRef.current.add(feedId);
            setFeedItems((prev) => [
              {
                id: feedId,
                persona_id: evt.persona_id,
                idx: evt.idx,
                name: evt.name,
                city: evt.city,
                network_role: "follower",
                variant: evt.variant,
                round: 2,
                verdict: evt.to_verdict,
                from_verdict: evt.from_verdict,
                changed_mind: evt.changed_mind,
                adjusted_prob: evt.adjusted_prob,
                influenced_by: evt.influenced_by,
                monologue: evt.monologue,
              },
              ...prev.slice(0, 90),
            ]);
          }
          return;
        }

        if (evt.type === "complete") {
          setStatus("completed");
          setIsStreaming(false);
          setReasoningProvider(evt.reasoning_provider || evt.reasoning_mode);
          setStages(
            DEFAULT_PIPELINE_STAGES.map((st) => ({ ...st, status: "completed" }))
          );
          if (evt.ad_intel?.by_variant) {
            setAdIntelByVariant(evt.ad_intel.by_variant);
          }
          if (evt.clip_results) {
            setClipByVariant(evt.clip_results);
          }
          if (evt.hot_comments?.by_variant) {
            setHotCommentsByVariant(evt.hot_comments.by_variant);
          }
          setSummary(evt.summary);
          setClusters(evt.clusters);
          playSpark();
          toast.success("Simulation complete", {
            description: "All cohort stages and objection clusters are ready.",
          });
          es.close();
          fetchSimulationDetail(simulationId)
            .then((latest) => {
              if (!cancelled) {
                setDetail(latest);
              }
            })
            .catch(() => {
              // Keep streamed state if refresh fails silently
            });
          return;
        }

        if (evt.type === "error") {
          setStatus("failed");
          setIsStreaming(false);
          setStreamError(evt.message || "Simulation stream encountered an error.");
          es.close();
        }
      };

      es.onerror = () => {
        if (cancelled) return;
        // Re-check DB state in case stream closed cleanly right after completion
        fetchSimulationDetail(simulationId)
          .then((latest) => {
            if (cancelled) return;
            if (latest.status === "completed") {
              setDetail(latest);
              hydrateCompletedSimulation(latest);
              setIsStreaming(false);
              es.close();
            }
          })
          .catch(() => {
            if (!cancelled) {
              setStreamError("Lost connection to live simulation stream.");
              setIsStreaming(false);
            }
          });
      };
    };

    fetchSimulationDetail(simulationId)
      .then((sim) => {
        if (cancelled) return;
        setDetail(sim);
        setLoading(false);
        if (sim.status === "completed") {
          setWorkspaceTab("report");
          hydrateCompletedSimulation(sim);
        } else if (sim.status === "failed") {
          hydrateCompletedSimulation(sim);
        } else {
          connectStream(sim);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        setLoadError(
          err instanceof Error ? err.message : "Failed to load simulation."
        );
      });

    return () => {
      cancelled = true;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [simulationId]);

  const nodes = useMemo(() => Object.values(nodesByKey), [nodesByKey]);
  const selectedNode = selectedNodeKey ? nodesByKey[selectedNodeKey] || null : null;

  const activeStage = stages.find((s) => s.status === "running");
  const activeAd =
    telemetryVariant === "B" && detail?.ad_b ? detail.ad_b : detail?.ad_a || null;
  const activeIntel = adIntelByVariant[telemetryVariant] || adIntelByVariant.A || null;
  const activeClip = clipByVariant[telemetryVariant] || clipByVariant.A || null;
  const activeHotComments =
    hotCommentsByVariant[telemetryVariant] || hotCommentsByVariant.A || [];

  const categoryLabel =
    CATEGORY_OPTIONS.find((c) => c.id === detail?.product_category)?.short ||
    "General";

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-[1440px] items-center justify-center px-4">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[#D6B472] border-t-transparent" />
          <p className="text-sm text-[#A8A298]">Initializing Live Swarm Arena...</p>
        </div>
      </main>
    );
  }

  if (loadError || !detail) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="editorial-card rounded-2xl border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.10)] p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#EF4444]" />
          <h1 className="font-display mt-3 text-2xl font-bold text-[#F4F1EA]">
            Simulation Not Found
          </h1>
          <p className="mt-1 text-sm text-[#A8A298]">
            {loadError || "Could not locate this simulation ID."}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/simulations"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
              )}
            >
              View History
            </Link>
            <Link
              href="/studio/new"
              className={cn(
                buttonVariants(),
                "bg-[#D6B472] font-semibold text-[#14120E] hover:bg-[#E4C586]"
              )}
            >
              Launch New Simulation
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="print-report-root mx-auto max-w-[1480px] space-y-4 overflow-x-hidden px-4 py-5 sm:px-6">
      {/* Top Arena Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/simulations"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#A8A298] transition hover:text-[#F4F1EA] print:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              History
            </Link>
            <span className="text-[#3D3830] print:hidden">/</span>
            <Badge
              variant="outline"
              className={
                detail.mode === "ab"
                  ? "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[10px] font-medium text-[#D6B472]"
                  : "border-[#2B2823] bg-[#1C1A17] text-[10px] font-medium text-[#A8A298]"
              }
            >
              {detail.mode === "ab" ? (
                <>
                  <Swords className="mr-1 h-3 w-3" /> A/B Battle
                </>
              ) : (
                "Single Ad Test"
              )}
            </Badge>
            <Badge
              variant="outline"
              className="border-[#2B2823] bg-[#1C1A17] text-[10px] text-[#A8A298]"
            >
              {categoryLabel} · {detail.currency} · {detail.crowd_size} Consumers
            </Badge>
            <Badge
              variant="outline"
              className="border-[#2B2823] bg-[#1C1A17] text-[10px] text-[#A8A298]"
            >
              <Cpu className="mr-1 h-3 w-3 text-[#D6B472]" />
              {reasoningProvider}
            </Badge>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-3xl">
            {detail.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {status === "completed" && (
            <div ref={exportMenuRef} className="relative">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  playClick();
                  setExportMenuOpen((prev) => !prev);
                }}
                className="border-[#2B2823] bg-[#1C1A17] text-xs font-medium text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
              >
                <Download className="mr-1.5 h-3.5 w-3.5 text-[#D6B472]" />
                Export Report
                <ChevronDown className="ml-1.5 h-3 w-3 text-[#787268]" />
              </Button>

              {exportMenuOpen && (
                <div className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-[#2B2823] bg-[#141311] p-1.5 shadow-[0_16px_40px_-8px_rgba(0,0,0,0.85)]">
                  <button
                    type="button"
                    disabled={exportingJson}
                    onClick={() => void handleDownloadJson()}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#F4F1EA] transition hover:bg-[#1C1A17] disabled:opacity-50"
                  >
                    <FileJson className="h-3.5 w-3.5 text-[#22C55E]" />
                    <div>
                      <p className="font-medium">
                        {exportingJson ? "Bundling JSON..." : "Download JSON Report"}
                      </p>
                      <p className="text-[10px] text-[#787268]">
                        Full telemetry &amp; What-If runs
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#F4F1EA] transition hover:bg-[#1C1A17]"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#D6B472]" />
                    <div>
                      <p className="font-medium">Print / Save as PDF</p>
                      <p className="text-[10px] text-[#787268]">
                        Formatted light paper layout
                      </p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}

          <Link
            href="/studio/new"
            onClick={() => playClick()}
            className={cn(
              buttonVariants({ size: "sm" }),
              "bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
            )}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New Simulation
          </Link>
        </div>
      </div>

      {/* Error Alert */}
      {streamError && (
        <div className="flex items-center gap-2 rounded-xl border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-4 py-2.5 text-xs text-[#EF4444] print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
          <span>{streamError}</span>
        </div>
      )}

      {/* Workspace Tabs Navigation */}
      <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-2 print:hidden">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
          {[
            { id: "swarm", label: "Live Swarm", icon: Radio, alwaysEnabled: true },
            {
              id: "report",
              label: "Intelligence Report",
              icon: BarChart3,
              alwaysEnabled: false,
            },
            {
              id: "whatif",
              label: "What-If Lab",
              icon: FlaskConical,
              alwaysEnabled: false,
            },
            {
              id: "chat",
              label: "Focus Group & Analyst",
              icon: MessageSquareText,
              alwaysEnabled: false,
            },
            {
              id: "pipeline",
              label: "Inspect AI Pipeline",
              icon: Activity,
              alwaysEnabled: false,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const disabled = !tab.alwaysEnabled && status !== "completed";
            const active = workspaceTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  playClick();
                  setWorkspaceTab(
                    tab.id as "swarm" | "report" | "whatif" | "chat" | "pipeline"
                  );
                }}
                className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "font-semibold text-[#F4F1EA]"
                    : disabled
                      ? "cursor-not-allowed text-[#787268]/50"
                      : "text-[#A8A298] hover:text-[#F4F1EA]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="workspace-active-tab"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                  />
                )}
                <Icon
                  className={`relative z-10 h-3.5 w-3.5 ${
                    active ? "text-[#D6B472]" : disabled ? "text-[#787268]/50" : "text-[#787268]"
                  }`}
                />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {status === "completed" && workspaceTab === "swarm" && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              playClick();
              setWorkspaceTab("report");
            }}
            className="bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
          >
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-[#14120E]" />
            Explore Full Intelligence Report
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {workspaceTab === "swarm" && (
        <>
          {/* 6-Stage Pipeline Stepper */}
          <StageStepper stages={stages} />

          {/* Step 0 Ad Intel Card */}
          <AdIntelCard
            intel={activeIntel}
            activeVariant={telemetryVariant}
            adPrice={
              activeAd
                ? activeAd.price * (1 - (activeAd.discount_percent || 0) / 100)
                : 0
            }
            currency={detail.currency}
          />

          {/* Main Split Arena (~65% Canvas / ~35% Telemetry) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(340px,1fr)]">
            {/* Center-Left Swarm Stage */}
            <div className="space-y-3">
              {/* Arena Controls & Active Ad Creative Strip */}
              <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D6B472]" />
                    <p className="truncate text-xs font-semibold text-[#F4F1EA]">
                      {activeAd?.headline || detail.title}
                    </p>
                  </div>
                  {activeAd && (
                    <p className="tabular-nums-mono mt-0.5 text-[11px] text-[#A8A298]">
                      Effective Price:{" "}
                      <span className="font-semibold text-[#F4F1EA]">
                        {formatCurrency(
                          activeAd.price * (1 - activeAd.discount_percent / 100),
                          detail.currency
                        )}
                      </span>
                      {activeAd.discount_percent > 0 && (
                        <>
                          {" "}
                          <span className="line-through text-[#787268]">
                            {formatCurrency(activeAd.price, detail.currency)}
                          </span>{" "}
                          <span className="font-medium text-[#22C55E]">
                            (-{activeAd.discount_percent}%)
                          </span>
                        </>
                      )}
                    </p>
                  )}
                </div>

                {detail.mode === "ab" && (
                  <div className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setCanvasView("SPLIT");
                      }}
                      className={`relative inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        canvasView === "SPLIT"
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {canvasView === "SPLIT" && (
                        <motion.span
                          layoutId="arena-variant-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <Columns2
                        className={`relative z-10 h-3 w-3 ${
                          canvasView === "SPLIT" ? "text-[#D6B472]" : "text-[#787268]"
                        }`}
                      />
                      <span className="relative z-10">Split A/B</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setCanvasView("A");
                        setTelemetryVariant("A");
                      }}
                      className={`relative rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        canvasView === "A" ||
                        (canvasView === "SPLIT" && telemetryVariant === "A")
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {canvasView === "A" && (
                        <motion.span
                          layoutId="arena-variant-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <span className="relative z-10">Ad A</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setCanvasView("B");
                        setTelemetryVariant("B");
                      }}
                      className={`relative rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        canvasView === "B" ||
                        (canvasView === "SPLIT" && telemetryVariant === "B")
                          ? "text-[#F4F1EA]"
                          : "text-[#A8A298] hover:text-[#F4F1EA]"
                      }`}
                    >
                      {canvasView === "B" && (
                        <motion.span
                          layoutId="arena-variant-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                        />
                      )}
                      <span className="relative z-10">Ad B</span>
                    </button>
                  </div>
                )}
              </div>

              <SwarmCanvas
                mode={detail.mode}
                variantView={canvasView}
                nodes={nodes}
                influenceArcs={influenceArcs}
                selectedNodeKey={selectedNodeKey}
                onSelectNode={(node) => {
                  setSelectedNodeKey(node ? node.key : null);
                  if (node) setTelemetryVariant(node.variant);
                }}
                isStreaming={isStreaming}
                activeStageName={activeStage?.name}
              />
            </div>

            {/* Right Telemetry Panel */}
            <TelemetryPanel
              mode={detail.mode}
              status={status}
              activeVariant={telemetryVariant}
              totalCrowd={detail.crowd_size}
              currency={detail.currency}
              nodes={nodes}
              clipResult={activeClip}
              feedItems={feedItems}
              hotComments={activeHotComments}
              summary={summary}
              clusters={clusters}
              selectedNode={selectedNode}
              onClearSelectedNode={() => setSelectedNodeKey(null)}
              onOpenReport={() => setWorkspaceTab("report")}
              onInterviewPersona={(personaId) => {
                playClick();
                setSelectedChatPersonaId(personaId);
                setChatSubTab("focus");
                setWorkspaceTab("chat");
              }}
            />
          </div>
        </>
      )}

      {workspaceTab === "report" && status === "completed" && (
        <ExecutiveReportTab
          detail={detail}
          onInterviewPersona={(personaId) => {
            playClick();
            setSelectedChatPersonaId(personaId);
            setChatSubTab("focus");
            setWorkspaceTab("chat");
          }}
          onOpenWhatIf={() => {
            playClick();
            setWorkspaceTab("whatif");
          }}
        />
      )}

      {workspaceTab === "whatif" && status === "completed" && (
        <WhatIfLabTab
          detail={detail}
          onInterviewPersona={(personaId) => {
            playClick();
            setSelectedChatPersonaId(personaId);
            setChatSubTab("focus");
            setWorkspaceTab("chat");
          }}
        />
      )}

      {workspaceTab === "chat" && status === "completed" && (
        <DualChatTab
          detail={detail}
          subTab={chatSubTab}
          onSubTabChange={setChatSubTab}
          selectedPersonaId={selectedChatPersonaId}
          onSelectPersonaId={setSelectedChatPersonaId}
        />
      )}

      {workspaceTab === "pipeline" && status === "completed" && (
        <AiPipelineTab
          detail={detail}
          onCalibrationSaved={(cal) =>
            setDetail((prev) =>
              prev
                ? {
                    ...prev,
                    actual_ctr: cal.actual_ctr,
                    actual_roas: cal.actual_roas,
                    actual_notes: cal.actual_notes,
                  }
                : prev
            )
          }
        />
      )}
    </main>
  );
}

function ArenaLoadingFallback() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-[1440px] items-center justify-center px-4">
      <div className="space-y-3 text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[#D6B472] border-t-transparent" />
        <p className="text-sm text-[#A8A298]">Initializing Live Swarm Arena...</p>
      </div>
    </main>
  );
}

export default function LiveSwarmArenaPage() {
  return (
    <Suspense fallback={<ArenaLoadingFallback />}>
      <LiveSwarmArenaContent />
    </Suspense>
  );
}

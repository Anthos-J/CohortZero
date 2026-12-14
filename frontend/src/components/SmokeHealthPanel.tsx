"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  MessageSquareCode,
  RefreshCw,
} from "lucide-react";
import DecryptedText from "@/components/DecryptedText";
import { KineticMetric } from "@/components/motion/KineticMetric";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { getFeatureDisplayName } from "@/lib/api";
import { playClick, playSpark } from "@/lib/soundLab";
import type { ModelsHealthResponse } from "@/lib/types";

export function SmokeHealthPanel() {
  const [data, setData] = useState<ModelsHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = useCallback(async (): Promise<ModelsHealthResponse> => {
    const res = await fetch("/api/health/models", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as ModelsHealthResponse;
  }, []);

  const checkHealth = useCallback(async () => {
    playClick();
    setLoading(true);
    setError(null);
    try {
      const json = await fetchHealth();
      setData(json);
      playSpark();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach FastAPI backend at /api/health/models"
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [fetchHealth]);

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((json) => {
        if (!active) return;
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to reach FastAPI backend at /api/health/models"
        );
        setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchHealth]);

  const brain1 = data?.models.brain_1_xgboost;
  const brain2 = data?.models.brain_2_objection_finder;
  const brain3 = data?.models.brain_3_visual_matcher;

  const sortedImportances = brain1
    ? Object.entries(brain1.feature_importances).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div className="w-full space-y-6">
      <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-block size-2.5 rounded-full ${
              data
                ? "bg-[#22C55E]"
                : loading
                  ? "animate-pulse bg-[#EAB308]"
                  : "bg-[#EF4444]"
            }`}
          />
          <span className="text-sm font-semibold text-[#F4F1EA]">
            {data
              ? "FastAPI Hybrid Engine Online"
              : loading
                ? "Probing FastAPI & ML Artifacts..."
                : "FastAPI Backend Offline"}
          </span>
          {data && (
            <span className="rounded-full border border-[#22C55E]/28 bg-[#22C55E]/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#22C55E]">
              {data.llm_routing
                ? data.llm_routing.active_mode === "hybrid_cloud"
                  ? "Hybrid Cloud: Gemini + Groq"
                  : data.llm_routing.active_mode === "groq_only"
                    ? "Groq Cloud"
                    : data.llm_routing.active_mode === "ollama_local"
                      ? "Ollama Local"
                      : "ML-Only Local Mode"
                : data.reasoning_mode === "llm"
                  ? "Live LLM Mode"
                  : "ML-Only Local Reasoning Mode"}
            </span>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void checkHealth()}
          disabled={loading}
          className="border-[#2B2823] bg-[#1C1A17] text-xs font-medium text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
        >
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-run Health Check
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/28 bg-[#EF4444]/12 p-4 text-sm text-[#EF4444]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Could not reach `/api/health/models`</p>
            <p className="mt-1 text-xs opacity-90">
              {error} — Ensure FastAPI is running on port 8000.
            </p>
          </div>
        </div>
      )}

      {data && brain1 && brain2 && brain3 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="grid gap-5 lg:grid-cols-12"
        >
          {/* Left: Brain #1 XGBoost */}
          <div className="lg:col-span-7">
            <div className="editorial-card h-full rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl border border-[#D6B472]/35 bg-[#D6B472]/12 text-[#D6B472]">
                    <BrainCircuit className="size-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-[#F4F1EA]">
                      <DecryptedText
                        text="Brain #1 — XGBoost Decision Predictor"
                        animateOn="hover"
                        speed={24}
                        scrambleColor="#D6B472"
                      />
                    </h2>
                    <p className="text-xs text-[#A8A298]">
                      Loaded from `synthmarket_brain.joblib` ({brain1.n_estimators} trees
                      {brain1.metrics?.roc_auc ? ` · ROC-AUC ${brain1.metrics.roc_auc.toFixed(3)}` : ""})
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-[#D6B472]/35 bg-[#D6B472]/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#D6B472]">
                    {brain1.model_version === "v2_ad_native" || !brain1.model_version
                      ? "V2 Ad-Native"
                      : brain1.model_version}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#22C55E]/28 bg-[#22C55E]/12 px-2.5 py-0.5 text-xs font-semibold text-[#22C55E]">
                    <CheckCircle2 className="size-3" />
                    Verified
                  </span>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#787268]">
                    Smoke Buy Prob
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[#22C55E]">
                    <KineticMetric
                      value={brain1.test_prediction.buy_probability_percent}
                      decimals={2}
                      suffix="%"
                    />
                  </p>
                </div>
                <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#787268]">
                    Ignore Prob
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[#EF4444]">
                    <KineticMetric
                      value={brain1.test_prediction.ignore_probability_percent}
                      decimals={2}
                      suffix="%"
                    />
                  </p>
                </div>
                <div className="col-span-2 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3 sm:col-span-1">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#787268]">
                    Features Locked
                  </p>
                  <p className="tabular-nums-mono mt-1 text-2xl font-bold text-[#F4F1EA]">
                    {brain1.feature_count ?? brain1.features.length} / {brain1.features.length || 8}
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                <div className="flex items-center justify-between text-xs text-[#A8A298]">
                  <span className="font-medium">Ad-Native Feature Importance Weights</span>
                  <span className="tabular-nums-mono text-[#787268]">
                    {brain1.loading_strategy}
                  </span>
                </div>
                {sortedImportances.map(([feat, weight]) => (
                  <div key={feat} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="truncate font-medium text-[#F4F1EA]">
                          {getFeatureDisplayName(feat)}
                        </span>
                        <span className="hidden truncate font-mono text-[10px] text-[#787268] sm:inline">
                          {feat}
                        </span>
                      </div>
                      <span className="tabular-nums-mono shrink-0 font-semibold text-[#D6B472]">
                        {(weight * 100).toFixed(1)}%
                      </span>
                    </div>
                    <Progress
                      value={Math.min(100, Math.round(weight * 250))}
                      className="w-full"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: DL Models, SQLite, LLM Routing */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <div className="editorial-card rounded-2xl p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4F1EA]">
                <Cpu className="size-4 text-[#D6B472]" />
                Deep Learning Models (Lazy Ready)
              </h3>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
                  <div className="flex items-center gap-2.5">
                    <Eye className="size-4 text-[#22C55E]" />
                    <div>
                      <p className="text-xs font-semibold text-[#F4F1EA]">
                        Brain #3 — CLIP Visual Checker
                      </p>
                      <p className="font-mono text-[11px] text-[#A8A298]">
                        {brain3.model_name}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      brain3.available
                        ? "border-[#22C55E]/28 bg-[#22C55E]/12 text-[#22C55E]"
                        : "border-[#EF4444]/28 bg-[#EF4444]/12 text-[#EF4444]"
                    }`}
                  >
                    {brain3.available ? "Ready" : "Missing"}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-[#2B2823] bg-[#1C1A17] p-3">
                  <div className="flex items-center gap-2.5">
                    <MessageSquareCode className="size-4 text-[#EAB308]" />
                    <div>
                      <p className="text-xs font-semibold text-[#F4F1EA]">
                        Brain #2 — MiniLM SSR &amp; Clustering
                      </p>
                      <p className="font-mono text-[11px] text-[#A8A298]">
                        {brain2.model_name}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      brain2.available
                        ? "border-[#22C55E]/28 bg-[#22C55E]/12 text-[#22C55E]"
                        : "border-[#EF4444]/28 bg-[#EF4444]/12 text-[#EF4444]"
                    }`}
                  >
                    {brain2.available ? "Ready" : "Missing"}
                  </span>
                </div>
              </div>
            </div>

            <div className="editorial-card rounded-2xl p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4F1EA]">
                <Database className="size-4 text-[#22C55E]" />
                SQLite Persistence Layer
              </h3>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {data.database.tables.map((table) => (
                  <span
                    key={table}
                    className="rounded-md border border-[#2B2823] bg-[#1C1A17] px-2 py-0.5 font-mono text-[11px] text-[#A8A298]"
                  >
                    {table}
                  </span>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[#2B2823] pt-3 text-xs text-[#A8A298]">
                <span className="flex items-center gap-1.5">
                  <Activity className="size-3.5 text-[#D6B472]" />
                  <span
                    className="truncate font-mono text-[11px]"
                    title={data.database.database_path}
                  >
                    {data.database.database_path}
                  </span>
                </span>
                <span className="tabular-nums-mono shrink-0 font-semibold text-[#F4F1EA]">
                  <KineticMetric value={data.database.simulation_count} decimals={0} suffix=" runs" />
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#787268]">
                <span>Read-Only ML Dir</span>
                <span className="font-mono font-medium text-[#22C55E]">
                  {data.ml_models_dir}
                </span>
              </div>
            </div>

            {data.llm_routing && (
              <div className="editorial-card rounded-2xl p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4F1EA]">
                  <BrainCircuit className="size-4 text-[#D6B472]" />
                  LLM Routing Configuration
                </h3>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
                    <span className="text-[#A8A298]">Active Mode</span>
                    <span className="font-mono font-semibold text-[#D6B472]">
                      {data.llm_routing.active_mode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
                    <span className="text-[#A8A298]">Step 0 Gemini Analyst</span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[#F4F1EA]">
                        {data.llm_routing.gemini_model}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          data.llm_routing.gemini_analyst_ready
                            ? "border-[#22C55E]/28 bg-[#22C55E]/12 text-[#22C55E]"
                            : "border-[#2B2823] bg-[#141311] text-[#787268]"
                        }`}
                      >
                        {data.llm_routing.gemini_analyst_ready ? "Ready" : "Not Set"}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2">
                    <span className="text-[#A8A298]">Crowd &amp; Chat Groq</span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[#F4F1EA]">
                        {data.llm_routing.groq_model}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          data.llm_routing.groq_crowd_ready
                            ? "border-[#22C55E]/28 bg-[#22C55E]/12 text-[#22C55E]"
                            : "border-[#2B2823] bg-[#141311] text-[#787268]"
                        }`}
                      >
                        {data.llm_routing.groq_crowd_ready ? "Ready" : "Not Set"}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}

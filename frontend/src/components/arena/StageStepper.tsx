"use client";

import React from "react";
import { motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import type { StageState } from "./arenaTypes";

export const DEFAULT_PIPELINE_STAGES: StageState[] = [
  {
    stage: 0,
    key: "ad_intel",
    name: "Step 0: Web Search & Ad Intel",
    status: "pending",
  },
  {
    stage: 1,
    key: "clip",
    name: "Brain #3: CLIP Vision Scan",
    status: "pending",
  },
  {
    stage: 2,
    key: "cohort",
    name: "Cohort & Budget Synthesis",
    status: "pending",
  },
  {
    stage: 3,
    key: "xgb_ssr",
    name: "Brain #1: XGBoost + SSR Scoring",
    status: "pending",
  },
  {
    stage: 4,
    key: "round_2",
    name: "OASIS Hot Comments & Round 2",
    status: "pending",
  },
  {
    stage: 5,
    key: "kmeans",
    name: "Brain #2: MiniLM K-Means Clustering",
    status: "pending",
  },
];

interface StageStepperProps {
  stages: StageState[];
}

export function StageStepper({ stages }: StageStepperProps) {
  const completedCount = stages.filter((s) => s.status === "completed").length;
  const progressPct = Math.round((completedCount / stages.length) * 100);

  return (
    <div className="editorial-card rounded-2xl p-3.5">
      <div className="mb-2.5 flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#D6B472]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-[#A8A298]">
            6-Stage Hybrid AI Pipeline
          </span>
        </div>
        <span className="tabular-nums-mono text-[11px] font-semibold text-[#D6B472]">
          {completedCount}/{stages.length} Complete ({progressPct}%)
        </span>
      </div>

      {/* Linear Progress Track */}
      <div className="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-[#1C1A17]">
        <motion.div
          className="h-full rounded-full bg-[#D6B472]"
          initial={false}
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {stages.map((stage) => {
          const isDone = stage.status === "completed";
          const isRunning = stage.status === "running";

          return (
            <div
              key={stage.key}
              className={`relative flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-all ${
                isDone
                  ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
                  : isRunning
                    ? "border-[rgba(214,180,114,0.42)] bg-[rgba(214,180,114,0.12)] text-[#F4F1EA]"
                    : "border-[#2B2823] bg-[#1C1A17] text-[#787268]"
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                  isDone
                    ? "bg-[#22C55E] text-[#14120E]"
                    : isRunning
                      ? "bg-[#D6B472] text-[#14120E]"
                      : "bg-[#2B2823] text-[#A8A298]"
                }`}
              >
                {isDone ? (
                  <Check className="h-3 w-3" />
                ) : isRunning ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <span className="tabular-nums-mono">{stage.stage}</span>
                )}
              </span>

              <span className="line-clamp-2 text-[11px] font-semibold leading-tight">
                {stage.name}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

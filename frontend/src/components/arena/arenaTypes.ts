import type { Verdict } from "@/lib/types";

export interface CanvasPersonaNode {
  key: string;
  persona_id: string;
  variant: "A" | "B";
  idx: number;
  name: string;
  city: string;
  age: number;
  archetype: string;
  network_role: string;
  loyalty_program: number;
  display_income?: string;
  monthly_disposable_budget?: number | null;
  status: "evaluating" | "r1_done" | "r2_shifted";
  verdict: Verdict | null;
  from_verdict?: Verdict | null;
  changed_mind: boolean;
  adjusted_prob: number | null;
  quant_buy_prob?: number | null;
  ssr_buy_score?: number | null;
  raw_ml_prob?: number | null;
  visual_modifier?: number | null;
  budget_fit_modifier?: number | null;
  hot_score?: number | null;
  monologue: string;
  round1_monologue?: string;
  influenced_by_persona_id?: string | null;
  influenced_by?: string | null;
  is_hot_commenter?: boolean;
}

export interface InfluenceArcEvent {
  id: string;
  variant: "A" | "B";
  fromPersonaId: string;
  toPersonaId: string;
  fromVerdict: Verdict;
  toVerdict: Verdict;
  changedMind: boolean;
  createdAt: number;
}

export interface MonologueFeedItem {
  id: string;
  persona_id: string;
  idx: number;
  name: string;
  city: string;
  network_role: string;
  variant: "A" | "B";
  round: 1 | 2;
  verdict: Verdict;
  from_verdict?: Verdict;
  changed_mind?: boolean;
  adjusted_prob: number;
  ssr_buy_score?: number | null;
  influenced_by?: string | null;
  monologue: string;
}

export interface StageState {
  stage: number;
  key: string;
  name: string;
  status: "pending" | "running" | "completed";
}

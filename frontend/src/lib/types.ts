export type Verdict = "BUY" | "CLICK" | "IGNORE";
export type Currency = "INR" | "USD";
export type BrandTier = "unknown" | "emerging" | "established";

export interface LlmRoutingStatus {
  gemini_analyst_ready: boolean;
  groq_crowd_ready: boolean;
  ollama_ready: boolean;
  groq_model: string;
  gemini_model: string;
  ollama_model: string | null;
  active_mode: "hybrid_cloud" | "groq_only" | "ollama_local" | "local_ml";
}

export interface ModelsHealthResponse {
  status: string;
  ml_models_dir: string;
  reasoning_mode: string;
  reasoning_provider?: string;
  llm_routing?: LlmRoutingStatus;
  database: {
    connected: boolean;
    database_path: string;
    tables: string[];
    simulation_count: number;
  };
  models: {
    brain_1_xgboost: {
      loaded: boolean;
      model_version?: string;
      version?: string;
      loading_strategy: string;
      model_type: string;
      n_estimators: number;
      feature_count?: number;
      features: string[];
      feature_importances: Record<string, number>;
      metrics?: {
        roc_auc?: number;
        log_loss?: number;
        brier_score?: number;
        positive_rate_percent?: number;
        training_rows?: number;
      };
      test_input: Record<string, number>;
      smoke_buy_prob?: number;
      smoke_ignore_prob?: number;
      test_prediction: {
        buy_probability_percent: number;
        ignore_probability_percent: number;
      };
    };
    brain_2_objection_finder: {
      path: string;
      available: boolean;
      lazy_loaded: boolean;
      model_name: string;
    };
    brain_3_visual_matcher: {
      path: string;
      available: boolean;
      lazy_loaded: boolean;
      model_name: string;
    };
  };
}

export interface CompetitorBenchmark {
  name: string;
  price_range: string;
  note: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface AdIntel {
  brand_name: string;
  brand_tier: BrandTier;
  detected_category: string;
  market_avg_price: number;
  currency: Currency;
  price_positioning: "budget" | "fair" | "premium" | "overpriced";
  competitor_benchmarks: CompetitorBenchmark[];
  detected_trust_signals: string[];
  missing_trust_signals: string[];
  analyst_summary: string;
  grounding_sources: GroundingSource[];
  source_mode: "gemini_search" | "groq_text_fallback" | "local_heuristic";
}

export interface ClipVibe {
  vibe: string;
  match_percent: number;
}

export interface ClipResult {
  variant: "A" | "B";
  analyzed: boolean;
  model: string;
  vibes: ClipVibe[];
  top_vibe: string;
  visual_modifier: number;
  visual_appeal_score?: number;
  image_url?: string | null;
  error?: string | null;
}

export interface PersonaBrief {
  id: string;
  idx: number;
  name: string;
  city: string;
  age: number;
  gender: number;
  display_income: string;
  monthly_disposable_budget?: number | null;
  loyalty_program: number;
  archetype: string;
  network_role: string;
}

export interface AgentResponseRecord {
  id?: number;
  persona_id: string;
  variant: "A" | "B";
  round: number;
  raw_ml_prob: number;
  visual_modifier: number;
  skepticism_modifier: number;
  quant_buy_prob?: number | null;
  ssr_buy_score?: number | null;
  budget_fit_modifier?: number | null;
  hot_score?: number | null;
  adjusted_prob: number;
  verdict: Verdict;
  changed_mind: boolean;
  influenced_by_persona_id?: string | null;
  influenced_by?: string | null;
  monologue: string;
  created_at?: string;
}

export interface FocusGroupMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface FocusGroupChatResponse {
  simulation_id: string;
  persona_id: string;
  reply: string;
  reasoning_mode: string;
  reasoning_provider: string;
  messages: FocusGroupMessage[];
}

export interface PersonaDetail extends PersonaBrief {
  annual_income: number;
  number_of_purchases: number;
  product_category: number;
  brand_trust_flag?: number | null;
  skepticism_bias: number;
  responses: AgentResponseRecord[];
  chat_messages?: FocusGroupMessage[];
}

export interface HotComment {
  persona_id: string;
  name: string;
  city: string;
  network_role: string;
  verdict: Verdict;
  adjusted_prob: number;
  hot_score: number;
  monologue: string;
}

export interface ObjectionCluster {
  group_id: number;
  title: string;
  fix_recommendation: string;
  count: number;
  percentage: number;
  comments: string[];
}

export interface VariantClusters {
  model_name: string;
  total_objections: number;
  num_clusters: number;
  clusters: ObjectionCluster[];
  error?: string | null;
}

export interface ClustersPayload {
  primary_variant: "A" | "B";
  by_variant: Record<string, VariantClusters>;
  clusters: ObjectionCluster[];
  model_name: string;
  total_objections: number;
}

export interface SegmentBreakdownItem {
  segment: string;
  total: number;
  buy: number;
  click: number;
  ignore: number;
  conversion_percent: number;
  ignore_percent: number;
}

export interface FunnelStep {
  stage: string;
  count: number;
  percent: number;
}

export interface HistogramBucket {
  bucket: string;
  raw_count: number;
  adjusted_count: number;
}

export interface VariantSummary {
  variant: "A" | "B";
  total_personas: number;
  buy_count: number;
  click_count: number;
  ignore_count: number;
  predicted_conversion_percent: number;
  predicted_click_rate_percent: number;
  click_only_percent: number;
  ignore_rate_percent: number;
  avg_raw_ml_prob: number;
  avg_adjusted_prob: number;
  mean_quant_prob?: number | null;
  mean_ssr_score?: number | null;
  ssr_range?: { min: number; mean: number; max: number };
  round2: {
    buy_count: number;
    click_count: number;
    ignore_count: number;
    conversion_percent: number;
    click_rate_percent: number;
    avg_adjusted_prob: number;
    changed_mind_count: number;
    shift_percent: number;
    net_conversion_delta: number;
  };
  funnel?: FunnelStep[];
  segments_by_age?: SegmentBreakdownItem[];
  segments_by_income?: SegmentBreakdownItem[];
  segments_by_gender?: SegmentBreakdownItem[];
  segments_by_familiarity?: SegmentBreakdownItem[];
  hot_comments?: HotComment[];
  xgboost_pipeline?: {
    model_version?: string;
    feature_count?: number;
    feature_importances?: Record<string, number>;
    histogram?: HistogramBucket[];
    mean_xgb_prob_percent?: number;
    mean_quant_prob_percent?: number;
    mean_budget_modifier?: number;
  };
}

export interface SimulationSummary {
  mode: "single" | "ab";
  reasoning_mode: string;
  reasoning_provider?: string;
  winner_variant: "A" | "B";
  loyalty_split?: {
    warm_1: number;
    cold_0: number;
    warm_percent: number;
  };
  variants: Record<string, VariantSummary>;
  ai_pipeline_meta?: {
    ad_intel_summary?: Record<
      string,
      {
        brand_name?: string;
        brand_tier?: BrandTier;
        price_positioning?: string;
        market_avg_price?: number;
        source_mode?: string;
      }
    >;
    clip_scores?: Record<string, ClipResult>;
    model_version?: string;
    feature_count?: number;
    xgboost_feature_importances?: Record<string, number>;
    mean_quant_prob?: number;
    mean_ssr_score?: number;
    ssr_range?: { min: number; mean: number; max: number };
    mean_budget_modifier?: number;
    blend_weights?: {
      quant_prior: number;
      ssr_minilm: number;
    };
    batch_stats?: {
      groq_calls: number;
      ollama_calls: number;
      retries: number;
      local_fallback_personas: number;
    };
    kmeans_cluster_stats?: Record<
      string,
      {
        total_objections: number;
        num_clusters: number;
        clusters: Array<{
          group_id: number;
          title: string;
          count: number;
          percentage: number;
        }>;
      }
    >;
  };
  ai_pipeline?: {
    brain_1_xgboost?: Record<
      string,
      {
        feature_importances?: Record<string, number>;
        histogram?: HistogramBucket[];
        mean_xgb_prob_percent?: number;
        mean_quant_prob_percent?: number;
        mean_budget_modifier?: number;
      }
    >;
    brain_2_minilm?: {
      model_name: string;
      by_variant?: Record<string, unknown>;
    };
    brain_3_clip?: Record<string, ClipResult>;
    ssr?: Record<
      string,
      {
        min_ssr_score: number;
        mean_ssr_score: number;
        max_ssr_score: number;
        blend_weights: { quant_prior: number; ssr_minilm: number };
      }
    >;
  };
}

export interface AdVariantConfig {
  variant: "A" | "B";
  headline: string;
  copy: string;
  price: number;
  discount_percent: number;
  competitor_context: string;
  image_url?: string | null;
}

export interface WhatIfRequestPayload {
  variant: "A" | "B";
  new_price?: number | null;
  new_discount_pct?: number | null;
  added_trust_signals: string[];
  new_headline?: string | null;
  brand_tier_override?: "auto" | "unknown" | "emerging" | "established" | null;
  shock_prompt?: string | null;
}

export interface WhatIfSummaryStats {
  total: number;
  buy_count: number;
  click_count: number;
  ignore_count: number;
  buy_pct: number;
  click_pct: number;
  ignore_pct: number;
  avg_buy_prob: number;
}

export interface WhatIfDeltas {
  buy_rate_delta: number;
  click_rate_delta: number;
  ignore_rate_delta: number;
  avg_prob_delta: number;
  net_conversions: number;
}

export interface WhatIfConvertedPersona {
  persona_id: string;
  name: string;
  city: string;
  age: number;
  archetype: string;
  old_verdict: Verdict;
  new_verdict: Verdict;
  old_prob: number;
  new_prob: number;
  monologue: string;
}

export interface WhatIfRunResult {
  what_if_id: string;
  simulation_id: string;
  variant: "A" | "B";
  request: WhatIfRequestPayload;
  before: WhatIfSummaryStats;
  after: WhatIfSummaryStats;
  deltas: WhatIfDeltas;
  converted_personas: WhatIfConvertedPersona[];
  updated_objection_clusters: VariantClusters;
  ssr_meta?: {
    min_ssr_score: number;
    mean_ssr_score: number;
    max_ssr_score: number;
  };
  provider?: string;
  created_at: string;
}

export interface ReportChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  created_at: string;
}

export interface ReportChatResponse {
  simulation_id: string;
  reply: string;
  provider: string;
  history: ReportChatMessage[];
}

export interface CalibrationPayload {
  actual_ctr?: number | null;
  actual_roas?: number | null;
  actual_notes?: string | null;
}

export interface CalibrationResponse {
  simulation_id: string;
  actual_ctr: number | null;
  actual_roas: number | null;
  actual_notes: string | null;
  predicted_ctr: number | null;
  ctr_delta: number | null;
}

export interface SimulationDetail {
  id: string;
  title: string;
  mode: "single" | "ab";
  status: "pending" | "running" | "completed" | "failed";
  product_category: number;
  age_min: number;
  age_max: number;
  gender_mix: string;
  income_tier: string;
  currency: Currency;
  skepticism: string;
  crowd_size: number;
  ad_a: AdVariantConfig;
  ad_b?: AdVariantConfig | null;
  ad_intel?: {
    primary: AdIntel;
    by_variant: Record<string, AdIntel>;
  } | null;
  brand_familiarity_override?: string | null;
  hot_comments?: {
    primary_variant: "A" | "B";
    by_variant: Record<string, HotComment[]>;
    top: HotComment[];
  } | null;
  clip_results?: Record<string, ClipResult> | null;
  summary?: SimulationSummary | null;
  clusters?: ClustersPayload | null;
  reasoning_mode: string;
  reasoning_provider?: string;
  actual_ctr?: number | null;
  actual_roas?: number | null;
  actual_notes?: string | null;
  created_at: string;
  completed_at?: string | null;
  personas: PersonaDetail[];
  what_if_runs?: WhatIfRunResult[];
  report_chat_messages?: ReportChatMessage[];
}

export interface SimulationListItem {
  id: string;
  title: string;
  mode: "single" | "ab";
  status: string;
  product_category: number;
  currency: Currency;
  skepticism: string;
  crowd_size: number;
  reasoning_mode: string;
  reasoning_provider?: string | null;
  summary?: SimulationSummary | null;
  actual_ctr?: number | null;
  actual_roas?: number | null;
  created_at: string;
  completed_at?: string | null;
}

export interface SimulationCreateResponse {
  simulation_id: string;
  title: string;
  mode: "single" | "ab";
  status: string;
  crowd_size: number;
  reasoning_mode: string;
  reasoning_provider: string;
  created_at: string;
}

export type SseEvent =
  | {
      type: "stage_update";
      stage: number;
      key: string;
      name: string;
      status: "running" | "completed";
    }
  | {
      type: "ad_intel_ready";
      primary: AdIntel;
      by_variant: Record<string, AdIntel>;
    }
  | ({
      type: "clip_result";
    } & ClipResult)
  | {
      type: "cohort_generated";
      count: number;
      brand_tier: string;
      loyalty_split: { warm_1: number; cold_0: number; warm_percent: number };
      personas: PersonaBrief[];
    }
  | {
      type: "persona_evaluated";
      persona_id: string;
      idx: number;
      name: string;
      city: string;
      age: number;
      archetype: string;
      network_role: string;
      loyalty_program: number;
      variant: "A" | "B";
      round: number;
      raw_ml_prob: number;
      visual_modifier: number;
      skepticism_modifier: number;
      quant_buy_prob: number;
      ssr_buy_score: number;
      budget_fit_modifier: number;
      hot_score: number | null;
      adjusted_prob: number;
      verdict: Verdict;
      monologue: string;
    }
  | {
      type: "hot_comments_ready";
      variant: "A" | "B";
      hot_comments: HotComment[];
    }
  | {
      type: "round_2_shift";
      persona_id: string;
      idx: number;
      name: string;
      city: string;
      variant: "A" | "B";
      from_verdict: Verdict;
      to_verdict: Verdict;
      changed_mind: boolean;
      adjusted_prob: number;
      influenced_by_persona_id: string | null;
      influenced_by: string | null;
      monologue: string;
    }
  | {
      type: "complete";
      simulation_id: string;
      status: "completed";
      reasoning_mode: string;
      reasoning_provider: string;
      winner_variant: "A" | "B";
      ad_intel: { primary: AdIntel; by_variant: Record<string, AdIntel> };
      hot_comments: {
        primary_variant: "A" | "B";
        by_variant: Record<string, HotComment[]>;
        top: HotComment[];
      };
      clip_results: Record<string, ClipResult>;
      summary: SimulationSummary;
      clusters: ClustersPayload;
      completed_at: string;
    }
  | {
      type: "error";
      simulation_id?: string;
      message: string;
    };

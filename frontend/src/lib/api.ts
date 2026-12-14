import type {
  CalibrationPayload,
  CalibrationResponse,
  Currency,
  FocusGroupChatResponse,
  ModelsHealthResponse,
  ReportChatMessage,
  ReportChatResponse,
  SimulationCreateResponse,
  SimulationDetail,
  SimulationListItem,
  WhatIfRequestPayload,
  WhatIfRunResult,
} from "./types";

export const BACKEND_SSE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export const CATEGORY_OPTIONS = [
  { id: 0, label: "Electronics & Gadgets", short: "Electronics" },
  { id: 1, label: "Fashion & Apparel", short: "Fashion" },
  { id: 2, label: "Skincare & Beauty", short: "Skincare" },
  { id: 3, label: "Fitness & Supplements", short: "Fitness" },
  { id: 4, label: "Home & Lifestyle", short: "Home & Lifestyle" },
] as const;

export const V2_FEATURE_LABELS: Record<string, string> = {
  price_to_budget_ratio: "Price-to-Budget Fit",
  brand_familiarity: "Brand Familiarity",
  trust_signals_score: "Trust Signals (COD & Returns)",
  competitor_price_ratio: "Competitor Price Benchmark",
  visual_appeal_score: "CLIP Visual Appeal",
  discount_pct: "Offer Discount %",
  age: "Shopper Age",
  product_category_code: "Product Category",
};

export function getFeatureDisplayName(key: string): string {
  return V2_FEATURE_LABELS[key] || key;
}

export function formatCurrency(amount: number, currency: Currency | string = "INR"): string {
  const curr = currency.toUpperCase() === "USD" ? "USD" : "INR";
  if (curr === "INR") {
    return `₹${Math.round(amount).toLocaleString("en-IN")}`;
  }
  return `$${amount.toLocaleString("en-US", {
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  })}`;
}

export function getMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:")) {
    return url;
  }
  return url;
}

export function getStreamUrl(simulationId: string): string {
  return `${BACKEND_SSE_URL}/api/simulations/${simulationId}/stream`;
}

function getLongApiBase(): string {
  // Call FastAPI directly in the browser to bypass Next.js's 30s rewrite proxy timeout.
  if (typeof window !== "undefined") {
    return BACKEND_SSE_URL.replace(/\/+$/, "");
  }
  return "";
}

async function parseJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  if (!res.ok) {
    let detail = `${fallbackMsg} (HTTP ${res.status})`;
    try {
      const rawText = await res.text();
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as {
            detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
            error?: string;
          };
          if (typeof parsed.detail === "string" && parsed.detail.trim()) {
            detail = parsed.detail.trim();
          } else if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
            detail = parsed.detail
              .map((d) =>
                d.loc ? `${d.loc.join(".")}: ${d.msg || "invalid"}` : d.msg || "invalid"
              )
              .join("; ");
          } else if (typeof parsed.error === "string" && parsed.error.trim()) {
            detail = parsed.error.trim();
          }
        } catch {
          const cleanText = rawText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          if (cleanText) {
            detail = `${fallbackMsg} (HTTP ${res.status}): ${cleanText.slice(0, 180)}`;
          }
        }
      }
    } catch {
      // ignore read failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function fetchHealthModels(): Promise<ModelsHealthResponse> {
  const res = await fetch("/api/health/models", { cache: "no-store" });
  return parseJsonOrThrow<ModelsHealthResponse>(res, "Health check failed");
}

export async function createSimulation(
  formData: FormData
): Promise<SimulationCreateResponse> {
  const res = await fetch("/api/simulations", {
    method: "POST",
    body: formData,
  });
  return parseJsonOrThrow<SimulationCreateResponse>(res, "Create simulation failed");
}

export async function fetchSimulations(): Promise<SimulationListItem[]> {
  const res = await fetch("/api/simulations", { cache: "no-store" });
  return parseJsonOrThrow<SimulationListItem[]>(res, "Failed to fetch simulations");
}

export async function fetchSimulationDetail(id: string): Promise<SimulationDetail> {
  const res = await fetch(`/api/simulations/${id}`, { cache: "no-store" });
  return parseJsonOrThrow<SimulationDetail>(res, "Failed to fetch simulation");
}

export async function sendPersonaChat(
  simulationId: string,
  personaId: string,
  message: string
): Promise<FocusGroupChatResponse> {
  const res = await fetch(
    `${getLongApiBase()}/api/simulations/${simulationId}/personas/${personaId}/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(90_000),
    }
  );
  return parseJsonOrThrow<FocusGroupChatResponse>(res, "Focus group chat failed");
}

export async function fetchWhatIfRuns(simulationId: string): Promise<WhatIfRunResult[]> {
  const res = await fetch(`/api/simulations/${simulationId}/what-if`, {
    cache: "no-store",
  });
  return parseJsonOrThrow<WhatIfRunResult[]>(res, "Failed to load What-If runs");
}

export async function runWhatIfExperiment(
  simulationId: string,
  payload: WhatIfRequestPayload
): Promise<WhatIfRunResult> {
  const res = await fetch(`${getLongApiBase()}/api/simulations/${simulationId}/what-if`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180_000),
  });
  return parseJsonOrThrow<WhatIfRunResult>(res, "What-If experiment failed");
}

export async function fetchReportChatHistory(
  simulationId: string
): Promise<ReportChatMessage[]> {
  const res = await fetch(`/api/simulations/${simulationId}/report-chat`, {
    cache: "no-store",
  });
  return parseJsonOrThrow<ReportChatMessage[]>(
    res,
    "Failed to load Market Analyst chat"
  );
}

export async function sendReportChatMessage(
  simulationId: string,
  message: string
): Promise<ReportChatResponse> {
  const res = await fetch(`${getLongApiBase()}/api/simulations/${simulationId}/report-chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
    signal: AbortSignal.timeout(90_000),
  });
  return parseJsonOrThrow<ReportChatResponse>(res, "Market Analyst reply failed");
}

export async function saveSimulationCalibration(
  simulationId: string,
  payload: CalibrationPayload
): Promise<CalibrationResponse> {
  const res = await fetch(`/api/simulations/${simulationId}/calibration`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<CalibrationResponse>(res, "Failed to save calibration");
}

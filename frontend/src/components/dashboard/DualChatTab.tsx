"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Bot,
  Cpu,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  fetchReportChatHistory,
  formatCurrency,
  sendPersonaChat,
  sendReportChatMessage,
} from "@/lib/api";
import { playClick, playSpark } from "@/lib/soundLab";
import type {
  FocusGroupMessage,
  PersonaDetail,
  ReportChatMessage,
  SimulationDetail,
  Verdict,
} from "@/lib/types";

interface DualChatTabProps {
  detail: SimulationDetail;
  subTab: "focus" | "analyst";
  onSubTabChange: (tab: "focus" | "analyst") => void;
  selectedPersonaId: string | null;
  onSelectPersonaId: (personaId: string) => void;
}

type CohortFilter = "all" | "BUY" | "CLICK" | "IGNORE" | "shifted";

const SHOPPER_QUICK_PROMPTS = [
  "What stopped you from buying?",
  "At what price would you buy?",
  "What did you think of the visual?",
  "Did other people's comments influence you?",
];

const ANALYST_STARTER_PROMPTS = [
  "Which demographic resisted this ad most and why?",
  "Rewrite my headline & offer to fix the #1 objection",
  "Compare our price positioning against competitors",
  "Which What-If fix should I test next for highest ROI?",
];

function verdictDotColor(verdict: Verdict | undefined) {
  if (verdict === "BUY") return "bg-[#22C55E]";
  if (verdict === "CLICK") return "bg-[#EAB308]";
  return "bg-[#EF4444]";
}

function verdictBadgeClass(verdict: Verdict | undefined) {
  if (verdict === "BUY") return "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E]";
  if (verdict === "CLICK") return "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]";
  return "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]";
}

function TypingWaveform({ label }: { label: string }) {
  return (
    <div className="flex justify-start">
      <div className="inline-flex items-center gap-2 rounded-2xl border border-[#2B2823] bg-[#1C1A17] px-3.5 py-2.5 text-xs text-[#A8A298]">
        <span className="flex items-end gap-1" aria-hidden>
          {[0, 1, 2].map((bar) => (
            <motion.span
              key={bar}
              className="w-1 rounded-full bg-[#D6B472]"
              animate={{ height: ["5px", "14px", "5px"] }}
              transition={{
                duration: 0.85,
                repeat: Infinity,
                delay: bar * 0.14,
                ease: "easeInOut",
              }}
            />
          ))}
        </span>
        <span className="text-[11px] text-[#787268]">{label}</span>
      </div>
    </div>
  );
}

function renderBoldSegments(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#F4F1EA]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAnalystMessage({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-[#F4F1EA]">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D6B472]" />
              <p>{renderBoldSegments(trimmed.slice(2))}</p>
            </div>
          );
        }
        return <p key={idx}>{renderBoldSegments(trimmed)}</p>;
      })}
    </div>
  );
}

export function DualChatTab({
  detail,
  subTab,
  onSubTabChange,
  selectedPersonaId,
  onSelectPersonaId,
}: DualChatTabProps) {
  const primaryVariant: "A" | "B" = detail.summary?.winner_variant || "A";
  const [cohortFilter, setCohortFilter] = useState<CohortFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Seed initial per-persona message histories from DB
  const [personaMessagesMap, setPersonaMessagesMap] = useState<
    Record<string, FocusGroupMessage[]>
  >(() => {
    const initial: Record<string, FocusGroupMessage[]> = {};
    for (const p of detail.personas) {
      if (p.chat_messages && p.chat_messages.length > 0) {
        initial[p.id] = p.chat_messages;
      }
    }
    return initial;
  });
  const [shopperInput, setShopperInput] = useState("");
  const [sendingShopper, setSendingShopper] = useState(false);
  const [shopperError, setShopperError] = useState<string | null>(null);

  const [reportMessages, setReportMessages] = useState<ReportChatMessage[]>(
    detail.report_chat_messages || []
  );
  const [analystInput, setAnalystInput] = useState("");
  const [sendingAnalyst, setSendingAnalyst] = useState(false);
  const [analystError, setAnalystError] = useState<string | null>(null);

  const shopperScrollRef = useRef<HTMLDivElement | null>(null);
  const analystScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchReportChatHistory(detail.id)
      .then((rows) => {
        if (active && rows.length > 0) {
          setReportMessages(rows);
        }
      })
      .catch(() => {
        // Ignore silent hydrate failure
      });
    return () => {
      active = false;
    };
  }, [detail.id]);

  const personaSummaries = useMemo(() => {
    return detail.personas.map((p) => {
      const r1 = p.responses.find(
        (r) => r.variant === primaryVariant && r.round === 1
      );
      const r2 = p.responses.find(
        (r) => r.variant === primaryVariant && r.round === 2
      );
      const finalResp = r2 || r1;
      return {
        persona: p,
        r1,
        r2,
        finalVerdict: finalResp?.verdict,
        finalProb: finalResp?.adjusted_prob ?? 0,
        changedMind: Boolean(r2?.changed_mind),
      };
    });
  }, [detail.personas, primaryVariant]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return personaSummaries.filter((item) => {
      if (cohortFilter === "shifted" && !item.changedMind) return false;
      if (
        cohortFilter !== "all" &&
        cohortFilter !== "shifted" &&
        item.finalVerdict !== cohortFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.persona.name.toLowerCase().includes(q) ||
        item.persona.city.toLowerCase().includes(q) ||
        item.persona.archetype.toLowerCase().includes(q)
      );
    });
  }, [personaSummaries, cohortFilter, searchQuery]);

  const activeEntry =
    personaSummaries.find((s) => s.persona.id === selectedPersonaId) ||
    filteredRoster[0] ||
    personaSummaries[0] ||
    null;

  const activePersona: PersonaDetail | null = activeEntry?.persona || null;
  const activeMessages = activePersona
    ? personaMessagesMap[activePersona.id] ?? activePersona.chat_messages ?? []
    : [];

  useEffect(() => {
    if (shopperScrollRef.current) {
      shopperScrollRef.current.scrollTop = shopperScrollRef.current.scrollHeight;
    }
  }, [activeMessages.length, activePersona?.id, sendingShopper]);

  useEffect(() => {
    if (analystScrollRef.current) {
      analystScrollRef.current.scrollTop = analystScrollRef.current.scrollHeight;
    }
  }, [reportMessages.length, sendingAnalyst]);

  const handleSendShopperMessage = async (msgText: string) => {
    const trimmed = msgText.trim();
    if (!trimmed || !activePersona || sendingShopper) return;
    playClick();
    setShopperError(null);
    setShopperInput("");
    setSendingShopper(true);
    try {
      const res = await sendPersonaChat(detail.id, activePersona.id, trimmed);
      setPersonaMessagesMap((prev) => ({
        ...prev,
        [activePersona.id]: res.messages,
      }));
      playSpark();
    } catch (err) {
      setShopperError(err instanceof Error ? err.message : "Failed to send message.");
      setShopperInput(trimmed);
    } finally {
      setSendingShopper(false);
    }
  };

  const handleSendAnalystMessage = async (msgText: string) => {
    const trimmed = msgText.trim();
    if (!trimmed || sendingAnalyst) return;
    playClick();
    setAnalystError(null);
    setAnalystInput("");
    setSendingAnalyst(true);
    try {
      const res = await sendReportChatMessage(detail.id, trimmed);
      setReportMessages(res.history);
      playSpark();
    } catch (err) {
      setAnalystError(
        err instanceof Error ? err.message : "Market Analyst request failed."
      );
      setAnalystInput(trimmed);
    } finally {
      setSendingAnalyst(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-mode Switcher */}
      <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3">
        <div className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
          <button
            type="button"
            onClick={() => {
              playClick();
              onSubTabChange("focus");
            }}
            className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "focus"
                ? "text-[#F4F1EA]"
                : "text-[#A8A298] hover:text-[#F4F1EA]"
            }`}
          >
            {subTab === "focus" && (
              <motion.span
                layoutId="chat-subtab-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
              />
            )}
            <Users
              className={`relative z-10 h-3.5 w-3.5 ${
                subTab === "focus" ? "text-[#D6B472]" : "text-[#787268]"
              }`}
            />
            <span className="relative z-10">1-on-1 Shopper Interview</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              onSubTabChange("analyst");
            }}
            className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "analyst"
                ? "text-[#F4F1EA]"
                : "text-[#A8A298] hover:text-[#F4F1EA]"
            }`}
          >
            {subTab === "analyst" && (
              <motion.span
                layoutId="chat-subtab-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
              />
            )}
            <Bot
              className={`relative z-10 h-3.5 w-3.5 ${
                subTab === "analyst" ? "text-[#D6B472]" : "text-[#787268]"
              }`}
            />
            <span className="relative z-10">Market Analyst (ReportAgent)</span>
          </button>
        </div>

        <p className="text-[11px] text-[#A8A298]">
          {subTab === "focus"
            ? "Interview any synthetic consumer in character about price, visuals, and trust."
            : "Strategic analyst grounded strictly in this simulation's metrics, clusters, and benchmarks."}
        </p>
      </div>

      {/* Mode 1: 1-on-1 Shopper Focus Group */}
      {subTab === "focus" && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left Searchable / Filterable Cohort Roster */}
          <div className="editorial-card flex h-[610px] flex-col rounded-2xl p-3.5 lg:col-span-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787268]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search shopper name, city, archetype..."
                className="h-9 w-full rounded-xl border border-[#2B2823] bg-[#1C1A17] pl-8.5 pr-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "BUY", label: "BUY" },
                  { id: "CLICK", label: "CLICK" },
                  { id: "IGNORE", label: "IGNORE" },
                  { id: "shifted", label: "Mind-Shifted" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    playClick();
                    setCohortFilter(f.id);
                  }}
                  className={`rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                    cohortFilter === f.id
                      ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)] font-semibold text-[#D6B472]"
                      : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:text-[#F4F1EA]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div
              data-lenis-prevent
              className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1"
            >
              {filteredRoster.map((item) => {
                const isSelected = activePersona?.id === item.persona.id;
                return (
                  <button
                    key={item.persona.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      onSelectPersonaId(item.persona.id);
                    }}
                    className={`w-full rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? "border-[#D6B472]/45 bg-[rgba(214,180,114,0.12)]"
                        : "border-[#2B2823] bg-[#100F0D] hover:border-[#3D3830] hover:bg-[#1C1A17]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${verdictDotColor(
                            item.finalVerdict
                          )}`}
                        />
                        <span className="truncate text-xs font-semibold text-[#F4F1EA]">
                          {item.persona.name}
                        </span>
                      </div>
                      <span className="tabular-nums-mono shrink-0 text-[11px] font-semibold text-[#F4F1EA]">
                        {item.finalProb.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-[#A8A298]">
                      <span className="truncate">
                        {item.persona.age} · {item.persona.city}
                      </span>
                      {item.changedMind && (
                        <Badge
                          variant="outline"
                          className="border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-1.5 py-0 text-[9px] font-medium text-[#D6B472]"
                        >
                          R2 Shift
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })}

              {filteredRoster.length === 0 && (
                <p className="py-10 text-center text-xs text-[#787268]">
                  No matching personas in cohort.
                </p>
              )}
            </div>
          </div>

          {/* Right Chat Window */}
          <div className="editorial-card flex h-[610px] flex-col overflow-hidden rounded-2xl lg:col-span-8">
            {activePersona && activeEntry ? (
              <>
                {/* Profile Header Strip */}
                <div className="border-b border-[#2B2823] bg-[#141311] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-bold text-[#F4F1EA]">
                          {activePersona.name}, {activePersona.age}
                        </h3>
                        <span className="text-xs text-[#A8A298]">
                          {activePersona.city} · {activePersona.archetype}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-medium ${verdictBadgeClass(
                            activeEntry.finalVerdict
                          )}`}
                        >
                          {activeEntry.finalVerdict} ({activeEntry.finalProb.toFixed(1)}%)
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-[#A8A298]">
                        {activePersona.loyalty_program === 1
                          ? "Warm Brand Trust"
                          : "Cold First-Time Visitor"}{" "}
                        · Disposable Budget:{" "}
                        <span className="tabular-nums-mono font-medium text-[#F4F1EA]">
                          {activePersona.monthly_disposable_budget
                            ? `${formatCurrency(
                                activePersona.monthly_disposable_budget,
                                detail.currency
                              )}/mo`
                            : activePersona.display_income}
                        </span>{" "}
                        · Quant Prob:{" "}
                        <span className="tabular-nums-mono font-medium text-[#F4F1EA]">
                          {activeEntry.r1?.quant_buy_prob !== null &&
                          activeEntry.r1?.quant_buy_prob !== undefined
                            ? `${(activeEntry.r1.quant_buy_prob * 100).toFixed(1)}%`
                            : "—"}
                        </span>{" "}
                        · SSR:{" "}
                        <span className="tabular-nums-mono font-semibold text-[#D6B472]">
                          {activeEntry.r1?.ssr_buy_score !== null &&
                          activeEntry.r1?.ssr_buy_score !== undefined
                            ? activeEntry.r1.ssr_buy_score.toFixed(1)
                            : "—"}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Original Round 1 / Round 2 Monologues */}
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    {activeEntry.r1 && (
                      <div className="rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 py-2 text-[11px]">
                        <span className="font-semibold text-[#A8A298]">
                          Round 1 ({activeEntry.r1.verdict}):
                        </span>{" "}
                        <span className="text-[#F4F1EA]">
                          &ldquo;{activeEntry.r1.monologue}&rdquo;
                        </span>
                      </div>
                    )}
                    {activeEntry.r2 && (
                      <div className="rounded-xl border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.10)] px-3 py-2 text-[11px]">
                        <span className="font-semibold text-[#D6B472]">
                          Round 2 ({activeEntry.r2.verdict}):
                        </span>{" "}
                        <span className="text-[#F4F1EA]">
                          &ldquo;{activeEntry.r2.monologue}&rdquo;
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Chat Transcript */}
                <div
                  ref={shopperScrollRef}
                  data-lenis-prevent
                  className="flex-1 space-y-3 overflow-y-auto bg-[#100F0D] p-4"
                >
                  {activeMessages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center text-center">
                      <MessageSquare className="h-8 w-8 text-[#D6B472]/85" />
                      <p className="font-display mt-2 text-lg font-bold text-[#F4F1EA]">
                        Start interviewing {activePersona.name}
                      </p>
                      <p className="mt-1 max-w-sm text-[11px] text-[#787268]">
                        Use one of the quick-ask prompts below or type a follow-up question.
                      </p>
                    </div>
                  ) : (
                    activeMessages.map((msg) => (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className={`flex gap-2.5 ${
                          msg.role === "user" ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            msg.role === "user"
                              ? "bg-[#D6B472] text-[#14120E]"
                              : "border border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]"
                          }`}
                        >
                          <div
                            className={`mb-1 flex items-center gap-1.5 text-[10px] ${
                              msg.role === "user" ? "text-[#14120E]/75" : "text-[#787268]"
                            }`}
                          >
                            {msg.role === "user" ? (
                              <>
                                <User className="h-3 w-3" />
                                <span className="font-semibold">Marketer</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3 w-3 text-[#D6B472]" />
                                <span className="font-medium text-[#A8A298]">
                                  {activePersona.name}
                                </span>
                              </>
                            )}
                          </div>
                          <p>{msg.content}</p>
                        </div>
                      </motion.div>
                    ))
                  )}
                  {sendingShopper && (
                    <TypingWaveform label={`${activePersona.name.split(" ")[0]} is typing…`} />
                  )}
                </div>

                {/* Quick-ask Chips + Composer */}
                <div className="border-t border-[#2B2823] bg-[#141311] p-3.5">
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {SHOPPER_QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        disabled={sendingShopper}
                        onClick={() => handleSendShopperMessage(qp)}
                        className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2.5 py-1 text-[11px] text-[#A8A298] transition hover:border-[#D6B472] hover:bg-[#221F1B] hover:text-[#F4F1EA] disabled:opacity-50"
                      >
                        {qp}
                      </button>
                    ))}
                  </div>

                  {shopperError && (
                    <p className="mb-2 text-[11px] font-medium text-[#EF4444]">{shopperError}</p>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendShopperMessage(shopperInput);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={shopperInput}
                      onChange={(e) => setShopperInput(e.target.value)}
                      placeholder={`Ask ${activePersona.name.split(" ")[0]} anything about this ad...`}
                      className="h-9 flex-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={sendingShopper || !shopperInput.trim()}
                      className="h-9 bg-[#D6B472] px-3.5 text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
                    >
                      {sendingShopper ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-[#787268]">
                No personas available.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: Market Analyst (ReportAgent) Chat */}
      {subTab === "analyst" && (
        <div className="editorial-card flex h-[610px] flex-col overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B2823] bg-[#141311] p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)]">
                <Bot className="h-4 w-4 text-[#D6B472]" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#F4F1EA]">
                  CohortZero Strategic Analyst (ReportAgent)
                </h3>
                <p className="text-[11px] text-[#A8A298]">
                  Anti-hallucination analyst grounded strictly in exact KPIs, K-Means clusters & What-If runs
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="border-[#2B2823] bg-[#1C1A17] text-[10px] font-medium text-[#A8A298]"
            >
              <Cpu className="mr-1 h-3 w-3 text-[#D6B472]" />
              {detail.reasoning_provider || detail.reasoning_mode}
            </Badge>
          </div>

          <div
            ref={analystScrollRef}
            data-lenis-prevent
            className="flex-1 space-y-3 overflow-y-auto bg-[#100F0D] p-4"
          >
            {reportMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Sparkles className="h-8 w-8 text-[#D6B472]" />
                <p className="font-display mt-2.5 text-lg font-bold text-[#F4F1EA]">
                  Ask ReportAgent for Campaign Diagnostics
                </p>
                <p className="mt-1 max-w-md text-xs text-[#A8A298]">
                  Every number, segment rate, and headline rewrite is anchored directly to this simulation&rsquo;s SQLite telemetry.
                </p>
              </div>
            ) : (
              reportMessages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                      msg.role === "user"
                        ? "bg-[#D6B472] text-xs font-medium text-[#14120E]"
                        : "border border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]"
                    }`}
                  >
                    <div
                      className={`mb-1.5 flex items-center justify-between gap-3 text-[10px] ${
                        msg.role === "user" ? "text-[#14120E]/75" : "text-[#787268]"
                      }`}
                    >
                      <span className="font-semibold">
                        {msg.role === "user" ? "You" : "ReportAgent"}
                      </span>
                      {msg.role === "assistant" && msg.provider && (
                        <span className="rounded border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-1.5 py-0 text-[9px] font-medium text-[#D6B472]">
                          {msg.provider}
                        </span>
                      )}
                    </div>
                    {msg.role === "user" ? (
                      <p className="text-xs leading-relaxed">{msg.content}</p>
                    ) : (
                      <FormattedAnalystMessage content={msg.content} />
                    )}
                  </div>
                </motion.div>
              ))
            )}
            {sendingAnalyst && <TypingWaveform label="ReportAgent analyzing telemetry…" />}
          </div>

          <div className="border-t border-[#2B2823] bg-[#141311] p-3.5">
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {ANALYST_STARTER_PROMPTS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  disabled={sendingAnalyst}
                  onClick={() => handleSendAnalystMessage(sp)}
                  className="rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2.5 py-1 text-[11px] text-[#A8A298] transition hover:border-[#D6B472] hover:bg-[#221F1B] hover:text-[#F4F1EA] disabled:opacity-50"
                >
                  {sp}
                </button>
              ))}
            </div>

            {analystError && (
              <p className="mb-2 text-[11px] font-medium text-[#EF4444]">{analystError}</p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendAnalystMessage(analystInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={analystInput}
                onChange={(e) => setAnalystInput(e.target.value)}
                placeholder="Ask which demographic resisted, request ad copy rewrites, or compare competitors..."
                className="h-9 flex-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] px-3 text-xs text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:ring-1 focus:ring-[#D6B472]/40 focus:outline-none"
              />
              <Button
                type="submit"
                size="sm"
                disabled={sendingAnalyst || !analystInput.trim()}
                className="h-9 bg-[#D6B472] px-4 text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
              >
                {sendingAnalyst ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

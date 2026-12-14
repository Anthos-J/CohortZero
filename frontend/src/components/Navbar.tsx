"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Command, Plus, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { openCommandMenu } from "@/components/CommandMenu";
import { fetchHealthModels } from "@/lib/api";
import { playClick, useSoundLab } from "@/lib/soundLab";
import type { ModelsHealthResponse } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function formatModeLabel(health: ModelsHealthResponse | null): string {
  const mode = health?.llm_routing?.active_mode;
  if (mode === "hybrid_cloud") return "Hybrid Cloud";
  if (mode === "groq_only") return "Groq Cloud";
  if (mode === "ollama_local") return "Ollama Local";
  if (mode === "local_ml") return "Local ML";
  if (health?.reasoning_mode === "llm") return "Live LLM";
  return "Local ML";
}

export function Navbar() {
  const pathname = usePathname();
  const [health, setHealth] = useState<ModelsHealthResponse | null>(null);
  const [probing, setProbing] = useState(true);
  const [offline, setOffline] = useState(false);
  const { enabled: soundEnabled, toggle: toggleSound } = useSoundLab();

  const probe = useCallback(() => {
    setProbing(true);
    fetchHealthModels()
      .then((res) => {
        setHealth(res);
        setOffline(false);
      })
      .catch(() => {
        setHealth(null);
        setOffline(true);
      })
      .finally(() => {
        setProbing(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    fetchHealthModels()
      .then((res) => {
        if (!active) return;
        setHealth(res);
        setOffline(false);
      })
      .catch(() => {
        if (!active) return;
        setHealth(null);
        setOffline(true);
      })
      .finally(() => {
        if (active) setProbing(false);
      });

    const interval = setInterval(() => {
      fetchHealthModels()
        .then((res) => {
          if (!active) return;
          setHealth(res);
          setOffline(false);
        })
        .catch(() => {
          if (!active) return;
          setOffline(true);
        });
    }, 30000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const navItems = [
    { href: "/", label: "Overview" },
    { href: "/simulations", label: "History" },
    { href: "/diagnostics", label: "Diagnostics" },
  ];

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  };

  const handleToggleSound = () => {
    const next = toggleSound();
    toast.success(
      next ? "Tactile Sound Lab enabled" : "Tactile Sound Lab muted"
    );
  };

  return (
    <header className="sticky top-0 z-50 border-b border-[#2B2823] bg-[#0C0B0A]/85 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            onClick={() => playClick()}
            className="group flex items-center gap-2.5"
          >
            {/* Onyx & Champagne Optical Mark */}
            <div className="flex size-8 items-center justify-center rounded-lg border border-[#2B2823] bg-[#141311] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-all group-hover:-translate-y-0.5 group-hover:border-[#3D3830]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <rect x="2" y="2" width="5" height="5" rx="1" fill="#F4F1EA" />
                <circle cx="11.5" cy="4.5" r="2.5" fill="#D6B472" />
                <rect
                  x="2"
                  y="9"
                  width="12"
                  height="5"
                  rx="1.2"
                  stroke="#D6B472"
                  strokeWidth="1.4"
                />
              </svg>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-[#F4F1EA]">
                CohortZero
              </span>
              <span className="hidden rounded border border-[#2B2823] bg-[#1C1A17] px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-[#A8A298] sm:inline-flex">
                LAB
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-1 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-0.5">
            {navItems.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => playClick()}
                  className={cn(
                    "relative inline-flex items-center rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                    active
                      ? "text-[#F4F1EA]"
                      : "text-[#A8A298] hover:text-[#F4F1EA]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="navbar-active-pill"
                      transition={{
                        type: "spring",
                        stiffness: 440,
                        damping: 34,
                      }}
                      className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311] shadow-[0_2px_8px_rgba(0,0,0,0.45)]"
                    />
                  )}
                  <span className="relative z-10 flex items-center">
                    <span>{item.label}</span>
                    {active && (
                      <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-[#D6B472]" />
                    )}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Cmd+K Command Palette Trigger */}
          <button
            type="button"
            onClick={() => {
              playClick();
              openCommandMenu();
            }}
            title="Open Command Palette (Ctrl+K / Cmd+K)"
            className="hidden h-7.5 items-center gap-1.5 rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2.5 font-mono text-[11px] font-medium text-[#787268] transition hover:border-[#3D3830] hover:bg-[#221F1B] hover:text-[#F4F1EA] sm:inline-flex"
          >
            <Command className="size-3 text-[#787268]" />
            <span>K</span>
          </button>

          {/* Optional Web Audio Sound Lab Toggle */}
          <button
            type="button"
            onClick={handleToggleSound}
            title={
              soundEnabled
                ? "Tactile Sound Lab: ON (click to mute)"
                : "Tactile Sound Lab: OFF (click to enable subtle UI audio)"
            }
            aria-label="Toggle Sound Lab"
            className={cn(
              "inline-flex h-7.5 items-center gap-1.5 rounded-lg border px-2 font-mono text-[10px] font-medium transition",
              soundEnabled
                ? "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[#D6B472]"
                : "border-[#2B2823] bg-[#1C1A17] text-[#787268] hover:border-[#3D3830] hover:text-[#F4F1EA]"
            )}
          >
            {soundEnabled ? (
              <Volume2 className="size-3.5 text-[#D6B472]" />
            ) : (
              <VolumeX className="size-3.5" />
            )}
            <span className="hidden lg:inline">
              {soundEnabled ? "SFX" : "MUTE"}
            </span>
          </button>

          <div className="hidden items-center overflow-hidden rounded-full md:inline-flex">
            <Link
              href="/diagnostics"
              onClick={() => playClick()}
              title={
                offline
                  ? "Backend unreachable — click to inspect Diagnostics"
                  : "Open Engine & ML Model Diagnostics"
              }
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors",
                health && !offline
                  ? "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] text-[#22C55E] hover:bg-[rgba(34,197,94,0.18)]"
                  : probing && !offline
                    ? "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.12)] text-[#EAB308]"
                    : "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] text-[#EF4444]"
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  health && !offline
                    ? "animate-pulse bg-[#22C55E]"
                    : probing
                      ? "animate-pulse bg-[#EAB308]"
                      : "bg-[#EF4444]"
                )}
              />
              <span className="font-mono text-[11px] font-medium">
                {offline
                  ? "Offline"
                  : probing && !health
                    ? "Probing..."
                    : formatModeLabel(health)}
              </span>
            </Link>
            {offline && (
              <button
                type="button"
                onClick={probe}
                title="Retry backend connection"
                className="ml-1.5 rounded-full border border-[rgba(239,68,68,0.3)] bg-[#1C1A17] px-2.5 py-1 text-[10px] font-semibold text-[#EF4444] hover:bg-[#221F1B]"
              >
                Retry
              </button>
            )}
          </div>

          <Link
            href="/studio/new"
            onClick={() => playClick()}
            className={cn(
              buttonVariants({ size: "sm" }),
              "h-8 rounded-lg bg-[#D6B472] px-3.5 text-xs font-semibold text-[#14120E] transition-all hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
            )}
          >
            <Plus className="mr-1.5 size-3.5 text-[#14120E]" />
            New Simulation
          </Link>
        </div>
      </div>
    </header>
  );
}

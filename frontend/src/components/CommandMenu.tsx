"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Cpu,
  History,
  Home,
  Plus,
  Search,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { fetchSimulations } from "@/lib/api";
import { playClick, useSoundLab } from "@/lib/soundLab";
import type { SimulationListItem } from "@/lib/types";

export const COMMAND_MENU_OPEN_EVENT = "cohortzero:open-command-menu";

export function openCommandMenu() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COMMAND_MENU_OPEN_EVENT));
  }
}

export function CommandMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sims, setSims] = useState<SimulationListItem[]>([]);
  const [loadingSims, setLoadingSims] = useState(false);
  const fetchedOnceRef = useRef(false);
  const { enabled: soundEnabled, toggle: toggleSound } = useSoundLab();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };

    const onOpenEvent = () => setOpen(true);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(COMMAND_MENU_OPEN_EVENT, onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(COMMAND_MENU_OPEN_EVENT, onOpenEvent);
    };
  }, []);

  useEffect(() => {
    if (!open || fetchedOnceRef.current) return;
    fetchedOnceRef.current = true;
    const id = requestAnimationFrame(() => setLoadingSims(true));
    fetchSimulations()
      .then((rows) => {
        setSims(rows.slice(0, 8));
      })
      .catch(() => {
        // Keep command navigation available even if list fetch fails
      })
      .finally(() => {
        setLoadingSims(false);
      });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const navigateTo = (href: string) => {
    playClick();
    setOpen(false);
    router.push(href);
  };

  const handleToggleSound = () => {
    const next = toggleSound();
    toast.success(
      next ? "Tactile Sound Lab enabled" : "Tactile Sound Lab muted"
    );
    setOpen(false);
  };

  const latestSim = sims[0];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmdk-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="CohortZero Command Palette"
          data-lenis-prevent
          className="fixed inset-0 z-[80] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#2B2823] bg-[#141311] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)]"
          >
            <Command label="CohortZero Command Palette" className="flex flex-col">
              <div className="flex items-center gap-2.5 border-b border-[#2B2823] px-4 py-3">
                <Search className="h-4 w-4 shrink-0 text-[#787268]" />
                <Command.Input
                  autoFocus
                  placeholder="Jump to simulations, launch a test, inspect models..."
                  className="w-full bg-transparent text-sm text-[#F4F1EA] placeholder:text-[#787268] focus:outline-none"
                />
                <kbd className="rounded border border-[#2B2823] bg-[#1C1A17] px-1.5 py-0.5 font-mono text-[10px] text-[#A8A298]">
                  ESC
                </kbd>
              </div>

              <Command.List
                data-lenis-prevent
                className="max-h-[360px] overflow-y-auto p-2 text-xs"
              >
                <Command.Empty className="py-10 text-center text-xs text-[#787268]">
                  No matching commands or simulations.
                </Command.Empty>

                <Command.Group
                  heading="Workspace Actions"
                  className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[#787268]"
                >
                  <Command.Item
                    value="new simulation create studio test"
                    onSelect={() => navigateTo("/studio/new")}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17] aria-selected:text-[#F4F1EA]"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Plus className="h-4 w-4 text-[#D6B472]" />
                      Launch New Simulation Studio
                    </span>
                    <span className="font-mono text-[10px] text-[#787268]">
                      /studio/new
                    </span>
                  </Command.Item>

                  {latestSim && (
                    <Command.Item
                      value={`latest open recent ${latestSim.title}`}
                      onSelect={() => navigateTo(`/simulations/${latestSim.id}`)}
                      className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                    >
                      <span className="flex min-w-0 items-center gap-2.5 font-medium">
                        <Sparkles className="h-4 w-4 shrink-0 text-[#D6B472]" />
                        <span className="truncate">
                          Open Latest: {latestSim.title}
                        </span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#787268]" />
                    </Command.Item>
                  )}

                  <Command.Item
                    value="overview home command center"
                    onSelect={() => navigateTo("/")}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Home className="h-4 w-4 text-[#A8A298]" />
                      Overview Command Center
                    </span>
                    <span className="font-mono text-[10px] text-[#787268]">/</span>
                  </Command.Item>

                  <Command.Item
                    value="history archive simulations list"
                    onSelect={() => navigateTo("/simulations")}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <History className="h-4 w-4 text-[#A8A298]" />
                      Browse Simulation Archive
                    </span>
                    <span className="font-mono text-[10px] text-[#787268]">
                      /simulations
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="diagnostics health models xgboost clip minilm"
                    onSelect={() => navigateTo("/diagnostics")}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Cpu className="h-4 w-4 text-[#22C55E]" />
                      Engine &amp; ML Model Diagnostics
                    </span>
                    <span className="font-mono text-[10px] text-[#787268]">
                      /diagnostics
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="toggle sound audio tactile web audio mute"
                    onSelect={handleToggleSound}
                    className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      {soundEnabled ? (
                        <Volume2 className="h-4 w-4 text-[#D6B472]" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-[#787268]" />
                      )}
                      Toggle Tactile Sound Lab
                    </span>
                    <span className="rounded border border-[#2B2823] bg-[#1C1A17] px-1.5 py-0.5 font-mono text-[10px] text-[#A8A298]">
                      {soundEnabled ? "ON" : "OFF"}
                    </span>
                  </Command.Item>
                </Command.Group>

                {(loadingSims || sims.length > 0) && (
                  <>
                    <Command.Separator className="my-1.5 h-px bg-[#2B2823]" />
                    <Command.Group
                      heading={
                        loadingSims
                          ? "Loading Saved Simulations..."
                          : "Recent Simulations"
                      }
                      className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[#787268]"
                    >
                      {sims.map((sim) => (
                        <Command.Item
                          key={sim.id}
                          value={`${sim.title} ${sim.id} ${sim.currency} ${sim.mode}`}
                          onSelect={() => navigateTo(`/simulations/${sim.id}`)}
                          className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-[#F4F1EA] transition aria-selected:bg-[#1C1A17]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {sim.mode === "ab" ? (
                              <Swords className="h-3.5 w-3.5 shrink-0 text-[#D6B472]" />
                            ) : (
                              <Activity className="h-3.5 w-3.5 shrink-0 text-[#A8A298]" />
                            )}
                            <span className="truncate font-medium">
                              {sim.title}
                            </span>
                          </div>
                          <span className="tabular-nums-mono shrink-0 text-[10px] text-[#787268]">
                            {sim.crowd_size} · {sim.currency}
                          </span>
                        </Command.Item>
                      ))}
                    </Command.Group>
                  </>
                )}
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

import Link from "next/link";
import { ArrowLeft, Cpu, Layers, Plus } from "lucide-react";
import AnimatedContent from "@/components/AnimatedContent";
import DecryptedText from "@/components/DecryptedText";
import { SmokeHealthPanel } from "@/components/SmokeHealthPanel";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function DiagnosticsPage() {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] overflow-x-hidden text-[#F4F1EA]">
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D6B472]/35 bg-[#D6B472]/12 px-3 py-1 text-xs font-semibold text-[#D6B472]">
                <Cpu className="size-3.5" />
                System Health &amp; ML Diagnostics
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2B2823] bg-[#1C1A17] px-3 py-1 font-mono text-[11px] font-medium text-[#A8A298]">
                <Layers className="size-3 text-[#D6B472]" />
                <DecryptedText
                  text="XGBoost · CLIP · MiniLM · LLM Router"
                  animateOn="inViewHover"
                  speed={26}
                  scrambleColor="#D6B472"
                />
              </span>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-4xl">
              Engine &amp; Model Readiness
            </h1>
            <p className="max-w-2xl text-sm text-[#A8A298]">
              Live runtime telemetry verifying read-only ML artifacts, SQLite
              persistence, and configured multi-provider LLM routing.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "border-[#2B2823] bg-[#1C1A17] text-xs font-medium text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
              )}
            >
              <ArrowLeft className="mr-1.5 size-3.5" />
              Command Center
            </Link>
            <Link
              href="/studio/new"
              className={cn(
                buttonVariants({ size: "sm" }),
                "bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
              )}
            >
              <Plus className="mr-1.5 size-3.5" />
              New Simulation
            </Link>
          </div>
        </div>

        <AnimatedContent trigger="mount" distance={14} duration={0.35}>
          <SmokeHealthPanel />
        </AnimatedContent>
      </main>
    </div>
  );
}

import Link from "next/link";
import { ArrowLeft, Compass, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-xl items-center justify-center px-4 py-16">
      <div className="editorial-card-elevated w-full rounded-2xl p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D6B472]/35 bg-[#D6B472]/12 text-[#D6B472]">
          <Compass className="h-6 w-6" />
        </div>

        <p className="tabular-nums-mono mt-4 text-xs font-semibold uppercase tracking-[0.18em] text-[#D6B472]">
          404 · Route Not Found
        </p>
        <h1 className="font-display mt-2 text-3xl font-bold tracking-[-0.03em] text-[#F4F1EA]">
          Simulation or page not located
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A8A298]">
          The requested URL does not exist or the simulation dossier could not be resolved.
        </p>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "border-[#2B2823] bg-[#1C1A17] text-xs font-medium text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
            )}
          >
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back to Command Center
          </Link>
          <Link
            href="/studio/new"
            className={cn(
              buttonVariants(),
              "bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
            )}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New Simulation
          </Link>
        </div>
      </div>
    </main>
  );
}

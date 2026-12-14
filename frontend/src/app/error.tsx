"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled UI error:", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-2xl items-center justify-center px-4 py-16">
      <div className="editorial-card-elevated w-full rounded-2xl p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/12 text-[#EF4444]">
          <AlertTriangle className="h-6 w-6" />
        </div>

        <h1 className="font-display mt-4 text-2xl font-bold tracking-[-0.03em] text-[#F4F1EA]">
          Something interrupted this workspace
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A8A298]">
          {error.message || "An unexpected client error interrupted rendering."}
        </p>

        {error.digest && (
          <p className="tabular-nums-mono mt-2 text-[11px] text-[#787268]">
            Error Digest: {error.digest}
          </p>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            onClick={reset}
            className="bg-[#D6B472] text-xs font-semibold text-[#14120E] hover:bg-[#E4C586]"
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Try Again
          </Button>
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "border-[#2B2823] bg-[#1C1A17] text-xs font-medium text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
            )}
          >
            <Home className="mr-1.5 h-3.5 w-3.5" />
            Back to Command Center
          </Link>
        </div>
      </div>
    </main>
  );
}

"use client";

import NumberFlow from "@number-flow/react";
import { cn } from "@/lib/utils";

interface KineticMetricProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  isolate?: boolean;
}

export function KineticMetric({
  value,
  decimals = 1,
  prefix,
  suffix,
  className,
  isolate = true,
}: KineticMetricProps) {
  const safeValue = Number.isFinite(value) ? value : 0;

  return (
    <NumberFlow
      value={safeValue}
      prefix={prefix}
      suffix={suffix}
      isolate={isolate}
      willChange
      format={{
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }}
      transformTiming={{
        duration: 540,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      }}
      className={cn("tabular-nums-mono inline-block", className)}
    />
  );
}

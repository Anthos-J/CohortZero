"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";

interface SafeAdImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function SafeAdImage({
  src,
  alt,
  className = "h-full w-full object-cover",
  fallbackLabel = "No Poster",
}: SafeAdImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#1C1A17] px-1 text-center text-[#787268]">
        <ImageOff className="h-3.5 w-3.5 opacity-75" />
        <span className="text-[9px] font-medium leading-tight">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}

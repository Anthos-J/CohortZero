"use client";

import { useRef, useState, type DragEvent } from "react";
import { ImagePlus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SafeAdImage } from "@/components/SafeAdImage";
import { Slider } from "@/components/ui/slider";
import { playClick } from "@/lib/soundLab";
import type { Currency } from "@/lib/types";
import { formatCurrency } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface AdFormVariant {
  headline: string;
  copy: string;
  price: string;
  discountPercent: number;
  competitorContext: string;
  imageFile: File | null;
  previewUrl: string | null;
}

interface AdUploaderCardProps {
  variant: "A" | "B";
  currency: Currency;
  value: AdFormVariant;
  onChange: (next: AdFormVariant) => void;
}

function discountTierLabel(pct: number): string {
  if (pct <= 0) return "Tier 0 · Full Price";
  if (pct <= 10) return "Tier 1 · Mild Promo";
  if (pct <= 20) return "Tier 2 · Standard Off";
  if (pct <= 30) return "Tier 3 · Strong Deal";
  if (pct <= 45) return "Tier 4 · Deep Discount";
  return "Tier 5 · Flash Liquidation";
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdUploaderCard({
  variant,
  currency,
  value,
  onChange,
}: AdUploaderCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFile = (file: File | null) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast.error("Unsupported file format. Please upload PNG, JPG, or WEBP.");
      return;
    }
    if (value.previewUrl) {
      URL.revokeObjectURL(value.previewUrl);
    }
    const url = URL.createObjectURL(file);
    playClick();
    toast.success(`Poster attached to Variant ${variant}`);
    onChange({ ...value, imageFile: file, previewUrl: url });
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0] || null;
    handleFile(file);
  };

  const removeImage = () => {
    if (value.previewUrl) {
      URL.revokeObjectURL(value.previewUrl);
    }
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    playClick();
    onChange({ ...value, imageFile: null, previewUrl: null });
  };

  const numericPrice = Number.parseFloat(value.price) || 0;
  const effectivePrice = numericPrice * (1 - value.discountPercent / 100);

  return (
    <div className="editorial-card rounded-2xl p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-md border font-mono text-xs font-bold",
              variant === "A"
                ? "border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] text-[#D6B472]"
                : "border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA]"
            )}
          >
            {variant}
          </span>
          <h3 className="text-sm font-semibold text-[#F4F1EA]">
            Creative Variant {variant}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#2B2823] bg-[#1C1A17] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#A8A298]">
          <Sparkles className="size-3 text-[#D6B472]" />
          Brain #3 CLIP Ready
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0] || null)}
      />

      {!value.previewUrl ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            "mb-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-all",
            dragging
              ? "border-[#D6B472] bg-[rgba(214,180,114,0.10)]"
              : "border-[#3D3830] bg-[#100F0D] hover:border-[#D6B472]/70 hover:bg-[#1C1A17]"
          )}
        >
          <div className="mb-2 flex size-10 items-center justify-center rounded-xl border border-[#2B2823] bg-[#141311] text-[#D6B472]">
            <ImagePlus className="size-5" />
          </div>
          <p className="text-xs font-semibold text-[#F4F1EA]">
            Drop ad poster here or click to upload
          </p>
          <p className="mt-1 text-[11px] text-[#787268]">
            PNG, JPG, WEBP · Analyzed by OpenAI CLIP &amp; Gemini Vision
          </p>
        </div>
      ) : (
        <div className="mb-4 overflow-hidden rounded-xl border border-[#2B2823] bg-[#100F0D]">
          <div className="relative flex h-44 w-full items-center justify-center bg-[#100F0D]">
            <SafeAdImage
              src={value.previewUrl}
              alt={`Variant ${variant} preview`}
              fallbackLabel="Poster preview unavailable"
              className="max-h-full max-w-full object-contain"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2B2823] bg-[#141311] px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-medium text-[#F4F1EA]">
                {value.imageFile?.name || "Uploaded poster"}
              </span>
              {value.imageFile && (
                <span className="shrink-0 rounded-md border border-[#2B2823] bg-[#1C1A17] px-1.5 py-0.5 font-mono text-[10px] text-[#A8A298]">
                  {formatFileSize(value.imageFile.size)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => inputRef.current?.click()}
                className="text-[#A8A298] hover:bg-[#221F1B] hover:text-[#F4F1EA]"
              >
                <RefreshCw className="mr-1 size-3" />
                Replace
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={removeImage}
                className="text-[#EF4444] hover:bg-[rgba(239,68,68,0.12)] hover:text-[#EF4444]"
              >
                <Trash2 className="mr-1 size-3" />
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Copy & Pricing Inputs */}
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor={`headline-${variant}`} className="text-xs font-semibold text-[#F4F1EA]">
            Ad Headline <span className="text-[#EF4444]">*</span>
          </Label>
          <Input
            id={`headline-${variant}`}
            value={value.headline}
            onChange={(e) => onChange({ ...value, headline: e.target.value })}
            placeholder={
              variant === "A"
                ? "e.g., Nike Tech Fleece Hoodie — Engineered for Everyday Comfort"
                : "e.g., Limited Drop: Heavyweight Fleece + Free COD"
            }
            className="h-9 border-[#2B2823] bg-[#1C1A17] text-sm text-[#F4F1EA] placeholder:text-[#787268] focus-visible:border-[#D6B472] focus-visible:ring-[#D6B472]/35 dark:bg-[#1C1A17]"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`copy-${variant}`} className="text-xs font-semibold text-[#F4F1EA]">
            Ad Copy / Caption
          </Label>
          <textarea
            id={`copy-${variant}`}
            rows={2}
            value={value.copy}
            onChange={(e) => onChange({ ...value, copy: e.target.value })}
            placeholder="Primary feed copy, trust guarantees (COD, 7-day returns), key specs..."
            className="w-full rounded-lg border border-[#2B2823] bg-[#1C1A17] px-3 py-2 text-sm text-[#F4F1EA] placeholder:text-[#787268] focus:border-[#D6B472] focus:outline-none focus:ring-1 focus:ring-[#D6B472]/40"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor={`price-${variant}`} className="text-xs font-semibold text-[#F4F1EA]">
                Product Price ({currency === "INR" ? "₹" : "$"})
              </Label>
              <span className="tabular-nums-mono text-[11px] font-semibold text-[#22C55E]">
                Net: {formatCurrency(effectivePrice, currency)}
              </span>
            </div>
            <Input
              id={`price-${variant}`}
              type="number"
              min={1}
              step="any"
              value={value.price}
              onChange={(e) => onChange({ ...value, price: e.target.value })}
              className="tabular-nums-mono h-9 border-[#2B2823] bg-[#1C1A17] text-sm text-[#F4F1EA] focus-visible:border-[#D6B472] focus-visible:ring-[#D6B472]/35 dark:bg-[#1C1A17]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-[#F4F1EA]">Discount Offer</Label>
              <span className="tabular-nums-mono text-xs font-bold text-[#D6B472]">
                {value.discountPercent}% OFF
              </span>
            </div>
            <Slider
              min={0}
              max={60}
              step={1}
              value={[value.discountPercent]}
              onValueChange={(nextVal) => {
                const v = Array.isArray(nextVal) ? nextVal[0] : nextVal;
                onChange({ ...value, discountPercent: Number(v ?? 0) });
              }}
            />
            <p className="font-mono text-[10px] text-[#787268]">
              {discountTierLabel(value.discountPercent)}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`comp-${variant}`} className="text-xs font-semibold text-[#F4F1EA]">
            Competitor Baseline Note{" "}
            <span className="font-normal text-[#787268]">(optional)</span>
          </Label>
          <Input
            id={`comp-${variant}`}
            value={value.competitorContext}
            onChange={(e) =>
              onChange({ ...value, competitorContext: e.target.value })
            }
            placeholder="e.g., Zara & H&M fleece hoodies range ₹2,499–₹2,999"
            className="h-9 border-[#2B2823] bg-[#1C1A17] text-sm text-[#F4F1EA] placeholder:text-[#787268] focus-visible:border-[#D6B472] focus-visible:ring-[#D6B472]/35 dark:bg-[#1C1A17]"
          />
        </div>
      </div>
    </div>
  );
}

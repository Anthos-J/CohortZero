"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  Flame,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Swords,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import ClickSpark from "@/components/ClickSpark";
import DecryptedText from "@/components/DecryptedText";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { CATEGORY_OPTIONS, createSimulation } from "@/lib/api";
import { playClick, playShock } from "@/lib/soundLab";
import type { Currency } from "@/lib/types";
import {
  AdUploaderCard,
  type AdFormVariant,
} from "@/components/studio/AdUploaderCard";
import { MarketSandboxPreview } from "@/components/studio/MarketSandboxPreview";
import { cn } from "@/lib/utils";

const GENDER_OPTIONS = [
  { id: "balanced", label: "All / Balanced" },
  { id: "female_skew", label: "Female-Skewed" },
  { id: "male_skew", label: "Male-Skewed" },
] as const;

const INCOME_OPTIONS = [
  {
    id: "budget",
    label: "Budget-Conscious",
    inr: "₹3.6L – ₹7.5L/yr",
    usd: "$24K – $52K/yr",
  },
  {
    id: "middle",
    label: "Middle Class",
    inr: "₹7.8L – ₹18.5L/yr",
    usd: "$54K – $98K/yr",
  },
  {
    id: "affluent",
    label: "Affluent / Tier-1",
    inr: "₹19L – ₹44L/yr",
    usd: "$102K – $150K/yr",
  },
  {
    id: "mixed",
    label: "All Tiers",
    inr: "Stratified Mix",
    usd: "Stratified Mix",
  },
] as const;

const SKEPTICISM_OPTIONS = [
  { id: "low", label: "Early Adopters", hint: "+8% open-minded" },
  { id: "realistic", label: "Realistic Market", hint: "Default calibrated" },
  { id: "brutal", label: "Brutally Skeptical", hint: "-15% harsh filter" },
] as const;

const BRAND_FAMILIARITY_OPTIONS = [
  { id: "auto", label: "Auto-Detect via Web Search", sub: "Step 0 Ad Analyst" },
  { id: "unknown", label: "Unknown New Brand", sub: "10% warm buyers" },
  { id: "emerging", label: "Emerging D2C", sub: "35% warm buyers" },
  { id: "established", label: "Established Tier-1", sub: "75% warm buyers" },
] as const;

const CROWD_SIZE_OPTIONS = [
  { size: 25, label: "Fast Smoke" },
  { size: 75, label: "Standard Cohort" },
  { size: 150, label: "Deep Swarm" },
] as const;

function emptyVariant(defaultPrice: string): AdFormVariant {
  return {
    headline: "",
    copy: "",
    price: defaultPrice,
    discountPercent: 15,
    competitorContext: "",
    imageFile: null,
    previewUrl: null,
  };
}

export default function NewSimulationPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);

  const [productCategory, setProductCategory] = useState<number>(0);
  const [ageRange, setAgeRange] = useState<[number, number]>([20, 45]);
  const [genderMix, setGenderMix] = useState<string>("balanced");
  const [currency, setCurrency] = useState<Currency>("INR");
  const [incomeTier, setIncomeTier] = useState<string>("mixed");
  const [skepticism, setSkepticism] = useState<string>("realistic");
  const [brandFamiliarity, setBrandFamiliarity] = useState<string>("auto");
  const [crowdSize, setCrowdSize] = useState<number>(75);

  const [mode, setMode] = useState<"single" | "ab">("single");
  const [adA, setAdA] = useState<AdFormVariant>(() => emptyVariant("1999"));
  const [adB, setAdB] = useState<AdFormVariant>(() => emptyVariant("1999"));

  const [activePreset, setActivePreset] = useState<
    "nike" | "d2c" | "skincare_ab" | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presetNotice, setPresetNotice] = useState<string | null>(null);

  const handleCurrencyToggle = (nextCurrency: Currency) => {
    if (nextCurrency === currency) return;
    playClick();
    setCurrency(nextCurrency);
    if (nextCurrency === "USD") {
      if (adA.price === "1999" || adA.price === "4995") {
        setAdA((prev) => ({ ...prev, price: "49" }));
      }
      if (adB.price === "1999" || adB.price === "4995") {
        setAdB((prev) => ({ ...prev, price: "49" }));
      }
    } else {
      if (adA.price === "49") {
        setAdA((prev) => ({ ...prev, price: "1999" }));
      }
      if (adB.price === "49") {
        setAdB((prev) => ({ ...prev, price: "1999" }));
      }
    }
  };

  const applyDemoPreset = (presetId: "nike" | "d2c" | "skincare_ab") => {
    playClick();
    setError(null);
    setActivePreset(presetId);
    setCurrency("INR");
    setIncomeTier("mixed");
    setSkepticism("realistic");
    setCrowdSize(25);

    let msg = "";
    if (presetId === "nike") {
      setProductCategory(1);
      setBrandFamiliarity("auto");
      setAgeRange([20, 45]);
      setMode("single");
      setAdA((prev) => ({
        ...prev,
        headline: "Nike Tech Fleece Hoodie — Engineered for Everyday Comfort",
        copy: "Heavyweight fleece silhouette built for cold mornings. Limited winter drop now live.",
        price: "4995",
        discountPercent: 0,
        competitorContext: "Zara and H&M fleece hoodies sell around ₹2,499–₹2,999",
      }));
      msg = "Nike Sweatshirt preset loaded — drop an ad poster or launch directly";
    } else if (presetId === "d2c") {
      setProductCategory(1);
      setBrandFamiliarity("unknown");
      setAgeRange([18, 32]);
      setMode("single");
      setAdA((prev) => ({
        ...prev,
        headline: "Drop 01: 280 GSM Oversized Graphic Tee",
        copy: "Heavyweight 100% combed cotton streetwear tee. Flat 15% launch offer — Free Shipping & Cash on Delivery available.",
        price: "1299",
        discountPercent: 15,
        competitorContext: "Souled Store & Bonkers Corner tees range ₹899–₹1,299",
      }));
      msg = "New D2C Streetwear preset loaded — drop an ad poster or launch directly";
    } else {
      setProductCategory(2);
      setBrandFamiliarity("auto");
      setAgeRange([20, 40]);
      setMode("ab");
      setAdA((prev) => ({
        ...prev,
        headline: "Lumiere Peptide Glow Serum — Clinical Luxury Ritual",
        copy: "Concentrated multi-peptide radiance elixir crafted for luminous glass skin.",
        price: "1499",
        discountPercent: 0,
        competitorContext: "Minimalist, Dot & Key, and Ordinary serums range ₹599–₹1,299",
      }));
      setAdB((prev) => ({
        ...prev,
        headline: "Lumiere Peptide Serum — 20% Off + 7-Day Returns & COD",
        copy: "Dermatologist-tested multi-peptide formula. Flat 20% launch savings with 7-day easy returns & Cash on Delivery.",
        price: "1199",
        discountPercent: 20,
        competitorContext: "Minimalist, Dot & Key, and Ordinary serums range ₹599–₹1,299",
      }));
      msg = "Skincare A/B Battle preset loaded — drop ad poster(s) or launch directly";
    }
    setPresetNotice(msg);
    toast.success(msg);
    setStep(2);
  };

  const handleSubmit = async () => {
    setError(null);
    if (!adA.headline.trim()) {
      setError("Please enter a headline for Creative Variant A.");
      setStep(2);
      return;
    }
    if (mode === "ab" && !adB.headline.trim()) {
      setError("Please enter a headline for Creative Variant B in A/B Battle mode.");
      setStep(2);
      return;
    }

    const priceA = Number.parseFloat(adA.price);
    if (!Number.isFinite(priceA) || priceA <= 0) {
      setError("Variant A product price must be greater than zero.");
      setStep(2);
      return;
    }

    playShock();
    const fd = new FormData();
    fd.append("mode", mode);
    fd.append("product_category", String(productCategory));
    fd.append("age_min", String(ageRange[0]));
    fd.append("age_max", String(ageRange[1]));
    fd.append("gender_mix", genderMix);
    fd.append("income_tier", incomeTier);
    fd.append("currency", currency);
    fd.append("skepticism", skepticism);
    fd.append("crowd_size", String(crowdSize));
    fd.append("brand_familiarity_override", brandFamiliarity);

    fd.append("ad_a_headline", adA.headline.trim());
    fd.append("ad_a_copy", adA.copy.trim());
    fd.append("ad_a_price", String(priceA));
    fd.append("ad_a_discount_percent", String(adA.discountPercent));
    fd.append("ad_a_competitor_context", adA.competitorContext.trim());
    if (adA.imageFile) {
      fd.append("ad_a_image", adA.imageFile);
    }

    if (mode === "ab") {
      const priceB = Number.parseFloat(adB.price) || priceA;
      fd.append("ad_b_headline", adB.headline.trim());
      fd.append("ad_b_copy", adB.copy.trim());
      fd.append("ad_b_price", String(priceB));
      fd.append("ad_b_discount_percent", String(adB.discountPercent));
      fd.append("ad_b_competitor_context", adB.competitorContext.trim());
      if (adB.imageFile) {
        fd.append("ad_b_image", adB.imageFile);
      }
    }

    setSubmitting(true);
    try {
      const created = await createSimulation(fd);
      toast.success("Simulation cohort initialized — opening Swarm Arena");
      router.push(`/simulations/${created.simulation_id}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to launch simulation.";
      setError(msg);
      toast.error(msg);
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-8 sm:px-6">
      {/* Studio Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(214,180,114,0.32)] bg-[rgba(214,180,114,0.12)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#D6B472]">
              <Sparkles className="size-3" />
              <DecryptedText
                text="SIMULATION CONSOLE"
                animateOn="hover"
                speed={28}
                scrambleColor="#D6B472"
              />
            </span>
            <span className="font-mono text-xs text-[#787268]">
              Step {step} of 2
            </span>
          </div>
          <h1 className="font-display mt-2 text-4xl font-bold tracking-[-0.03em] text-[#F4F1EA] sm:text-5xl">
            Configure Market Simulation
          </h1>
        </div>
      </div>

      {/* Quick-Fill Demo Presets Bar */}
      <div className="mb-6 rounded-2xl border border-[#2B2823] bg-[#1C1A17] p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-[#A8A298]">
              <Flame className="size-3.5 text-[#D6B472]" />
              Quick-Fill Demo Presets:
            </span>
            {(
              [
                { id: "nike", label: "Nike Sweatshirt Stress Test" },
                { id: "d2c", label: "New D2C Streetwear Launch" },
                { id: "skincare_ab", label: "Skincare A/B Offer Battle" },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyDemoPreset(preset.id)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                  activePreset === preset.id
                    ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)] font-semibold text-[#D6B472]"
                    : "border-[#2B2823] bg-[#141311] text-[#A8A298] hover:border-[#3D3830] hover:bg-[#221F1B] hover:text-[#F4F1EA]"
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {presetNotice && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.12)] px-2.5 py-0.5 text-[11px] font-medium text-[#22C55E]">
              <Check className="size-3" />
              {presetNotice}
            </span>
          )}
        </div>
      </div>

      {/* Step Indicator Pills with Spring Sliding Focus */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            playClick();
            setStep(1);
          }}
          className={cn(
            "relative flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-all",
            step === 1
              ? "border-[rgba(214,180,114,0.32)] bg-[#141311] text-[#F4F1EA]"
              : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:border-[#3D3830] hover:text-[#F4F1EA]"
          )}
        >
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full font-mono text-[11px]",
              step > 1
                ? "bg-[rgba(34,197,94,0.12)] text-[#22C55E]"
                : step === 1
                  ? "bg-[rgba(214,180,114,0.16)] font-bold text-[#D6B472]"
                  : "bg-[#2B2823] text-[#A8A298]"
            )}
          >
            {step > 1 ? <Check className="size-3" /> : "1"}
          </span>
          Synthetic Audience Builder
        </button>

        <div className="h-px w-6 bg-[#2B2823]" />

        <button
          type="button"
          onClick={() => {
            playClick();
            setStep(2);
          }}
          className={cn(
            "relative flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-all",
            step === 2
              ? "border-[rgba(214,180,114,0.32)] bg-[#141311] text-[#F4F1EA]"
              : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:border-[#3D3830] hover:text-[#F4F1EA]"
          )}
        >
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full font-mono text-[11px]",
              step === 2
                ? "bg-[rgba(214,180,114,0.16)] font-bold text-[#D6B472]"
                : "bg-[#2B2823] text-[#A8A298]"
            )}
          >
            2
          </span>
          Ad Stimulus Uploader
        </button>
      </div>

      {error && (
        <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.12)] px-4 py-3 text-sm text-[#EF4444]">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Split Screen Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AnimatePresence mode="wait">
            {step === 1 ? (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.2 }}
                className="editorial-card space-y-6 rounded-2xl p-6"
              >
                {/* Product Category */}
                <div className="space-y-2.5">
                  <Label className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F1EA]">
                    <SlidersHorizontal className="size-3.5 text-[#D6B472]" />
                    Product Category
                  </Label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {CATEGORY_OPTIONS.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          setProductCategory(cat.id);
                        }}
                        className={cn(
                          "rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-all",
                          productCategory === cat.id
                            ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)] font-semibold text-[#D6B472]"
                            : "border-[#2B2823] bg-[#1C1A17] text-[#A8A298] hover:border-[#3D3830] hover:bg-[#221F1B] hover:text-[#F4F1EA]"
                        )}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Age Range & Gender Mix */}
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-3 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-4">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold text-[#F4F1EA]">
                        Target Age Range
                      </Label>
                      <span className="tabular-nums-mono text-xs font-bold text-[#D6B472]">
                        {ageRange[0]} – {ageRange[1]} yrs
                      </span>
                    </div>
                    <Slider
                      min={18}
                      max={65}
                      step={1}
                      value={ageRange}
                      onValueChange={(vals) => {
                        if (Array.isArray(vals) && vals.length >= 2) {
                          const a = Math.min(vals[0], vals[1]);
                          const b = Math.max(vals[0], vals[1]);
                          setAgeRange([a, b]);
                        }
                      }}
                    />
                    <div className="flex justify-between font-mono text-[10px] text-[#787268]">
                      <span>18</span>
                      <span>42</span>
                      <span>65</span>
                    </div>
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-4">
                    <Label className="text-xs font-semibold text-[#F4F1EA]">
                      Gender Mix
                    </Label>
                    <div className="grid grid-cols-1 gap-1 rounded-xl border border-[#2B2823] bg-[#100F0D] p-1">
                      {GENDER_OPTIONS.map((g) => {
                        const active = genderMix === g.id;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                              playClick();
                              setGenderMix(g.id);
                            }}
                            className="relative rounded-lg px-3 py-1.5 text-left text-xs font-medium transition-colors"
                          >
                            {active && (
                              <motion.span
                                layoutId="studio-gender-pill"
                                transition={{
                                  type: "spring",
                                  stiffness: 420,
                                  damping: 32,
                                }}
                                className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#1C1A17]"
                              />
                            )}
                            <span
                              className={cn(
                                "relative z-10",
                                active ? "font-semibold text-[#F4F1EA]" : "text-[#A8A298]"
                              )}
                            >
                              {g.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Currency Toggle + Income Tier */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-[#F4F1EA]">
                      Income Tier &amp; Currency Calibration
                    </Label>
                    <div className="inline-flex rounded-lg border border-[#2B2823] bg-[#1C1A17] p-0.5">
                      {(["INR", "USD"] as const).map((curr) => {
                        const active = currency === curr;
                        return (
                          <button
                            key={curr}
                            type="button"
                            onClick={() => handleCurrencyToggle(curr)}
                            className="relative rounded-md px-3 py-1 font-mono text-xs font-semibold transition-colors"
                          >
                            {active && (
                              <motion.span
                                layoutId="studio-currency-pill"
                                transition={{
                                  type: "spring",
                                  stiffness: 440,
                                  damping: 34,
                                }}
                                className="absolute inset-0 rounded-md border border-[#3D3830] bg-[#141311]"
                              />
                            )}
                            <span
                              className={cn(
                                "relative z-10",
                                active ? "text-[#D6B472]" : "text-[#A8A298]"
                              )}
                            >
                              {curr === "INR" ? "₹ INR" : "$ USD"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {INCOME_OPTIONS.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          setIncomeTier(inc.id);
                        }}
                        className={cn(
                          "rounded-xl border p-3 text-left transition-all",
                          incomeTier === inc.id
                            ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)]"
                            : "border-[#2B2823] bg-[#1C1A17] hover:border-[#3D3830] hover:bg-[#221F1B]"
                        )}
                      >
                        <p className="text-xs font-semibold text-[#F4F1EA]">
                          {inc.label}
                        </p>
                        <p className="tabular-nums-mono mt-0.5 text-[11px] text-[#A8A298]">
                          {currency === "INR" ? inc.inr : inc.usd}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Skepticism Calibration */}
                <div className="space-y-2.5">
                  <Label className="text-xs font-semibold text-[#F4F1EA]">
                    Skepticism Calibration
                  </Label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {SKEPTICISM_OPTIONS.map((sk) => (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          setSkepticism(sk.id);
                        }}
                        className={cn(
                          "rounded-xl border p-3 text-left transition-all",
                          skepticism === sk.id
                            ? "border-[#D6B472] bg-[rgba(214,180,114,0.12)]"
                            : "border-[#2B2823] bg-[#1C1A17] hover:border-[#3D3830] hover:bg-[#221F1B]"
                        )}
                      >
                        <p className="text-xs font-semibold text-[#F4F1EA]">
                          {sk.label}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-[#A8A298]">
                          {sk.hint}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Brand Familiarity Override */}
                <div className="space-y-2.5">
                  <Label className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F1EA]">
                    <UserCheck className="size-3.5 text-[#22C55E]" />
                    Brand Familiarity Override
                  </Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {BRAND_FAMILIARITY_OPTIONS.map((bf) => (
                      <button
                        key={bf.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          setBrandFamiliarity(bf.id);
                        }}
                        className={cn(
                          "rounded-xl border p-3 text-left transition-all",
                          brandFamiliarity === bf.id
                            ? "border-[rgba(34,197,94,0.38)] bg-[rgba(34,197,94,0.12)]"
                            : "border-[#2B2823] bg-[#1C1A17] hover:border-[#3D3830] hover:bg-[#221F1B]"
                        )}
                      >
                        <p className="text-xs font-semibold text-[#F4F1EA]">
                          {bf.label}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-[#A8A298]">
                          {bf.sub}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Crowd Size (Sliding layoutId Pill) */}
                <div className="space-y-2.5">
                  <Label className="text-xs font-semibold text-[#F4F1EA]">
                    Synthetic Crowd Size
                  </Label>
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1.5">
                    {CROWD_SIZE_OPTIONS.map((c) => {
                      const active = crowdSize === c.size;
                      return (
                        <button
                          key={c.size}
                          type="button"
                          onClick={() => {
                            playClick();
                            setCrowdSize(c.size);
                          }}
                          className="relative rounded-lg px-3 py-2 text-center transition-colors"
                        >
                          {active && (
                            <motion.span
                              layoutId="studio-crowd-pill"
                              transition={{
                                type: "spring",
                                stiffness: 420,
                                damping: 32,
                              }}
                              className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                            />
                          )}
                          <div className="relative z-10">
                            <p className="tabular-nums-mono text-base font-bold text-[#F4F1EA]">
                              {c.size}
                            </p>
                            <p className="text-[11px] text-[#A8A298]">
                              {c.label}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end border-t border-[#2B2823] pt-4">
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => {
                      playClick();
                      setStep(2);
                    }}
                    className="h-10 rounded-xl bg-[#D6B472] px-6 text-sm font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
                  >
                    Continue to Ad Stimulus
                    <ArrowRight className="ml-2 size-4 text-[#14120E]" />
                  </Button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                {/* Single vs A/B Battle Switch with layoutId Pill */}
                <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
                  <div>
                    <p className="text-xs font-semibold text-[#F4F1EA]">
                      Experiment Mode
                    </p>
                    <p className="text-[11px] text-[#A8A298]">
                      Test one ad or battle two creatives head-to-head on the same cohort
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl border border-[#2B2823] bg-[#1C1A17] p-1">
                    {(
                      [
                        { id: "single", label: "Single Ad Test", icon: null },
                        { id: "ab", label: "A/B Battle", icon: Swords },
                      ] as const
                    ).map((m) => {
                      const active = mode === m.id;
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            playClick();
                            setMode(m.id);
                          }}
                          className="relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
                        >
                          {active && (
                            <motion.span
                              layoutId="studio-mode-pill"
                              transition={{
                                type: "spring",
                                stiffness: 420,
                                damping: 32,
                              }}
                              className="absolute inset-0 rounded-lg border border-[#3D3830] bg-[#141311]"
                            />
                          )}
                          <span
                            className={cn(
                              "relative z-10 inline-flex items-center gap-1.5",
                              active
                                ? m.id === "ab"
                                  ? "text-[#D6B472]"
                                  : "text-[#F4F1EA]"
                                : "text-[#A8A298]"
                            )}
                          >
                            {Icon && <Icon className="size-3.5" />}
                            {m.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AdUploaderCard
                  variant="A"
                  currency={currency}
                  value={adA}
                  onChange={setAdA}
                />

                {mode === "ab" && (
                  <AdUploaderCard
                    variant="B"
                    currency={currency}
                    value={adB}
                    onChange={setAdB}
                  />
                )}

                <div className="editorial-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        playClick();
                        setStep(1);
                      }}
                      disabled={submitting}
                      className="border-[#2B2823] bg-[#1C1A17] text-[#F4F1EA] hover:border-[#3D3830] hover:bg-[#221F1B]"
                    >
                      <ArrowLeft className="mr-1.5 size-4" />
                      Back to Audience
                    </Button>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A8A298]">
                      <Eye className="size-3.5 text-[#D6B472]" />
                      {adA.imageFile || (mode === "ab" && adB.imageFile)
                        ? "Brain #3 CLIP + Step 0 Vision active"
                        : "Text-only mode (attach poster to activate CLIP Vision)"}
                    </span>
                  </div>

                  <ClickSpark
                    sparkColor={["#D6B472", "#F4F1EA"]}
                    sparkSize={10}
                    sparkRadius={24}
                    sparkCount={8}
                    duration={380}
                  >
                    <Button
                      type="button"
                      size="lg"
                      disabled={submitting}
                      onClick={() => void handleSubmit()}
                      className="group relative h-11 overflow-hidden rounded-xl bg-[#D6B472] px-6 text-sm font-semibold text-[#14120E] transition hover:bg-[#E4C586] hover:shadow-[0_0_24px_-6px_rgba(214,180,114,0.45)]"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="mr-2 size-4 animate-spin text-[#14120E]" />
                          Launching Swarm...
                        </>
                      ) : (
                        <>
                          <Play className="mr-2 size-4 fill-current text-[#14120E]" />
                          Launch Simulation
                        </>
                      )}
                    </Button>
                  </ClickSpark>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sticky Live Sandbox Preview */}
        <div className="lg:col-span-5">
          <MarketSandboxPreview
            mode={mode}
            productCategory={productCategory}
            ageMin={ageRange[0]}
            ageMax={ageRange[1]}
            genderMix={genderMix}
            incomeTier={incomeTier}
            currency={currency}
            skepticism={skepticism}
            brandFamiliarity={brandFamiliarity}
            crowdSize={crowdSize}
            adA={adA}
            adB={adB}
          />
        </div>
      </div>
    </main>
  );
}

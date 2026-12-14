"use client";

import React, { useEffect, useRef, useState } from "react";
import Aurora from "@/components/Aurora";
import { KineticMetric } from "@/components/motion/KineticMetric";

type DemoVerdict = "BUY" | "CLICK" | "IGNORE";

interface DemoParticle {
  id: number;
  verdict: DemoVerdict;
  phase: number;
  orbitR: number;
  angleOffset: number;
  isVocal: boolean;
  dx: number;
  dy: number;
}

function mulberry32(seed: number) {
  let a = seed;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSeededCohort(): DemoParticle[] {
  const rng = mulberry32(0x53796e74);
  const particles: DemoParticle[] = [];
  const verdicts: DemoVerdict[] = [
    ...Array<DemoVerdict>(14).fill("BUY"),
    ...Array<DemoVerdict>(12).fill("CLICK"),
    ...Array<DemoVerdict>(10).fill("IGNORE"),
  ];
  for (let i = 0; i < verdicts.length; i += 1) {
    particles.push({
      id: i,
      verdict: verdicts[i],
      phase: rng() * Math.PI * 2,
      orbitR: 12 + rng() * 44,
      angleOffset: i * 2.399963 + rng() * 0.4,
      isVocal: i % 6 === 0,
      dx: 0,
      dy: 0,
    });
  }
  return particles;
}

const ZONE_COLOR: Record<DemoVerdict, { r: number; g: number; b: number; hex: string }> = {
  BUY: { r: 34, g: 197, b: 94, hex: "#22C55E" },
  CLICK: { r: 234, g: 179, b: 8, hex: "#EAB308" },
  IGNORE: { r: 239, g: 68, b: 68, hex: "#EF4444" },
};

const ZONE_TELEMETRY: Record<
  DemoVerdict | "IDLE",
  { buyIntent: number; avgSsr: number; friction: string }
> = {
  IDLE: { buyIntent: 52.0, avgSsr: 63.8, friction: "Price vs. Competitors" },
  BUY: { buyIntent: 74.2, avgSsr: 81.4, friction: "Trust Verified (COD)" },
  CLICK: { buyIntent: 46.8, avgSsr: 59.3, friction: "Needs Social Proof" },
  IGNORE: { buyIntent: 19.4, avgSsr: 34.1, friction: "Perceived Price Gap" },
};

export function MiniSwarmHero() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const [focusZone, setFocusZone] = useState<DemoVerdict | "IDLE">("IDLE");

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const particles = buildSeededCohort();
    let width = 520;
    let height = 340;
    let dpr = 1;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(280, Math.floor(rect.width));
      height = Math.max(260, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let rafId = 0;
    const reduced =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const draw = (now: number) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const t = reduced ? 0 : now * 0.001;
      const centers: Record<DemoVerdict, { x: number; y: number }> = {
        BUY: { x: width * 0.23, y: height * 0.47 },
        CLICK: { x: width * 0.51, y: height * 0.35 },
        IGNORE: { x: width * 0.78, y: height * 0.53 },
      };

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Subtle Alabaster reticle dot matrix on Warm Deep Onyx Well
      ctx.fillStyle = "rgba(244, 241, 234, 0.05)";
      for (let x = 24; x < width; x += 28) {
        for (let y = 24; y < height; y += 28) {
          ctx.beginPath();
          ctx.arc(x, y, 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw optical zone rings & labels
      (["BUY", "CLICK", "IGNORE"] as const).forEach((v) => {
        const c = ZONE_COLOR[v];
        const center = centers[v];
        const haloR = Math.min(width, height) * 0.22;

        const radGrad = ctx.createRadialGradient(
          center.x,
          center.y,
          4,
          center.x,
          center.y,
          haloR
        );
        radGrad.addColorStop(0, `rgba(${c.r}, ${c.g}, ${c.b}, 0.14)`);
        radGrad.addColorStop(1, `rgba(${c.r}, ${c.g}, ${c.b}, 0)`);
        ctx.fillStyle = radGrad;
        ctx.beginPath();
        ctx.arc(center.x, center.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(214, 180, 114, 0.10)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(center.x, center.y, haloR * 1.06, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.26)`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(center.x, center.y, haloR * 0.84, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.92)`;
        ctx.fillText(v, center.x, center.y - haloR * 0.84 - 7);
      });

      const pointer = pointerRef.current;
      const positions: Array<{ x: number; y: number; p: DemoParticle }> = [];

      for (const p of particles) {
        const base = centers[p.verdict];
        const scale = Math.min(width, height) / 360;
        const r = p.orbitR * Math.max(0.7, scale);
        const angle = p.angleOffset + Math.sin(t * 0.45 + p.phase) * 0.24;
        const baseX =
          base.x +
          Math.cos(angle) * r +
          Math.cos(t * 1.05 + p.phase) * 3.0;
        const baseY =
          base.y +
          Math.sin(angle) * r * 0.86 +
          Math.sin(t * 0.9 + p.phase) * 3.0;

        // Interactive cursor magnetic repulsion
        let targetDx = 0;
        let targetDy = 0;
        if (pointer.active && !reduced) {
          const rx = baseX + p.dx - pointer.x;
          const ry = baseY + p.dy - pointer.y;
          const dist = Math.hypot(rx, ry);
          const repelRadius = 72;
          if (dist > 0.5 && dist < repelRadius) {
            const strength = ((repelRadius - dist) / repelRadius) * 24;
            targetDx = (rx / dist) * strength;
            targetDy = (ry / dist) * strength;
          }
        }
        p.dx += (targetDx - p.dx) * 0.14;
        p.dy += (targetDy - p.dy) * 0.14;

        positions.push({ x: baseX + p.dx, y: baseY + p.dy, p });
      }

      // Interactive pointer optical reticle lines inside canvas
      if (pointer.active) {
        ctx.strokeStyle = "rgba(214, 180, 114, 0.34)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, 18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "rgba(244, 241, 234, 0.14)";
        ctx.beginPath();
        ctx.moveTo(pointer.x - 10, pointer.y);
        ctx.lineTo(pointer.x + 10, pointer.y);
        ctx.moveTo(pointer.x, pointer.y - 10);
        ctx.lineTo(pointer.x, pointer.y + 10);
        ctx.stroke();
      }

      // Champagne Gold (#D6B472) Bezier peer-influence arcs
      const arcLinks = [
        [0, 15],
        [6, 19],
        [12, 27],
        [24, 31],
      ];
      arcLinks.forEach(([fromIdx, toIdx], linkIdx) => {
        const cycle = (t * 0.42 + linkIdx * 0.35) % 1;
        if (cycle > 0.78) return;
        const from = positions[fromIdx];
        const to = positions[toIdx];
        if (!from || !to) return;

        const alpha = Math.sin((cycle / 0.78) * Math.PI) * 0.78;
        const ctrlX = (from.x + to.x) * 0.5;
        const ctrlY = Math.min(from.y, to.y) - 34;

        ctx.strokeStyle = `rgba(214, 180, 114, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
        ctx.stroke();

        const sparkT = Math.min(1, cycle / 0.78);
        const inv = 1 - sparkT;
        const sx =
          inv * inv * from.x + 2 * inv * sparkT * ctrlX + sparkT * sparkT * to.x;
        const sy =
          inv * inv * from.y + 2 * inv * sparkT * ctrlY + sparkT * sparkT * to.y;
        ctx.fillStyle = `rgba(228, 197, 134, ${Math.min(1, alpha + 0.25)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      });

      // Luminous glowing particles
      for (const { x, y, p } of positions) {
        const c = ZONE_COLOR[p.verdict];
        const radius = p.isVocal ? 5.2 : 4.0;

        // Ambient glow halo
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.2)`;
        ctx.beginPath();
        ctx.arc(x, y, radius * 2.1, 0, Math.PI * 2);
        ctx.fill();

        if (p.isVocal) {
          ctx.strokeStyle = "rgba(214, 180, 114, 0.78)";
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(x, y, radius + 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = c.hex;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(244, 241, 234, 0.85)";
        ctx.beginPath();
        ctx.arc(x - radius * 0.25, y - radius * 0.25, radius * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    pointerRef.current = { x, y, active: true };

    const relX = x / Math.max(1, rect.width);
    if (relX < 0.36) setFocusZone("BUY");
    else if (relX < 0.65) setFocusZone("CLICK");
    else setFocusZone("IGNORE");
  };

  const handlePointerLeave = () => {
    pointerRef.current.active = false;
    setFocusZone("IDLE");
  };

  const activeTelemetry = ZONE_TELEMETRY[focusZone];

  return (
    <div className="editorial-card overflow-hidden rounded-2xl p-3 text-[#F4F1EA]">
      {/* Precision Optical Bezel Header */}
      <div className="mb-2.5 flex items-center justify-between border-b border-[#2B2823] px-1.5 pb-2">
        <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A8A298]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#D6B472]" />
          <span>REC · 60FPS</span>
          <span className="text-[#3D3830]">/</span>
          <span className="text-[#787268]">COHORT ENGINE</span>
        </div>
        <span className="tabular-nums-mono rounded border border-[#2B2823] bg-[#1C1A17] px-2 py-0.5 text-[10px] text-[#A8A298]">
          {focusZone === "IDLE" ? "HOVER CLUSTER TO PROBE" : `ZONE :: ${focusZone}`}
        </span>
      </div>

      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="relative h-[300px] w-full cursor-crosshair overflow-hidden rounded-xl border border-[#2B2823] bg-[#100F0D] sm:h-[345px]"
      >
        {/* Subtle GPU Aurora onyx & champagne atmosphere */}
        <div className="pointer-events-none absolute inset-0 z-0 opacity-45">
          <Aurora
            colorStops={["#D6B472", "#1C1A17", "#EAB308"]}
            opacity={0.22}
            amplitude={0.85}
            speed={0.45}
            layers={2}
            dpr={1}
            mouseInteraction={true}
            className="h-full w-full"
          />
        </div>

        {/* Interactive Particle Layer */}
        <canvas ref={canvasRef} className="relative z-10 block h-full w-full" />

        {/* Corner Reticles */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-2.5 z-20 h-2.5 w-2.5 border-l border-t border-[#D6B472]/35"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-2.5 z-20 h-2.5 w-2.5 border-r border-t border-[#D6B472]/35"
        />

        {/* Rolling NumberFlow Optical Telemetry Chips */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-wrap gap-2">
          <div className="rounded-lg border border-[#2B2823] bg-[#141311]/90 px-2.5 py-1.5 backdrop-blur-md">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#787268]">
              Buy Intent
            </p>
            <p className="text-xs font-bold text-[#22C55E]">
              <KineticMetric value={activeTelemetry.buyIntent} decimals={1} suffix="%" />
            </p>
          </div>
          <div className="rounded-lg border border-[#2B2823] bg-[#141311]/90 px-2.5 py-1.5 backdrop-blur-md">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#787268]">
              Avg SSR
            </p>
            <p className="text-xs font-bold text-[#F4F1EA]">
              <KineticMetric value={activeTelemetry.avgSsr} decimals={1} />
            </p>
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-3 right-3 z-20 hidden rounded-lg border border-[#2B2823] bg-[#141311]/90 px-2.5 py-1.5 backdrop-blur-md sm:block">
          <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[#787268]">
            Signal Readout
          </p>
          <p className="text-[11px] font-semibold text-[#D6B472]">
            {activeTelemetry.friction}
          </p>
        </div>
      </div>
    </div>
  );
}

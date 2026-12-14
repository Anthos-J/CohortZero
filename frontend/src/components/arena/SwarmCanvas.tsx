"use client";

import React, { useEffect, useRef, useState } from "react";
import { Radio, Sparkles } from "lucide-react";
import { playClick } from "@/lib/soundLab";
import type { Verdict } from "@/lib/types";
import type { CanvasPersonaNode, InfluenceArcEvent } from "./arenaTypes";

interface SwarmCanvasProps {
  mode: "single" | "ab";
  variantView: "A" | "B" | "SPLIT";
  nodes: CanvasPersonaNode[];
  influenceArcs: InfluenceArcEvent[];
  selectedNodeKey: string | null;
  onSelectNode: (node: CanvasPersonaNode | null) => void;
  isStreaming: boolean;
  activeStageName?: string;
}

interface PhysicsParticle {
  key: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  trail: Array<{ x: number; y: number }>;
  phase: number;
  flashAlpha: number;
  shockwaveStart: number | null;
  lastStatus: string;
  lastVerdict: Verdict | null;
}

interface TooltipState {
  node: CanvasPersonaNode;
  x: number;
  y: number;
  width: number;
  height: number;
}

const COLORS = {
  BUY: { r: 34, g: 197, b: 94, hex: "#22C55E" },
  CLICK: { r: 234, g: 179, b: 8, hex: "#EAB308" },
  IGNORE: { r: 239, g: 68, b: 68, hex: "#EF4444" },
  NEUTRAL: { r: 120, g: 114, b: 104, hex: "#787268" },
  CHAMPAGNE: { r: 214, g: 180, b: 114, hex: "#D6B472" },
} as const;

function getColorForVerdict(verdict: Verdict | null) {
  if (verdict === "BUY") return COLORS.BUY;
  if (verdict === "CLICK") return COLORS.CLICK;
  if (verdict === "IGNORE") return COLORS.IGNORE;
  return COLORS.NEUTRAL;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function getZoneCenter(
  verdict: Verdict | null,
  variant: "A" | "B",
  variantView: "A" | "B" | "SPLIT",
  width: number,
  height: number
): { cx: number; cy: number } {
  if (variantView === "SPLIT") {
    const cx = variant === "A" ? width * 0.26 : width * 0.74;
    if (verdict === "BUY") return { cx, cy: height * 0.25 };
    if (verdict === "CLICK") return { cx, cy: height * 0.51 };
    if (verdict === "IGNORE") return { cx, cy: height * 0.77 };
    return { cx, cy: height * 0.52 };
  }

  if (verdict === "BUY") return { cx: width * 0.21, cy: height * 0.44 };
  if (verdict === "CLICK") return { cx: width * 0.5, cy: height * 0.37 };
  if (verdict === "IGNORE") return { cx: width * 0.79, cy: height * 0.46 };
  return { cx: width * 0.5, cy: height * 0.72 };
}

function computeTargetPosition(
  node: CanvasPersonaNode,
  variantView: "A" | "B" | "SPLIT",
  width: number,
  height: number,
  clusterSpread: number
): { tx: number; ty: number } {
  const { cx, cy } = getZoneCenter(
    node.verdict,
    node.variant,
    variantView,
    width,
    height
  );

  const goldenAngle = 2.399963229728653;
  const seed = hashSeed(node.key);
  const rank = (node.idx % 160) + seed * 0.5;
  const angle = rank * goldenAngle + (node.variant === "B" ? 1.1 : 0);

  if (node.verdict === null) {
    const spreadX = Math.min(width * 0.34, 240);
    const spreadY = Math.min(height * 0.16, 85);
    const radial = Math.sqrt(((node.idx % 50) + 1) / 51);
    return {
      tx: cx + Math.cos(angle) * spreadX * radial,
      ty: cy + Math.sin(angle) * spreadY * radial,
    };
  }

  const radialFactor = Math.sqrt(((node.idx % 36) + 0.8) / 37);
  const probTighten =
    node.adjusted_prob !== null
      ? 0.78 + (1 - Math.abs(node.adjusted_prob / 100 - 0.5) * 1.2) * 0.35
      : 1;
  const r = clusterSpread * radialFactor * probTighten;

  return {
    tx: cx + Math.cos(angle) * r,
    ty: cy + Math.sin(angle) * r * (variantView === "SPLIT" ? 0.68 : 0.92),
  };
}

export function SwarmCanvas({
  mode,
  variantView,
  nodes,
  influenceArcs,
  selectedNodeKey,
  onSelectNode,
  isStreaming,
  activeStageName,
}: SwarmCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const physicsRef = useRef<Map<string, PhysicsParticle>>(new Map());
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 820,
    height: 520,
    dpr: 1,
  });

  const latestPropsRef = useRef({
    mode,
    variantView,
    nodes,
    influenceArcs,
    selectedNodeKey,
  });
  const hoveredKeyRef = useRef<string | null>(null);

  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  useEffect(() => {
    latestPropsRef.current = {
      mode,
      variantView,
      nodes,
      influenceArcs,
      selectedNodeKey,
    };
  }, [mode, variantView, nodes, influenceArcs, selectedNodeKey]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(380, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { width, height, dpr };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    updateCanvasSize();
    const observer = new ResizeObserver(updateCanvasSize);
    observer.observe(container);

    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const { width, height, dpr } = sizeRef.current;
      const {
        variantView: activeView,
        nodes: currentNodes,
        influenceArcs: currentArcs,
        selectedNodeKey: activeSelectedKey,
      } = latestPropsRef.current;

      const visibleNodes =
        activeView === "SPLIT"
          ? currentNodes
          : currentNodes.filter((n) => n.variant === activeView);

      const pMap = physicsRef.current;
      const activeKeys = new Set<string>();
      const clusterSpread =
        activeView === "SPLIT"
          ? Math.min(width * 0.14, height * 0.13, 96)
          : Math.min(width * 0.15, height * 0.24, 118);

      for (const node of visibleNodes) {
        activeKeys.add(node.key);
        let p = pMap.get(node.key);
        const { tx, ty } = computeTargetPosition(
          node,
          activeView,
          width,
          height,
          clusterSpread
        );
        if (!p) {
          const jitterX = (hashSeed(`${node.key}-x`) - 0.5) * 44;
          const jitterY = (hashSeed(`${node.key}-y`) - 0.5) * 32;
          p = {
            key: node.key,
            x: tx + jitterX,
            y: ty + jitterY,
            vx: 0,
            vy: 0,
            trail: [],
            phase: hashSeed(`${node.key}-ph`) * Math.PI * 2,
            flashAlpha: node.verdict ? 0.85 : 0.2,
            shockwaveStart: null,
            lastStatus: node.status,
            lastVerdict: node.verdict,
          };
          pMap.set(node.key, p);
        } else {
          if (p.lastVerdict !== node.verdict && node.verdict !== null) {
            p.flashAlpha = 1;
          }
          if (
            node.status === "r2_shifted" &&
            p.lastStatus !== "r2_shifted" &&
            node.changed_mind
          ) {
            p.shockwaveStart = now;
            p.flashAlpha = 1;
          }
          p.lastVerdict = node.verdict;
          p.lastStatus = node.status;
        }
      }

      for (const existingKey of Array.from(pMap.keys())) {
        if (!activeKeys.has(existingKey)) {
          pMap.delete(existingKey);
        }
      }

      const tSec = now * 0.001;
      const springK = 5.4;
      const damping = Math.exp(-5.8 * dt);

      const particleList: Array<{ node: CanvasPersonaNode; p: PhysicsParticle }> = [];
      for (const node of visibleNodes) {
        const p = pMap.get(node.key);
        if (!p) continue;
        const { tx, ty } = computeTargetPosition(
          node,
          activeView,
          width,
          height,
          clusterSpread
        );
        const driftAmp = node.verdict ? 2.0 : 5.5;
        const driftX = Math.cos(tSec * 1.1 + p.phase) * driftAmp;
        const driftY = Math.sin(tSec * 0.9 + p.phase * 1.3) * driftAmp;

        const ax = (tx + driftX - p.x) * springK;
        const ay = (ty + driftY - p.y) * springK;
        p.vx = (p.vx + ax * dt) * damping;
        p.vy = (p.vy + ay * dt) * damping;
        p.flashAlpha = Math.max(0, p.flashAlpha - dt * 1.1);
        particleList.push({ node, p });
      }

      const minDist = visibleNodes.length > 90 ? 11 : 14;
      const minDistSq = minDist * minDist;
      for (let i = 0; i < particleList.length; i += 1) {
        const a = particleList[i].p;
        for (let j = i + 1; j < particleList.length; j += 1) {
          const b = particleList[j].p;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 0.001 && dSq < minDistSq) {
            const dist = Math.sqrt(dSq);
            const push = ((minDist - dist) / minDist) * 18 * dt;
            const nx = dx / dist;
            const ny = dy / dist;
            a.vx -= nx * push;
            a.vy -= ny * push;
            b.vx += nx * push;
            b.vy += ny * push;
          }
        }
      }

      for (const item of particleList) {
        const speed = Math.hypot(item.p.vx, item.p.vy);
        if (speed > 0.35) {
          item.p.trail.push({ x: item.p.x, y: item.p.y });
          if (item.p.trail.length > 4) item.p.trail.shift();
        } else if (item.p.trail.length > 0) {
          item.p.trail.shift();
        }
        item.p.x = Math.max(18, Math.min(width - 18, item.p.x + item.p.vx));
        item.p.y = Math.max(24, Math.min(height - 18, item.p.y + item.p.vy));
      }

      // Draw Warm Onyx Optical Well (#100F0D)
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        24,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      bgGrad.addColorStop(0, "#161411");
      bgGrad.addColorStop(1, "#100F0D");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle optical precision reticle dot grid
      ctx.fillStyle = "rgba(244, 241, 234, 0.045)";
      for (let x = 28; x < width; x += 32) {
        for (let y = 28; y < height; y += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Split A/B divider
      if (activeView === "SPLIT") {
        const midX = width * 0.5;
        ctx.strokeStyle = "rgba(214, 180, 114, 0.36)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.moveTo(midX, 22);
        ctx.lineTo(midX, height - 22);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(244, 241, 234, 0.55)";
        ctx.fillText("VARIANT A ARENA", width * 0.26, 48);
        ctx.fillText("VARIANT B ARENA", width * 0.74, 48);
      }

      // Optical Zone Radars & Labels
      const zonesToDraw: Array<{
        verdict: Verdict;
        variant: "A" | "B";
        label: string;
      }> =
        activeView === "SPLIT"
          ? [
              { verdict: "BUY", variant: "A", label: "BUY" },
              { verdict: "CLICK", variant: "A", label: "CLICK" },
              { verdict: "IGNORE", variant: "A", label: "IGNORE" },
              { verdict: "BUY", variant: "B", label: "BUY" },
              { verdict: "CLICK", variant: "B", label: "CLICK" },
              { verdict: "IGNORE", variant: "B", label: "IGNORE" },
            ]
          : [
              { verdict: "BUY", variant: activeView, label: "BUY CLUSTER" },
              { verdict: "CLICK", variant: activeView, label: "CLICK / CURIOUS" },
              { verdict: "IGNORE", variant: activeView, label: "IGNORE / SCROLL" },
            ];

      for (const z of zonesToDraw) {
        const { cx, cy } = getZoneCenter(
          z.verdict,
          z.variant,
          activeView,
          width,
          height
        );
        const c = getColorForVerdict(z.verdict);
        const haloR =
          activeView === "SPLIT"
            ? Math.min(width * 0.13, height * 0.13, 86)
            : Math.min(width * 0.16, height * 0.25, 118);

        const radGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, haloR);
        radGrad.addColorStop(0, `rgba(${c.r}, ${c.g}, ${c.b}, 0.16)`);
        radGrad.addColorStop(1, `rgba(${c.r}, ${c.g}, ${c.b}, 0)`);
        ctx.fillStyle = radGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.26)`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, haloR * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = "rgba(214, 180, 114, 0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, haloR * 1.12, 0, Math.PI * 2);
        ctx.stroke();

        const zoneCount = particleList.filter(
          (item) =>
            item.node.verdict === z.verdict &&
            (activeView !== "SPLIT" || item.node.variant === z.variant)
        ).length;

        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, 0.92)`;
        ctx.fillText(
          `${z.label} · ${zoneCount}`,
          cx,
          cy - haloR * 0.85 - 8
        );
      }

      // Persistent dashed tether when hovering/selecting Round 2 shifted particle
      const focusKey = hoveredKeyRef.current || activeSelectedKey;
      if (focusKey) {
        const targetItem = particleList.find((item) => item.node.key === focusKey);
        if (targetItem?.node.influenced_by_persona_id) {
          const sourceKey = `${targetItem.node.influenced_by_persona_id}:${targetItem.node.variant}`;
          const sourceP = pMap.get(sourceKey);
          if (sourceP) {
            const midX = (sourceP.x + targetItem.p.x) * 0.5;
            const midY = Math.min(sourceP.y, targetItem.p.y) - 42;
            ctx.strokeStyle = "rgba(214, 180, 114, 0.9)";
            ctx.lineWidth = 1.7;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(sourceP.x, sourceP.y);
            ctx.quadraticCurveTo(midX, midY, targetItem.p.x, targetItem.p.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      // Smooth Champagne Gold Round 2 Contagion Bezier Arcs
      const arcLifetime = 4600;
      for (const arc of currentArcs) {
        if (activeView !== "SPLIT" && arc.variant !== activeView) continue;
        const ageMs = now - arc.createdAt;
        if (ageMs < 0 || ageMs > arcLifetime) continue;

        const fromP = pMap.get(`${arc.fromPersonaId}:${arc.variant}`);
        const toP = pMap.get(`${arc.toPersonaId}:${arc.variant}`);
        if (!fromP || !toP) continue;

        const progress = Math.min(1, ageMs / 480);
        const fade = ageMs > 3000 ? 1 - (ageMs - 3000) / (arcLifetime - 3000) : 1;
        const alpha = (arc.changedMind ? 0.92 : 0.52) * fade;
        const arcRgb = arc.changedMind ? "214, 180, 114" : "234, 179, 8";

        const dx = toP.x - fromP.x;
        const dy = toP.y - fromP.y;
        const ctrlX = (fromP.x + toP.x) * 0.5 - dy * 0.16;
        const ctrlY = (fromP.y + toP.y) * 0.5 - Math.abs(dx) * 0.14 - 28;

        ctx.strokeStyle = `rgba(${arcRgb}, ${alpha})`;
        ctx.lineWidth = arc.changedMind ? 2.1 : 1.3;
        ctx.beginPath();
        const steps = 18;
        const maxStep = Math.max(1, Math.floor(steps * progress));
        for (let s = 0; s <= maxStep; s += 1) {
          const t = s / steps;
          const inv = 1 - t;
          const bx = inv * inv * fromP.x + 2 * inv * t * ctrlX + t * t * toP.x;
          const by = inv * inv * fromP.y + 2 * inv * t * ctrlY + t * t * toP.y;
          if (s === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.stroke();

        const sparkT = Math.min(1, (ageMs % 1400) / 1400);
        if (progress > 0.25) {
          const inv = 1 - sparkT;
          const sx =
            inv * inv * fromP.x + 2 * inv * sparkT * ctrlX + sparkT * sparkT * toP.x;
          const sy =
            inv * inv * fromP.y + 2 * inv * sparkT * ctrlY + sparkT * sparkT * toP.y;
          ctx.fillStyle = `rgba(228, 197, 134, ${Math.min(1, fade + 0.2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw Luminous Glowing Onyx-Viewport Particles + Trail Wakes
      for (const { node, p } of particleList) {
        const c = getColorForVerdict(node.verdict);
        const isInfluencer =
          node.network_role === "vocal_influencer" || Boolean(node.is_hot_commenter);
        const isSelected = activeSelectedKey === node.key;
        const isHovered = hoveredKeyRef.current === node.key;

        const baseRadius =
          visibleNodes.length > 100
            ? isInfluencer
              ? 6.0
              : 4.4
            : isInfluencer
              ? 6.8
              : 5.2;

        // Motion trail wake when migrating
        if (p.trail.length > 1) {
          p.trail.forEach((pt, idx) => {
            const ratio = (idx + 1) / (p.trail.length + 1);
            ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${ratio * 0.28})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, baseRadius * (0.45 + ratio * 0.45), 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Round 2 shockwave ring
        if (p.shockwaveStart !== null) {
          const shockAge = now - p.shockwaveStart;
          if (shockAge < 1500) {
            const sp = shockAge / 1500;
            const ringR = baseRadius + 4 + sp * 34;
            ctx.strokeStyle = `rgba(214, 180, 114, ${(1 - sp) * 0.92})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            p.shockwaveStart = null;
          }
        }

        // Evaluating pulse ring
        if (node.verdict === null) {
          const pulse = 0.5 + 0.5 * Math.sin(tSec * 3.2 + p.phase);
          ctx.strokeStyle = `rgba(214, 180, 114, ${0.26 + pulse * 0.34})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseRadius + 2.5 + pulse * 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Luminous glow halo
        const haloAlpha = 0.16 + p.flashAlpha * 0.22 + (isSelected || isHovered ? 0.14 : 0);
        const haloR = baseRadius * (isSelected || isHovered ? 2.8 : 2.1 + p.flashAlpha);
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${haloAlpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Influencer / Hot Commenter champagne outer ring
        if (isInfluencer) {
          ctx.strokeStyle = node.is_hot_commenter
            ? "rgba(214, 180, 114, 0.92)"
            : "rgba(244, 241, 234, 0.38)";
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseRadius + 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Crisp Glowing Orb + Specular Core
        ctx.fillStyle = c.hex;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          isSelected || isHovered ? baseRadius + 1.5 : baseRadius,
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.fillStyle = "rgba(244, 241, 234, 0.85)";
        ctx.beginPath();
        ctx.arc(p.x - baseRadius * 0.25, p.y - baseRadius * 0.25, baseRadius * 0.28, 0, Math.PI * 2);
        ctx.fill();

        // Crisp Alabaster & Champagne Selection Reticle
        if (isSelected || isHovered) {
          ctx.strokeStyle = "#F4F1EA";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, baseRadius + 5.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const findNearestNode = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    const { variantView: activeView, nodes: currentNodes } = latestPropsRef.current;
    const visible =
      activeView === "SPLIT"
        ? currentNodes
        : currentNodes.filter((n) => n.variant === activeView);

    let closest: { node: CanvasPersonaNode; x: number; y: number; dist: number } | null =
      null;
    const hitRadius = 18;
    for (const node of visible) {
      const p = physicsRef.current.get(node.key);
      if (!p) continue;
      const dist = Math.hypot(mx - p.x, my - p.y);
      if (dist <= hitRadius && (!closest || dist < closest.dist)) {
        closest = { node, x: p.x, y: p.y, dist };
      }
    }
    return closest
      ? { node: closest.node, x: closest.x, y: closest.y, width: rect.width, height: rect.height }
      : null;
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = findNearestNode(e.clientX, e.clientY);
    if (!hit) {
      if (hoveredKeyRef.current !== null) {
        hoveredKeyRef.current = null;
        setTooltip(null);
      }
      return;
    }
    hoveredKeyRef.current = hit.node.key;
    setTooltip(hit);
  };

  const handlePointerLeave = () => {
    hoveredKeyRef.current = null;
    setTooltip(null);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = findNearestNode(e.clientX, e.clientY);
    if (hit) {
      playClick();
      onSelectNode(hit.node);
    } else {
      onSelectNode(null);
    }
  };

  const verdictBadgeClass = (verdict: Verdict | null) => {
    if (verdict === "BUY") return "border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.14)] text-[#22C55E]";
    if (verdict === "CLICK") return "border-[rgba(234,179,8,0.28)] bg-[rgba(234,179,8,0.14)] text-[#EAB308]";
    if (verdict === "IGNORE") return "border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.14)] text-[#EF4444]";
    return "border-[#2B2823] bg-[#1C1A17] text-[#A8A298]";
  };

  const hasR2 = nodes.some((n) => n.status === "r2_shifted" || n.changed_mind);

  return (
    <div
      ref={containerRef}
      className="obsidian-viewport relative h-[470px] w-full overflow-hidden rounded-2xl lg:h-[540px]"
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        onClick={handleClick}
        className="relative z-10 block h-full w-full cursor-crosshair"
      />

      {/* Precision Corner Reticles */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 top-2.5 z-20 h-3 w-3 border-l border-t border-[#D6B472]/35"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-2.5 z-20 h-3 w-3 border-r border-t border-[#D6B472]/35"
      />

      {/* Top-Left Optical Legend */}
      <div className="pointer-events-none absolute left-4 top-3.5 z-20 flex flex-wrap items-center gap-2.5 rounded-lg border border-[#2B2823] bg-[#141311]/90 px-3 py-1.5 font-mono text-[10px] font-medium backdrop-blur-md">
        <span className="inline-flex items-center gap-1.5 text-[#22C55E]">
          <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
          BUY
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#EAB308]">
          <span className="h-2 w-2 rounded-full bg-[#EAB308]" />
          CLICK
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#EF4444]">
          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
          IGNORE
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#D6B472]">
          <span className="h-2 w-2 rounded-full border border-[#D6B472] bg-transparent" />
          HOT VOICE
        </span>
      </div>

      {/* Top-Right Optical Status Telemetry */}
      <div className="pointer-events-none absolute right-4 top-3.5 z-20 flex items-center gap-2">
        <span className="hidden rounded-lg border border-[#2B2823] bg-[#141311]/90 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#A8A298] backdrop-blur-md sm:inline-flex">
          {hasR2 ? "ROUND 2 CONTAGION" : "ROUND 1 EVALUATION"}
        </span>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#2B2823] bg-[#141311]/90 px-2.5 py-1 font-mono text-[10px] font-medium text-[#F4F1EA] backdrop-blur-md">
          {isStreaming ? (
            <>
              <Radio className="h-3.5 w-3.5 animate-pulse text-[#D6B472]" />
              <span>LIVE SWARM · 60FPS</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>SETTLED · {nodes.length > 0 ? "INTERACTIVE" : "READY"}</span>
            </>
          )}
        </div>
      </div>

      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 text-center">
          <div className="h-9 w-9 animate-ping rounded-full bg-[#D6B472]/30" />
          <p className="text-sm font-semibold text-[#F4F1EA]">
            {activeStageName || "Preparing synthetic market cohort..."}
          </p>
          <p className="max-w-xs text-xs text-[#A8A298]">
            Step 0 Web Intel and Brain #3 CLIP Visual Scan run before spawning synthetic consumers.
          </p>
        </div>
      )}

      {/* Floating Optical Frosted Hover Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 w-68 rounded-xl border border-[#2B2823] bg-[#141311]/95 p-3 text-[#F4F1EA] shadow-[0_16px_40px_rgba(0,0,0,0.72)] backdrop-blur-xl"
          style={{
            left: Math.min(
              Math.max(12, tooltip.x + 14),
              Math.max(12, tooltip.width - 284)
            ),
            top:
              tooltip.y > tooltip.height * 0.58
                ? Math.max(12, tooltip.y - 160)
                : Math.min(tooltip.height - 160, tooltip.y + 14),
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#F4F1EA]">
                {tooltip.node.name}
                <span className="ml-1.5 font-normal text-[#A8A298]">
                  {tooltip.node.age} · {tooltip.node.city}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#787268]">
                {tooltip.node.archetype} ·{" "}
                {tooltip.node.network_role === "vocal_influencer"
                  ? "Vocal Influencer"
                  : "Follower"}
                {mode === "ab" ? ` · Ad ${tooltip.node.variant}` : ""}
              </p>
            </div>
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${verdictBadgeClass(
                tooltip.node.verdict
              )}`}
            >
              {tooltip.node.verdict || "Evaluating"}
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg border border-[#2B2823] bg-[#1C1A17] px-2 py-1.5 text-[11px]">
            <div>
              <span className="text-[#787268]">Final Prob: </span>
              <span className="tabular-nums-mono font-bold text-[#F4F1EA]">
                {tooltip.node.adjusted_prob !== null
                  ? `${tooltip.node.adjusted_prob.toFixed(1)}%`
                  : "—"}
              </span>
            </div>
            <div>
              <span className="text-[#787268]">SSR Score: </span>
              <span className="tabular-nums-mono font-bold text-[#D6B472]">
                {tooltip.node.ssr_buy_score !== null &&
                tooltip.node.ssr_buy_score !== undefined
                  ? `${tooltip.node.ssr_buy_score.toFixed(1)}`
                  : "—"}
              </span>
            </div>
          </div>

          <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-[#A8A298]">
            {tooltip.node.monologue
              ? `"${tooltip.node.monologue}"`
              : "Evaluating creative & pricing..."}
          </p>

          {tooltip.node.changed_mind && tooltip.node.influenced_by && (
            <p className="mt-1.5 text-[10px] font-semibold text-[#D6B472]">
              Shifted {tooltip.node.from_verdict} → {tooltip.node.verdict} via{" "}
              {tooltip.node.influenced_by}
            </p>
          )}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-4 z-20 font-mono text-[10px] uppercase tracking-wider text-[#787268]">
        CLICK ANY DOT TO INTERVIEW · HOVER FOR TELEMETRY
      </div>
    </div>
  );
}

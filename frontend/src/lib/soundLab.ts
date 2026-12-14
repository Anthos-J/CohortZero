"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "cohortzero_sound_lab";

let cachedEnabled = false;
let initializedFromStorage = false;
const listeners = new Set<() => void>();
let audioCtx: AudioContext | null = null;

function readInitialPreference(): boolean {
  if (typeof window === "undefined") return false;
  if (!initializedFromStorage) {
    initializedFromStorage = true;
    try {
      cachedEnabled = window.localStorage.getItem(STORAGE_KEY) === "on";
    } catch {
      cachedEnabled = false;
    }
  }
  return cachedEnabled;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot(): boolean {
  return readInitialPreference();
}

function getServerSnapshot(): boolean {
  return false;
}

export function isSoundEnabled(): boolean {
  return readInitialPreference();
}

export function setSoundEnabled(next: boolean): void {
  cachedEnabled = next;
  initializedFromStorage = true;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // Ignore private-browsing storage write restrictions
    }
  }
  listeners.forEach((cb) => cb());
}

export function toggleSoundEnabled(): boolean {
  const next = !readInitialPreference();
  setSoundEnabled(next);
  if (next) {
    playSpark(true);
  }
  return next;
}

export function useSoundLab() {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    enabled,
    toggle: toggleSoundEnabled,
    setEnabled: setSoundEnabled,
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return null;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playClick(): void {
  if (!readInitialPreference()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(860, now);
  osc.frequency.exponentialRampToValueAtTime(300, now + 0.022);

  gain.gain.setValueAtTime(0.032, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.026);
}

export function playSpark(force = false): void {
  if (!force && !readInitialPreference()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(640, now);
  osc.frequency.exponentialRampToValueAtTime(980, now + 0.085);

  gain.gain.setValueAtTime(0.038, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

export function playShock(): void {
  if (!readInitialPreference()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(175, now);
  osc.frequency.exponentialRampToValueAtTime(68, now + 0.16);

  gain.gain.setValueAtTime(0.055, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.19);
}

"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { LiveSetSnapshot, MeasuredExerciseId, RepMeasurement } from "@/lib/analysis/types";
import { useEffect, useRef, useState } from "react";

type SetAnalysisPanelProps = {
  exerciseId: MeasuredExerciseId;
  snapshot: LiveSetSnapshot | null;
  lastRep: RepMeasurement | null;
  /** Height in cm currently used for scale, or null when none is set. */
  heightCm: number | null;
  /** True when the height comes from the saved profile, so the input is hidden. */
  heightFromProfile: boolean;
  onHeightChange?: (heightCm: number | null) => void;
  className?: string;
};

const VERDICT_STYLE: Record<RepMeasurement["verdict"], string> = {
  pass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  warning: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  fail: "border-rose-500/40 bg-rose-500/15 text-rose-200",
};

const inches = (value: number | null | undefined) => (value === null || value === undefined ? "--" : `${value.toFixed(1)} in`);
const speed = (value: number | null | undefined) => (value === null || value === undefined ? "--" : `${value.toFixed(1)} in/s`);
const degrees = (value: number | null | undefined) => (value === null || value === undefined ? "--" : `${Math.round(value)}°`);

export function heightCmToText(heightCm: number | null): string {
  return heightCm === null ? "" : String(heightCm);
}

export function heightTextToCm(raw: string): number | null {
  const value = raw.trim() === "" ? null : Number(raw);
  return value !== null && Number.isFinite(value) && value >= 100 && value <= 230 ? value : null;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">{label}</span>
      <span className="font-mono text-sm text-cyan-200">{value}</span>
    </div>
  );
}

export function SetAnalysisPanel({ exerciseId, snapshot, lastRep, heightCm, heightFromProfile, onHeightChange, className }: SetAnalysisPanelProps) {
  const [heightText, setHeightText] = useState(heightCmToText(heightCm));
  const lastHeightChangeRef = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (lastHeightChangeRef.current === heightCm) {
      lastHeightChangeRef.current = undefined;
      return;
    }
    lastHeightChangeRef.current = undefined;
    setHeightText(heightCmToText(heightCm));
  }, [heightCm]);
  const usesKnee = exerciseId === "squat" || exerciseId === "lunge";
  const needsHeight = heightCm === null;
  const faultIsReal = lastRep?.biggestFault && lastRep.failedChecks.includes(lastRep.biggestFault.key);

  return (
    <Card className={cn("pointer-events-auto w-[240px] max-w-[calc(100vw-2rem)] gap-0 border-zinc-800 bg-zinc-950/85 py-0 text-zinc-100 backdrop-blur", className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-cyan-300">Set analysis</p>
          <p className="font-mono text-xs text-zinc-300">
            Reps {snapshot?.repCount ?? 0} <span className="text-zinc-500">|</span> Rep {snapshot?.currentRep ?? 1}
          </p>
        </div>
        {!heightFromProfile && onHeightChange ? (
          <label className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
            cm
            <Input
              type="number"
              inputMode="numeric"
              min={100}
              max={230}
              aria-label="Your height in centimetres"
              placeholder="height"
              value={heightText}
              onChange={event => {
                const raw = event.target.value;
                setHeightText(raw);
                const validHeight = heightTextToCm(raw);
                lastHeightChangeRef.current = validHeight;
                onHeightChange(validHeight);
              }}
              className="h-7 w-16 border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100"
            />
          </label>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-1.5 border-t border-zinc-800 px-3 py-2">
        {needsHeight ? (
          <p className="text-xs text-amber-200">Set your height for inches.</p>
        ) : (
          <Stat label="Travel" value={inches(snapshot?.travelPartialIn)} />
        )}
        <Stat label="Speed" value={needsHeight ? "--" : speed(snapshot?.currentSpeedInPerS)} />
        <Stat label="Peak" value={needsHeight ? "--" : speed(snapshot?.peakSpeedInPerS)} />
        <Stat label={usesKnee ? "Knee" : "Elbow"} value={degrees(usesKnee ? snapshot?.kneeAngle : snapshot?.elbowAngle)} />
        <Stat label="Back lean" value={degrees(snapshot?.backLeanDeg)} />
        {!needsHeight && snapshot && !snapshot.scaleReady ? <p className="text-[11px] text-zinc-400">{snapshot.message}</p> : null}
      </CardContent>
      <CardContent className="space-y-1 border-t border-zinc-800 px-3 py-2">
        <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">Previous rep</p>
        {lastRep ? (
          <>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={cn("uppercase", VERDICT_STYLE[lastRep.verdict])}>
                {lastRep.verdict}
              </Badge>
              <span className="font-mono text-xs text-zinc-300">#{lastRep.repNumber} {lastRep.score}/100</span>
            </div>
            <p className="text-xs leading-snug text-zinc-300">{faultIsReal ? lastRep.biggestFault!.cue : "No faults to fix on that rep."}</p>
          </>
        ) : (
          <p className="text-xs text-zinc-500">Finish a rep to see its verdict.</p>
        )}
      </CardContent>
    </Card>
  );
}

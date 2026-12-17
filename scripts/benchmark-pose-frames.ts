// Run from the repo root: npx --no-install tsx scripts/benchmark-pose-frames.ts
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createPoseCoreEngine } from "@/lib/pose/core-engine";
import type { Landmark, TrackingFrame } from "@/lib/pose/types";

const poses = ["top", "top", "mid", "mid", "bottom", "bottom", "mid", "mid", "top", "top"] as const;
const offsets = [0, 150, 300, 430, 620, 800, 1030, 1160, 1360, 1500];
const landmarksByPhase: Record<(typeof poses)[number], Landmark[]> = {
  top: makeLandmarks(0.48, 0.66, 0.86, 0.01),
  mid: makeLandmarks(0.55, 0.68, 0.78, 0.07),
  bottom: makeLandmarks(0.62, 0.72, 0.72, 0.12),
};

function makeLandmarks(hipY: number, kneeY: number, ankleY: number, ankleOffset: number): Landmark[] {
  const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.96 }));
  for (const [index, x, y] of [
    [11, 0.42, 0.28], [12, 0.58, 0.28], [23, 0.43, hipY], [24, 0.57, hipY],
    [25, 0.43, kneeY], [26, 0.57, kneeY], [27, 0.43 - ankleOffset, ankleY], [28, 0.57 + ankleOffset, ankleY],
  ]) {
    landmarks[index] = { x, y, visibility: 0.96 };
  }
  return landmarks;
}

function fixture(index: number, edgeCases = false): TrackingFrame {
  const step = index % poses.length;
  const timestampMs = Math.floor(index / poses.length) * 1750 + offsets[step] + (edgeCases && index > 140 ? 1250 : 0);
  const interrupted = edgeCases && (index === 60 || index === 141);
  const landmarks = landmarksByPhase[poses[step]];
  return {
    timestampMs, frameIndex: index, fps: 30, rawLandmarks: landmarks, smoothedLandmarks: landmarks,
    worldLandmarks: [], avgVisibility: 0.96, posePresence: 0.96, trackingConfidence: 0.96,
    frameQuality: interrupted ? "partial_body" : "ready",
    frameQualityMessage: interrupted ? "Synthetic visibility interruption." : "Ready.",
    view: "front", viewMessage: "Synthetic front view.", brightness: 92, motion: 1,
    reliability: {
      fullBody: true, leftArm: true, rightArm: true, trunk: true, lowerBody: true,
      wrists: true, knees: true, ankles: true,
    },
    dominantSide: "both",
  };
}

const parityEngine = createPoseCoreEngine({ exerciseId: "squat", guidanceMode: "ai", scoringStrictness: "trainer" });
const parityTrace = Array.from({ length: 240 }, (_, index) => parityEngine.processFrame(fixture(index, true)));
const paritySha256 = createHash("sha256").update(JSON.stringify(parityTrace)).digest("hex");

const warmupFrames = 5000;
const samples = 15;
const framesPerSample = 3000;
const frames = Array.from({ length: warmupFrames + samples * framesPerSample }, (_, index) => fixture(index));
const engine = createPoseCoreEngine({ exerciseId: "squat", guidanceMode: "ai", scoringStrictness: "trainer" });
for (let i = 0; i < warmupFrames; i++) engine.processFrame(frames[i]);
const times = Array.from({ length: samples }, (_, sample) => {
  const offset = warmupFrames + sample * framesPerSample;
  const started = performance.now();
  for (let i = 0; i < framesPerSample; i++) engine.processFrame(frames[offset + i]);
  return performance.now() - started;
}).sort((a, b) => a - b);

console.log(JSON.stringify({
  node: process.version,
  exercise: "synthetic squat",
  warmupFrames,
  samples,
  framesPerSample,
  medianMs: Number(times[Math.floor(samples / 2)].toFixed(2)),
  completedReps: engine.getRepCount(),
  parityFrames: parityTrace.length,
  parityPaused: parityTrace.filter((frame) => frame.paused).length,
  parityReps: parityEngine.getRepCount(),
  paritySha256,
}, null, 2));

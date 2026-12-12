import { createSetAnalyzer } from "@/lib/analysis/measure";
import type { AnalysisSample, LiveSetSnapshot, RepMeasurement, SetAnalysis } from "@/lib/analysis/types";
import type { Landmark } from "@/lib/pose/types";

const HEIGHT_CM = 180;
const ASPECT_RATIO = 16 / 9;
const FPS = 30;
const REP_COUNT = 5;
const REP_DURATION_MS = 3_600;
const LAST_REP_DURATION_MS = 6_000;
const FIRST_TRAVEL_IN = 14;
const LAST_TRAVEL_IN = 10.5;
const UPRIGHT_GAP = 0.86;
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

export function syntheticSetAvailable() {
  return process.env.NODE_ENV !== "production";
}

function requireSyntheticSet() {
  if (!syntheticSetAvailable()) {
    throw new Error("Synthetic set fixtures are available only outside production.");
  }
}

function withVisibilityOne(landmarks: Landmark[]): Landmark[] {
  for (const index of JOINTS) landmarks[index].visibility = 1;
  return landmarks;
}

function pointForKnee(hip: Landmark, ankle: Landmark, angleDeg: number, side: -1 | 1): Landmark {
  const hipX = hip.x * ASPECT_RATIO;
  const ankleX = ankle.x * ASPECT_RATIO;
  const dx = ankleX - hipX;
  const dy = ankle.y - hip.y;
  const distance = Math.hypot(dx, dy);
  const offset = (distance / 2) / Math.tan((angleDeg * Math.PI) / 360);
  return {
    x: ((hipX + ankleX) / 2 + side * (-dy / distance) * offset) / ASPECT_RATIO,
    y: (hip.y + ankle.y) / 2 + side * (dx / distance) * offset,
    visibility: 1,
  };
}

function squatLandmarks(progress: number, repIndex: number): Landmark[] {
  const phase = progress * Math.PI * 2;
  const depth = (1 - Math.cos(phase)) / 2;
  const topY = 0.40;
  const travelIn = FIRST_TRAVEL_IN - ((FIRST_TRAVEL_IN - LAST_TRAVEL_IN) * repIndex) / (REP_COUNT - 1);
  const repDepth = [1, 1, 0.96, 0.84, 0.81][repIndex];
  const squatDepth = depth * repDepth;
  const travelUnits = (travelIn * 2.54 / (HEIGHT_CM * 0.9)) * UPRIGHT_GAP;
  const driftIn = 0.8 + repIndex * 0.1;
  const driftUnits = (driftIn * 2.54 / (HEIGHT_CM * 0.9)) * UPRIGHT_GAP / ASPECT_RATIO;
  const drift = driftUnits * squatDepth;
  const wristY = topY + travelUnits * squatDepth;
  const kneeAngle = 172 - 77 * squatDepth;
  const leanByRep = [20, 20, 50, 95, 95][repIndex];
  const torsoLean = Math.tan(leanByRep * Math.PI / 180) * 0.21 * squatDepth / ASPECT_RATIO;

  const landmarks: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const set = (index: number, x: number, y: number) => { landmarks[index] = { x, y, z: 0, visibility: 1 }; };
  set(0, 0.5, 0.06);
  set(11, 0.47, 0.22); set(12, 0.53, 0.22);
  set(13, 0.445 + drift * 0.45, 0.31); set(14, 0.555 + drift * 0.45, 0.31);
  set(15, 0.46 + drift, wristY); set(16, 0.54 + drift, wristY);
  set(23, 0.47 + torsoLean, 0.43); set(24, 0.53 + torsoLean, 0.43);
  set(27, 0.46, 0.93); set(28, 0.54, 0.93);
  landmarks[25] = pointForKnee(landmarks[23], landmarks[27], kneeAngle, -1);
  landmarks[26] = pointForKnee(landmarks[24], landmarks[28], kneeAngle, 1);
  return withVisibilityOne(landmarks);
}

export function generateSyntheticSetSamples(): AnalysisSample[] {
  requireSyntheticSet();
  const samples: AnalysisSample[] = [];
  const framesPerRep = Math.round((REP_DURATION_MS / 1000) * FPS);
  let repStartMs = 0;

  for (let repIndex = 0; repIndex < REP_COUNT; repIndex += 1) {
    const durationMs = repIndex === REP_COUNT - 1 ? LAST_REP_DURATION_MS : REP_DURATION_MS;
    const endFrame = repIndex === REP_COUNT - 1 ? framesPerRep + 1 : framesPerRep;
    for (let frame = 0; frame < endFrame; frame += 1) {
      const timestampMs = repStartMs + frame * (durationMs / framesPerRep);
      samples.push({
        timestampMs,
        landmarks: squatLandmarks(frame / framesPerRep, repIndex),
        confidence: 1,
        aspectRatio: ASPECT_RATIO,
      });
    }
    repStartMs += durationMs;
  }
  return samples;
}

export function createSyntheticSetPreview(): {
  snapshot: LiveSetSnapshot;
  lastRep: RepMeasurement;
  analysis: SetAnalysis;
} {
  requireSyntheticSet();
  const samples = generateSyntheticSetSamples();
  const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: ASPECT_RATIO });
  const lastRepStartMs = (REP_COUNT - 1) * REP_DURATION_MS;
  const snapshotAtMs = lastRepStartMs + LAST_REP_DURATION_MS / 3;
  const repEndTimes = Array.from({ length: REP_COUNT }, (_, repIndex) =>
    (repIndex + 1) * REP_DURATION_MS + (repIndex === REP_COUNT - 1 ? LAST_REP_DURATION_MS - REP_DURATION_MS : 0),
  );
  let snapshot: LiveSetSnapshot | null = null;
  let lastRep: RepMeasurement | null = null;

  for (const sample of samples) {
    analyzer.push(sample);
    if (sample.timestampMs === snapshotAtMs) snapshot = analyzer.snapshot();
    const completedRepIndex = repEndTimes.indexOf(sample.timestampMs);
    if (completedRepIndex !== -1) {
      const repNumber = completedRepIndex + 1;
      const rep = analyzer.completeRep({
        repNumber,
        startMs: sample.timestampMs - (repNumber === REP_COUNT ? LAST_REP_DURATION_MS : REP_DURATION_MS),
        endMs: sample.timestampMs,
      });
      if (rep && repNumber < REP_COUNT) lastRep = rep;
    }
  }

  if (!snapshot || !lastRep) throw new Error("Synthetic set fixture did not produce the expected preview state.");
  return { snapshot, lastRep, analysis: analyzer.analysis() };
}

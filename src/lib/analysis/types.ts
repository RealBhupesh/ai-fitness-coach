import type { ExerciseId, Landmark } from "@/lib/pose/types";

export type MeasuredExerciseId = "squat" | "bicep_curl" | "pushup" | "lunge";

export type AnalysisSample = { timestampMs: number; landmarks: Landmark[]; confidence?: number; aspectRatio?: number };

export type FormCheck = {
  key: string;
  label: string;
  value: number | null;
  unit: "deg" | "in" | "s" | "ratio";
  target: string;
  score: number;
  passed: boolean;
  reliable: boolean;
  note?: string;
};

export type RepMeasurement = {
  repNumber: number;
  startMs: number;
  endMs: number;
  lowMs: number;
  highMs: number;
  durationS: number;
  concentricS: number;
  travelIn: number | null;
  horizontalDriftIn: number | null;
  topSpeedInPerS: number | null;
  avgSpeedInPerS: number | null;
  kneeAngleBottom: number | null;
  kneeAngleTop: number | null;
  elbowAngleBottom: number | null;
  elbowAngleTop: number | null;
  backLeanDeg: number | null;
  score: number;
  verdict: "pass" | "warning" | "fail";
  checks: FormCheck[];
  failedChecks: string[];
  biggestFault: { key: string; label: string; cue: string } | null;
  velocity: Array<{ timestampMs: number; inchesPerSecond: number }>;
  sampleCount: number;
};

export type LiveSetSnapshot = {
  repCount: number;
  currentRep: number;
  elapsedMs: number;
  phase: "up" | "down" | "hold" | "unknown";
  travelIn: number | null;
  travelPartialIn: number | null;
  currentSpeedInPerS: number | null;
  peakSpeedInPerS: number | null;
  kneeAngle: number | null;
  elbowAngle: number | null;
  backLeanDeg: number | null;
  scaleReady: boolean;
  scaleBasis: string;
  message: string;
};

export type SetAnalysis = {
  exerciseId: ExerciseId;
  heightCm: number | null;
  scaleBasis: string;
  inchesPerUnit: number | null;
  repCount: number;
  reps: RepMeasurement[];
  overallScore: number;
  averageRepScore: number;
  speedLossPercent: number | null;
  strongPoints: string[];
  fixes: string[];
  limitations: string[];
};

/**
 * Per-rep measurements the form checks read. Every field is null when the
 * joints it depends on were below the visibility floor, or the rep had too
 * few samples. Ratios are divided by torso length (shoulder midpoint to hip midpoint).
 */
export type RepFeatures = {
  sampleCount: number;
  durationS: number;
  travelIn: number | null;
  horizontalDriftIn: number | null;
  kneeBottom: number | null;
  kneeTop: number | null;
  kneeFrontBottom: number | null;
  kneeSymmetryBottom: number | null;
  elbowBottom: number | null;
  elbowTop: number | null;
  elbowSymmetryBottom: number | null;
  backLeanBottom: number | null;
  backLeanTop: number | null;
  kneeOverAnkleMean: number | null;
  kneeOverAnkleFront: number | null;
  hipLevelRatio: number | null;
  bodyLineDeg: number | null;
  shoulderStackRatio: number | null;
  wristStackRatio: number | null;
  elbowDriftToTopRatio: number | null;
  elbowDriftToBottomRatio: number | null;
  shoulderTravelRatio: number | null;
};

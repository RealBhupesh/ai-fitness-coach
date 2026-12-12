import { clamp } from "@/lib/pose/math";
import type { ExerciseId } from "@/lib/pose/types";
import type { FormCheck, MeasuredExerciseId, RepFeatures, RepMeasurement } from "@/lib/analysis/types";

export const MEASURED_EXERCISES: readonly MeasuredExerciseId[] = ["squat", "bicep_curl", "pushup", "lunge"];

export function isMeasuredExercise(exerciseId: ExerciseId): exerciseId is MeasuredExerciseId {
  return (MEASURED_EXERCISES as readonly string[]).includes(exerciseId);
}

export const PASS_SCORE = 70;
export const VERDICT_PASS_SCORE = 80;
export const VERDICT_WARNING_SCORE = 65;

type CheckDef = {
  key: string;
  label: string;
  unit: FormCheck["unit"];
  /** Human target shown in the table and cue. */
  target: string;
  /** What the value is called in a cue, e.g. "knee angle". */
  name: string;
  /** Pass bounds. Use +/-Infinity for one-sided checks. */
  min: number;
  max: number;
  /** Optional narrower zone that scores 100. Defaults to the pass bounds. */
  idealMin?: number;
  idealMax?: number;
  /** Distance beyond a pass bound at which the score reaches 0. */
  tolerance: number;
  pick: (features: RepFeatures) => number | null;
  lowFix: string;
  highFix: string;
  /** Set when the check is an approximation from a single 2D camera. */
  approx?: string;
  needsHeight?: boolean;
};

const deg = 20;

const TEMPO = (min: number, max: number): CheckDef => ({
  key: "tempo",
  label: "Tempo",
  unit: "s",
  target: `${min.toFixed(1)}-${max.toFixed(1)} s`,
  name: "rep time",
  min,
  max,
  tolerance: 2,
  pick: f => f.durationS,
  lowFix: "slow the rep down, control the whole range",
  highFix: "move with more intent, the rep dragged",
});

const HIP_LEVEL = (max: number): CheckDef => ({
  key: "hip_level",
  label: "Hip level",
  unit: "ratio",
  target: `<= ${max.toFixed(2)} torso`,
  name: "hip height difference",
  min: -Infinity,
  max,
  tolerance: 0.1,
  pick: f => f.hipLevelRatio,
  lowFix: "keep hips level",
  highFix: "square your hips, one side dropped",
  approx: "Hip level from a single 2D camera is affected by camera angle.",
});

const BAR_PATH = (): CheckDef => ({
  key: "bar_path",
  label: "Bar path",
  unit: "ratio",
  target: "<= 0.25 of travel",
  name: "sideways drift over travel",
  min: -Infinity,
  max: 0.25,
  tolerance: 0.25,
  pick: f => (f.travelIn && f.horizontalDriftIn !== null && f.travelIn > 0 ? f.horizontalDriftIn / f.travelIn : null),
  lowFix: "keep the path vertical",
  highFix: "keep the bar path vertical, it drifted sideways",
  approx: "Bar path uses the wrist midpoint as the bar and needs a height for scale.",
  needsHeight: true,
});

const DEFS: Record<MeasuredExerciseId, CheckDef[]> = {
  squat: [
    {
      key: "depth", label: "Depth", unit: "deg", target: "86-108 deg", name: "knee angle",
      min: 70, max: 112, idealMin: 86, idealMax: 108, tolerance: deg * 1.5,
      pick: f => f.kneeBottom, lowFix: "you went deeper than needed, stop around parallel", highFix: "sit lower",
    },
    {
      key: "lockout", label: "Lockout", unit: "deg", target: ">= 160 deg", name: "top knee angle",
      min: 160, max: Infinity, tolerance: deg * 1.5,
      pick: f => f.kneeTop, lowFix: "stand all the way up at the top", highFix: "",
    },
    {
      key: "torso_lean", label: "Torso lean", unit: "deg", target: "10-45 deg", name: "back lean",
      min: 10, max: 45, tolerance: deg,
      pick: f => f.backLeanBottom, lowFix: "let the chest tip forward a little", highFix: "lift your chest, you folded forward",
    },
    {
      key: "symmetry", label: "Symmetry", unit: "deg", target: "<= 12 deg", name: "left-right knee gap",
      min: -Infinity, max: 12, tolerance: 15,
      pick: f => f.kneeSymmetryBottom, lowFix: "", highFix: "load both legs evenly",
    },
    {
      key: "knee_over_ankle", label: "Knee over ankle", unit: "ratio", target: "<= 0.30 torso", name: "knee-to-ankle offset",
      min: -Infinity, max: 0.3, tolerance: 0.2,
      pick: f => f.kneeOverAnkleMean, lowFix: "", highFix: "sit back, keep the knee stacked over the ankle",
      approx: "Knee over ankle is ambiguous in 2D: a side view and a front view read the offset differently.",
    },
    { ...HIP_LEVEL(0.1) },
    { ...TEMPO(1.2, 4.0) },
    { ...BAR_PATH() },
  ],
  bicep_curl: [
    {
      key: "elbow_drift", label: "Elbow drift", unit: "ratio", target: "<= 0.20 torso", name: "elbow travel",
      min: -Infinity, max: 0.2, tolerance: 0.15,
      pick: f => f.elbowDriftToTopRatio, lowFix: "", highFix: "pin the elbow to your side, it swung forward",
    },
    {
      key: "shoulder_stability", label: "Shoulder stability", unit: "ratio", target: "<= 0.08 torso", name: "shoulder rise",
      min: -Infinity, max: 0.08, tolerance: 0.08,
      pick: f => f.shoulderTravelRatio, lowFix: "", highFix: "drop the shoulder, do not shrug the weight up",
    },
    {
      key: "torso_swing", label: "Torso swing", unit: "deg", target: "<= 8 deg", name: "back lean change",
      min: -Infinity, max: 8, tolerance: 10,
      pick: f => (f.backLeanTop !== null && f.backLeanBottom !== null ? Math.abs(f.backLeanTop - f.backLeanBottom) : null),
      lowFix: "", highFix: "stay tall, you swung the torso to lift",
    },
    {
      key: "wrist_stack", label: "Wrist stack", unit: "ratio", target: "<= 0.15 torso", name: "wrist-to-elbow offset",
      min: -Infinity, max: 0.15, tolerance: 0.12,
      pick: f => f.wristStackRatio, lowFix: "", highFix: "stack the wrist over the elbow at the bottom",
    },
    {
      key: "top_squeeze", label: "Top squeeze", unit: "deg", target: "<= 65 deg", name: "top elbow angle",
      min: -Infinity, max: 65, tolerance: deg * 1.5,
      pick: f => f.elbowTop, lowFix: "", highFix: "curl higher and squeeze at the top",
    },
    {
      key: "bottom_extension", label: "Bottom extension", unit: "deg", target: ">= 150 deg", name: "bottom elbow angle",
      min: 150, max: Infinity, tolerance: deg * 1.5,
      pick: f => f.elbowBottom, lowFix: "lower all the way down, straighten the arm", highFix: "",
    },
    { ...TEMPO(0.8, 4.0) },
    {
      key: "symmetry", label: "Symmetry", unit: "deg", target: "<= 12 deg", name: "left-right elbow gap",
      min: -Infinity, max: 12, tolerance: 15,
      pick: f => f.elbowSymmetryBottom, lowFix: "", highFix: "lower both arms to the same depth",
    },
  ],
  pushup: [
    {
      key: "depth", label: "Depth", unit: "deg", target: "70-100 deg", name: "elbow angle",
      min: 70, max: 100, tolerance: deg * 1.5,
      pick: f => f.elbowBottom, lowFix: "stop a little higher, you dropped too far", highFix: "lower your chest further",
    },
    {
      key: "body_line", label: "Body line", unit: "deg", target: ">= 160 deg", name: "shoulder-hip-ankle angle",
      min: 160, max: Infinity, tolerance: deg * 1.5,
      pick: f => f.bodyLineDeg, lowFix: "squeeze glutes and brace, keep one straight line", highFix: "",
    },
    {
      key: "shoulder_stack", label: "Shoulder stack", unit: "ratio", target: "<= 0.20 torso", name: "shoulder-to-wrist offset",
      min: -Infinity, max: 0.2, tolerance: 0.15,
      pick: f => f.shoulderStackRatio, lowFix: "", highFix: "keep shoulders over the wrists",
    },
    { ...HIP_LEVEL(0.1) },
    {
      key: "elbow_path", label: "Elbow path", unit: "ratio", target: "<= 0.25 torso", name: "elbow drift",
      min: -Infinity, max: 0.25, tolerance: 0.2,
      pick: f => f.elbowDriftToBottomRatio, lowFix: "", highFix: "keep the elbows on one track, they wandered",
    },
    {
      key: "lockout", label: "Lockout", unit: "deg", target: ">= 155 deg", name: "top elbow angle",
      min: 155, max: Infinity, tolerance: deg * 1.5,
      pick: f => f.elbowTop, lowFix: "press all the way up to straight arms", highFix: "",
    },
    { ...TEMPO(0.8, 5.0) },
    {
      key: "symmetry", label: "Symmetry", unit: "deg", target: "<= 12 deg", name: "left-right elbow gap",
      min: -Infinity, max: 12, tolerance: 15,
      pick: f => f.elbowSymmetryBottom, lowFix: "", highFix: "lower both sides evenly",
    },
  ],
  lunge: [
    {
      key: "front_knee_depth", label: "Front knee depth", unit: "deg", target: "70-115 deg", name: "front knee angle",
      min: 70, max: 115, tolerance: deg * 1.5,
      pick: f => f.kneeFrontBottom, lowFix: "come up a touch, you dropped too deep", highFix: "sink lower into the lunge",
    },
    {
      key: "knee_over_ankle", label: "Knee over ankle", unit: "ratio", target: "<= 0.35 torso", name: "knee-to-ankle offset",
      min: -Infinity, max: 0.35, tolerance: 0.2,
      pick: f => f.kneeOverAnkleFront, lowFix: "", highFix: "step longer, keep the front knee over the ankle",
      approx: "Knee over ankle is ambiguous in 2D: a side view and a front view read the offset differently.",
    },
    {
      key: "torso_lean", label: "Torso lean", unit: "deg", target: "0-30 deg", name: "back lean",
      min: 0, max: 30, tolerance: deg,
      pick: f => f.backLeanBottom, lowFix: "", highFix: "stay tall through the chest",
    },
    { ...HIP_LEVEL(0.1) },
    {
      key: "knee_symmetry", label: "Knee symmetry", unit: "deg", target: "<= 15 deg", name: "left-right knee gap",
      min: -Infinity, max: 15, tolerance: 20,
      pick: f => f.kneeSymmetryBottom, lowFix: "", highFix: "share the load between both legs",
    },
    {
      key: "lockout", label: "Lockout", unit: "deg", target: ">= 155 deg", name: "top knee angle",
      min: 155, max: Infinity, tolerance: deg * 1.5,
      pick: f => f.kneeTop, lowFix: "stand all the way up at the top", highFix: "",
    },
    { ...TEMPO(1.2, 5.0) },
    { ...BAR_PATH() },
  ],
};

/** The eight checks for an exercise, as definitions. */
export function checkKeys(exerciseId: MeasuredExerciseId) {
  return DEFS[exerciseId].map(def => def.key);
}

/**
 * 0-100 tolerance-band score, same shape as `scoreFromRange` in pose/math but with a
 * crisp pass edge: inside the pass bounds is 70-100, outside is always below 70.
 */
export function bandScore(value: number, def: Pick<CheckDef, "min" | "max" | "idealMin" | "idealMax" | "tolerance">) {
  const idealMin = def.idealMin ?? def.min;
  const idealMax = def.idealMax ?? def.max;
  if (value >= idealMin && value <= idealMax) return 100;
  if (value >= def.min && value <= def.max) {
    const gap = value < idealMin ? idealMin - value : value - idealMax;
    const span = value < idealMin ? idealMin - def.min : def.max - idealMax;
    return clamp(Math.round(100 - (30 * gap) / span), PASS_SCORE, 99);
  }
  const over = value < def.min ? def.min - value : value - def.max;
  return clamp(Math.round((PASS_SCORE - 1) * (1 - over / def.tolerance)), 0, PASS_SCORE - 1);
}

function formatValue(value: number, unit: FormCheck["unit"]) {
  if (unit === "deg") return `${Math.round(value)} deg`;
  if (unit === "in") return `${value.toFixed(1)} in`;
  if (unit === "s") return `${value.toFixed(1)} s`;
  return value.toFixed(2);
}

function buildCue(def: CheckDef, value: number, passed: boolean) {
  if (passed) return `${def.label}: ${def.name} was ${formatValue(value, def.unit)} against ${def.target}, on target`;
  const fix = value < def.min ? def.lowFix : def.highFix;
  return `${def.label}: ${fix}, ${def.name} was ${formatValue(value, def.unit)} against ${def.target} target`;
}

function reasonUnreliable(def: CheckDef, features: RepFeatures) {
  if (features.sampleCount < 5) return "Not scored: fewer than 5 samples in this rep.";
  if (def.needsHeight && features.travelIn === null) return "Not scored: needs a height to measure travel.";
  return "Not scored: a joint this check needs was not visible enough.";
}

/** The eight checks for one rep. Unreliable checks carry a null value and are excluded from the score. */
export function evaluateChecks(exerciseId: MeasuredExerciseId, features: RepFeatures): FormCheck[] {
  return DEFS[exerciseId].map(def => {
    const raw = features.sampleCount >= 5 && !(def.needsHeight && features.travelIn === null) ? def.pick(features) : null;
    const value = raw !== null && Number.isFinite(raw) ? raw : null;
    if (value === null) {
      return { key: def.key, label: def.label, value: null, unit: def.unit, target: def.target, score: 0, passed: false, reliable: false, note: reasonUnreliable(def, features) };
    }
    const score = bandScore(value, def);
    return { key: def.key, label: def.label, value, unit: def.unit, target: def.target, score, passed: score >= PASS_SCORE, reliable: true, ...(def.approx ? { note: def.approx } : {}) };
  });
}

/** Mean of the reliable checks, rounded. Unreliable checks are skipped, not scored zero. */
export function scoreChecks(checks: FormCheck[]) {
  const reliable = checks.filter(check => check.reliable);
  if (!reliable.length) return 0;
  return Math.round(reliable.reduce((sum, check) => sum + check.score, 0) / reliable.length);
}

export function verdictFor(score: number): RepMeasurement["verdict"] {
  if (score >= VERDICT_PASS_SCORE) return "pass";
  if (score >= VERDICT_WARNING_SCORE) return "warning";
  return "fail";
}

/** Cue sentence for one check result, written for the next rep. */
export function cueFor(exerciseId: MeasuredExerciseId, check: FormCheck) {
  const def = DEFS[exerciseId].find(item => item.key === check.key);
  if (!def || check.value === null) return `${check.label}: not measured this rep`;
  return buildCue(def, check.value, check.passed);
}

/** The single lowest-scoring reliable check, with its cue. Null only when no check was reliable. */
export function biggestFault(exerciseId: MeasuredExerciseId, checks: FormCheck[]): RepMeasurement["biggestFault"] {
  let worst: FormCheck | null = null;
  for (const check of checks) {
    if (check.reliable && (worst === null || check.score < worst.score)) worst = check;
  }
  if (!worst) return null;
  return { key: worst.key, label: worst.label, cue: cueFor(exerciseId, worst) };
}

/** Everything a rep needs from the checks module in one call. */
export function judgeRep(exerciseId: MeasuredExerciseId, features: RepFeatures) {
  const checks = evaluateChecks(exerciseId, features);
  const score = scoreChecks(checks);
  return {
    checks,
    score,
    verdict: verdictFor(score),
    failedChecks: checks.filter(check => check.reliable && !check.passed).map(check => check.key),
    biggestFault: biggestFault(exerciseId, checks),
  };
}

type CheckStat = { key: string; label: string; target: string; mean: number; reliableReps: number; failedReps: number; worst: FormCheck };

function collectStats(reps: RepMeasurement[]): CheckStat[] {
  const byKey = new Map<string, { label: string; target: string; scores: number[]; failed: number; worst: FormCheck }>();
  for (const rep of reps) {
    for (const check of rep.checks) {
      if (!check.reliable) continue;
      const entry = byKey.get(check.key) ?? { label: check.label, target: check.target, scores: [], failed: 0, worst: check };
      entry.scores.push(check.score);
      if (!check.passed) entry.failed += 1;
      if (check.score < entry.worst.score) entry.worst = check;
      byKey.set(check.key, entry);
    }
  }
  return [...byKey.entries()].map(([key, entry]) => ({
    key,
    label: entry.label,
    target: entry.target,
    mean: entry.scores.reduce((sum, score) => sum + score, 0) / entry.scores.length,
    reliableReps: entry.scores.length,
    failedReps: entry.failed,
    worst: entry.worst,
  }));
}

/**
 * Set-level feedback: the two checks with the highest mean score, and the one check
 * with the lowest mean that failed on at least half its reliable reps. If nothing
 * failed that often, the lowest-scoring check is offered as the next thing to sharpen.
 */
export function summarizeChecks(exerciseId: MeasuredExerciseId, reps: RepMeasurement[]) {
  const stats = collectStats(reps);
  if (!stats.length) return { strongPoints: [] as string[], fixes: [] as string[] };

  const failing = stats.filter(stat => stat.failedReps * 2 >= stat.reliableReps && stat.failedReps > 0).sort((a, b) => a.mean - b.mean);
  const fixStat = failing[0] ?? [...stats].sort((a, b) => a.mean - b.mean)[0];
  const fix = failing[0]
    ? cueFor(exerciseId, fixStat.worst)
    : `Next to sharpen: ${fixStat.label}, averaged ${Math.round(fixStat.mean)}/100 against ${fixStat.target}`;

  const strongPoints = stats
    .filter(stat => stat.key !== fixStat.key)
    .sort((a, b) => b.mean - a.mean)
    .slice(0, 2)
    .map(stat => `${stat.label}: averaged ${Math.round(stat.mean)}/100 over ${stat.reliableReps} rep${stat.reliableReps === 1 ? "" : "s"}, target ${stat.target}`);

  return { strongPoints, fixes: [fix] };
}

/** Notes for checks that are approximations from one 2D camera, for the limitations list. */
export function approximateCheckNotes(exerciseId: MeasuredExerciseId) {
  return DEFS[exerciseId].filter(def => def.approx).map(def => `${def.label} (approximate): ${def.approx}`);
}

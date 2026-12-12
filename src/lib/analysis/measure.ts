import { approximateCheckNotes, judgeRep, summarizeChecks } from "@/lib/analysis/checks";
import { jointAngle, leanFromVertical, LM, midpoint, point, toIsotropic, WRIST_VISIBILITY_MIN, type Point } from "@/lib/analysis/geometry";
import type { AnalysisSample, LiveSetSnapshot, MeasuredExerciseId, RepFeatures, RepMeasurement, SetAnalysis } from "@/lib/analysis/types";
import type { Landmark } from "@/lib/pose/types";

export const BUFFER_MS = 20_000;
export const MIN_REP_SAMPLES = 5;
export const SCALE_ASSUMPTION = "nose-to-ankle taken as 90% of standing height, +/-5%";
const HEIGHT_FRACTION = 0.9;
const HOLD_SPEED = 0.05; // frame heights per second below which the load point counts as holding
const NO_HEIGHT_BASIS = "No height set: inches unavailable. Set your height to get inch values.";
const WAITING_BASIS = `Waiting for an upright frame to set scale (${SCALE_ASSUMPTION}).`;

export type SetAnalyzerOptions = { exerciseId: MeasuredExerciseId; heightCm: number | null | undefined; aspectRatio: number };

type SidePair = { left: number | null; right: number | null; mean: number | null };

const meanOf = (values: Array<number | null>) => {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
};

function pairOf(left: number | null, right: number | null): SidePair {
  return { left, right, mean: meanOf([left, right]) };
}

/** Joint angle on each side, plus the mean over the sides that are visible. */
function sideAngles(lms: Landmark[], leftIds: [number, number, number], rightIds: [number, number, number]): SidePair {
  const one = (ids: [number, number, number]) => jointAngle(point(lms, ids[0]), point(lms, ids[1]), point(lms, ids[2]));
  return pairOf(one(leftIds), one(rightIds));
}

const kneeAngles = (lms: Landmark[]) => sideAngles(lms, [LM.leftHip, LM.leftKnee, LM.leftAnkle], [LM.rightHip, LM.rightKnee, LM.rightAnkle]);
const elbowAngles = (lms: Landmark[]) => sideAngles(lms, [LM.leftShoulder, LM.leftElbow, LM.leftWrist], [LM.rightShoulder, LM.rightElbow, LM.rightWrist]);

const shoulderMid = (lms: Landmark[]) => midpoint(point(lms, LM.leftShoulder), point(lms, LM.rightShoulder));
const hipMid = (lms: Landmark[]) => midpoint(point(lms, LM.leftHip), point(lms, LM.rightHip));

const backLean = (lms: Landmark[]) => leanFromVertical(hipMid(lms), shoulderMid(lms));

function torsoLength(lms: Landmark[]) {
  const shoulders = shoulderMid(lms);
  const hips = hipMid(lms);
  if (!shoulders || !hips) return null;
  const length = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  return length > 1e-6 ? length : null;
}

function hasBothWrists(lms: Landmark[]) {
  return Boolean(point(lms, LM.leftWrist, WRIST_VISIBILITY_MIN) && point(lms, LM.rightWrist, WRIST_VISIBILITY_MIN));
}

/** Load point of one sample: wrist midpoint when allowed and visible, else shoulder midpoint. */
function loadPointOf(lms: Landmark[], useWrists: boolean): Point | null {
  if (useWrists) {
    const wrists = midpoint(point(lms, LM.leftWrist, WRIST_VISIBILITY_MIN), point(lms, LM.rightWrist, WRIST_VISIBILITY_MIN));
    if (wrists) return wrists;
    return null;
  }
  return shoulderMid(lms);
}

/** Wrists stand in for the bar unless this is a pushup or the wrists were mostly out of sight. */
function shouldUseWristMidpoint(exerciseId: MeasuredExerciseId, samples: AnalysisSample[]) {
  if (exerciseId === "pushup" || !samples.length) return false;
  return samples.filter(sample => hasBothWrists(sample.landmarks)).length / samples.length >= 0.8;
}

type LoadSample = { timestampMs: number; lms: Landmark[]; load: Point };

function loadSeries(exerciseId: MeasuredExerciseId, samples: AnalysisSample[], defaultAspectRatio: number, cache: WeakMap<AnalysisSample, Landmark[]>): { series: LoadSample[]; usedWrists: boolean } {
  const usedWrists = shouldUseWristMidpoint(exerciseId, samples);
  const series: LoadSample[] = [];
  for (const sample of samples) {
    const ratio = Number.isFinite(sample.aspectRatio) && (sample.aspectRatio ?? 0) > 0 ? sample.aspectRatio! : defaultAspectRatio;
    let landmarks = cache.get(sample);
    if (!landmarks) {
      landmarks = toIsotropic(sample.landmarks, ratio);
      cache.set(sample, landmarks);
    }
    const load = loadPointOf(landmarks, usedWrists);
    if (load) {
      // Center each sample in its own frame so aspect-ratio changes do not appear as drift.
      series.push({ timestampMs: sample.timestampMs, lms: landmarks, load: { ...load, x: load.x - 0.5 * ratio } });
    }
  }
  return { series, usedWrists };
}

/** Vertical speed in frame-heights per second, up positive, smoothed over 3 samples. */
function smoothedVerticalSpeed(series: LoadSample[]) {
  const raw: number[] = [0];
  for (let i = 1; i < series.length; i++) {
    const dt = (series[i].timestampMs - series[i - 1].timestampMs) / 1000;
    raw.push(dt > 0 ? -(series[i].load.y - series[i - 1].load.y) / dt : 0);
  }
  if (raw.length > 1) raw[0] = raw[1];
  return raw.map((_, i) => {
    const window = raw.slice(Math.max(0, i - 1), Math.min(raw.length, i + 2));
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

function pickLowHigh(series: LoadSample[]) {
  // Image y grows downward: the lowest position has the largest y.
  const lastIndex = series.length - 1;
  let lowIndex = 0;
  let highIndex = 0;
  series.forEach((item, index) => {
    if (item.load.y > series[lowIndex].load.y) lowIndex = index;
    if (item.load.y < series[highIndex].load.y) highIndex = index;
  });
  // A rep can start at the top (squat: top, bottom, top) or at the bottom (curl: bottom, top, bottom).
  // Pair the global low with the best high after it, and the global high with the best low before it.
  let afterLow = -1;
  for (let i = lowIndex + 1; i <= lastIndex; i++) if (afterLow < 0 || series[i].load.y < series[afterLow].load.y) afterLow = i;
  let beforeHigh = -1;
  for (let i = 0; i < highIndex; i++) if (beforeHigh < 0 || series[i].load.y > series[beforeHigh].load.y) beforeHigh = i;
  const travelA = afterLow >= 0 ? series[lowIndex].load.y - series[afterLow].load.y : -1;
  const travelB = beforeHigh >= 0 ? series[beforeHigh].load.y - series[highIndex].load.y : -1;
  if (travelA < 0 && travelB < 0) return { low: lowIndex, high: highIndex };
  return travelA >= travelB ? { low: lowIndex, high: afterLow } : { low: beforeHigh, high: highIndex };
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function perSideRatio(lms: Landmark[], torso: number | null, ids: Array<[number, number]>, axis: "x") {
  if (!torso) return null;
  const values = ids.map(([a, b]) => {
    const pa = point(lms, a);
    const pb = point(lms, b);
    return pa && pb ? Math.abs(pa[axis] - pb[axis]) / torso : null;
  });
  return meanOf(values);
}

function elbowMeanX(lms: Landmark[]) {
  return meanOf([point(lms, LM.leftElbow)?.x ?? null, point(lms, LM.rightElbow)?.x ?? null]);
}

function featuresFor(series: LoadSample[], low: number, high: number, durationS: number, travelIn: number | null, driftIn: number | null): RepFeatures {
  const lowLms = series[low].lms;
  const highLms = series[high].lms;
  const firstLms = series[0].lms;
  const torso = torsoLength(lowLms) ?? torsoLength(firstLms);

  const kneeLow = kneeAngles(lowLms);
  const kneeHigh = kneeAngles(highLms);
  const elbowLow = elbowAngles(lowLms);
  const elbowHigh = elbowAngles(highLms);

  const symmetry = (pair: SidePair) => (pair.left !== null && pair.right !== null ? Math.abs(pair.left - pair.right) : null);
  const frontKnee = kneeLow.left !== null && kneeLow.right !== null ? Math.min(kneeLow.left, kneeLow.right) : kneeLow.mean;

  const kneeOffset = (side: "left" | "right") => {
    if (!torso) return null;
    const knee = point(lowLms, side === "left" ? LM.leftKnee : LM.rightKnee);
    const ankle = point(lowLms, side === "left" ? LM.leftAnkle : LM.rightAnkle);
    return knee && ankle ? Math.abs(knee.x - ankle.x) / torso : null;
  };
  const leftOffset = kneeOffset("left");
  const rightOffset = kneeOffset("right");
  const frontOffset =
    kneeLow.left !== null && kneeLow.right !== null ? (kneeLow.left <= kneeLow.right ? leftOffset : rightOffset) : meanOf([leftOffset, rightOffset]);

  const leftHip = point(lowLms, LM.leftHip);
  const rightHip = point(lowLms, LM.rightHip);
  const hipLevelRatio = torso && leftHip && rightHip ? Math.abs(leftHip.y - rightHip.y) / torso : null;

  const bodyLine = meanOf([
    jointAngle(point(lowLms, LM.leftShoulder), point(lowLms, LM.leftHip), point(lowLms, LM.leftAnkle)),
    jointAngle(point(lowLms, LM.rightShoulder), point(lowLms, LM.rightHip), point(lowLms, LM.rightAnkle)),
  ]);

  const startElbowX = elbowMeanX(firstLms);
  const topElbowX = elbowMeanX(highLms);
  const bottomElbowX = elbowMeanX(lowLms);

  const shoulderYs = series.map(item => shoulderMid(item.lms)?.y).filter((y): y is number => y !== undefined);
  const shoulderTravelRatio = torso && shoulderYs.length >= MIN_REP_SAMPLES ? (Math.max(...shoulderYs) - Math.min(...shoulderYs)) / torso : null;

  return {
    sampleCount: series.length,
    durationS,
    travelIn,
    horizontalDriftIn: driftIn,
    kneeBottom: kneeLow.mean,
    kneeTop: kneeHigh.mean,
    kneeFrontBottom: frontKnee,
    kneeSymmetryBottom: symmetry(kneeLow),
    elbowBottom: elbowLow.mean,
    elbowTop: elbowHigh.mean,
    elbowSymmetryBottom: symmetry(elbowLow),
    backLeanBottom: backLean(lowLms),
    backLeanTop: backLean(highLms),
    kneeOverAnkleMean: meanOf([leftOffset, rightOffset]),
    kneeOverAnkleFront: frontOffset,
    hipLevelRatio,
    bodyLineDeg: bodyLine,
    shoulderStackRatio: perSideRatio(lowLms, torso, [[LM.leftShoulder, LM.leftWrist], [LM.rightShoulder, LM.rightWrist]], "x"),
    wristStackRatio: perSideRatio(lowLms, torso, [[LM.leftWrist, LM.leftElbow], [LM.rightWrist, LM.rightElbow]], "x"),
    elbowDriftToTopRatio: torso && startElbowX !== null && topElbowX !== null ? Math.abs(topElbowX - startElbowX) / torso : null,
    elbowDriftToBottomRatio: torso && startElbowX !== null && bottomElbowX !== null ? Math.abs(bottomElbowX - startElbowX) / torso : null,
    shoulderTravelRatio,
  };
}

export function createSetAnalyzer(options: SetAnalyzerOptions) {
  const { exerciseId } = options;
  const aspectRatio = Number.isFinite(options.aspectRatio) && options.aspectRatio > 0 ? options.aspectRatio : 1;
  const heightCm = typeof options.heightCm === "number" && Number.isFinite(options.heightCm) && options.heightCm > 0 ? options.heightCm : null;

  let buffer: AnalysisSample[] = [];
  const isotropicCache = new WeakMap<AnalysisSample, Landmark[]>();
  let reps: RepMeasurement[] = [];
  let repsSeen = 0;
  let bestGap = 0;
  let firstTimestampMs: number | null = null;
  let repStartMs: number | null = null;

  const inchesPerUnit = (): number | null => (heightCm !== null && bestGap > 0 ? (heightCm * HEIGHT_FRACTION) / 2.54 / bestGap : null);

  const scaleBasis = () => {
    if (heightCm === null) return NO_HEIGHT_BASIS;
    return bestGap > 0 ? SCALE_ASSUMPTION : WAITING_BASIS;
  };

  const trackScale = (lms: Landmark[]) => {
    const nose = point(lms, LM.nose);
    const ankles = midpoint(point(lms, LM.leftAnkle), point(lms, LM.rightAnkle));
    if (!nose || !ankles) return;
    const gap = ankles.y - nose.y;
    if (gap > bestGap) bestGap = gap;
  };

  const toInches = (units: number | null) => {
    const scale = inchesPerUnit();
    return units === null || scale === null ? null : units * scale;
  };

  const buildSnapshot = (): LiveSetSnapshot => {
    const latestSample = buffer[buffer.length - 1];
    let latestLandmarks: Landmark[] | undefined;
    if (latestSample) {
      latestLandmarks = isotropicCache.get(latestSample);
      if (!latestLandmarks) {
        latestLandmarks = toIsotropic(latestSample.landmarks, latestSample.aspectRatio ?? aspectRatio);
        isotropicCache.set(latestSample, latestLandmarks);
      }
    }
    const latest = latestSample && latestLandmarks ? { ...latestSample, landmarks: latestLandmarks } : undefined;
    const scale = inchesPerUnit();
    const lastRep = reps[reps.length - 1];
    const base = {
      repCount: repsSeen,
      currentRep: repsSeen + 1,
      scaleReady: scale !== null,
      scaleBasis: scaleBasis(),
    };
    if (!latest) {
      return {
        ...base, elapsedMs: 0, phase: "unknown", travelIn: null, travelPartialIn: null, currentSpeedInPerS: null, peakSpeedInPerS: null,
        kneeAngle: null, elbowAngle: null, backLeanDeg: null, message: "Waiting for pose data.",
      };
    }
    const since = buffer.filter(sample => repStartMs === null || sample.timestampMs >= repStartMs);
    const { series } = loadSeries(exerciseId, since, aspectRatio, isotropicCache);
    const speeds = smoothedVerticalSpeed(series);
    const lastSpeed = speeds.length >= 3 ? speeds[speeds.length - 1] : null;
    const phase: LiveSetSnapshot["phase"] = lastSpeed === null ? "unknown" : lastSpeed > HOLD_SPEED ? "up" : lastSpeed < -HOLD_SPEED ? "down" : "hold";
    const ys = series.map(item => item.load.y);
    const partialUnits = ys.length ? Math.max(...ys) - Math.min(...ys) : null;
    const peakUnits = speeds.length ? Math.max(...speeds.map(Math.abs)) : null;
    const knee = kneeAngles(latest.landmarks).mean;
    const elbow = elbowAngles(latest.landmarks).mean;
    return {
      ...base,
      elapsedMs: Math.max(0, latest.timestampMs - (firstTimestampMs ?? latest.timestampMs)),
      phase,
      travelIn: lastRep?.travelIn ?? null,
      travelPartialIn: toInches(partialUnits),
      currentSpeedInPerS: toInches(lastSpeed === null ? null : Math.abs(lastSpeed)),
      peakSpeedInPerS: toInches(peakUnits),
      kneeAngle: knee,
      elbowAngle: elbow,
      backLeanDeg: backLean(latest.landmarks),
      message: heightCm === null ? "Set your height for inches." : scale === null ? "Stand upright in frame to set scale." : "Measuring.",
    };
  };

  const push = (sample: AnalysisSample): LiveSetSnapshot => {
    const sampleAspectRatio = Number.isFinite(sample.aspectRatio) && (sample.aspectRatio ?? 0) > 0 ? sample.aspectRatio : aspectRatio;
    const storedSample = { ...sample, aspectRatio: sampleAspectRatio };
    buffer.push(storedSample);
    firstTimestampMs ??= sample.timestampMs;
    repStartMs ??= sample.timestampMs;
    const cutoff = sample.timestampMs - BUFFER_MS;
    if (buffer[0].timestampMs < cutoff) buffer = buffer.filter(item => item.timestampMs >= cutoff);
    trackScale(sample.landmarks);
    return buildSnapshot();
  };

  const completeRep = (window: { repNumber: number; startMs: number; endMs: number }): RepMeasurement | null => {
    repsSeen += 1;
    repStartMs = window.endMs;
    const samples = buffer.filter(sample => sample.timestampMs >= window.startMs && sample.timestampMs <= window.endMs);
    if (samples.length < MIN_REP_SAMPLES) return null;
    const { series } = loadSeries(exerciseId, samples, aspectRatio, isotropicCache);
    if (series.length < MIN_REP_SAMPLES) return null;

    const { low, high } = pickLowHigh(series);
    const lowSample = series[low];
    const highSample = series[high];
    const travelUnits = Math.max(0, lowSample.load.y - highSample.load.y);
    const driftUnits = Math.abs(lowSample.load.x - highSample.load.x); // x already scaled by aspect ratio
    const travelIn = toInches(travelUnits);
    const driftIn = toInches(driftUnits);
    const durationS = Math.max(0, (window.endMs - window.startMs) / 1000);
    const concentricS = Math.max(0, (highSample.timestampMs - lowSample.timestampMs) / 1000);

    const scale = inchesPerUnit();
    const speeds = smoothedVerticalSpeed(series);
    const velocity = scale === null ? [] : series.map((item, index) => ({ timestampMs: item.timestampMs, inchesPerSecond: speeds[index] * scale }));
    const concentric = velocity.filter(item => item.timestampMs >= lowSample.timestampMs && item.timestampMs <= highSample.timestampMs);
    const topSpeed = concentric.length ? Math.max(...concentric.map(item => item.inchesPerSecond)) : null;
    const avgSpeed = travelIn !== null && concentricS > 0 ? travelIn / concentricS : null;

    const features = featuresFor(series, low, high, durationS, travelIn, driftIn);
    const judged = judgeRep(exerciseId, features);

    const rep: RepMeasurement = {
      repNumber: window.repNumber,
      startMs: window.startMs,
      endMs: window.endMs,
      lowMs: lowSample.timestampMs,
      highMs: highSample.timestampMs,
      durationS,
      concentricS,
      travelIn,
      horizontalDriftIn: driftIn,
      topSpeedInPerS: topSpeed,
      avgSpeedInPerS: avgSpeed,
      kneeAngleBottom: features.kneeBottom,
      kneeAngleTop: features.kneeTop,
      elbowAngleBottom: features.elbowBottom,
      elbowAngleTop: features.elbowTop,
      backLeanDeg: features.backLeanBottom,
      score: judged.score,
      verdict: judged.verdict,
      checks: judged.checks,
      failedChecks: judged.failedChecks,
      biggestFault: judged.biggestFault,
      velocity,
      sampleCount: series.length,
    };
    reps.push(rep);
    return rep;
  };

  const analysis = (): SetAnalysis => {
    const scores = reps.map(rep => rep.score);
    const averageRepScore = scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : 0;
    const first = reps[0]?.avgSpeedInPerS ?? null;
    const last = reps[reps.length - 1]?.avgSpeedInPerS ?? null;
    const speedLossPercent = reps.length >= 2 && first !== null && last !== null && first > 0 ? round1(((first - last) / first) * 100) : null;
    const { strongPoints, fixes } = summarizeChecks(exerciseId, reps);

    const limitations = [
      "2D single camera: angles, lean and offsets are projections of the movement, not true 3D values.",
      "The wrist midpoint stands in for the bar; shoulders are used when the wrists are not visible, and always for pushups.",
      `Inch values assume ${SCALE_ASSUMPTION}.`,
      ...approximateCheckNotes(exerciseId),
    ];
    if (heightCm === null) limitations.push("No height set, so inches and speeds are unavailable and the bar path check is not scored.");
    if (exerciseId === "pushup") limitations.push("Pushup scale needs an upright standing frame at some point in the last 20 seconds.");
    if (repsSeen > reps.length) limitations.push(`${repsSeen - reps.length} rep(s) had too few usable samples and were not measured.`);

    return {
      exerciseId,
      heightCm,
      scaleBasis: scaleBasis(),
      inchesPerUnit: inchesPerUnit(),
      repCount: reps.length,
      reps: [...reps],
      overallScore: averageRepScore,
      averageRepScore,
      speedLossPercent,
      strongPoints,
      fixes,
      limitations,
    };
  };

  const reset = () => {
    buffer = [];
    reps = [];
    repsSeen = 0;
    bestGap = 0;
    firstTimestampMs = null;
    repStartMs = null;
  };

  return { push, completeRep, snapshot: buildSnapshot, analysis, reset };
}

export type SetAnalyzer = ReturnType<typeof createSetAnalyzer>;

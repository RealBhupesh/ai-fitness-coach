import { describe, expect, it } from "vitest";
import { createSetAnalyzer, SCALE_ASSUMPTION } from "@/lib/analysis/measure";
import type { AnalysisSample } from "@/lib/analysis/types";
import type { Landmark } from "@/lib/pose/types";

const FPS = 30;
const DT = 1000 / FPS;
const HEIGHT_CM = 180;
// nose y 0.15, ankle y 0.95 -> gap 0.8 of the frame height.
const GAP = 0.8;
const INCHES_PER_UNIT = (HEIGHT_CM * 0.9) / 2.54 / GAP;

type PoseOptions = { loadY: number; wristVisibility?: number; shoulderY?: number };

/** Standing figure; the wrists are the load point and move to `loadY`. Shoulders can move with `shoulderY`. */
function pose({ loadY, wristVisibility = 1, shoulderY = 0.3 }: PoseOptions): Landmark[] {
  const lms: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const set = (index: number, x: number, y: number, visibility = 1) => (lms[index] = { x, y, visibility });
  set(0, 0.5, 0.15);
  set(11, 0.55, shoulderY);
  set(12, 0.45, shoulderY);
  set(13, 0.57, 0.42);
  set(14, 0.43, 0.42);
  set(15, 0.55, loadY, wristVisibility);
  set(16, 0.45, loadY, wristVisibility);
  set(23, 0.53, 0.55);
  set(24, 0.47, 0.55);
  set(25, 0.54, 0.75);
  set(26, 0.46, 0.75);
  set(27, 0.54, 0.95);
  set(28, 0.46, 0.95);
  return lms;
}

/** One rep: starts at the top, goes down to the bottom at half time, comes back to the top. */
function repSamples(startMs: number, seconds: number, opts: { top?: number; bottom?: number; wristVisibility?: number; moveShoulders?: boolean } = {}) {
  const { top = 0.4, bottom = 0.6, wristVisibility = 1, moveShoulders = false } = opts;
  const count = Math.round(seconds * FPS);
  const samples: AnalysisSample[] = [];
  for (let i = 0; i <= count; i++) {
    const y = top + ((bottom - top) * (1 - Math.cos((2 * Math.PI * i) / count))) / 2;
    samples.push({ timestampMs: startMs + i * DT, landmarks: pose({ loadY: y, wristVisibility, shoulderY: moveShoulders ? y - 0.1 : 0.3 }) });
  }
  return { samples, endMs: startMs + count * DT };
}

function runThreeReps(heightCm: number | null) {
  const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm, aspectRatio: 16 / 9 });
  let cursor = 0;
  const durations = [3.0, 3.4, 4.0];
  const reps = durations.map((seconds, index) => {
    const { samples, endMs } = repSamples(cursor, seconds);
    samples.forEach(sample => analyzer.push(sample));
    const rep = analyzer.completeRep({ repNumber: index + 1, startMs: cursor, endMs });
    cursor = endMs + DT;
    return rep;
  });
  return { analyzer, reps };
}

describe("rep measurement with a known height", () => {
  const { analyzer, reps } = runThreeReps(HEIGHT_CM);

  it("measures all three reps", () => {
    expect(reps.every(rep => rep !== null)).toBe(true);
    expect(analyzer.analysis().repCount).toBe(3);
  });

  it("converts vertical travel to inches from the stated height", () => {
    const expected = 0.2 * INCHES_PER_UNIT; // 0.2 of the frame height
    for (const rep of reps) expect(rep!.travelIn).toBeCloseTo(expected, 1);
    expect(analyzer.analysis().inchesPerUnit).toBeCloseTo(INCHES_PER_UNIT, 4);
  });

  it("reports rep duration and concentric time", () => {
    expect(reps[0]!.durationS).toBeCloseTo(3.0, 2);
    expect(reps[1]!.durationS).toBeCloseTo(3.4, 2);
    expect(reps[2]!.durationS).toBeCloseTo(4.0, 2);
    expect(reps[0]!.concentricS).toBeCloseTo(1.5, 1);
    expect(reps[2]!.concentricS).toBeCloseTo(2.0, 1);
  });

  it("keeps top speed above average speed and slows down rep to rep", () => {
    for (const rep of reps) {
      expect(rep!.topSpeedInPerS!).toBeGreaterThan(rep!.avgSpeedInPerS!);
      expect(rep!.avgSpeedInPerS!).toBeGreaterThan(0);
    }
    expect(reps[0]!.avgSpeedInPerS!).toBeGreaterThan(reps[1]!.avgSpeedInPerS!);
    expect(reps[1]!.avgSpeedInPerS!).toBeGreaterThan(reps[2]!.avgSpeedInPerS!);
    expect(reps[0]!.topSpeedInPerS!).toBeGreaterThan(reps[2]!.topSpeedInPerS!);
  });

  it("computes avg speed as travel over concentric time", () => {
    const rep = reps[0]!;
    expect(rep.avgSpeedInPerS!).toBeCloseTo(rep.travelIn! / rep.concentricS, 6);
  });

  it("computes speed loss first to last, rounded to one decimal", () => {
    const first = reps[0]!.avgSpeedInPerS!;
    const last = reps[2]!.avgSpeedInPerS!;
    const loss = analyzer.analysis().speedLossPercent!;
    expect(loss).toBe(Math.round(((first - last) / first) * 1000) / 10);
    expect(loss).toBeGreaterThan(20);
    expect(loss).toBeLessThan(30);
  });

  it("states the scale assumption", () => {
    expect(analyzer.analysis().scaleBasis).toBe(SCALE_ASSUMPTION);
  });

  it("fills the velocity trace in inches per second", () => {
    expect(reps[0]!.velocity.length).toBe(reps[0]!.sampleCount);
  });

  it("lists wrist-as-bar and the nose-to-ankle assumption in the limitations", () => {
    const text = analyzer.analysis().limitations.join(" ");
    expect(text).toMatch(/wrist midpoint stands in for the bar/);
    expect(text).toMatch(/90% of standing height/);
  });
});

describe("per-sample aspect ratio", () => {
  function measureDrift(sampleAspectRatio: number | undefined | ((index: number, count: number) => number | undefined), fallbackRatio: number) {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: fallbackRatio });
    const { samples, endMs } = repSamples(0, 2);
    samples.forEach((sample, index) => {
      const progress = index / (samples.length - 1);
      const horizontalInches = 4 * progress;
      const currentAspectRatio = typeof sampleAspectRatio === "function" ? sampleAspectRatio(index, samples.length) : sampleAspectRatio;
      const ratio = currentAspectRatio ?? fallbackRatio;
      const centerX = 0.5 + (horizontalInches / INCHES_PER_UNIT) / ratio;
      const landmarks = sample.landmarks.map(point => ({ ...point }));
      landmarks[15].x = centerX;
      landmarks[16].x = centerX;
      analyzer.push({ ...sample, landmarks, ...(currentAspectRatio === undefined ? {} : { aspectRatio: currentAspectRatio }) });
    });
    return analyzer.completeRep({ repNumber: 1, startMs: 0, endMs })!.horizontalDriftIn;
  }

  it("converts horizontal offsets consistently when aspect ratio changes mid-rep", () => {
    const constantRatio = measureDrift(16 / 9, 16 / 9);
    const changingRatio = measureDrift((index, count) => index < (count - 1) / 2 ? 16 / 9 : 1, 16 / 9);
    expect(constantRatio).toBeCloseTo(2, 4);
    expect(changingRatio).toBeCloseTo(constantRatio!, 4);
  });

  it("uses the analyzer aspect ratio when a sample has no ratio", () => {
    expect(measureDrift(undefined, 16 / 9)).toBeCloseTo(2, 4);
  });
});

describe("speed loss needs two reps", () => {
  it("is null with a single rep", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    const { samples, endMs } = repSamples(0, 3);
    samples.forEach(sample => analyzer.push(sample));
    analyzer.completeRep({ repNumber: 1, startMs: 0, endMs });
    expect(analyzer.analysis().speedLossPercent).toBeNull();
  });
});

describe("missing height", () => {
  const { analyzer, reps } = runThreeReps(null);

  it("gives null inches and speeds, and says a height is needed", () => {
    for (const rep of reps) {
      expect(rep!.travelIn).toBeNull();
      expect(rep!.horizontalDriftIn).toBeNull();
      expect(rep!.topSpeedInPerS).toBeNull();
      expect(rep!.avgSpeedInPerS).toBeNull();
    }
    const result = analyzer.analysis();
    expect(result.inchesPerUnit).toBeNull();
    expect(result.scaleBasis).toMatch(/height/i);
    expect(result.speedLossPercent).toBeNull();
  });

  it("leaves bar path unscored rather than guessing", () => {
    const barPath = reps[0]!.checks.find(check => check.key === "bar_path")!;
    expect(barPath.reliable).toBe(false);
    expect(barPath.value).toBeNull();
  });

  it("tells the live panel inches need a height", () => {
    const snapshot = analyzer.snapshot();
    expect(snapshot.scaleReady).toBe(false);
    expect(snapshot.travelPartialIn).toBeNull();
    expect(snapshot.message).toMatch(/height/i);
  });
});

describe("edge cases", () => {
  it("returns null for a rep with fewer than 5 samples", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    for (let i = 0; i < 4; i++) analyzer.push({ timestampMs: i * DT, landmarks: pose({ loadY: 0.4 + i * 0.02 }) });
    expect(analyzer.completeRep({ repNumber: 1, startMs: 0, endMs: 4 * DT })).toBeNull();
    expect(analyzer.analysis().repCount).toBe(0);
    expect(analyzer.snapshot().repCount).toBe(1);
  });

  it("falls back to the shoulders when no wrists are visible", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    const { samples, endMs } = repSamples(0, 3, { wristVisibility: 0.1, moveShoulders: true });
    samples.forEach(sample => analyzer.push(sample));
    const rep = analyzer.completeRep({ repNumber: 1, startMs: 0, endMs });
    expect(rep).not.toBeNull();
    expect(rep!.travelIn).toBeCloseTo(0.2 * INCHES_PER_UNIT, 1); // shoulders move 0.2 too
  });

  it("uses the wrists when visible even if the shoulders move differently", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    const { samples, endMs } = repSamples(0, 3, { top: 0.4, bottom: 0.7, moveShoulders: false });
    samples.forEach(sample => analyzer.push(sample));
    expect(analyzer.completeRep({ repNumber: 1, startMs: 0, endMs })!.travelIn).toBeCloseTo(0.3 * INCHES_PER_UNIT, 1);
  });

  it("always uses the shoulders for pushups", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "pushup", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    const { samples, endMs } = repSamples(0, 3, { top: 0.4, bottom: 0.7, moveShoulders: false });
    samples.forEach(sample => analyzer.push(sample));
    const rep = analyzer.completeRep({ repNumber: 1, startMs: 0, endMs });
    expect(rep!.travelIn).toBeCloseTo(0, 3); // shoulders never moved
  });

  it("keeps only the last 20 seconds of samples", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    for (let i = 0; i < 40 * FPS; i++) analyzer.push({ timestampMs: i * DT, landmarks: pose({ loadY: 0.4 }) });
    // A window from the start of the 40 s stream has been pruned away.
    expect(analyzer.completeRep({ repNumber: 1, startMs: 0, endMs: 10_000 })).toBeNull();
    expect(analyzer.snapshot().elapsedMs).toBeGreaterThan(30_000);
  });

  it("reset clears reps, samples and scale", () => {
    const { analyzer } = runThreeReps(HEIGHT_CM);
    expect(analyzer.analysis().repCount).toBe(3);
    analyzer.reset();
    const after = analyzer.analysis();
    expect(after.repCount).toBe(0);
    expect(after.reps).toEqual([]);
    expect(after.inchesPerUnit).toBeNull();
    expect(after.speedLossPercent).toBeNull();
    const snapshot = analyzer.snapshot();
    expect(snapshot.repCount).toBe(0);
    expect(snapshot.currentRep).toBe(1);
    expect(snapshot.elapsedMs).toBe(0);
    expect(analyzer.completeRep({ repNumber: 1, startMs: 0, endMs: 1000 })).toBeNull();
  });
});

describe("live snapshot", () => {
  it("reports partial travel, speed and phase during a rep", () => {
    const analyzer = createSetAnalyzer({ exerciseId: "squat", heightCm: HEIGHT_CM, aspectRatio: 16 / 9 });
    const { samples } = repSamples(0, 3);
    let snapshot = analyzer.snapshot();
    expect(snapshot.phase).toBe("unknown");
    for (const sample of samples.slice(0, 30)) snapshot = analyzer.push(sample); // first third: descending
    expect(snapshot.scaleReady).toBe(true);
    expect(snapshot.phase).toBe("down");
    expect(snapshot.travelPartialIn!).toBeGreaterThan(0);
    expect(snapshot.currentSpeedInPerS!).toBeGreaterThan(0);
    expect(snapshot.peakSpeedInPerS!).toBeGreaterThanOrEqual(snapshot.currentSpeedInPerS!);
    expect(snapshot.kneeAngle).not.toBeNull();
    expect(snapshot.currentRep).toBe(1);
  });
});

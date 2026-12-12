import { describe, expect, it } from "vitest";
import { biggestFault, bandScore, checkKeys, evaluateChecks, judgeRep, scoreChecks, summarizeChecks, verdictFor } from "@/lib/analysis/checks";
import type { RepFeatures, RepMeasurement } from "@/lib/analysis/types";

const good: RepFeatures = {
  sampleCount: 60,
  durationS: 2.5,
  travelIn: 16,
  horizontalDriftIn: 1,
  kneeBottom: 95,
  kneeTop: 170,
  kneeFrontBottom: 95,
  kneeSymmetryBottom: 4,
  elbowBottom: 85,
  elbowTop: 165,
  elbowSymmetryBottom: 4,
  backLeanBottom: 25,
  backLeanTop: 25,
  kneeOverAnkleMean: 0.1,
  kneeOverAnkleFront: 0.1,
  hipLevelRatio: 0.03,
  bodyLineDeg: 170,
  shoulderStackRatio: 0.05,
  wristStackRatio: 0.05,
  elbowDriftToTopRatio: 0.05,
  elbowDriftToBottomRatio: 0.05,
  shoulderTravelRatio: 0.02,
};

const find = (checks: ReturnType<typeof evaluateChecks>, key: string) => checks.find(check => check.key === key)!;
const squat = (patch: Partial<RepFeatures>) => evaluateChecks("squat", { ...good, ...patch });

describe("check definitions", () => {
  it("gives every measured exercise exactly eight checks", () => {
    for (const id of ["squat", "bicep_curl", "pushup", "lunge"] as const) expect(checkKeys(id)).toHaveLength(8);
  });

  it("passes a clean squat on every check", () => {
    const checks = squat({});
    expect(checks.every(check => check.reliable && check.passed && check.score === 100)).toBe(true);
  });
});

describe("angle-based check (squat depth, 70-112 deg)", () => {
  it("passes on both bounds and fails just outside", () => {
    expect(find(squat({ kneeBottom: 70 }), "depth").passed).toBe(true);
    expect(find(squat({ kneeBottom: 112 }), "depth").passed).toBe(true);
    expect(find(squat({ kneeBottom: 69.5 }), "depth").passed).toBe(false);
    expect(find(squat({ kneeBottom: 112.5 }), "depth").passed).toBe(false);
  });

  it("scores 100 inside the 86-108 target and 70-99 between target and pass bound", () => {
    expect(find(squat({ kneeBottom: 86 }), "depth").score).toBe(100);
    expect(find(squat({ kneeBottom: 108 }), "depth").score).toBe(100);
    const edge = find(squat({ kneeBottom: 112 }), "depth").score;
    expect(edge).toBe(70);
    expect(find(squat({ kneeBottom: 110 }), "depth").score).toBeGreaterThan(edge);
  });

  it("scores a one-sided lockout at 160 deg", () => {
    expect(find(squat({ kneeTop: 160 }), "lockout").passed).toBe(true);
    expect(find(squat({ kneeTop: 159 }), "lockout").passed).toBe(false);
  });
});

describe("ratio-based check (knee over ankle <= 0.30)", () => {
  it("passes at the boundary and fails above it", () => {
    expect(find(squat({ kneeOverAnkleMean: 0.3 }), "knee_over_ankle").passed).toBe(true);
    expect(find(squat({ kneeOverAnkleMean: 0.31 }), "knee_over_ankle").passed).toBe(false);
  });

  it("carries a 2D approximation note", () => {
    expect(find(squat({}), "knee_over_ankle").note).toMatch(/2D/);
  });

  it("checks the hip level ratio at 0.10", () => {
    expect(find(squat({ hipLevelRatio: 0.1 }), "hip_level").passed).toBe(true);
    expect(find(squat({ hipLevelRatio: 0.11 }), "hip_level").passed).toBe(false);
  });
});

describe("time-based check (squat tempo 1.2-4.0 s)", () => {
  it("passes on both bounds and fails outside", () => {
    expect(find(squat({ durationS: 1.2 }), "tempo").passed).toBe(true);
    expect(find(squat({ durationS: 4.0 }), "tempo").passed).toBe(true);
    expect(find(squat({ durationS: 1.1 }), "tempo").passed).toBe(false);
    expect(find(squat({ durationS: 4.1 }), "tempo").passed).toBe(false);
  });

  it("uses a different window for pushups (0.8-5.0 s)", () => {
    const tempo = (durationS: number) => find(evaluateChecks("pushup", { ...good, durationS }), "tempo");
    expect(tempo(5.0).passed).toBe(true);
    expect(tempo(5.1).passed).toBe(false);
    expect(tempo(0.8).passed).toBe(true);
  });
});

describe("bandScore", () => {
  it("never scores a value outside the pass bounds at or above 70", () => {
    const def = { min: 10, max: 20, tolerance: 1000 };
    expect(bandScore(20.001, def)).toBeLessThan(70);
    expect(bandScore(9.999, def)).toBeLessThan(70);
  });

  it("reaches 0 at the tolerance distance", () => {
    expect(bandScore(30, { min: 10, max: 20, tolerance: 10 })).toBe(0);
  });
});

describe("verdict thresholds", () => {
  it("maps scores to pass, warning and fail", () => {
    expect(verdictFor(100)).toBe("pass");
    expect(verdictFor(80)).toBe("pass");
    expect(verdictFor(79)).toBe("warning");
    expect(verdictFor(65)).toBe("warning");
    expect(verdictFor(64)).toBe("fail");
    expect(verdictFor(0)).toBe("fail");
  });
});

describe("unreliable checks", () => {
  it("null feature values become unreliable, not zero", () => {
    const check = find(squat({ kneeBottom: null }), "depth");
    expect(check.reliable).toBe(false);
    expect(check.value).toBeNull();
    expect(check.passed).toBe(false);
    expect(check.note).toBeTruthy();
  });

  it("excludes unreliable checks from the score", () => {
    const withGap = squat({ kneeBottom: null, kneeTop: null });
    expect(scoreChecks(withGap)).toBe(100);
    const mixed = squat({ kneeBottom: null, durationS: 1.0 });
    const reliable = mixed.filter(check => check.reliable);
    expect(reliable).toHaveLength(7);
    expect(scoreChecks(mixed)).toBe(Math.round(reliable.reduce((sum, check) => sum + check.score, 0) / 7));
  });

  it("marks bar path unreliable without a height", () => {
    const check = find(squat({ travelIn: null, horizontalDriftIn: null }), "bar_path");
    expect(check.reliable).toBe(false);
    expect(check.note).toMatch(/height/i);
  });

  it("marks every check unreliable when the rep has too few samples", () => {
    const checks = squat({ sampleCount: 3 });
    expect(checks.every(check => !check.reliable)).toBe(true);
    expect(scoreChecks(checks)).toBe(0);
  });

  it("never picks an unreliable check as the biggest fault", () => {
    const checks = squat({ kneeBottom: null, durationS: 1.0 });
    expect(biggestFault("squat", checks)?.key).toBe("tempo");
  });
});

describe("biggest fault", () => {
  it("selects the single lowest-scoring reliable check with a cue", () => {
    const judged = judgeRep("squat", { ...good, kneeBottom: 124, durationS: 1.0 });
    expect(judged.failedChecks).toEqual(expect.arrayContaining(["depth", "tempo"]));
    const lowest = judged.checks.filter(check => check.reliable).sort((a, b) => a.score - b.score)[0];
    expect(judged.biggestFault?.key).toBe(lowest.key);
    expect(judged.biggestFault?.cue).toContain(judged.biggestFault!.label);
  });

  it("writes the depth cue with the measured angle and the target", () => {
    const fault = judgeRep("squat", { ...good, kneeBottom: 124 }).biggestFault;
    expect(fault?.key).toBe("depth");
    expect(fault?.cue).toContain("sit lower");
    expect(fault?.cue).toContain("124 deg");
    expect(fault?.cue).toContain("86-108 deg");
  });

  it("is null when no check was reliable", () => {
    expect(judgeRep("squat", { ...good, sampleCount: 2 }).biggestFault).toBeNull();
  });
});

function repWith(features: Partial<RepFeatures>, repNumber: number): RepMeasurement {
  const judged = judgeRep("squat", { ...good, ...features });
  return {
    repNumber, startMs: 0, endMs: 1, lowMs: 0, highMs: 1, durationS: 1, concentricS: 0.5, travelIn: 10, horizontalDriftIn: 1,
    topSpeedInPerS: 10, avgSpeedInPerS: 8, kneeAngleBottom: null, kneeAngleTop: null, elbowAngleBottom: null, elbowAngleTop: null, backLeanDeg: null,
    ...judged, velocity: [], sampleCount: 60,
  };
}

describe("set summary", () => {
  it("picks two strong points and the check that failed on at least half the reps as the fix", () => {
    const reps = [repWith({ kneeBottom: 130 }, 1), repWith({ kneeBottom: 128 }, 2), repWith({}, 3)];
    const { strongPoints, fixes } = summarizeChecks("squat", reps);
    expect(strongPoints).toHaveLength(2);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toContain("Depth");
    expect(strongPoints.join(" ")).not.toContain("Depth");
  });

  it("does not name a check that failed on fewer than half the reps", () => {
    const reps = [repWith({ kneeBottom: 130 }, 1), repWith({}, 2), repWith({}, 3)];
    expect(summarizeChecks("squat", reps).fixes[0]).toMatch(/^Next to sharpen: Depth/);
  });

  it("offers the lowest-scoring check as the next thing to sharpen when nothing failed", () => {
    const reps = [repWith({ kneeBottom: 112 }, 1), repWith({ kneeBottom: 111 }, 2)];
    const { fixes } = summarizeChecks("squat", reps);
    expect(fixes[0]).toMatch(/^Next to sharpen: Depth/);
  });

  it("returns nothing for no reps", () => {
    expect(summarizeChecks("squat", [])).toEqual({ strongPoints: [], fixes: [] });
  });
});

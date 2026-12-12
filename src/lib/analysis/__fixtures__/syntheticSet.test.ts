import { describe, expect, it } from "vitest";
import { createSyntheticSetPreview, generateSyntheticSetSamples, syntheticSetAvailable } from "@/lib/analysis/__fixtures__/syntheticSet";

describe("synthetic set preview fixture", () => {
  it("produces five measured squat reps with inch travel, speed loss, and eight checks each", () => {
    expect(syntheticSetAvailable()).toBe(true);
    expect(generateSyntheticSetSamples()).toHaveLength(5 * 3_600 / 1_000 * 30 + 1);

    const { snapshot, lastRep, analysis } = createSyntheticSetPreview();
    expect(analysis.repCount).toBe(5);
    expect(analysis.reps).toHaveLength(5);
    expect(analysis.reps.every(rep => rep.kneeAngleBottom !== null && rep.kneeAngleBottom >= 85 && rep.kneeAngleBottom <= 110)).toBe(true);
    // The demo set is 3 pass / 2 warning on purpose, so the table shows a mix without pretending a fail is easy to fabricate.
    expect(analysis.reps.some(rep => rep.verdict === "pass")).toBe(true);
    expect(analysis.reps.some(rep => rep.verdict === "warning")).toBe(true);
    const verdictRank = { pass: 0, warning: 1, fail: 2 };
    expect(analysis.reps.every((rep, index) => index === 0 || verdictRank[rep.verdict] >= verdictRank[analysis.reps[index - 1].verdict])).toBe(true);
    expect(analysis.reps.every(rep => rep.travelIn !== null && rep.travelIn > 0)).toBe(true);
    expect(analysis.speedLossPercent).not.toBeNull();
    expect(analysis.speedLossPercent).toBeGreaterThan(0);
    expect(analysis.reps.every(rep => rep.checks.length === 8)).toBe(true);
    expect(lastRep.repNumber).toBe(4);
    expect(snapshot.currentRep).toBe(5);
    expect(snapshot.repCount).toBe(4);
  });
});

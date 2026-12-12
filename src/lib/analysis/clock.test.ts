import { describe, expect, it } from "vitest";
import { wallClockToFrameTime } from "@/lib/analysis/clock";

describe("wallClockToFrameTime", () => {
  it("interpolates rep instants despite a drifting clock offset", () => {
    const pairs = [
      { wallClockMs: 10_000, frameTimestampMs: 5_000 },
      { wallClockMs: 11_000, frameTimestampMs: 6_050 },
      { wallClockMs: 12_000, frameTimestampMs: 7_200 },
    ];

    expect(wallClockToFrameTime(pairs, 10_500)).toBe(5_525);
  });

  it("clamps instants outside the recorded range", () => {
    const pairs = [
      { wallClockMs: 10_000, frameTimestampMs: 5_000 },
      { wallClockMs: 11_000, frameTimestampMs: 6_200 },
    ];

    expect(wallClockToFrameTime(pairs, 1_000)).toBe(5_000);
    expect(wallClockToFrameTime(pairs, 20_000)).toBe(6_200);
  });
});

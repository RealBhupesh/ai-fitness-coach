import { describe, expect, it } from "vitest";
import { alignedDistance, jointAngle, leanFromVertical, midpoint, point, toIsotropic } from "@/lib/analysis/geometry";

describe("jointAngle", () => {
  it("measures a right angle", () => {
    expect(jointAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90, 5);
  });

  it("measures a straight line as 180 degrees", () => {
    expect(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(180, 5);
  });

  it("measures 45 degrees", () => {
    expect(jointAngle({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(45, 5);
  });

  it("returns null for missing or degenerate points", () => {
    expect(jointAngle(null, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull();
    expect(jointAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull();
  });
});

describe("alignedDistance", () => {
  it("scales x by the aspect ratio so both axes share a unit", () => {
    // 0.1 of the width on a 16:9 frame is 0.1 * 16/9 of the height.
    expect(alignedDistance({ x: 0.1, y: 0 }, { x: 0.2, y: 0 }, 16 / 9)).toBeCloseTo(0.1 * (16 / 9), 6);
    expect(alignedDistance({ x: 0, y: 0 }, { x: 0, y: 0.3 }, 16 / 9)).toBeCloseTo(0.3, 6);
  });

  it("combines both axes", () => {
    expect(alignedDistance({ x: 0, y: 0 }, { x: 0.3, y: 0.4 }, 1)).toBeCloseTo(0.5, 6);
  });
});

describe("landmark helpers", () => {
  it("point hides landmarks below the visibility floor", () => {
    const lms = [{ x: 0.5, y: 0.5, visibility: 0.2 }, { x: 0.5, y: 0.5, visibility: 0.9 }];
    expect(point(lms, 0)).toBeNull();
    expect(point(lms, 1)).not.toBeNull();
    expect(point(lms, 5)).toBeNull();
  });

  it("midpoint averages two points", () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 2, y: 4 })).toEqual({ x: 1, y: 2 });
    expect(midpoint(null, { x: 0, y: 0 })).toBeNull();
  });

  it("leanFromVertical is 0 upright and 45 when leaning evenly", () => {
    expect(leanFromVertical({ x: 0, y: 1 }, { x: 0, y: 0 })).toBeCloseTo(0, 5);
    expect(leanFromVertical({ x: 0, y: 1 }, { x: 1, y: 0 })).toBeCloseTo(45, 5);
    expect(leanFromVertical({ x: 0, y: 1 }, { x: -1, y: 0 })).toBeCloseTo(45, 5);
  });

  it("toIsotropic scales x only", () => {
    expect(toIsotropic([{ x: 0.5, y: 0.5, visibility: 1 }], 2)).toEqual([{ x: 1, y: 0.5, visibility: 1 }]);
  });
});

import { angle } from "@/lib/pose/math";
import type { Landmark } from "@/lib/pose/types";

/** MediaPipe pose landmark indices used by the analysis layer. */
export const LM = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export type Point = { x: number; y: number };

export const JOINT_VISIBILITY_MIN = 0.35;
export const WRIST_VISIBILITY_MIN = 0.4;

export function visibilityOf(landmark?: Landmark | null) {
  return landmark ? landmark.visibility ?? 1 : 0;
}

/** Landmark at `index` when present and at least `minVisibility` visible. */
export function point(landmarks: Landmark[], index: number, minVisibility = JOINT_VISIBILITY_MIN): Landmark | null {
  const landmark = landmarks[index];
  if (!landmark || !Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) return null;
  return visibilityOf(landmark) >= minVisibility ? landmark : null;
}

export function midpoint(a?: Point | null, b?: Point | null): Point | null {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Interior angle at `b` in degrees, or null if a point is missing or degenerate. */
export function jointAngle(a?: Point | null, b?: Point | null, c?: Point | null): number | null {
  if (!a || !b || !c) return null;
  if ((a.x === b.x && a.y === b.y) || (c.x === b.x && c.y === b.y)) return null;
  return angle(a as Landmark, b as Landmark, c as Landmark);
}

/** Distance between two normalized image points, with x corrected by width/height so both axes share a unit. */
export function alignedDistance(a: Point, b: Point, aspectRatio: number) {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

/** Absolute angle in degrees of the hip-to-shoulder vector away from vertical (0 = upright). */
export function leanFromVertical(hip?: Point | null, shoulder?: Point | null): number | null {
  if (!hip || !shoulder) return null;
  const dx = shoulder.x - hip.x;
  const dy = hip.y - shoulder.y; // image y grows downward, so upright gives dy > 0
  if (dx === 0 && dy === 0) return null;
  return Math.abs((Math.atan2(dx, dy) * 180) / Math.PI);
}

/** Scale x into the same unit as y. Samples are stored this way so angles and offsets are not skewed. */
export function toIsotropic(landmarks: Landmark[], aspectRatio: number): Landmark[] {
  return landmarks.map(landmark => ({ ...landmark, x: landmark.x * aspectRatio }));
}

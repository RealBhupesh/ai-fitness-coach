export type ClockPair = { wallClockMs: number; frameTimestampMs: number };

/** Map a wall-clock instant to frame time using neighboring observations. */
export function wallClockToFrameTime(pairs: ClockPair[], wallClockMs: number): number | null {
  if (pairs.length === 0) return null;
  if (wallClockMs <= pairs[0].wallClockMs) return pairs[0].frameTimestampMs;
  const last = pairs[pairs.length - 1];
  if (wallClockMs >= last.wallClockMs) return last.frameTimestampMs;

  for (let index = 1; index < pairs.length; index++) {
    const before = pairs[index - 1];
    const after = pairs[index];
    if (wallClockMs > after.wallClockMs) continue;
    const duration = after.wallClockMs - before.wallClockMs;
    if (duration <= 0) return after.frameTimestampMs;
    const ratio = (wallClockMs - before.wallClockMs) / duration;
    return before.frameTimestampMs + ratio * (after.frameTimestampMs - before.frameTimestampMs);
  }
  return last.frameTimestampMs;
}

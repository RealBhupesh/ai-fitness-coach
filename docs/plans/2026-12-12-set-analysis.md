# Set analysis: reps, inches, speeds, angles, verdict

Plan for the coding agent. Read this whole file before touching code. This is a build brief, not a suggestion list.

## What to build

A measurement layer on top of the pose stream the live coach already produces. Every number is computed in code from landmarks. No LLM call decides a number, a pass or a fail. No video upload, no file export, no database migration, no new API route.

Two surfaces:

1. **Live panel** during a set: rep count, the current rep's numbers, and the previous rep's verdict with its single biggest fault.
2. **Summary** after the set: one table row per rep, a final speed-loss row, a verdict per rep, the two strongest points and the one fix.

## Where it goes

- `src/lib/analysis/types.ts` - shared types.
- `src/lib/analysis/geometry.ts` - landmark helpers (point, midpoint, joint angle, aspect-corrected distance).
- `src/lib/analysis/measure.ts` - `createSetAnalyzer(...)`: sample buffer, rep measurement, scale, set analysis.
- `src/lib/analysis/checks.ts` - the 8 form checks per exercise, the verdict, the biggest fault and its cue.
- `src/components/coach/SetAnalysisPanel.tsx` - live panel.
- `src/components/coach/SetAnalysisSummary.tsx` - post-set table and verdict.
- `src/components/PoseAnalyzer.tsx` - wiring only (see Integration).
- Tests next to each module: `measure.test.ts`, `checks.test.ts`, `geometry.test.ts`.

Follow the repo's existing conventions: TypeScript strict, `@/` imports, shadcn `Card`/`Badge`/`Button`, dark zinc/cyan HUD styling already used in `PoseAnalyzer`.

## Data contract

```ts
export type MeasuredExerciseId = "squat" | "bicep_curl" | "pushup" | "lunge";

export type AnalysisSample = { timestampMs: number; landmarks: Landmark[]; confidence?: number };

export type FormCheck = {
  key: string; label: string;
  value: number | null; unit: "deg" | "in" | "s" | "ratio";
  target: string; score: number; passed: boolean; reliable: boolean; note?: string;
};

export type RepMeasurement = {
  repNumber: number; startMs: number; endMs: number; lowMs: number; highMs: number;
  durationS: number; concentricS: number;
  travelIn: number | null; horizontalDriftIn: number | null;
  topSpeedInPerS: number | null; avgSpeedInPerS: number | null;
  kneeAngleBottom: number | null; kneeAngleTop: number | null;
  elbowAngleBottom: number | null; elbowAngleTop: number | null;
  backLeanDeg: number | null;
  score: number; verdict: "pass" | "warning" | "fail";
  checks: FormCheck[]; failedChecks: string[];
  biggestFault: { key: string; label: string; cue: string } | null;
  velocity: Array<{ timestampMs: number; inchesPerSecond: number }>;
  sampleCount: number;
};

export type LiveSetSnapshot = {
  repCount: number; currentRep: number; elapsedMs: number;
  phase: "up" | "down" | "hold" | "unknown";
  travelIn: number | null; travelPartialIn: number | null;
  currentSpeedInPerS: number | null; peakSpeedInPerS: number | null;
  kneeAngle: number | null; elbowAngle: number | null; backLeanDeg: number | null;
  scaleReady: boolean; scaleBasis: string; message: string;
};

export type SetAnalysis = {
  exerciseId: ExerciseId; heightCm: number | null; scaleBasis: string;
  inchesPerUnit: number | null; repCount: number; reps: RepMeasurement[];
  overallScore: number; averageRepScore: number; speedLossPercent: number | null;
  strongPoints: string[]; fixes: string[]; limitations: string[];
};
```

`createSetAnalyzer({ exerciseId, heightCm, aspectRatio })` returns:

- `push(sample): LiveSetSnapshot` - append a sample, return the live snapshot.
- `completeRep({ repNumber, startMs, endMs }): RepMeasurement | null` - measure the window and store it.
- `snapshot(): LiveSetSnapshot`
- `analysis(): SetAnalysis`
- `reset(): void`

Keep a rolling buffer of the last 20 seconds only.

## Measurement rules

Landmark indices (MediaPipe pose): 0 nose, 11/12 shoulders, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles.

- **Load point** (the thing whose travel is measured): midpoint of the two wrists when both wrist visibilities are above 0.4, else midpoint of the shoulders. For `pushup`, always the shoulder midpoint. Name the column "Bar travel" for squat and curl, "Travel" for pushup and lunge, and say in the limitations that the wrist midpoint stands in for the bar.
- **Scale**: take the sample where the person is most upright (largest vertical gap between nose and ankle midpoint, both visible). `inchesPerUnit = (heightCm * 0.90 / 2.54) / gap`. State the assumption in `scaleBasis` ("nose-to-ankle taken as 90% of standing height, +/-5%"). With no height, `inchesPerUnit` is null, every inch value is null, and the panel says inches need a height. Do not silently default a height.
- **Rep window**: comes from the caller (the coach's own rep cycle), start = cycle start, end = rep completion.
- **Low and high**: the lowest and highest load-point positions inside the window. `travelIn = (lowY - highY) * inchesPerUnit`. `horizontalDriftIn = |x(low) - x(high)| * aspectRatio * inchesPerUnit`.
- **Concentric phase**: low to high, i.e. upward. `concentricS` is its duration.
- **Speeds**: per-sample vertical velocity `-(dy/dt) * inchesPerUnit`, smoothed over 3 samples. `topSpeedInPerS` = max during concentric. `avgSpeedInPerS` = travel / concentricS. Always report inches per second, never metres.
- **Angles**: knee = angle(hip, knee, ankle) averaged over both sides when both are visible, else the visible side. Elbow = angle(shoulder, elbow, wrist), same rule. `kneeAngleBottom`/`kneeAngleTop` at the low and high samples; same for elbows.
- **Back lean**: angle of the hip-midpoint to shoulder-midpoint vector away from vertical, degrees, absolute value, at the low sample.
- **Speed loss**: `(first.avgSpeedInPerS - last.avgSpeedInPerS) / first.avgSpeedInPerS * 100`, rounded to one decimal, only with two or more measured reps, otherwise null. Show the last table row as `Speed loss first to last`.
- Every rep records `sampleCount`; if a rep has fewer than 5 samples or a joint is below 0.35 visibility, mark the dependent checks `reliable: false` with a null value rather than guessing.

## The eight checks

Each exercise gets exactly eight, each with a numeric target, a score 0-100, `passed` at score >= 70, and a short cue. Where a check is an approximation from a single 2D camera, set `note` saying so and list it under limitations.

**squat**
1. Depth - knee angle at bottom, 70-112 deg, target 86-108.
2. Lockout - knee angle at top, >= 160 deg.
3. Torso lean - back lean at bottom, 10-45 deg.
4. Symmetry - |left knee - right knee| at bottom, <= 12 deg.
5. Knee over ankle - horizontal knee-to-ankle offset at bottom divided by torso length, <= 0.30. 2D side/front ambiguity: note it.
6. Hip level - |left hip y - right hip y| at bottom divided by torso length, <= 0.10.
7. Tempo - rep duration, 1.2-4.0 s.
8. Bar path - horizontal drift divided by travel, <= 0.25. Needs height; unreliable without it.

**bicep_curl**
1. Elbow drift - elbow horizontal travel from rep start to top divided by torso, <= 0.20.
2. Shoulder stability - shoulder midpoint vertical travel divided by torso, <= 0.08.
3. Torso swing - |back lean at top - back lean at bottom|, <= 8 deg.
4. Wrist stack - |wrist x - elbow x| at bottom divided by torso, <= 0.15.
5. Top squeeze - elbow angle at top, <= 65 deg.
6. Bottom extension - elbow angle at bottom, >= 150 deg.
7. Tempo - 0.8-4.0 s.
8. Symmetry - |left elbow - right elbow| at bottom, <= 12 deg.

**pushup**
1. Depth - elbow at bottom, 70-100 deg.
2. Body line - shoulder-hip-ankle angle at bottom, >= 160 deg.
3. Shoulder stack - |shoulder x - wrist x| at bottom divided by torso, <= 0.20.
4. Hip level - <= 0.10 torso.
5. Elbow path - elbow horizontal drift from start to bottom divided by torso, <= 0.25.
6. Lockout - elbow at top, >= 155 deg.
7. Tempo - 0.8-5.0 s.
8. Symmetry - |left elbow - right elbow| <= 12 deg.

**lunge**
1. Front knee depth - lower knee angle at bottom, 70-115 deg.
2. Knee over ankle - knee-to-ankle horizontal offset at bottom divided by torso, <= 0.35.
3. Torso lean - 0-30 deg.
4. Hip level - <= 0.10 torso.
5. Knee symmetry - <= 15 deg.
6. Lockout - knee at top, >= 155 deg.
7. Tempo - 1.2-5.0 s.
8. Bar path - drift divided by travel, <= 0.25.

Score each check with a tolerance band (reuse the shape of `scoreFromRange` in `src/lib/pose/math.ts`). Rep score is the mean of the reliable checks, rounded. Verdict: pass >= 80, warning >= 65, fail below.

**Biggest fault**: the lowest-scoring reliable check. One line of plain words per check, written as a cue he can use next rep, for example "Depth: sit two inches lower, knee angle was 124 deg against a 108 deg target". Never list more than one fault per rep.

**Strong points and fix** for the set: the two checks with the highest mean score, and the one check with the lowest mean score that failed on at least half the reps. If nothing failed, the fix is the lowest-scoring check anyway, phrased as the next thing to sharpen.

## Live panel

Small dark card, top-left of the camera view, only while a set is running and the exercise is measurable:

- Rep count and current rep number.
- Travel so far this rep in inches, or a short "set your height for inches" line when there is no height.
- Current bar speed, and peak speed this rep.
- Knee and elbow angle, live, whichever the exercise uses.
- Back lean, live.
- The previous rep's verdict badge and its single biggest fault line.

Refresh at most 8 times a second; do not re-render the camera overlay on every frame. Reuse the existing HUD card styling. Keep it to one column, about 240 px wide, readable at 375 px viewport width in the mobile layout.

## Summary

Inside the existing post-session review block in `PoseAnalyzer.tsx`:

- A table with one row per rep: rep, score, verdict, travel in inches, top speed, average speed, rep time, knee bottom/top, elbow bottom/top, back lean, biggest fault.
- Last row: speed loss first to last, in percent, spanning the numeric columns.
- Above the table: average score, rep count, and the verdict mix.
- Below: two strong points, one fix, and a limitations list (2D single camera; wrist midpoint as bar proxy; nose-to-ankle scale assumption; checks marked approximate).
- If the exercise is `plank`, `warrior`, `jumping_jack` or `dance_basic`, render nothing and add a line in the review that rep measurement is not defined for that movement, rather than inventing thresholds.

## Integration in PoseAnalyzer.tsx

- Create the analyzer per exercise and height; reset it wherever the component resets a session (`reset()` around line 640) and on exercise change.
- Height: `profile.heightCm` when present, else a small number input in the panel header persisted to `localStorage` under `fitcoach_height_cm`. Never guess a default height.
- In `handleTrackingFrame` (around line 936), after `trackingFrameRef.current = trackingFrame`, push `{ timestampMs: trackingFrame.timestampMs, landmarks: trackingFrame.smoothedLandmarks, confidence: trackingFrame.trackingConfidence }` and update the snapshot state on a 125 ms throttle.
- In `maybeRep` (around line 700), call `completeRep({ repNumber: repsRef.current, startMs: previousPhaseState.cycleStartedAt, endMs: now })`.
- Render `SetAnalysisPanel` in the running HUD and `SetAnalysisSummary` in the post-session review. Do not change the existing rep counting, scorecards or session save.

## Tests

Vitest, colocated:

- `geometry.test.ts` - angle and aspect-corrected distance on hand-built landmarks.
- `measure.test.ts` - synthetic landmark sequences for three reps with known vertical travel: assert travel in inches for a stated height, top and average speed ordering, rep duration, speed loss percentage, and that a missing height yields null inches with `scaleBasis` saying so.
- `checks.test.ts` - each threshold at pass and fail boundary for one exercise per shape (angle-based, ratio-based, time-based), verdict thresholds, biggest-fault selection, and that unreliable checks are excluded from the score rather than scored zero.
- `measure.test.ts` also covers reset, a rep with too few samples returning null, and a window with no visible wrists falling back to shoulders.

Do not weaken or delete existing tests. `npm test` must pass.

## Verify before reporting

1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
2. Run the app in demo mode (`ENABLE_DEMO_MODE=true NEXT_PUBLIC_ENABLE_DEMO_MODE=true`), open `/coach/workout` with the demo cookie, and confirm the panel renders with a synthetic sample feed. Screenshot the live panel and the summary.
3. If a synthetic feed is needed for the screenshot, add it as a dev-only fixture under `src/lib/analysis/__fixtures__/` and gate it behind `process.env.NODE_ENV !== "production"`, the same way the existing demo fallback is gated. Never let it run in production.

## Out of scope

Video files, MP4 export, ghost overlays on footage, new database columns, new API routes, LLM-written numbers, and any change to the existing scorecards or session save path.

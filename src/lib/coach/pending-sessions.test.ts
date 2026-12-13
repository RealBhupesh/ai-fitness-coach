import { describe, expect, it, vi } from "vitest";
import { enqueueSession, readPending, removePending, clearUserDeviceData, queueKey } from "@/lib/coach/pending-sessions";
import { readJson } from "@/lib/server/api";
import { workoutSessionInputSchema } from "@/lib/validation/schemas";

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function makeSessionPayload(frameCount: number) {
  return {
    clientSessionId: "00000000-0000-4000-8000-000000000001",
    type: "strength",
    sessionAnalysis: {
      frames: Array.from({ length: frameCount }, (_, index) => ({
        timestampMs: Math.round(index * 1000 / 24),
        overall: 80,
        form: 81,
        rom: 82,
        tempo: 83,
        stability: 84,
        symmetry: 85,
        safety: 86,
        phase: "hold",
        frameQuality: "ready",
      })),
      frameQualityStats: { ready: frameCount },
      phaseHistory: [{ timestampMs: 0, phase: "hold" }],
    },
  };
}

function workoutRequest(payload: unknown) {
  return new Request("http://localhost/api/workouts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

it("queues a three-minute session within the workout API body limit", async () => {
  const payload = makeSessionPayload(24 * 180);
  await expect(readJson(workoutRequest(payload))).rejects.toMatchObject({ status: 413 });

  const item = enqueueSession(createStorage(), "user-a", payload);
  const body = await readJson(workoutRequest(item.payload));

  expect(workoutSessionInputSchema.parse(body)).toEqual(workoutSessionInputSchema.parse(payload));
});

it("retries a legacy session with the original id and validated evidence", async () => {
  const payload = makeSessionPayload(24 * 180);
  const { clientSessionId } = payload;
  const queuedAt = "2026-10-15T00:00:00.000Z";
  const storage = createStorage();
  storage.setItem(queueKey("user-a"), JSON.stringify([{ clientSessionId, payload, queuedAt }]));

  const [pending] = readPending(storage, "user-a");
  const body = await readJson(workoutRequest(pending.payload));

  expect(pending).toMatchObject({ clientSessionId, queuedAt });
  expect(workoutSessionInputSchema.parse(body)).toEqual(workoutSessionInputSchema.parse(payload));
});

it("preserves server-validated evidence across generated session traces", () => {
  for (let seed = 0; seed < 32; seed++) {
    const frameCount = (seed * 13) % 41;
    const timestampMs = Math.round((1000 * seed) / 24);
    const score = (seed * 17) % 101;
    const severity = ["info", "warning", "critical"][seed % 3];
    const base = makeSessionPayload(frameCount);
    const payload = {
      ...base,
      totalReps: seed,
      sessionAnalysis: {
        ...base.sessionAnalysis,
        issueHistory: [{ timestampMs, signature: `cue-${seed}`, message: "Keep a steady tempo.", severity }],
        phaseHistory: [{ timestampMs, phase: seed % 2 === 0 ? "hold" : "descent" }],
        telemetry: [{ timestampMs, type: "tracking", message: "Tracking active.", meta: { score } }],
        postSet: { stabilityAverage: score, recurringIssues: ["Keep a steady tempo."] },
      },
    };
    const storage = createStorage();
    const expected = workoutSessionInputSchema.parse(payload);

    const item = enqueueSession(storage, "user-a", payload);
    const [retried] = readPending(storage, "user-a");

    expect(item.payload.sessionAnalysis, `trace ${seed}`).not.toHaveProperty("frames");
    expect(workoutSessionInputSchema.parse(retried.payload), `trace ${seed}`).toEqual(expected);
    expect(payload.sessionAnalysis.frames).toHaveLength(frameCount);
  }
});

describe("session recovery",()=>{
 it("preserves the original snapshot across retries and isolates users",()=>{
  const storage = createStorage();
  enqueueSession(storage,"user-a",{clientSessionId:"session-1",totalReps:10});
  const retry=enqueueSession(storage,"user-a",{clientSessionId:"session-1",totalReps:11});
  expect(retry.payload.totalReps).toBe(10);expect(readPending(storage,"user-b")).toEqual([]);
  removePending(storage,"user-a","session-1");expect(readPending(storage,"user-a")).toEqual([]);
 });
});

it("deletion clears only the selected user's pending sessions and curl memory", () => {
 const removeItem=vi.fn();clearUserDeviceData({removeItem},"selected-user");
 expect(removeItem.mock.calls).toEqual([["fitcoach:pending-sessions:selected-user"],["fitness-coach:last-curl-memory:selected-user"]]);
});

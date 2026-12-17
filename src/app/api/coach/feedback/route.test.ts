import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppUserProfile } from "@/lib/app-types";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  guard: vi.fn(),
  quota: vi.fn(),
  profile: vi.fn(),
  groq: vi.fn(),
  openai: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ requireServerSession: mocks.session }));
vi.mock("@/lib/security/request-guard", () => ({
  guardMutationRequest: mocks.guard,
  getRequestIp: () => "local",
  consumeLimit: mocks.quota,
}));
vi.mock("@/lib/server/app-data", () => ({ getAppProfile: mocks.profile }));
vi.mock("@/lib/server/observability", () => ({ reportEvent: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    chat: { completions: { create: typeof mocks.groq } };
    constructor(options: { baseURL?: string }) {
      this.chat = { completions: { create: options.baseURL ? mocks.groq : mocks.openai } };
    }
  },
}));

import { ApiError } from "@/lib/server/api";
import { POST } from "./route";

const profile: AppUserProfile = {
  userId: "CANARY_ACCOUNT",
  email: "CANARY_EMAIL@example.test",
  name: "CANARY_NAME",
  weightKg: 161.75,
  targetWeightKg: 152.85,
  dietaryPrefs: ["vegan"],
  allergies: "CANARY_ALLERGY",
  experience: "beginner",
  goals: ["general_fitness"],
  equipmentAccess: ["CANARY_EQUIPMENT"],
  workoutDuration: 37,
  workoutFrequency: 4,
  onboardingCompleted: true,
  readinessAssumptions: ["CANARY_ASSUMPTION"],
  coachingConstraints: [],
  injuries: [],
  painPoints: [],
  lastUpdated: "2026-12-01T00:00:00.000Z",
};
const manual = {
  exerciseType: "squat",
  repsSoFar: 529,
  triggerReason: "manual",
  confidence: 0.92,
  coachingLevel: "hard",
  phase: "CANARY_PHASE",
  issueSignature: "CANARY_SIGNATURE",
  currentIssues: ["CANARY_ISSUE"],
  currentMetrics: [
    { name: "Depth", detail: "CANARY_DETAIL", target: "CANARY_TARGET", value: 133.79, score: 78 },
    { name: "Knee Tracking", detail: "CANARY_OTHER_DETAIL", score: 62.3 },
    { name: "Hip Centering", detail: "CANARY_CENTRE_DETAIL", score: 95 },
    { name: "CANARY_METRIC", detail: "CANARY_UNKNOWN_DETAIL", score: 8 },
  ],
  cueEvidence: {
    metricName: "CANARY_SELECTED", phase: "CANARY_EVIDENCE_PHASE", target: "CANARY_EVIDENCE_TARGET",
    side: "left", score: 54, value: 127.37, confidence: 0.89,
  },
  recentCueHistory: [{ message: "CANARY_HISTORY", severity: "info", source: "llm_coach", timestamp: 11344 }],
  recentScores: [{ form: 69, rom: 59, tempo: 81, safety: 90 }],
};
const prompt = "Exercise: squat\nTone: direct\nKnee Tracking: 62/100\nDepth: 78/100";
const approvedAnswer = "Keep your movement centered and controlled.";
const completion = { choices: [{ message: { content: approvedAnswer } }], model: "synthetic-model" };

function post(body: Record<string, unknown> = manual) {
  return POST(new Request("http://localhost/api/coach/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GROQ_API_KEY", "synthetic-groq-key");
  vi.stubEnv("OPENAI_API_KEY", "synthetic-openai-key");
  vi.stubEnv("GROQ_MODEL", "synthetic-groq-model");
  vi.stubEnv("OPENAI_MODEL", "synthetic-openai-model");
  mocks.session.mockResolvedValue({ user: { id: "CANARY_ACCOUNT" } });
  mocks.guard.mockResolvedValue(null);
  mocks.quota.mockResolvedValue({ allowed: true });
  mocks.profile.mockResolvedValue(profile);
  mocks.groq.mockResolvedValue(completion);
  mocks.openai.mockResolvedValue(completion);
});
afterEach(() => vi.unstubAllEnvs());

it("sends only allowlisted paired scores, not stored profile data, raw cue text, or raw mechanics", async () => {
  const response = await post();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ provider: "groq", feedback: approvedAnswer });
  expect(mocks.profile).toHaveBeenCalledWith("CANARY_ACCOUNT");
  expect(mocks.groq).toHaveBeenCalledTimes(1);
  expect(mocks.openai).not.toHaveBeenCalled();
  const messages = mocks.groq.mock.calls[0][0].messages;
  expect(messages).toEqual([
    { role: "system", content: expect.stringContaining("The scores do not establish readiness or safety.") },
    { role: "user", content: prompt },
  ]);
  expect(JSON.stringify(messages)).not.toMatch(/CANARY|161\.75|152\.85|133\.79|127\.37|529|vegan/);
});

it("forwards the same minimal messages when the primary provider fails", async () => {
  mocks.groq.mockRejectedValue(new Error("CANARY_PROVIDER_ERROR"));
  const response = await post();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ provider: "openai", feedback: approvedAnswer });
  expect(mocks.groq).toHaveBeenCalledTimes(1);
  expect(mocks.openai).toHaveBeenCalledTimes(1);
  const messages = mocks.openai.mock.calls[0][0].messages;
  expect(messages).toEqual(mocks.groq.mock.calls[0][0].messages);
  expect(messages[1].content).toBe(prompt);
  expect(JSON.stringify(messages)).not.toContain("CANARY");
});

it("preserves a generic, non-echoing fallback when configured providers fail", async () => {
  mocks.groq.mockRejectedValue(new Error("CANARY_PROVIDER_ERROR"));
  mocks.openai.mockRejectedValue(new Error("CANARY_FAILOVER_ERROR"));
  const response = await post();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ provider: "fallback", attemptedProvider: "groq", error: "AI service temporarily unavailable" });
  expect(JSON.stringify(body)).not.toContain("CANARY");
});

it.each([
  { injuries: ["CANARY_INJURY"] },
  { painPoints: ["CANARY_PAIN"] },
  { coachingConstraints: ["CANARY_CONSTRAINT"] },
  { profileType: "mobility_rehab" as const },
])("keeps saved restrictions local (%j)", async restriction => {
  mocks.profile.mockResolvedValue({ ...profile, ...restriction });
  const response = await post();
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body).toMatchObject({ provider: "fallback", priority: "safety" });
  expect(JSON.stringify(body)).not.toContain("CANARY");
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it.each([
  { currentIssues: ["CANARY_TEXT about pain"] },
  { recentCueHistory: [{ message: "CANARY_CRITICAL", source: "rule_engine", severity: "critical", timestamp: 0 }] },
  { recentScores: [{ form: 80, rom: 80, tempo: 80, safety: 45 }] },
])("does not send safety-flagged movement evidence (%j)", async fields => {
  const response = await post({ ...manual, ...fields });
  expect(await response.json()).toMatchObject({ provider: "fallback", priority: "safety" });
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it.each([
  { triggerReason: "score_drop" },
  { triggerReason: undefined },
  { confidence: 0.3 },
  { confidence: undefined },
  { exerciseType: "CANARY_UNKNOWN_EXERCISE" },
  { exerciseType: "__proto__" },
  { currentMetrics: [{ name: "CANARY_UNKNOWN_METRIC", score: 80, detail: "CANARY_UNTRUSTED" }] },
])("keeps insufficient or nonmanual evidence local (%j)", async fields => {
  const response = await post({ ...manual, ...fields });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ provider: "fallback" });
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it("withholds cloud refinement until saved profile state is known", async () => {
  for (const incomplete of [null, { ...profile, onboardingCompleted: false }]) {
    mocks.profile.mockResolvedValue(incomplete);
    expect(await (await post()).json()).toMatchObject({ provider: "fallback" });
  }
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it("preserves auth and guard checks before reading the profile or calling providers", async () => {
  mocks.session.mockRejectedValueOnce(new ApiError(401, "UNAUTHORIZED", "Sign in required"));
  expect((await post()).status).toBe(401);
  expect(mocks.guard).not.toHaveBeenCalled();

  mocks.guard.mockResolvedValueOnce(new Response(null, { status: 429 }));
  expect((await post()).status).toBe(429);
  expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
    bucket: "coach-feedback", key: "CANARY_ACCOUNT", limit: 30, windowMs: 60_000,
  });
  expect(mocks.profile).not.toHaveBeenCalled();
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it("keeps the no-provider fallback available", async () => {
  vi.stubEnv("GROQ_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "");
  expect(await (await post()).json()).toMatchObject({ provider: "fallback" });
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it("still fails closed at the production AI quota before reaching either provider", async () => {
  vi.stubEnv("NODE_ENV", "production");
  mocks.quota.mockResolvedValue({ allowed: false });
  const response = await post();
  expect(response.status).toBe(429);
  expect(mocks.quota).toHaveBeenCalled();
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

it("does not call AI without saved constraints when the profile service fails", async () => {
  mocks.profile.mockRejectedValue(new Error("private database diagnostic"));
  const response = await post();
  expect(response.status).toBe(500);
  expect(JSON.stringify(await response.json())).not.toContain("private database diagnostic");
  expect(mocks.groq).not.toHaveBeenCalled();
  expect(mocks.openai).not.toHaveBeenCalled();
});

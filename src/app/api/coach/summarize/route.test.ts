import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  guard: vi.fn(),
  quota: vi.fn(),
  profile: vi.fn(),
  lookup: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  sdkConstructor: vi.fn(),
  completion: vi.fn(),
  configured: true,
  demo: false,
}));
vi.mock("@/lib/auth/session", () => ({ requireServerSession: mocks.auth }));
vi.mock("@/lib/security/request-guard", () => ({
  guardMutationRequest: mocks.guard,
  getRequestIp: () => "local",
  consumeLimit: mocks.quota,
}));
vi.mock("@/db", () => ({
  get isDatabaseConfigured() {
    return mocks.configured;
  },
  db: {
    query: { workoutSessions: { findFirst: mocks.lookup } },
    update: mocks.update,
  },
}));
vi.mock("@/lib/dummy-auth", () => ({ isDemoUser: () => mocks.demo }));
vi.mock("@/lib/server/app-data", () => ({
  getAppProfile: mocks.profile,
  buildFallbackWorkoutPlan: vi.fn(),
  buildFallbackNutritionPlan: vi.fn(),
}));
vi.mock("@/lib/server/observability", () => ({ reportEvent: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    readonly chat = { completions: { create: mocks.completion } };
    constructor() {
      mocks.sdkConstructor();
    }
  },
}));

import { ApiError } from "@/lib/server/api";
import { POST } from "./route";

const owner = "synthetic-owner";
const workoutId = "synthetic-workout";
const requestBody = {
  sessionId: workoutId,
  exerciseType: "bicep_curl",
  sessionSummary: "SYNTHETIC_REQUEST_SUMMARY",
  topIssues: ["SYNTHETIC_ISSUE"],
  curlEvidence: {
    totalReps: 5,
    averageScore: 72,
    improvementTrend: 4,
    recurringFailedMetrics: ["Elbow path"],
    reliabilityAverage: 87,
    repScorecards: [],
  },
  curlCoachMemory: {
    primaryMetric: "SYNTHETIC_PREVIOUS_FOCUS",
    lastAverageScore: 69,
    improvementTrend: 1,
    reliabilityAverage: 85,
    updatedAt: "2026-11-01",
  },
};

function post(body: Record<string, unknown> = requestBody) {
  return POST(new Request("http://localhost/api/coach/summarize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

function expectNoProvider() {
  expect(mocks.profile).not.toHaveBeenCalled();
  expect(mocks.sdkConstructor).not.toHaveBeenCalled();
  expect(mocks.completion).not.toHaveBeenCalled();
  expect(mocks.quota).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GROQ_API_KEY", "synthetic-groq-key");
  vi.stubEnv("OPENAI_API_KEY", "synthetic-openai-key");
  mocks.configured = true;
  mocks.demo = false;
  mocks.auth.mockResolvedValue({ user: { id: owner } });
  mocks.guard.mockResolvedValue(null);
  mocks.quota.mockResolvedValue({ allowed: true });
  mocks.lookup.mockResolvedValue({
    id: workoutId,
    type: "strength",
    issueHistory: "SYNTHETIC_STORED_ISSUE",
    phaseHistory: "SYNTHETIC_STORED_PHASE",
    telemetry: "SYNTHETIC_STORED_TELEMETRY",
    notes: "SYNTHETIC_STORED_NOTES",
  });
  mocks.update.mockReturnValue({ set: mocks.set });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.where.mockResolvedValue(undefined);
  mocks.profile.mockResolvedValue({
    name: "SYNTHETIC_PROFILE",
    goals: ["general_fitness"],
    dietaryPrefs: [],
    injuries: ["SYNTHETIC_RESTRICTION"],
    painPoints: [],
    equipmentAccess: [],
  });
  mocks.completion.mockResolvedValue({
    model: "synthetic-upstream",
    choices: [{ message: { content: '{ "conciseSummary": "SYNTHETIC_CLOUD_RESPONSE" }' } }],
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("automatic workout summaries stay in the application", () => {
  it("keeps measured curl results and saves the owned summary with both AI providers configured", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    const summary = await response.json();
    expect(summary).toMatchObject({
      summary: "5 reps recorded; measured average score 72/100. Tracking reliability 87%.",
      keyInsights: ["Recorded issue: Elbow path"],
      nextSessionFocus: expect.any(Array),
      topMistakes: [],
      correctivePlan5Min: [],
      provider: "fallback",
      model: "fallback",
    });
    expect(JSON.stringify(summary)).not.toContain("SYNTHETIC_");
    expectNoProvider();

    const dialect = new PgDialect();
    expect(mocks.lookup).toHaveBeenCalledTimes(1);
    const lookup = mocks.lookup.mock.calls[0][0];
    expect(lookup.columns).toEqual({ id: true });
    expect(dialect.sqlToQuery(lookup.where).params).toEqual([workoutId, owner]);
    expect(mocks.set).toHaveBeenCalledTimes(1);
    const record = mocks.set.mock.calls[0][0];
    expect(record.summary).toBe(summary.summary);
    expect(JSON.parse(record.summaryPayload)).toEqual(summary);
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([workoutId, owner]);
  });

  it("returns 404 without writing when the session is not owned", async () => {
    mocks.lookup.mockResolvedValue(undefined);
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.update).not.toHaveBeenCalled();
    expectNoProvider();
  });

  it.each(["demo", "no database"])("returns a generic local summary without storage in %s mode", async (mode) => {
    mocks.demo = mode === "demo";
    mocks.configured = mode !== "no database";
    const response = await post({ sessionId: workoutId, sessionSummary: "SYNTHETIC_REQUEST_SUMMARY" });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({
      summary: "Session recorded. Review measured scores and tracking limitations in your session report.",
      provider: "fallback",
      topMistakes: [],
    });
    expect(JSON.stringify(payload)).not.toContain("SYNTHETIC_");
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expectNoProvider();
  });

  it("keeps authentication and the mutation guard ahead of storage", async () => {
    mocks.auth.mockRejectedValueOnce(new ApiError(401, "UNAUTHORIZED", "Sign in required"));
    expect((await post()).status).toBe(401);
    expect(mocks.guard).not.toHaveBeenCalled();

    mocks.guard.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await post()).status).toBe(429);
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "coach-summarize", key: owner, limit: 12, windowMs: 60_000,
    });
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expectNoProvider();
  });
});

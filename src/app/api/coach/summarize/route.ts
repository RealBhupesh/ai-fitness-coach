import { apiError, readJson, ApiError } from "@/lib/server/api";
import { eq, and } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, isDatabaseConfigured } from "@/db";
import { workoutSessions } from "@/db/schema";
import { requireServerSession } from "@/lib/auth/session";
import { isDemoUser } from "@/lib/dummy-auth";
import { localSessionSummary } from "@/lib/ai/coach";
import { guardMutationRequest } from "@/lib/security/request-guard";
import { summarizeInputSchema } from "@/lib/validation/schemas";
import { toJson } from "@/lib/utils/json";

export async function POST(request: Request) {
  try {
    const session = await requireServerSession(request);
    const guard = await guardMutationRequest(request, {
      bucket: "coach-summarize",
      key: session.user.id,
      limit: 12,
      windowMs: 60_000,
    });
    if (guard) {
      return guard;
    }

    const parsed = summarizeInputSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid summary payload", details: parsed.error.flatten() }, { status: 400 });
    }

    const { sessionId, curlEvidence } = parsed.data;
    let workoutId: string | null = null;
    if (sessionId && !isDemoUser(session.user.id) && isDatabaseConfigured) {
      const workout = await db.query.workoutSessions.findFirst({
        columns: { id: true },
        where: and(eq(workoutSessions.id, sessionId), eq(workoutSessions.userId, session.user.id)),
      });
      if (!workout) throw new ApiError(404, "SESSION_NOT_FOUND", "Session not found");
      workoutId = workout.id;
    }

    // Stopping a workout does not authorize a cloud request.
    const summary = localSessionSummary({ curlEvidence });

    if (workoutId) {
      await db
        .update(workoutSessions)
        .set({
          summary: summary.summary,
          summaryPayload: toJson(summary),
        })
        .where(and(eq(workoutSessions.id, workoutId), eq(workoutSessions.userId, session.user.id)));
    }

    return NextResponse.json(summary);
  } catch (error) {
    return apiError(error, request);
  }
}

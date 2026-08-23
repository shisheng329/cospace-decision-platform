import { NextResponse } from "next/server";
import {
  studyBookmarkRequestSchema, studyClassificationRequestSchema, studyCompletionRequestSchema,
  studyEventBatchSchema, studyInterventionRequestSchema, studySnapshotSchema
  , studyTransitionRequestSchema
} from "@/domain/study";
import type { StudyEvent, StudyLayoutSnapshot } from "@/domain/study";
import { readStudyJson, studyError, studyRepository, validateStudyRequest } from "../../../common";

export const runtime = "nodejs";

type Context = { params: Promise<{ sessionId: string; action: string }> };

export async function GET(request: Request, context: Context) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    const { sessionId, action } = await context.params;
    if (action !== "export") return NextResponse.json({ error: "STUDY_ACTION_NOT_FOUND" }, { status: 404 });
    const format = new URL(request.url).searchParams.get("format");
    if (format !== "json") {
      const body = await studyRepository().exportZip(sessionId);
      return new Response(new Uint8Array(body), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename=cospace-study-${sessionId}.zip`
        }
      });
    }
    const body = JSON.stringify(await studyRepository().exportBundle(sessionId), null, 2);
    return new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename=cospace-study-${sessionId}.json`
      }
    });
  } catch (error) {
    return studyError(error);
  }
}

export async function POST(request: Request, context: Context) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    const { sessionId, action } = await context.params;
    const repository = studyRepository();
    const body = await readStudyJson(request);
    if (action === "events") {
      const batch = studyEventBatchSchema.parse(body);
      return NextResponse.json(await repository.appendEvents(sessionId, batch.events as StudyEvent[]));
    }
    if (action === "snapshots") {
      const snapshot = studySnapshotSchema.parse(body);
      return NextResponse.json({ snapshot: await repository.saveSnapshot(sessionId, snapshot as StudyLayoutSnapshot) });
    }
    if (action === "transition") {
      const input = studyTransitionRequestSchema.parse(body);
      return NextResponse.json(await repository.transition(sessionId, input as Parameters<typeof repository.transition>[1]));
    }
    if (action === "classification") {
      const input = studyClassificationRequestSchema.parse(body);
      return NextResponse.json({ session: await repository.classify(sessionId, input.classification, input.reason) });
    }
    if (action === "interventions") {
      const input = studyInterventionRequestSchema.parse(body);
      return NextResponse.json({ accepted: true, input });
    }
    if (action === "bookmarks") {
      const input = studyBookmarkRequestSchema.parse(body);
      return NextResponse.json({ accepted: true, input });
    }
    if (action === "complete") {
      const input = studyCompletionRequestSchema.parse(body);
      const session = await repository.complete(sessionId, input.classification, input.classificationReason);
      return NextResponse.json({ session, summary: await repository.deriveReports(sessionId) });
    }
    return NextResponse.json({ error: "STUDY_ACTION_NOT_FOUND" }, { status: 404 });
  } catch (error) {
    return studyError(error);
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { studySnapshotSchema } from "@/domain/study";
import type { StudyBaseline } from "@/domain/study";
import { readStudyJson, studyError, studyRepository, validateStudyRequest } from "../common";

export const runtime = "nodejs";

const baselineRequestSchema = studySnapshotSchema.extend({
  kind: z.literal("baseline"),
  title: z.string().trim().min(1).max(200),
  nextInstanceNumberBySpaceUnitId: z.record(z.string(), z.number().int().positive())
}).omit({ snapshotId: true });

export async function GET(request: Request) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    return NextResponse.json({ baselines: await studyRepository().listBaselines() });
  } catch (error) {
    return studyError(error);
  }
}

export async function POST(request: Request) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    const input = baselineRequestSchema.parse(await readStudyJson(request));
    const baseline = await studyRepository().saveBaseline({
      ...input,
      snapshotId: `snapshot-${crypto.randomUUID()}`
    } as Omit<StudyBaseline, "baselineId" | "baselineHash">);
    return NextResponse.json({ baseline }, { status: 201 });
  } catch (error) {
    return studyError(error);
  }
}

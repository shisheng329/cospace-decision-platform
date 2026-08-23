import { NextResponse } from "next/server";
import { createStudySessionRequestSchema } from "@/domain/study";
import { readStudyJson, studyError, studyRepository, validateStudyRequest } from "../common";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    const input = createStudySessionRequestSchema.parse(await readStudyJson(request));
    const session = await studyRepository().startSession(input);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    return studyError(error);
  }
}

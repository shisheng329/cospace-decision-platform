import { NextResponse } from "next/server";
import { collectStudyReproducibility } from "@/repositories/study/StudyFileRepository";
import { studyError, studyRepository, validateStudyRequest } from "../common";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const invalid = validateStudyRequest(request);
  if (invalid) return invalid;
  try {
    const baselineId = new URL(request.url).searchParams.get("baselineId")?.trim();
    if (!baselineId) return NextResponse.json({ error: "STUDY_BASELINE_REQUIRED" }, { status: 400 });
    const baseline = await studyRepository().getBaseline(baselineId);
    const reproducibility = await collectStudyReproducibility(baseline);
    const ready = Boolean(reproducibility.gitCommit)
      && !reproducibility.trackedWorkingTreeDirty
      && reproducibility.studyReleaseId !== "unconfigured-study-release";
    return NextResponse.json({ ready, reproducibility });
  } catch (error) {
    return studyError(error);
  }
}

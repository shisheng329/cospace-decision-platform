import { NextResponse } from "next/server";
import { z } from "zod";
import { StudyFileRepository } from "@/repositories/study/StudyFileRepository";

export const MAX_STUDY_BODY_BYTES = 512 * 1024;

export function studyEnabled() {
  return process.env.COSPACE_STUDY_MODE === "1";
}

function isLoopbackHostname(hostname: string) {
  hostname = hostname.toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

function requestHost(request: Request) {
  return (request.headers.get("host") ?? new URL(request.url).host).toLowerCase();
}

function parseHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function validateStudyRequest(request: Request) {
  if (!studyEnabled()) return NextResponse.json({ error: "STUDY_MODE_DISABLED" }, { status: 404 });
  const host = requestHost(request);
  const requestUrl = parseHttpUrl(`http://${host}`);
  if (!requestUrl || !isLoopbackHostname(requestUrl.hostname)) return NextResponse.json({ error: "STUDY_LOCALHOST_REQUIRED" }, { status: 403 });
  const origin = request.headers.get("origin");
  if (origin) {
    const originUrl = parseHttpUrl(origin);
    if (!originUrl || !isLoopbackHostname(originUrl.hostname) || originUrl.host.toLowerCase() !== host) {
      return NextResponse.json({ error: "STUDY_SAME_ORIGIN_REQUIRED" }, { status: 403 });
    }
  }
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_STUDY_BODY_BYTES) return NextResponse.json({ error: "STUDY_BODY_TOO_LARGE" }, { status: 413 });
  return undefined;
}

export async function readStudyJson(request: Request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_STUDY_BODY_BYTES) throw new Error("STUDY_BODY_TOO_LARGE");
  return JSON.parse(text) as unknown;
}

export function studyRepository() {
  return new StudyFileRepository();
}

export function studyError(error: unknown) {
  const message = error instanceof z.ZodError ? "STUDY_INVALID_REQUEST" : error instanceof Error ? error.message : "STUDY_UNKNOWN_ERROR";
  const status = message === "STUDY_SESSION_NOT_FOUND" ? 404
    : message === "STUDY_VALID_CLASSIFICATION_BLOCKED" || message === "STUDY_PILOT_CLASSIFICATION_LOCKED" ? 409
    : message === "STUDY_DATA_DIR_NOT_CONFIGURED" || message === "STUDY_FORMAL_VERSION_NOT_FROZEN" ? 503
      : message.includes("MISMATCH") || message === "STUDY_INVALID_REQUEST" || message === "STUDY_BODY_TOO_LARGE" ? 400 : 500;
  if (process.env.NODE_ENV !== "production") console.warn("[study-api]", { message });
  return NextResponse.json({ error: message }, { status });
}

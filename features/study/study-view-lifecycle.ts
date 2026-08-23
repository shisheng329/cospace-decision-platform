"use client";

import { currentStudyElapsed, recordStudyEvent, useStudyStore } from "./study-store";

const STORAGE_KEY = "cospace.study.open-views.v1";

type OpenView = {
  kind: "evidence" | "candidate_preview";
  viewId: string;
  key: string;
  openedSessionElapsedMs: number;
  payload: Record<string, unknown>;
  workingRevisionId?: string;
  sessionId: string;
  clientRunId: string;
  openRecorded: boolean;
  openRecordPromise?: Promise<unknown>;
};

const activeViews = new Map<string, OpenView>();
const closingViews = new Map<string, Promise<void>>();

function persistViews() {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...activeViews.values()]));
}

function hydrateViews() {
  if (typeof localStorage === "undefined" || activeViews.size > 0) return;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as OpenView[];
    stored.forEach((view) => {
      // Legacy entries written before openRecorded existed assumed their open
      // events had been recorded; keep that assumption to avoid new orphans.
      if (view.openRecorded === undefined) view.openRecorded = true;
      activeViews.set(`${view.kind}:${view.key}`, view);
    });
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

function open(kind: OpenView["kind"], key: string, payload: Record<string, unknown>, workingRevisionId?: string) {
  const active = useStudyStore.getState().active;
  if (!active || active.session.stage === "completed") return undefined;
  hydrateViews();
  const mapKey = `${kind}:${key}`;
  const current = activeViews.get(mapKey);
  if (current?.sessionId === active.session.sessionId && current.clientRunId === active.clientRunId) return current.viewId;
  if (current) void close(current.kind, current.key, current.sessionId === active.session.sessionId ? "page_refresh" : "session_replaced");
  const viewId = `${kind === "evidence" ? "evidence-view" : "candidate-preview-view"}-${crypto.randomUUID()}`;
  const view: OpenView = {
    kind,
    viewId,
    key,
    openedSessionElapsedMs: currentStudyElapsed()?.sessionElapsedMs ?? active.sessionElapsedMs,
    payload,
    workingRevisionId,
    sessionId: active.session.sessionId
    , clientRunId: active.clientRunId
    , openRecorded: false
  };
  activeViews.set(mapKey, view);
  persistViews();
  const recordPromise = recordStudyEvent(kind === "evidence" ? "evidence.opened" : "candidate.preview_opened", {
    ...payload,
    [kind === "evidence" ? "evidenceViewId" : "candidatePreviewViewId"]: viewId
  }, workingRevisionId);
  view.openRecordPromise = recordPromise;
  void recordPromise.then((recorded) => {
    const currentView = activeViews.get(mapKey);
    if (currentView?.viewId === viewId && Boolean(recorded)) {
      currentView.openRecorded = true;
      persistViews();
    }
  });
  return viewId;
}

async function close(kind: OpenView["kind"], key: string, closeReason: string) {
  hydrateViews();
  const mapKey = `${kind}:${key}`;
  const view = activeViews.get(mapKey);
  if (!view) return;
  const existing = closingViews.get(view.viewId);
  if (existing) return existing;
  const operation = (async () => {
    const openRecorded = view.openRecordPromise ? Boolean(await view.openRecordPromise) : view.openRecorded;
    if (!openRecorded) {
      // The open event never reached the queue (writer unavailable or session
      // already completed). Unregister without recording a close so no orphan
      // close event is emitted.
      if (activeViews.get(mapKey)?.viewId === view.viewId) {
        activeViews.delete(mapKey);
        persistViews();
      }
      return;
    }
    const now = currentStudyElapsed()?.sessionElapsedMs ?? view.openedSessionElapsedMs;
    const recorded = await recordStudyEvent(kind === "evidence" ? "evidence.closed" : "candidate.preview_closed", {
      ...view.payload,
      [kind === "evidence" ? "evidenceViewId" : "candidatePreviewViewId"]: view.viewId,
      activeDurationMs: Math.max(0, now - view.openedSessionElapsedMs),
      closeReason,
      ...(kind === "evidence" ? { engagedThresholdMs: 2000 } : {})
    }, view.workingRevisionId);
    // Keep the persisted open view until the close event is safely queued. If the
    // page terminates first, the next client run will recover and close it.
    if (recorded && activeViews.get(mapKey)?.viewId === view.viewId) {
      activeViews.delete(mapKey);
      persistViews();
    }
  })().finally(() => closingViews.delete(view.viewId));
  closingViews.set(view.viewId, operation);
  return operation;
}

export function openStudyEvidence(key: string, payload: Record<string, unknown>, workingRevisionId?: string) {
  return open("evidence", key, payload, workingRevisionId);
}

export function closeStudyEvidence(key: string, closeReason = "ui_closed") {
  return close("evidence", key, closeReason);
}

export function openCandidatePreview(key: string, payload: Record<string, unknown>, workingRevisionId?: string) {
  return open("candidate_preview", key, payload, workingRevisionId);
}

export function closeCandidatePreview(key: string, closeReason = "ui_closed") {
  return close("candidate_preview", key, closeReason);
}

export async function closeAllStudyViews(closeReason: string) {
  hydrateViews();
  await Promise.all([...activeViews.values()].map((view) => close(view.kind, view.key, closeReason)));
}

export async function closeStaleStudyViews() {
  hydrateViews();
  const sessionId = useStudyStore.getState().active?.session.sessionId;
  const clientRunId = useStudyStore.getState().active?.clientRunId;
  if (!sessionId || !clientRunId) return;
  await Promise.all([...activeViews.values()]
    .filter((view) => view.sessionId === sessionId && view.clientRunId !== clientRunId)
    .map((view) => close(view.kind, view.key, "page_refresh")));
}

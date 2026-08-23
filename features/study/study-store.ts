"use client";

import { create } from "zustand";
import type { LayoutTransaction, LayoutOperationStatus } from "@/domain/layout";
import type { Project, PlacedSpaceUnit } from "@/domain/types";
import type {
  InterventionType, StageEndReason, StudyBaseline, StudyEvent, StudyEventType,
  StudyLayoutSnapshot, StudySessionClassification, StudySessionRecord, StudyStage
} from "@/domain/study";
import { STUDY_SCHEMA_VERSION } from "@/domain/study";
import { enqueueStudyEvent, listQueuedStudyEvents, removeQueuedStudyEvents } from "./study-queue";

const ACTIVE_KEY = "cospace.study.active-session.v1";

export type AcceptedCandidateLineage = {
  decisionEventId: string;
  candidateId: string;
  candidateOptionId?: string;
  affectedPlacementIds: string[];
};

type PersistedActive = {
  session: StudySessionRecord;
  clientRunId: string;
  clientRunOrdinal: number;
  clientSequence: number;
  sessionElapsedMs: number;
  stageElapsedMs: number;
  hasAssistantExposure: boolean;
  acceptedCandidates: AcceptedCandidateLineage[];
};

type StudyState = {
  available: boolean;
  loading: boolean;
  error?: string;
  baselines: StudyBaseline[];
  active?: PersistedActive;
  pendingCount: number;
  writerAvailable: boolean;
  transitioning: boolean;
  transitionStatus?: string;
  completionSummary?: { quality?: { status?: string }; studyIntegrity?: { status?: string } };
  initialize: () => Promise<void>;
  refreshBaselines: () => Promise<void>;
  startSession: (input: { participantCode: string; projectId: string; designId: string; baseline: StudyBaseline }) => Promise<StudySessionRecord>;
  record: (eventType: StudyEventType, payload?: Record<string, unknown>, workingRevisionId?: string) => Promise<StudyEvent | undefined>;
  flush: () => Promise<void>;
  setTransitioning: (transitioning: boolean, status?: string) => void;
  changeStage: (input: { transitionId: string; stage: StudyStage; endReason: StageEndReason; evaluationStatus: "complete" | "failed" | "not_required"; snapshot?: StudyLayoutSnapshot }) => Promise<void>;
  saveSnapshot: (snapshot: StudyLayoutSnapshot) => Promise<void>;
  intervention: (type: InterventionType, reason: string, note?: string) => Promise<void>;
  bookmark: (note: string) => Promise<void>;
  classify: (classification: StudySessionClassification, reason?: string) => Promise<void>;
  complete: (endReason: StageEndReason, snapshot: StudyLayoutSnapshot, evaluationStatus: "complete" | "failed") => Promise<void>;
  clearCompletedSession: () => void;
  pauseClock: () => Promise<void>;
  resumeClock: () => Promise<void>;
  setWriterAvailable: (available: boolean) => void;
};

let activeClock = false;
let clockStartedAt = 0;
let flushPromise: Promise<void> | undefined;
let recordChain: Promise<unknown> = Promise.resolve();
let initialized = false;
let lastCandidateTransaction: { transactionId: string; resultingRevisionId?: string; affectedPlacementIds: string[] } | undefined;

function readPersisted(): PersistedActive | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const value = JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? "null") as PersistedActive | null;
    if (!value?.session?.sessionId) return undefined;
    return {
      ...value,
      clientRunId: `run-${crypto.randomUUID()}`,
      clientRunOrdinal: Math.max(1, Number(value.clientRunOrdinal ?? 1) + 1),
      clientSequence: 0
    };
  } catch {
    return undefined;
  }
}

function elapsed(active: PersistedActive) {
  const delta = activeClock ? Math.max(0, performance.now() - clockStartedAt) : 0;
  return { sessionElapsedMs: active.sessionElapsedMs + delta, stageElapsedMs: active.stageElapsedMs + delta };
}

function persist(active?: PersistedActive) {
  if (typeof localStorage === "undefined") return;
  if (!active) localStorage.removeItem(ACTIVE_KEY);
  else localStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...active, ...elapsed(active) }));
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `STUDY_HTTP_${response.status}`);
  return body;
}

function operationPlacementIds(transaction: LayoutTransaction) {
  return [...new Set(transaction.operations.flatMap((operation) => operation.kind === "add" || operation.kind === "remove"
    ? [operation.placement.id] : [operation.before.id, operation.after.id]))];
}

export const useStudyStore = create<StudyState>((set, get) => ({
  available: false,
  loading: false,
  baselines: [],
  pendingCount: 0,
  writerAvailable: true,
  transitioning: false,
  initialize: async () => {
    if (typeof window === "undefined" || new URLSearchParams(window.location.search).get("study") !== "1") return;
    if (initialized || get().loading || get().available) return;
    initialized = true;
    set({ loading: true });
    try {
      const result = await jsonRequest<{ baselines: StudyBaseline[] }>("/api/study/baselines");
      const active = readPersisted();
      activeClock = Boolean(active) && document.visibilityState === "visible" && document.hasFocus();
      clockStartedAt = performance.now();
      set({ available: true, loading: false, baselines: result.baselines, active, error: undefined });
      if (active && active.session.stage !== "completed") {
        await get().record("session.resumed", { reason: "page_initialized" });
        await get().flush();
      }
    } catch (error) {
      initialized = false;
      set({ available: false, loading: false, error: error instanceof Error ? error.message : "STUDY_UNAVAILABLE" });
    }
  },
  refreshBaselines: async () => {
    const result = await jsonRequest<{ baselines: StudyBaseline[] }>("/api/study/baselines");
    set({ baselines: result.baselines });
  },
  startSession: async (input) => {
    const result = await jsonRequest<{ session: StudySessionRecord }>("/api/study/sessions", {
      method: "POST",
      body: JSON.stringify({
        participantCode: input.participantCode, projectId: input.projectId, designId: input.designId,
        baselineId: input.baseline.baselineId, baselineHash: input.baseline.baselineHash, consentConfirmed: true
      })
    });
    const active: PersistedActive = {
      session: result.session,
      clientRunId: `run-${crypto.randomUUID()}`,
      clientRunOrdinal: 1,
      clientSequence: 0,
      sessionElapsedMs: 0,
      stageElapsedMs: 0,
      hasAssistantExposure: false,
      acceptedCandidates: []
    };
    activeClock = true;
    clockStartedAt = performance.now();
    persist(active);
    set({ active, error: undefined });
    await get().record("session.started", { baselineId: input.baseline.baselineId, baselineHash: input.baseline.baselineHash });
    await get().record("stage.started", { stage: "introduction" });
    return result.session;
  },
  record: (eventType, payload = {}, workingRevisionId) => {
    const requestedSessionId = get().active?.session.sessionId;
    const operation = recordChain.then(async () => {
      const active = get().active;
      if (!active || active.session.sessionId !== requestedSessionId || !get().writerAvailable) return undefined;
      if (active.session.stage === "completed" && eventType !== "session.classified") return undefined;
      const timing = elapsed(active);
      const event: StudyEvent = {
        schemaVersion: STUDY_SCHEMA_VERSION,
        eventId: `event-${crypto.randomUUID()}`,
        sessionId: active.session.sessionId,
        participantCode: active.session.participantCode,
        clientRunId: active.clientRunId,
        clientRunOrdinal: active.clientRunOrdinal,
        clientSequence: active.clientSequence + 1,
        stage: active.session.stage,
        clientTimestamp: new Date().toISOString(),
        ...timing,
        projectId: active.session.projectId,
        designId: active.session.designId,
        workingRevisionId,
        eventType,
        payload
      };
      const next: PersistedActive = {
        ...active,
        clientSequence: event.clientSequence,
        sessionElapsedMs: Math.max(active.sessionElapsedMs, timing.sessionElapsedMs),
        stageElapsedMs: Math.max(active.stageElapsedMs, timing.stageElapsedMs),
        hasAssistantExposure: active.hasAssistantExposure || eventType === "assistant.response_received",
        acceptedCandidates: eventType === "candidate.accepted"
          ? [...active.acceptedCandidates, {
            decisionEventId: event.eventId,
            candidateId: String(payload.candidateId ?? ""),
            candidateOptionId: payload.candidateOptionId ? String(payload.candidateOptionId) : undefined,
            affectedPlacementIds: Array.isArray(payload.affectedPlacementIds) ? payload.affectedPlacementIds.map(String) : []
          }].slice(-20)
          : active.acceptedCandidates
      };
      clockStartedAt = performance.now();
      persist(next);
      set({ active: next });
      await enqueueStudyEvent(event);
      void get().flush();
      return event;
    });
    recordChain = operation.catch(() => undefined);
    return operation;
  },
  flush: async () => {
    if (flushPromise) return flushPromise;
    const sessionId = get().active?.session.sessionId;
    if (!sessionId) return;
    flushPromise = (async () => {
      try {
        while (true) {
          const events = await listQueuedStudyEvents(sessionId);
          set({ pendingCount: events.length });
          if (events.length === 0) break;
          for (let index = 0; index < events.length; index += 50) {
            const batch = events.slice(index, index + 50);
            const result = await jsonRequest<{ acknowledged: Array<{ eventId: string }> }>(`/api/study/sessions/${sessionId}/events`, {
              method: "POST", body: JSON.stringify({ events: batch })
            });
            await removeQueuedStudyEvents(result.acknowledged.map((item) => item.eventId));
          }
        }
        set({ pendingCount: 0, error: undefined });
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "STUDY_FLUSH_FAILED" });
      }
    })().finally(() => { flushPromise = undefined; });
    return flushPromise;
  },
  saveSnapshot: async (snapshot) => {
    const active = get().active;
    if (!active) return;
    await jsonRequest(`/api/study/sessions/${active.session.sessionId}/snapshots`, { method: "POST", body: JSON.stringify(snapshot) });
    await get().record("snapshot.captured", { snapshotId: snapshot.snapshotId, kind: snapshot.kind }, snapshot.workingRevisionId);
  },
  setTransitioning: (transitioning, transitionStatus) => set({ transitioning, transitionStatus }),
  changeStage: async ({ transitionId, stage, endReason, evaluationStatus, snapshot }) => {
    const before = get().active;
    if (!before || before.session.stage === stage) return;
    await jsonRequest(`/api/study/sessions/${before.session.sessionId}/transition`, {
      method: "POST",
      body: JSON.stringify({
        transitionId,
        fromStage: before.session.stage,
        toStage: stage,
        snapshotId: snapshot?.snapshotId,
        finalRevisionId: snapshot?.workingRevisionId,
        workingRevisionId: snapshot?.workingRevisionId,
        evaluationStatus,
        endReason,
        snapshot
      })
    });
    await get().record("stage.ended", {
      transitionId,
      stage: before.session.stage,
      endReason,
      snapshotId: snapshot?.snapshotId,
      finalRevisionId: snapshot?.workingRevisionId,
      evaluationStatus
    }, snapshot?.workingRevisionId);
    if (snapshot) await get().record("snapshot.captured", { transitionId, snapshotId: snapshot.snapshotId, kind: snapshot.kind, finalRevisionId: snapshot.workingRevisionId }, snapshot.workingRevisionId);
    const current = get().active;
    if (!current) return;
    const timing = elapsed(current);
    const next = { ...current, session: { ...current.session, stage }, sessionElapsedMs: Math.max(current.sessionElapsedMs, timing.sessionElapsedMs), stageElapsedMs: 0 };
    clockStartedAt = performance.now();
    persist(next);
    set({ active: next });
    await get().record("stage.started", { transitionId, stage }, snapshot?.workingRevisionId);
    await get().flush();
  },
  intervention: async (type, reason, note) => { await get().record("researcher.intervention", { interventionType: type, reason, note }); },
  bookmark: async (note) => { await get().record("researcher.bookmark", { note }); },
  classify: async (classification, reason) => {
    const active = get().active;
    if (!active) return;
    const result = await jsonRequest<{ session: StudySessionRecord }>(`/api/study/sessions/${active.session.sessionId}/classification`, {
      method: "POST", body: JSON.stringify({ classification, reason })
    });
    const current = get().active;
    if (!current) return;
    const next = { ...current, session: result.session };
    persist(next); set({ active: next });
    await get().record("session.classified", { classification, reason });
  },
  complete: async (endReason, snapshot, evaluationStatus) => {
    const active = get().active;
    if (!active) return;
    const transitionId = `transition-${crypto.randomUUID()}`;
    await jsonRequest(`/api/study/sessions/${active.session.sessionId}/transition`, {
      method: "POST",
      body: JSON.stringify({
        transitionId,
        fromStage: active.session.stage,
        toStage: "completed",
        snapshotId: snapshot.snapshotId,
        finalRevisionId: snapshot.workingRevisionId,
        workingRevisionId: snapshot.workingRevisionId,
        evaluationStatus,
        endReason,
        snapshot
      })
    });
    await get().record("stage.ended", { transitionId, stage: active.session.stage, endReason, snapshotId: snapshot.snapshotId, finalRevisionId: snapshot.workingRevisionId, evaluationStatus }, snapshot.workingRevisionId);
    await get().record("snapshot.captured", { transitionId, snapshotId: snapshot.snapshotId, kind: snapshot.kind, finalRevisionId: snapshot.workingRevisionId }, snapshot.workingRevisionId);
    await get().flush();
    let pending = await listQueuedStudyEvents(active.session.sessionId);
    set({ pendingCount: pending.length });
    if (pending.length > 0) throw new Error("STUDY_PENDING_EVENTS_REMAIN");
    await get().record("session.completed", { transitionId, endReason, snapshotId: snapshot.snapshotId, finalRevisionId: snapshot.workingRevisionId, pendingQueueCountAtCompletion: 0 }, snapshot.workingRevisionId);
    await get().flush();
    pending = await listQueuedStudyEvents(active.session.sessionId);
    set({ pendingCount: pending.length });
    if (pending.length > 0) throw new Error("STUDY_PENDING_EVENTS_REMAIN");
    const current = get().active;
    if (!current) return;
    const classification = current.session.participantCode.startsWith("PILOT") ? "pilot" : "pending_review";
    const result = await jsonRequest<{ session: StudySessionRecord; summary?: { quality?: { status?: string }; studyIntegrity?: { status?: string } } }>(`/api/study/sessions/${current.session.sessionId}/complete`, {
      method: "POST", body: JSON.stringify({ endReason, classification })
    });
    const latest = get().active;
    if (!latest) return;
    const finalTiming = elapsed(latest);
    activeClock = false;
    const completed = { ...latest, session: result.session, sessionElapsedMs: Math.max(latest.sessionElapsedMs, finalTiming.sessionElapsedMs), stageElapsedMs: Math.max(latest.stageElapsedMs, finalTiming.stageElapsedMs) };
    persist(completed);
    set({ active: completed, pendingCount: 0, completionSummary: result.summary });
  },
  clearCompletedSession: () => {
    const active = get().active;
    if (!active || active.session.stage !== "completed") return;
    activeClock = false;
    persist(undefined);
    set({ active: undefined, pendingCount: 0, error: undefined, completionSummary: undefined, transitionStatus: undefined });
  },
  pauseClock: async () => {
    const active = get().active;
    if (!active || !activeClock) return;
    const timing = elapsed(active);
    activeClock = false;
    const next = { ...active, ...timing };
    persist(next); set({ active: next });
    await get().record("session.focus_paused", { visibilityState: document.visibilityState });
  },
  resumeClock: async () => {
    const active = get().active;
    if (!active || activeClock || document.visibilityState !== "visible") return;
    activeClock = true;
    clockStartedAt = performance.now();
    await get().record("session.focus_resumed", { visibilityState: document.visibilityState });
  },
  setWriterAvailable: (writerAvailable) => set({ writerAvailable, ...(writerAvailable ? {} : { error: "STUDY_SESSION_OPEN_IN_ANOTHER_TAB" }) })
}));

export async function recordStudyEvent(eventType: StudyEventType, payload?: Record<string, unknown>, workingRevisionId?: string) {
  return useStudyStore.getState().record(eventType, payload, workingRevisionId);
}

export function currentStudyElapsed() {
  const active = useStudyStore.getState().active;
  return active ? elapsed(active) : undefined;
}

export function recordStudyLayoutTransaction(
  transaction: LayoutTransaction,
  status: LayoutOperationStatus,
  before: PlacedSpaceUnit[],
  after: PlacedSpaceUnit[],
  revisionId?: string
) {
  const store = useStudyStore.getState();
  if (!store.active) return;
  const placementIds = operationPlacementIds(transaction);
  if (status === "valid" && transaction.source === "candidate") {
    lastCandidateTransaction = { transactionId: transaction.id, resultingRevisionId: revisionId, affectedPlacementIds: placementIds };
  }
  void store.record(status === "valid" ? "layout.operation_committed" : "layout.operation_rejected", {
    transactionId: transaction.id,
    label: transaction.label,
    source: transaction.source,
    status,
    placementIds,
    operations: transaction.operations,
    beforePlacementCount: before.length,
    afterPlacementCount: after.length
  }, revisionId);
  if (status !== "valid" || transaction.source !== "user" || !store.active.hasAssistantExposure) return;
  recordStudyPostAiManualChange(transaction.id, placementIds, revisionId);
}

export function recordStudyPostAiManualChange(transactionId: string, placementIds: string[], revisionId?: string) {
  const store = useStudyStore.getState();
  if (!store.active?.hasAssistantExposure) return;
  void store.record("layout.post_ai_revision", { transactionId, placementIds }, revisionId);
  for (const { lineage, overlap } of deriveCandidateObjectLinks(store.active.acceptedCandidates, placementIds)) {
    void store.record("layout.candidate_object_revision", {
      relatedDecisionEventId: lineage.decisionEventId,
      relatedCandidateId: lineage.candidateId,
      relatedCandidateOptionId: lineage.candidateOptionId,
      transactionId,
      touchesCandidateAffectedObject: true,
      overlappingPlacementIds: overlap
    }, revisionId);
  }
}

export function deriveCandidateObjectLinks(accepted: AcceptedCandidateLineage[], placementIds: string[]) {
  return accepted.map((lineage) => ({
    lineage,
    overlap: placementIds.filter((id) => lineage.affectedPlacementIds.includes(id))
  })).filter((item) => item.overlap.length > 0);
}

export function consumeLastCandidateTransaction() {
  const value = lastCandidateTransaction;
  lastCandidateTransaction = undefined;
  return value;
}

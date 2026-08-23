import { z } from "zod";
import type { EvaluationLayerResult, EvaluationResult, PlacedSpaceUnit } from "./types";
import type { SpatialAnalysisState } from "./design";

export const STUDY_SCHEMA_VERSION = "1.1" as const;
export const STUDY_PROTOCOL_VERSION = "study-protocol-v1" as const;

export const studyStageSchema = z.enum(["introduction", "manual", "assistant", "review", "completed"]);
export type StudyStage = z.infer<typeof studyStageSchema>;

export const stageEndReasonSchema = z.enum([
  "participant_declared_done", "time_limit", "researcher_terminated", "technical_failure"
]);
export type StageEndReason = z.infer<typeof stageEndReasonSchema>;

export const interventionTypeSchema = z.enum([
  "procedural", "usability_help", "technical", "accidental", "participant_question"
]);
export type InterventionType = z.infer<typeof interventionTypeSchema>;

export const studySessionClassificationSchema = z.enum([
  "pilot", "pending_review", "valid", "protocol_deviation", "invalid", "withdrawn"
]);
export type StudySessionClassification = z.infer<typeof studySessionClassificationSchema>;

export const studyEventTypeSchema = z.enum([
  "session.started", "session.resumed", "session.completed", "session.focus_paused", "session.focus_resumed",
  "stage.started", "stage.ended", "stage.transition_failed", "snapshot.captured",
  "layout.operation_attempted", "layout.operation_committed", "layout.operation_rejected", "layout.undo", "layout.redo",
  "layout.post_ai_revision", "layout.candidate_object_revision",
  "evidence.opened", "evidence.closed", "evidence.layer_changed", "view.mode_changed",
  "assistant.query_submitted", "assistant.response_received", "assistant.request_failed", "assistant.request_cancelled", "assistant.plan_outcome",
  "candidate.generated", "candidate.inspected", "candidate.previewed", "candidate.preview_opened", "candidate.preview_closed", "candidate.accepted", "candidate.rejected",
  "candidate.abandoned", "candidate.invalidated", "candidate.stale",
  "researcher.intervention", "researcher.bookmark", "session.classified", "study.integrity_violation", "system.error"
]);
export type StudyEventType = z.infer<typeof studyEventTypeSchema>;

export const participantCodeSchema = z.string().regex(/^(?:P\d{1,3}|PILOT\d{1,3})$/i).transform((value) => value.toUpperCase());
export const studyIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{7,127}$/);

const jsonValueSchema: z.ZodType<unknown> = z.lazy(() => z.union([
  z.string(), z.number().finite(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)
]));

export const studyEventSchema = z.object({
  schemaVersion: z.literal(STUDY_SCHEMA_VERSION),
  eventId: studyIdSchema,
  sessionId: studyIdSchema,
  participantCode: participantCodeSchema,
  clientRunId: studyIdSchema,
  clientRunOrdinal: z.number().int().positive(),
  clientSequence: z.number().int().positive(),
  serverSequence: z.number().int().positive().optional(),
  stage: studyStageSchema,
  clientTimestamp: z.string().datetime(),
  serverReceivedAt: z.string().datetime().optional(),
  sessionElapsedMs: z.number().finite().nonnegative(),
  stageElapsedMs: z.number().finite().nonnegative(),
  projectId: z.string().min(1).max(160),
  designId: z.string().min(1).max(200),
  workingRevisionId: z.string().min(1).max(200).optional(),
  eventType: studyEventTypeSchema,
  payload: jsonValueSchema
}).strict();

export type StudyEvent<TPayload = unknown> = Omit<z.infer<typeof studyEventSchema>, "payload"> & {
  payload: TPayload;
};

export type StudyModelConfig = {
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  thinkingMode?: string;
};

export type StudyReproducibilityMetadata = {
  appVersion: string;
  gitCommit: string;
  gitTag?: string;
  trackedWorkingTreeDirty: boolean;
  studyReleaseId: string;
  studySchemaVersion: typeof STUDY_SCHEMA_VERSION;
  protocolVersion: typeof STUDY_PROTOCOL_VERSION;
  baselineId: string;
  baselineHash: string;
  agentProvider: string;
  configuredModelName: string;
  responseModelName?: string;
  modelConfig: StudyModelConfig;
  promptTemplateVersion: string;
  promptTemplateHash: string;
  languageInterpreterVersion: string;
  semanticContextVersion: string;
  plannerVersion: string;
  proposalSchemaVersion: string;
  metricExplanationCatalogVersion: string;
  metricExplanationCatalogHash: string;
};

export type StudyLayoutSnapshot = {
  snapshotId: string;
  kind: "baseline" | "manual-end" | "assistant-end" | "final";
  capturedAt: string;
  projectId: string;
  designId: string;
  workingRevisionId?: string;
  placedUnits: PlacedSpaceUnit[];
  evaluationResult?: EvaluationResult;
  environmentLayers?: EvaluationLayerResult[];
  analysisState: SpatialAnalysisState;
};

export type StudyBaseline = Omit<StudyLayoutSnapshot, "kind"> & {
  kind: "baseline";
  baselineId: string;
  baselineHash: string;
  title: string;
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
};

export type StudySessionRecord = {
  sessionId: string;
  participantCode: string;
  projectId: string;
  designId: string;
  baselineId: string;
  stage: StudyStage;
  classification: StudySessionClassification;
  classificationReason?: string;
  consentConfirmed: boolean;
  startedAt: string;
  completedAt?: string;
  lastServerSequence: number;
  lastTransitionId?: string;
  reproducibility: StudyReproducibilityMetadata;
};

export const createStudySessionRequestSchema = z.object({
  participantCode: participantCodeSchema,
  projectId: z.string().min(1).max(160),
  designId: z.string().min(1).max(200),
  baselineId: studyIdSchema,
  baselineHash: z.string().regex(/^[a-f0-9]{64}$/),
  consentConfirmed: z.literal(true)
}).strict();

export const studyEventBatchSchema = z.object({ events: z.array(studyEventSchema).min(1).max(100) }).strict();

export const studyClassificationRequestSchema = z.object({
  classification: studySessionClassificationSchema,
  reason: z.string().trim().max(1000).optional()
}).strict();

export const studyInterventionRequestSchema = z.object({
  interventionType: interventionTypeSchema,
  reason: z.string().trim().min(1).max(300),
  note: z.string().trim().max(1000).optional()
}).strict();

export const studyBookmarkRequestSchema = z.object({ note: z.string().trim().min(1).max(1000) }).strict();

export const studyCompletionRequestSchema = z.object({
  endReason: stageEndReasonSchema,
  classification: studySessionClassificationSchema.optional(),
  classificationReason: z.string().trim().max(1000).optional()
}).strict();

export const studyTransitionRequestSchema = z.object({
  transitionId: studyIdSchema,
  fromStage: studyStageSchema,
  toStage: studyStageSchema,
  snapshotId: studyIdSchema.optional(),
  finalRevisionId: z.string().min(1).max(200).optional(),
  workingRevisionId: z.string().min(1).max(200).optional(),
  evaluationStatus: z.enum(["complete", "failed", "not_required"]),
  endReason: stageEndReasonSchema,
  snapshot: z.lazy(() => studySnapshotSchema).optional()
}).strict().superRefine((value, context) => {
  if (value.fromStage !== "introduction" && (!value.snapshot || !value.snapshotId || !value.finalRevisionId)) {
    context.addIssue({ code: "custom", message: "STUDY_TRANSITION_SNAPSHOT_REQUIRED" });
  }
  if (value.snapshot && (value.snapshot.snapshotId !== value.snapshotId || value.snapshot.workingRevisionId !== value.finalRevisionId)) {
    context.addIssue({ code: "custom", message: "STUDY_TRANSITION_REVISION_MISMATCH" });
  }
});

export const studySnapshotSchema = z.object({
  snapshotId: studyIdSchema,
  kind: z.enum(["baseline", "manual-end", "assistant-end", "final"]),
  capturedAt: z.string().datetime(),
  projectId: z.string().min(1),
  designId: z.string().min(1),
  workingRevisionId: z.string().optional(),
  placedUnits: z.array(z.object({
    id: z.string().min(1), spaceUnitId: z.string().min(1), row: z.number().int(), col: z.number().int(),
    rotationDeg: z.number().finite(), locked: z.boolean().optional(), instanceNumber: z.number().int().positive().optional()
  }).strict()),
  evaluationResult: z.unknown().optional(),
  environmentLayers: z.array(z.unknown()).optional(),
  analysisState: z.unknown()
}).strict();

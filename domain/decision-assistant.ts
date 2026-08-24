export const DECISION_INTENT_PROMPT_VERSION = "decision-intent-v2" as const;

export type AssistantLocale = "zh" | "en";
export type DecisionIntentMode = "analyze" | "optimize" | "add" | "move" | "rotate" | "remove";
export type DecisionGoalDirection = "increase" | "decrease" | "preserve" | "assess";
export type DecisionGoalPriority = "primary" | "secondary";
export type DecisionClaimType = "supports" | "weakness" | "strength" | "constraint" | "selection";

export type DecisionAssumption = {
  description: string;
  requiresConfirmation: boolean;
};

export type DecisionIntentGoal = {
  metricId: string;
  direction: DecisionGoalDirection;
  priority: DecisionGoalPriority;
  regionId?: string;
};

export type DecisionIntent = {
  mode: DecisionIntentMode;
  goals: DecisionIntentGoal[];
  regionIds: string[];
  referencedDisplayCodes: string[];
  protectedDisplayCodes: string[];
  forbiddenOperations: Array<Exclude<DecisionIntentMode, "analyze" | "optimize">>;
  preferredOperations: Array<Exclude<DecisionIntentMode, "analyze" | "optimize">>;
  maxOverallScoreDecrease?: number;
  spaceUnitReferences: Array<{
    projectCode?: string;
    name?: string;
  }>;
};

export type DecisionEvidenceCatalogItem = {
  evidenceId: string;
  kind: "score" | "dimension" | "indicator" | "analysis" | "selection" | "constraint" | "definition";
  label: string;
  value?: string | number | null;
  unit?: string;
  status?: string;
};

export type DecisionCapabilityCatalogItem = {
  capabilityId: string;
  label: string;
  description: string;
  supported: boolean;
  modes: DecisionIntentMode[];
};

export type DecisionSemanticMetricItem = {
  metricId: string;
  label: string;
  aliases: string[];
  valueBasis: "raw" | "score" | "analysis" | "geometry";
  objectiveKind: "maximize" | "minimize" | "toward-target" | "within-range" | "score-optimize";
  planningSupport: "actionable" | "composite" | "analyze-only";
  verifiedDefinition: string;
  verifiedCalculationBasis: string;
  formulaId?: string;
  formulaVersion?: string;
  precisionBoundary: string;
  definitionEvidenceId: string;
};

export type DecisionAssistantSemanticContext = {
  locale: AssistantLocale;
  projectName: string;
  designName?: string;
  placementCapacity: number;
  selection?: {
    displayCode: string;
    name: string;
    category: string;
  };
  references: Array<{
    displayCode: string;
    name: string;
    category: string;
  }>;
  regions: Array<{
    regionId: string;
    label: string;
    aliases: string[];
  }>;
  spatialDirectionReference: {
    northAngleDeg: number;
    viewportTopCardinal: "north" | "northeast" | "east" | "southeast" | "south" | "southwest" | "west" | "northwest";
  };
  evaluation: {
    overall?: { label: string; value: number; unit?: string; evidenceId: string };
    dimensions: Array<{ metricId: string; label: string; value: number; unit?: string; evidenceId: string }>;
    indicators: Array<{ metricId: string; label: string; value: number; unit?: string; evidenceId: string }>;
  };
  analysis: Array<{
    metricId: string;
    label: string;
    value: number | null;
    unit: string;
    status: string;
    evidenceId: string;
  }>;
  evidenceCatalog: DecisionEvidenceCatalogItem[];
  capabilityCatalog: DecisionCapabilityCatalogItem[];
  metricCatalog: DecisionSemanticMetricItem[];
  availableSpaceUnits: Array<{
    projectCode?: string;
    name: string;
    category: string;
  }>;
};

// Compatibility alias for P2.4 snapshots created before the provider boundary was generalized.
export type DeepSeekSemanticContext = DecisionAssistantSemanticContext;

export type DecisionConversationMessage = {
  turnId: string;
  role: "user" | "assistant";
  content: string;
  source?: "provider" | "local_deterministic" | "planner_outcome";
};

export type DecisionAssistantTimelineEntry = {
  entryId: string;
  kind: "user" | "assistant" | "insight" | "candidate" | "resumed-candidate" | "completion" | "error";
  role: "user" | "assistant" | "system";
  content?: string;
  createdAt: string;
  turnId?: string;
  requestId?: string;
  recoveryOfRequestId?: string;
  candidateId?: string;
  source?: "provider" | "local_deterministic" | "planner_outcome";
  providerResponse?: AssistantDecisionResponse;
  contextFingerprint?: string;
  durationMs?: number;
  failureCode?: string;
  recoverability?: string;
};

export type DecisionAssistantRequestEnvelope = {
  projectId: string;
  designId?: string;
  workingRevisionId: string;
  contextFingerprint: string;
  turnId: string;
  requestId: string;
  recoveryOfRequestId?: string;
  message: string;
  recentConversation: DecisionConversationMessage[];
  semanticContext: DecisionAssistantSemanticContext;
};

export type DecisionAnswerResponse = {
  type: "answer";
  message: string;
  evidenceRefs: string[];
  claims: Array<{ evidenceId: string; claimType: DecisionClaimType }>;
};

export type DecisionClarificationResponse = {
  type: "clarification";
  message: string;
  missingFields: string[];
  assumptions: DecisionAssumption[];
  intentDraft?: DecisionIntent;
};

export type DecisionIntentResponse = {
  type: "intent";
  message: string;
  executableRequested: boolean;
  evidenceRefs: string[];
  claims: Array<{ evidenceId: string; claimType: DecisionClaimType }>;
  assumptions: DecisionAssumption[];
  intent: DecisionIntent;
};

export type AssistantDecisionResponse = DecisionAnswerResponse | DecisionClarificationResponse | DecisionIntentResponse;

export type AssistantTurnIntent =
  | "capability_question"
  | "analysis_question"
  | "explanation_question"
  | "design_goal"
  | "execution_request"
  | "refinement"
  | "clarification_response"
  | "confirmation"
  | "cancellation"
  | "general_conversation"
  | "unsupported_request";

export type DecisionAssistantApiSuccess = {
  requestId: string;
  promptVersion: typeof DECISION_INTENT_PROMPT_VERSION;
  response: AssistantDecisionResponse;
};

export type DecisionAssistantApiFailure = {
  error: {
    code:
      | "unavailable"
      | "invalid_request"
      | "missing_configuration"
      | "authentication"
      | "rate_limited"
      | "timeout"
      | "network"
      | "service"
      | "invalid_json"
      | "empty_content"
      | "schema_invalid"
      | "repair_failed"
      | "semantic_invalid"
      | "invalid_response";
    message: string;
    rateLimitSource?: "local" | "provider";
    retryAfterMs?: number;
  };
};

export type DestructiveIntentState = {
  operation: "remove";
  sourceUserTurnId: string;
  sourceUserMessage: string;
  targetPendingConfirmation: boolean;
  confirmedTargetCode?: string;
  confirmedByUserTurnId?: string;
};

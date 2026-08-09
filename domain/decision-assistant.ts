export const DECISION_INTENT_PROMPT_VERSION = "decision-intent-v1" as const;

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
  kind: "score" | "dimension" | "indicator" | "analysis" | "selection" | "constraint";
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

export type DeepSeekSemanticContext = {
  locale: AssistantLocale;
  projectName: string;
  designName?: string;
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
  availableSpaceUnits: Array<{
    projectCode?: string;
    name: string;
    category: string;
  }>;
};

export type DecisionConversationMessage = {
  turnId: string;
  role: "user" | "assistant";
  content: string;
};

export type DecisionAssistantRequestEnvelope = {
  projectId: string;
  designId?: string;
  workingRevisionId: string;
  contextFingerprint: string;
  requestId: string;
  message: string;
  recentConversation: DecisionConversationMessage[];
  semanticContext: DeepSeekSemanticContext;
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

export type DecisionAssistantApiSuccess = {
  requestId: string;
  promptVersion: typeof DECISION_INTENT_PROMPT_VERSION;
  response: AssistantDecisionResponse;
};

export type DecisionAssistantApiFailure = {
  error: {
    code: "unavailable" | "invalid_request" | "rate_limited" | "timeout" | "invalid_response";
    message: string;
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

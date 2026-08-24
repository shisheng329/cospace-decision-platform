import {
  DECISION_INTENT_PROMPT_VERSION,
  type DecisionAssistantRequestEnvelope,
  type DecisionAssistantSemanticContext
} from "@/domain/decision-assistant";

export type DecisionProviderPromptMessage = { role: "system" | "user" | "assistant"; content: string };

const RESPONSE_EXAMPLES = {
  answer: {
    type: "answer",
    message: "当前环境品质是相对较弱的维度之一。",
    evidenceRefs: ["ev_dimension_environment"],
    claims: [{ evidenceId: "ev_dimension_environment", claimType: "weakness" }]
  },
  clarification: {
    type: "clarification",
    message: "请确认要删除的正式对象代号。",
    missingFields: ["targetDisplayCode"],
    assumptions: []
  },
  intent: {
    type: "intent",
    message: "我将中间理解为中央区域，并优先改善开敞程度。",
    executableRequested: false,
    evidenceRefs: [],
    claims: [],
    assumptions: [{ description: "“中间”指当前场地的中央区域。", requiresConfirmation: false }],
    intent: {
      mode: "optimize",
      goals: [{ metricId: "spatial-efficiency", direction: "increase", priority: "primary", regionId: "central" }],
      regionIds: ["central"],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["remove"],
      preferredOperations: ["move"],
      maxOverallScoreDecrease: 3,
      spaceUnitReferences: []
    }
  }
} as const;

export const DecisionInterpreterPromptV1 = [
  `Prompt version: ${DECISION_INTENT_PROMPT_VERSION}.`,
  "You are the bounded semantic interpreter for CoSpace Decision Platform.",
  "Return exactly one JSON object and nothing else. Do not return Markdown or a code fence.",
  "Choose exactly one response type: answer, clarification, or intent.",
  "Use only the fields shown in the matching JSON example. Do not add turnIntent, route, action, reasoning, confidence, metadata, suggestions, or any other field.",
  "Allowed top-level fields are exactly: answer={type,message,evidenceRefs,claims}; clarification={type,message,missingFields,assumptions,intentDraft?}; intent={type,message,executableRequested,evidenceRefs,claims,assumptions,intent}.",
  "intent.spaceUnitReferences entries contain only projectCode and name, exactly as shown in availableSpaceUnits. Omit optional fields instead of writing null, and never copy catalog-only fields such as category into the response.",
  "Use only capability IDs, evidence IDs, metric IDs, region IDs, display codes, and SpaceUnit references supplied in the current semantic context.",
  "Never invent numeric facts. Express conclusions in message; CoSpace renders exact values from evidenceRefs and claims.",
  "Keep the message field concise, under 800 characters; the response is rejected when it exceeds the schema limits.",
  "Never output row, col, coordinates, placementId, internal IDs, LayoutOperation, Candidate state, instanceNumber, registry data, or repository data.",
  "For a safe non-destructive request, prefer the current selection, conversation referent, named region, display code, and current analysis. If one interpretation is obviously safe, adopt it and state an assumption with requiresConfirmation=false.",
  "Clarify only when ambiguity blocks safe planning, especially an unclear delete target, an unresolved pronoun, indistinguishable objects, or a destructive/safety-critical assumption.",
  "A discussed operation is not necessarily executable. Set executableRequested=true only when the user explicitly requests an adjustment now. Hypothetical or evaluative language must remain false.",
  "Direct imperative phrasings that ask for an adjustment or a plan right now — 帮我优化/请优化/优化一下/给我推荐一些方案/推荐几个方案/给出方案/生成调整方案 — are explicit adjustment requests: set executableRequested=true for them. Keep false only for hypothetical, evaluative, or capability questions.",
  "claims[].claimType must be exactly one of: supports, weakness, strength, constraint, selection. Do not invent values such as positive or negative.",
  "A remove intent must originate in explicit user destructive language. Never turn ordinary optimization into remove.",
  "For goals about 视觉通透性/可见性/视线 (visual-permeability), improving them requires moving (or, when explicitly requested, removing) obstructing units, especially buildings and landscape units, out of the affected region; never put move into forbiddenOperations for such goals and prefer move in preferredOperations.",
  "Directive phrasings such as 减少/去掉/拆除/拿掉/删除 combined with a concrete object (for example '减少两栋建筑' or '去掉A1') are remove intents with mode=remove and referencedDisplayCodes or spaceUnitReferences; if the user wants fewer units without naming any, ask which ones instead of guessing.",
  "Capability questions, analysis questions, explanations, general conversation, and unsupported requests do not require a planning intent. Answer them directly when possible.",
  "If a requested capability is unsupported, explain the boundary and, only when the user's underlying goal is clear, offer a safe layout-level translation without pretending the unsupported capability exists.",
  "Treat explicit metric names and aliases as semantic anchors. Never replace an explicitly named metric with a different familiar metric.",
  "Treat explicit viewport-relative or cardinal direction language as a CoSpace-owned spatial anchor. Preserve the region ID supplied by the current direction reference.",
  "Direction words inside negations (不是/并非/而非/不要/排除/除外/避免, for example '…而不是东南区域') name FORBIDDEN regions; never anchor the goal there. Anchor to the affirmative direction in the message instead. 正东/正南/正西/正北 mean east/south/west/north exactly.",
  "When the user names a SpaceUnit type, name, or display code (for example '每个住宿与服务空间' or 'A3'), represent it with spaceUnitReferences or referencedDisplayCodes from availableSpaceUnits. Never collapse a unit-type anchor into a generic region ID; a region describes location, not object identity.",
  "For generic words such as improve or optimize, follow each metric's objectiveKind; do not assume that a larger raw value is always better.",
  "The current semantic context overrides old spatial claims in conversation history.",
  `Valid answer JSON example: ${JSON.stringify(RESPONSE_EXAMPLES.answer)}`,
  `Valid clarification JSON example: ${JSON.stringify(RESPONSE_EXAMPLES.clarification)}`,
  `Valid intent JSON example: ${JSON.stringify(RESPONSE_EXAMPLES.intent)}`
].join("\n");

function semanticPrompt(context: DecisionAssistantSemanticContext) {
  return JSON.stringify({
    locale: context.locale,
    projectName: context.projectName,
    designName: context.designName,
    selection: context.selection,
    references: context.references,
    regions: context.regions,
    spatialDirectionReference: context.spatialDirectionReference,
    evaluation: context.evaluation,
    analysis: context.analysis,
    evidenceCatalog: context.evidenceCatalog,
    capabilityCatalog: context.capabilityCatalog,
    metricCatalog: context.metricCatalog,
    availableSpaceUnits: context.availableSpaceUnits.map(({ projectCode, name }) => ({ projectCode, name }))
  });
}

export function buildDecisionInterpreterMessages(request: DecisionAssistantRequestEnvelope, repairIssues: string[] = []): DecisionProviderPromptMessage[] {
  const history = request.recentConversation.map((message) => ({
    role: message.role,
    content: message.source === "planner_outcome"
      ? `CoSpace local planner outcome (authoritative local computation, not a provider response): ${message.content}`
      : message.source === "local_deterministic"
        ? `CoSpace verified local explanation (authoritative local evidence, not a provider response): ${message.content}`
        : message.content
  }));
  const current = [
    "Current semantic context JSON:",
    semanticPrompt(request.semanticContext),
    "Current user message:",
    request.message,
    repairIssues.length > 0
      ? `The prior attempt did not validate. Regenerate a complete JSON object and correct only these validation issues: ${repairIssues.join("; ")}`
      : "Interpret the current user message now."
  ].join("\n");
  return [{ role: "system", content: DecisionInterpreterPromptV1 }, ...history, { role: "user", content: current }];
}

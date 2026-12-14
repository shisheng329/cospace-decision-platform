import type { AssistantDecisionResponse } from "@/domain/decision-assistant";
import type { DecisionContext } from "@/domain/decision";
import type { WorkingMemoryStore } from "./working-memory-store";

function fieldOf(value: unknown) {
  return value && typeof value === "object" && "missingField" in value ? value.missingField : undefined;
}

function clarificationField(field: string) {
  if (/^(targetDisplayCode|displayCode|confirmedTargetDisplayCode|object|referent)$/i.test(field)) return "displayCode";
  if (/^(region|regionId|targetRegion)$/i.test(field)) return "region";
  if (/^(goal|goalOrQuestion|metric|metricId)$/i.test(field)) return "goal";
  return "intent";
}

/** Retain only local field names and references verified against the current layout. */
export function observeAssistantReply(
  memory: WorkingMemoryStore, context: DecisionContext, turnId: string, response: AssistantDecisionResponse, replacesGoal: boolean
) {
  const active = memory.listActive();
  const pending = active.filter(item => item.kind === "pending_clarification");
  if (response.type === "clarification") {
    for (const missingField of new Set(response.missingFields.map(clarificationField))) {
      if (pending.some(item => fieldOf(item.value) === missingField)) continue;
      memory.add({
        kind: "pending_clarification", scope: "session", value: { missingField },
        provenance: { source: "local_engine", turnId }
      });
    }
    return;
  }
  if (response.type !== "intent" || response.intent.mode === "analyze") return;
  const intent = response.intent;
  const placements = context.placements.filter(p => p.displayCode && intent.referencedDisplayCodes.includes(p.displayCode));
  for (const entry of pending) {
    const field = fieldOf(entry.value);
    const resolved = field === "displayCode" ? placements.length === 1
      : field === "region" ? context.targetRegions?.some(region => intent.regionIds.includes(region.id))
      : field === "goal" ? intent.goals.length > 0 : true;
    memory.consume(entry.memoryId, resolved ? "resolved" : replacesGoal ? "superseded" : "unrelated");
  }
  for (const placement of placements) {
    if (active.some(item => item.kind === "referent" && item.value && typeof item.value === "object"
      && "stableId" in item.value && item.value.stableId === placement.id)) continue;
    memory.add({
      kind: "referent", scope: "session", value: { referenceKind: "placement", stableId: placement.id, displayCode: placement.displayCode },
      observedRevisionId: context.workingRevisionId, provenance: { source: "local_engine", turnId }
    });
  }
}

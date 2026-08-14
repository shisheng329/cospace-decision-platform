import type { DecisionProposal } from "@/domain/decision";
import { parseDecisionProposal } from "@/engines/decision-engine/schema";

type CandidatePlanningGateBase = {
  gateId: string;
  replacementGeneration: number;
  candidateId: string;
  expectedCandidateUpdatedAt: string;
  expectedCandidateBaseRevisionId: string;
  expectedCandidateContextFingerprint: string;
  workingRevisionId: string;
  contextFingerprint: string;
  activeAssistantOperationId?: string;
};

export type CandidatePlanningGate =
  | (CandidatePlanningGateBase & { phase: "turn_pending" | "turn_failed" | "planning_blocked" })
  | (CandidatePlanningGateBase & { phase: "pending_replacement"; proposalSnapshot: DecisionProposal })
  | (CandidatePlanningGateBase & { phase: "replacement_stale"; proposalSnapshot: DecisionProposal });

export type CandidatePlanningGateLease = {
  gateId: string;
  assistantOperationId: string;
};

export type CandidateDomainStatus =
  | import("@/domain/layout").LayoutOperationStatus
  | "candidate_operation_locked";

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.values(value as Record<string, unknown>).forEach((item) => deepFreeze(item));
  return value;
}

export function immutableProposalSnapshot(proposal: DecisionProposal): DecisionProposal {
  return deepFreeze(parseDecisionProposal(structuredClone(proposal)));
}

export function candidateMutationBlocked(gate: CandidatePlanningGate | undefined, candidateId: string | undefined) {
  return Boolean(gate && candidateId && gate.candidateId === candidateId);
}

let clearSessionGate: (() => void) | undefined;
let studioSessionOwnerSequence = 0;
let studioSessionOwner: { token: string; scopeKey: string } | undefined;

export function registerCandidatePlanningGateClearer(clearer: () => void) {
  clearSessionGate = clearer;
}

export function clearCandidatePlanningGateSession() {
  clearSessionGate?.();
}

export function claimCandidatePlanningStudioSession(scopeKey: string) {
  const previousScope = studioSessionOwner?.scopeKey;
  const token = `candidate-planning-owner-${++studioSessionOwnerSequence}`;
  studioSessionOwner = { token, scopeKey };
  if (previousScope && previousScope !== scopeKey) clearCandidatePlanningGateSession();
  return token;
}

export function releaseCandidatePlanningStudioSession(ownerToken: string) {
  setTimeout(() => {
    if (studioSessionOwner?.token !== ownerToken) return;
    studioSessionOwner = undefined;
    clearCandidatePlanningGateSession();
  }, 0);
}

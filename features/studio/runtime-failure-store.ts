"use client";

import { create } from "zustand";
import type { DecisionAssistantRuntimeError, DecisionAssistantRuntimeErrorSnapshot } from "@/engines/decision-engine/runtime-error";

export type RuntimeFailureScope =
  | "assistant_turn"
  | "continuation"
  | "candidate_create"
  | "candidate_replace"
  | "candidate_accept"
  | "candidate_refresh";

export type RuntimeFailureRecord = {
  failureKey: string;
  scope: RuntimeFailureScope;
  operationIdentity: string;
  sequence: number;
  error: DecisionAssistantRuntimeErrorSnapshot;
  retryContext?: {
    proposalId?: string;
    candidateId?: string;
    operationId?: string;
    optionId?: string;
  };
};

type RuntimeFailureState = {
  failures: Record<string, RuntimeFailureRecord>;
  protectedFailureKeys: string[];
  record: (record: Omit<RuntimeFailureRecord, "sequence">) => RuntimeFailureRecord;
  clear: (scope: RuntimeFailureScope, operationIdentity: string) => void;
  protect: (failureKey: string, protectedState: boolean) => void;
  clearAll: () => void;
};

const FAILURE_LIMIT = 50;
let failureSequence = 0;

export function runtimeFailureKey(scope: RuntimeFailureScope, operationIdentity: string) {
  return `${scope}:${operationIdentity}`;
}

export const useRuntimeFailureStore = create<RuntimeFailureState>((set, get) => ({
  failures: {},
  protectedFailureKeys: [],
  record: (input) => {
    const record = { ...input, sequence: ++failureSequence };
    const failures = { ...get().failures, [record.failureKey]: record };
    const protectedKeys = new Set(get().protectedFailureKeys);
    const removable = Object.values(failures)
      .filter((candidate) => !protectedKeys.has(candidate.failureKey))
      .sort((left, right) => left.sequence - right.sequence);
    while (Object.keys(failures).length > FAILURE_LIMIT && removable.length > 0) {
      const oldest = removable.shift();
      if (oldest) delete failures[oldest.failureKey];
    }
    set({ failures });
    return record;
  },
  clear: (scope, operationIdentity) => {
    const failureKey = runtimeFailureKey(scope, operationIdentity);
    if (!(failureKey in get().failures)) return;
    const failures = { ...get().failures };
    delete failures[failureKey];
    set({ failures, protectedFailureKeys: get().protectedFailureKeys.filter((key) => key !== failureKey) });
  },
  protect: (failureKey, protectedState) => set({
    protectedFailureKeys: protectedState
      ? [...new Set([...get().protectedFailureKeys, failureKey])]
      : get().protectedFailureKeys.filter((key) => key !== failureKey)
  }),
  clearAll: () => set({ failures: {}, protectedFailureKeys: [] })
}));

export function recordRuntimeFailure(
  scope: RuntimeFailureScope,
  operationIdentity: string,
  error: DecisionAssistantRuntimeError,
  retryContext?: RuntimeFailureRecord["retryContext"]
) {
  const failureKey = runtimeFailureKey(scope, operationIdentity);
  return useRuntimeFailureStore.getState().record({
    failureKey,
    scope,
    operationIdentity,
    error: error.snapshot(),
    retryContext
  });
}

export function runtimeFailureFor(scope: RuntimeFailureScope, operationIdentity: string) {
  return useRuntimeFailureStore.getState().failures[runtimeFailureKey(scope, operationIdentity)];
}

export function latestRuntimeFailure(scope: RuntimeFailureScope) {
  return Object.values(useRuntimeFailureStore.getState().failures)
    .filter((failure) => failure.scope === scope)
    .sort((left, right) => right.sequence - left.sequence)[0];
}

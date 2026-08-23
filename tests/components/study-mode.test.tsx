// @vitest-environment jsdom

import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import type { Project } from "@/domain/types";
import { JsonProjectRepository } from "@/repositories";
import { DecisionAssistantPanel } from "@/features/studio/DecisionAssistantPanel";
import { useDecisionAssistantStore } from "@/features/studio/decision-assistant-store";
import { useStudioStore } from "@/features/studio/studio-store";
import { useStudyStore } from "@/features/study/study-store";

function activeStudy(stage: "manual" | "assistant" | "completed") {
  return {
    session: {
      sessionId: "study-component-1234", participantCode: "PILOT1", projectId: "dtwin-student-community",
      designId: "study-design-component", baselineId: "baseline-component", stage, classification: "pilot" as const,
      consentConfirmed: true, startedAt: "2026-08-23T00:00:00.000Z", lastServerSequence: 0,
      reproducibility: {
        appVersion: "0.1.0", gitCommit: "test", trackedWorkingTreeDirty: false, studyReleaseId: "test",
        studySchemaVersion: "1.1" as const, protocolVersion: "study-protocol-v1" as const,
        baselineId: "baseline-component", baselineHash: "a".repeat(64), agentProvider: "test", configuredModelName: "test",
        modelConfig: { timeoutMs: 25000 }, promptTemplateVersion: "test", promptTemplateHash: "b".repeat(64),
        languageInterpreterVersion: "test", semanticContextVersion: "test", plannerVersion: "test", proposalSchemaVersion: "1.3.0",
        metricExplanationCatalogVersion: "test", metricExplanationCatalogHash: "c".repeat(64)
      }
    },
    clientRunId: "run-component-1234", clientRunOrdinal: 1, clientSequence: 0, sessionElapsedMs: 0, stageElapsedMs: 0,
    hasAssistantExposure: false, acceptedCandidates: []
  };
}

describe("Study-mode Assistant stage gate", () => {
  let project: Project;

  beforeEach(async () => {
    project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, [], "study-design-component", "revision-component");
    useDecisionAssistantStore.getState().clearConversation();
    useStudyStore.setState({ available: true, active: activeStudy("manual") });
  });

  afterEach(() => {
    cleanup();
    useStudyStore.setState({ available: false, active: undefined });
  });

  it("disables Assistant input during Manual and enables it in the AI-assisted stage", () => {
    render(<LocaleProvider><DecisionAssistantPanel project={project} /></LocaleProvider>);
    expect(screen.getByTestId("decision-requirement")).toBeDisabled();
    expect(screen.getByTestId("decision-generate")).toBeDisabled();
    act(() => {
      useStudyStore.setState((state) => ({ active: state.active ? { ...state.active, session: { ...state.active.session, stage: "assistant" } } : undefined }));
    });
    expect(screen.getByTestId("decision-requirement")).toBeEnabled();
    expect(screen.getByTestId("decision-generate")).toBeEnabled();
  });

  it("returns to participant preparation only after a completed session", () => {
    useStudyStore.setState({ active: activeStudy("manual") });
    useStudyStore.getState().clearCompletedSession();
    expect(useStudyStore.getState().active?.session.stage).toBe("manual");

    useStudyStore.setState({ active: activeStudy("completed") });
    useStudyStore.getState().clearCompletedSession();
    expect(useStudyStore.getState().active).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import type { DecisionConversationMessage, DecisionAssistantTimelineEntry } from "@/domain/decision-assistant";

describe("decision-assistant-store clearConversation fail-closed", () => {
  it("no-ops during an active request and leaves request lifecycle state unchanged", async () => {
    const { useDecisionAssistantStore } = await import("@/features/studio/decision-assistant-store");
    const store = useDecisionAssistantStore;
    const conversation: DecisionConversationMessage[] = [{ turnId: "t", role: "user", content: "hi" }];
    const timeline: DecisionAssistantTimelineEntry[] = [{ entryId: "e", kind: "user", role: "user", content: "hi", createdAt: "c" }];
    store.setState({
      activeRequestIdentity: { turnId: "t", requestId: "r", startedAt: "s" },
      interactionStatus: "interpreting",
      proposalStatus: "calculating",
      conversation,
      timeline
    });

    store.getState().clearConversation();

    expect(store.getState().activeRequestIdentity).toEqual({ turnId: "t", requestId: "r", startedAt: "s" });
    expect(store.getState().interactionStatus).toBe("interpreting");
    expect(store.getState().proposalStatus).toBe("calculating");
    expect(store.getState().conversation).toEqual(conversation);
    expect(store.getState().timeline).toEqual(timeline);
  });

  it("clears conversation presentation when idle", async () => {
    const { useDecisionAssistantStore } = await import("@/features/studio/decision-assistant-store");
    const store = useDecisionAssistantStore;
    store.setState({
      activeRequestIdentity: undefined,
      interactionStatus: "idle",
      proposalStatus: "idle",
      failedTurn: undefined,
      conversation: [{ turnId: "t", role: "user", content: "hi" }],
      timeline: [{ entryId: "e", kind: "user", role: "user", content: "hi", createdAt: "c" }]
    });

    store.getState().clearConversation();

    expect(store.getState().conversation).toEqual([]);
    expect(store.getState().timeline).toEqual([]);
  });
});

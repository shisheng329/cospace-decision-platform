import type { AssistantDecisionResponse, DecisionAssistantRequestEnvelope } from "@/domain/decision-assistant";

export type DecisionModelProviderCapabilities = {
  supportsJsonMode: boolean;
  supportsThinkingControl: boolean;
  supportsSystemPrompt: boolean;
  supportsStructuredRepair: boolean;
};

export type DecisionModelProviderRequestOptions = {
  signal?: AbortSignal;
};

export interface DecisionModelProvider {
  readonly providerId: string;
  readonly modelId: string;
  readonly capabilities: DecisionModelProviderCapabilities;
  interpretTurn(request: DecisionAssistantRequestEnvelope, options?: DecisionModelProviderRequestOptions): Promise<AssistantDecisionResponse>;
}

export class DecisionModelProviderRegistry {
  private readonly providers = new Map<string, DecisionModelProvider>();

  register(profileId: string, provider: DecisionModelProvider) {
    this.providers.set(profileId, provider);
    return this;
  }

  get(profileId: string) {
    return this.providers.get(profileId);
  }
}

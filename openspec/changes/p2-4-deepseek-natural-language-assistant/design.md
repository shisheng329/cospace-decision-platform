# Design

## Architecture

P2.4 adds one semantic boundary without weakening the P2 execution boundary:

```text
user language
  -> LocalConversationFastPath or DecisionModelProvider
  -> validated AssistantTurnIntent / SemanticDecisionIntent
  -> ConversationOrchestrator
  -> GoalGrounder + MetricCatalog
  -> FeasibilityAnalyzer + PlanningStrategyRegistry
  -> bounded CandidateOption evaluation and ranking
  -> DecisionProposal / Candidate
  -> explicit user acceptance
  -> LayoutTransaction
```

`domain/` owns the request, response, semantic and grounded intent, metric, option, evidence, assumption, capability, provider, and conversation contracts. `engines/decision-engine/` owns semantic-context construction, validation, local fast routing, goal grounding, feasibility, deterministic strategies, ranking, and destructive/stale policy. `app/api/decision-assistant/route.ts` owns the server-only provider registry and transport. `features/studio/` owns the session timeline and orchestration. Repository and layout transaction responsibilities do not move.

## Metric grounding and objective semantics

`MetricCatalog` is the single semantic source for plannable dimensions, indicators, analysis layers, and geometry-derived goals. Entries declare business names and aliases, raw/score value basis, domain and unit, objective semantics (`maximize`, `minimize`, `toward-target`, `within-range`, or `score-optimize`), dependency metadata, evidence mapping, planning support, and operation sensitivity. Composite dimensions decompose through their actual scoring-rule children; an unreliable decomposition is analyze-only.

An `ExplicitMetricAnchorValidator` extracts unambiguous catalog aliases from the user turn and rejects or repairs a provider response that omits or substitutes them. `GoalGrounder` binds the validated semantic intent to a `GroundedGoalSet` containing primary and secondary goals, hard and soft constraints, protected objects, operation preferences, and assumptions. Generic language such as “improve wind” follows the configured score or target objective and never assumes that a raw value should simply increase.

## Feasibility, strategies, and Candidate options

Before search, `FeasibilityAnalyzer` intersects grounded goals, allowed user operations, operation sensitivity, locked/protected objects, capacity, and legal geometry. An empty intersection returns a truthful explanation or alternative goal rather than an unrelated Candidate.

`PlanningStrategyRegistry` selects bounded Add, Relocation, Rotation, ExplicitRemoval, and Combined strategies from grounded goals rather than user phrases. Combined search has maximum depth two and runs only when no legal single-step option satisfies every primary goal. The shared budget remains 24 lightweight candidates and at most 12 full evaluations, including at most eight single-step and four two-step evaluations.

`CandidateOption` is a complete plan containing one or two unique operation references plus local `GoalSatisfaction` results. Options are combinable by default. Only plans that express the same semantic decision, such as two destinations for the same placement, share an `alternativeGroupId`; later geometric conflicts are discovered by revalidation instead of being mislabeled as semantic alternatives. Ranking applies hard constraints, aggregate primary-goal utility and tolerances, secondary satisfaction and deltas, overall/dimension safety, then stable operation and coordinate tie-breaks. `operationStatuses` remains the only persisted status authority; option state is derived.

Accepting one option atomically persists its operations, authoritative allocator update, next WorkingRevision, Candidate base fingerprint, and same-alternative-group terminal results as one transaction and one Undo entry. Unrelated pending options remain available. Their persisted `evaluationRevisionId` and `evaluationContextFingerprint` become stale when the Candidate base advances, so old deltas and recommendation badges are hidden. A second-stage refresh revalidates, recomputes goal satisfaction, removes options that are invalid or no longer beneficial, and reranks the remainder. Refresh writes use Candidate-base and request-id compare-and-swap guards; refresh failure never rolls back the already accepted formal layout.

Runtime errors use one fact model but not one global mutable slot. A bounded `RuntimeFailureRegistry` keys records by operation scope and stable operation identity. Assistant turns, continuations, Candidate creation/replacement/acceptance, and remaining-option refresh may therefore fail concurrently without overwriting one another. A successful retry clears only its own record. Candidate command APIs distinguish domain statuses from runtime failure keys, and UI selectors render the registry record instead of reconstructing a second error classification.

The route boundary distinguishes `request_validation`, `response_decode`, `response_contract`, `provider_schema`, and `semantic_validation`. A parseable but invalid CoSpace envelope is not a provider-schema failure; an ambiguous user request, missing user-referenced object, unsupported capability, infeasible goal, or empty legal strategy remains an answer, clarification, or domain result rather than a runtime failure.

## Local recovery and deterministic development runtime

Explicit local recovery implements the same `DecisionLanguageInterpreter` contract as the configured remote interpreter: answer, clarification, or intent. It uses only the current semantic context catalogs, never invents metrics, regions, display codes, SpaceUnits, or capabilities, and sends only validated intent into the shared `DecisionAssistantSession`, grounding, feasibility, and deterministic planner. The recovery attempt retains the original turn identity, receives a new request identity, performs no remote route call, and does not change the provider used by the next ordinary turn.

All repository npm scripts that invoke Next pass through a cross-platform launcher. The launcher requires Node `v22.23.1` and acquires one external lock for the repository's shared `.next` directory. Its key uses a canonical real repository path; stale recovery requires both recorded processes to be dead; release requires the original owner token. Direct `next` invocation is outside the supported development path.

Fingerprint canonicalization sorts only collections whose domain semantics are sets, using complete records and stable business keys. It preserves user goal priority, operation order, conversation order, multi-step Candidate order, and every other semantic sequence. Parallel cell/value associations are never sorted independently.

## Provider abstraction and conversation routing

The Agent core depends on `DecisionModelProvider`, `DecisionModelProviderRegistry`, and declared provider capabilities, not on DeepSeek request details. The generic OpenAI-compatible adapter owns JSON mode, optional thinking control, system messages, repair behavior, base URL, and model configuration. The DeepSeek preset remains backward compatible with `DEEPSEEK_API_KEY`, while server-only `DECISION_ASSISTANT_*` configuration can replace provider, model, base URL, and key without changing grounding, planning, Candidate, or Studio code.

Conversation routing is two-stage: `LocalConversationFastPath` handles deterministic capability questions, pending clarification answers, confirmations, and cancellations; unresolved turns go to the configured provider and then the `ConversationOrchestrator`. Only design goals, execution requests, and refinements enter grounding and planning. Active Candidates do not block capability, analysis, explanation, or general project questions.

## Conversation Timeline and recovery

Studio renders one `DecisionAssistantConversation`: a single header, a scrollable chronological timeline, and a sticky composer. Timeline entries include user and assistant messages, goal understanding, feasibility explanations, clarifications, Insights, Candidate option references, completions, and errors. Candidate data is never copied into the conversation store. The session keeps at most 100 visible entries, while only the latest six complete exchanges are sent to the model.

Session conversation enrichment distinguishes provider interpretation from authoritative local planning outcomes. A validated Provider `answer | clarification | intent` remains unchanged in `assistantResponse`. If deterministic planning returns zero operations with `no-goal-satisfying-option`, Studio appends a bounded, deterministic `planner_outcome` summary to conversation and timeline while retaining the original Provider response only as session-local timeline metadata. The prompt serializer labels that summary as a CoSpace local planner outcome; it never sends the diagnostic Provider metadata, creates a Candidate, or persists conversation state.

Conversation remains session-only. When Studio starts with an active persisted Candidate and an empty timeline, it synthesizes a non-persisted `resumed-candidate` entry instead of inventing old chat text. Reusable planning and capability-translation actions bind project, Design, revision, context fingerprint, metric/rule revision, and grounded-goal identity. A stale action re-grounds against the current context rather than applying an old plan silently.

## Server-only model-provider boundary

The route uses Node 22 native `fetch` through a server-only `DecisionModelProvider`. The default DeepSeek preset calls `https://api.deepseek.com/chat/completions` with `deepseek-v4-flash`, non-streaming JSON Output, `thinking: { type: "disabled" }`, `temperature: 0`, and `max_tokens: 1200`. A generic OpenAI-compatible adapter owns request-shape differences and declared capabilities; no OpenAI-compatible SDK is added. Provider, model, base URL, and API key are selected by server-only `DECISION_ASSISTANT_*` configuration, with `DEEPSEEK_API_KEY` retained only as a backward-compatible DeepSeek preset input.

`DecisionInterpreterPromptV1` has prompt version `decision-intent-v1`. The system prompt explicitly requires one JSON object, supplies complete `answer`, `clarification`, and `intent` examples, forbids Markdown fences and implementation fields, includes current capability and evidence catalogs, instructs the model to adopt safe obvious interpretations as assumptions, and makes current semantic context authoritative over conversation history.

One request has a 25-second wall-clock budget. Attempt one receives at most 15 seconds. A second attempt is allowed only for empty content, invalid JSON, or schema/semantic repair and uses the remaining budget. Repair feedback contains only missing, unknown, invalid-enum, and invalid-type summaries. Development diagnostics retain at most twelve sanitized issue records containing category, safe path, expected type, and received type; sensitive field-name fragments and every field value are removed. Authentication and ordinary client errors are not retried; `429` is retried only when a short `Retry-After` fits the remaining budget. Browser cancellation aborts all attempts.

## Request envelope and data minimization

`DecisionAssistantRequestEnvelope` contains `projectId`, `designId`, `workingRevisionId`, `contextFingerprint`, and `requestId` for CoSpace request correlation and stale checks, plus bounded conversation and `DecisionAssistantSemanticContext`. The internal identifiers never enter the model prompt.

## Runtime failure authority and goal coverage

`DecisionAssistantRuntimeError` is the sole runtime-failure authority. Its stage says where execution failed, its code says why, and its recovery policy says which action is truthful. The legacy `failureKind` is only a compatibility projection. Local fallback is limited to remote-language interpretation failures; context, fingerprint, grounding, planning, Candidate construction, persistence, and stale failures retain their own recovery semantics.

Every explicit semantic goal receives one stable semantic goal identity and one planning-coverage record. Coverage and planning-objective participation are distinct: only `drives-planning` goals drive search and ranking, while `evaluation-only` goals remain visible as comparison evidence or trade-offs. Candidate refresh preserves goal identities and recomputes satisfaction against the new formal Revision. Legacy snapshots never infer missing historical goals and instead expose limited coverage completeness.

The semantic context contains business-facing selection data, formal display codes and names, known regions and directions, compact score/indicator/analysis summaries, an `EvidenceCatalog`, a `CapabilityCatalog`, and available SpaceUnit names/codes/categories. It excludes the full `DecisionContext`, precise candidate-search coordinates, per-cell grids, BaseUnit records, registry internals, storage envelopes, Candidate internals, workspace preferences, historical versions, and internal IDs. The route rejects bodies over 64 KiB; current input is limited to 2,000 characters and conversation messages have per-message and total limits.

## Strict response and evidence contract

The response is a strict Zod discriminated union:

- `answer`: message, evidence references, and structured claims;
- `clarification`: message, missing fields, assumptions, and an optional intent draft;
- `intent`: message, `executableRequested`, evidence references, assumptions, and a high-level `DecisionIntent`.

Claims reference only system-provided evidence IDs and allowed claim types. All evidence references, display codes, metrics, regions, and SpaceUnit references are checked against the request catalogs. Unknown or extra data triggers repair and is rejected after the second invalid response. CoSpace renders precise evidence values and all Candidate current/projected/delta values; model prose is not parsed for numeric truth.

## Minimal clarification and executable intent

`DecisionIntent.mode` describes the behavior being discussed (`analyze`, `optimize`, `add`, `move`, `rotate`, or `remove`). `executableRequested` independently states whether the user asked to produce a Candidate now. Hypothetical move language can therefore remain non-executable, while an imperative move can enter planning.

For non-destructive requests, the interpreter and semantic validator prefer current selection, conversation referents, named regions, `TargetRegionResolver`, display codes, and current analysis. One obvious safe interpretation is accepted with `requiresConfirmation: false`; missing optional preferences do not force clarification. Clarification is reserved for ambiguity that prevents safe planning, such as an unknown remove target, a pronoun with no referent, indistinguishable objects, fundamentally different unsafe goals, or a destructive assumption requiring user authorization.

A validated non-executable intent is grounded and checked for feasibility before the UI exposes a planning action. The resulting `PlanningContinuation` carries the validated intent, grounded goals, planning coverage, source revision, context fingerprint, and rule/catalog revision. Analyze-only primary goals are never silently replaced by actionable secondary goals. A partial continuation uses an accurate `为可调整目标生成方案` label; an intent with no actionable coverage exposes no planning action.

Viewport-relative language and geographic directions are separate domain concepts. CoSpace resolves unambiguous phrases such as “左下角” locally, converts them through the project `SpatialDirectionReference`, and validates that the model preserved the resulting region. Direction and central-region geometry use stable in-site reference cells; each metric then selects its own eligible subset without redefining the region. The Viewport renders a low-interference production compass from the same reference.

## Deterministic planning and destructive provenance

The current `LocalDecisionProvider` planning work is extracted behind `DeterministicDecisionPlanner`. It receives only validated intent plus the complete local `DecisionContext`. Existing `TargetRegionResolver`, scoring, spatial analysis, candidate evaluation, validation, Proposal, Candidate, numbering, envelope persistence, and transaction rules remain authoritative.

Hard constraints are filtered before ranking. Target-region deltas precede global deltas; primary goal, secondary goals, overall score, and stable operation/coordinate order complete deterministic ranking. A general optimization never produces remove, protected placements are never moved/rotated/removed, and add never carries a formal number. “Do not significantly reduce” defaults to at most three normalized score points and is surfaced as an assumption.

Remove across clarification turns uses session-only `DestructiveIntentState`: the destructive source must be a user message, the target remains pending until a later user turn confirms a formal display code, and the model cannot upgrade optimization into deletion. Project/design changes, conversation clearing, and cancellation clear this state. The planner still applies display-code, locked, protected, and layout validation.

## Conversation, capability, and stale guards

Conversation retains at most six complete user-to-assistant exchanges (twelve historical messages); the current message is separate. Long messages and the total history are bounded, no additional model summarization occurs, and current context overrides obsolete spatial statements.

After interpretation and before planning, Studio rechecks project, design, working revision, context fingerprint, and request ID. A mismatch discards the response, creates no Candidate, and asks the user to regenerate for the updated layout.

An active Candidate and a new Assistant turn share a session-only `CandidatePlanningGate`. Submission immediately makes the current Candidate read-only while its turn is classified. Each turn holds an operation lease, and every immutable normalized 1.3 replacement snapshot receives a new monotonic generation and gate identity; callbacks captured by an older turn or Proposal become no-ops. Ordinary answers and clarifications release only their matching turn lock and never discard an already-pending replacement. Failed or non-actionable planning remains locked until the user explicitly continues the current suggestion. The gate invalidates any in-flight remaining-option refresh and blocks every Candidate mutation at the Store/action boundary with the domain result `candidate_operation_locked`, not a runtime failure.

Confirmation compares Candidate identity and monotonic `updatedAt` CAS token, WorkingRevision, and context fingerprint before one repository envelope replaces the active Candidate. A repository CAS conflict remains a domain stale result: Studio reloads the authoritative Candidate/revision/context, keeps the immutable Proposal for explanation, changes the gate to non-confirmable `replacement_stale`, and offers only regeneration from the latest baseline or cancellation. The old Candidate terminates through existing operation statuses and `replaced_by_new_plan`; no competing `replaced` status is introduced. Replacement does not create a layout transaction, version, undo entry, formal instance number, or allocator change. Pending Proposals never activate a Ghost or `candidate_review`. Conversation clearing and project/design/restoration boundaries clear the session gate; Studio route ownership uses a scope identity and owner token so a StrictMode or temporary React remount cannot clear an active gate. Full new/refine/continue/cancel, WorkingMemory, and GoalSet lifecycle semantics remain deferred to P2.4.1 Project-Agnostic Agent Core.

Capability questions are answered from `CapabilityCatalog`, not from unrestricted model knowledge. Dynamic examples are generated locally from selection, weakest score dimension, current analysis, and supported capabilities. They never trigger a model request and only fill the input.

## Studio and disclosure

The Assistant presents answer, clarification, interpreted non-executable intent, executable Candidate, failure, retry, cancel, and explicit basic-parser states without duplicating the same result. It provides a compact notice that natural-language requirements are sent to an AI service for semantic understanding while spatial calculation and final changes remain in CoSpace and only the necessary summary is sent.

Missing server configuration and model failures use the product message `自然语言助手暂时不可用。`; development diagnostics record bounded provider/model, attempt, duration, stage, status, and failure-kind metadata without prompt text, user input, raw response, or secrets. Request lifecycle guards allow each request ID to create at most one terminal presentation, and aborted or superseded requests cannot append late errors. The user may explicitly select `使用基础解析`; no automatic fallback occurs.

Runtime recovery is scoped to one stable user-turn identity. Remote retry and local fallback receive new request IDs but reuse the original user bubble; successful local fallback contributes only its business-facing exchange to later bounded model history. No basic-mode preference is persisted or retained for the next turn. Rate-limit diagnostics distinguish the local demonstration guard from upstream-provider 429 responses. The existing 2D compass is projected through a Viewport-owned bottom-right overlay stack and is not presented as a camera-relative free-3D compass.

The composer clears immediately after submission while retaining a private sent snapshot for an explicit retry or basic-parser action. Transaction-linked contextual prompts are keyed by `triggerTransactionId`: a transaction creates one local business follow-up and a later Insight may update that same prompt, never add a duplicate. Contextual prompts and ordinary local examples share the existing two-row limit.

## Abuse protection and deployment scope

The route checks same-origin metadata when present, caps request size, limits concurrent requests, and applies best-effort in-memory/IP throttling. These are demonstration safeguards only. Durable rate limiting, authenticated users, project authorization, and user quotas remain P3 work and are not claimed by P2.4.

## Verification and commits

Automated tests mock the same-origin route and never contact DeepSeek. Unit and route tests cover prompt/version contracts, repair, budget/abort/429 behavior, data minimization, evidence/catalog checks, clarification policy, mode/executable separation, CTA reuse, destructive provenance, capability answers, stale results, deterministic planning, planner-outcome provenance, and log/secret boundaries. Component and E2E tests cover executable, infeasible-follow-up, revised-goal, refresh-new-session, and conversational states while asserting no browser-direct model traffic.

The generalized follow-up is split into two local commits: generalized grounding/Candidate planning and the provider-independent conversational Studio experience. Node 22.23.1 runs quality, E2E, an independent build, strict OpenSpec validation, and diff/status checks. Real-model acceptance is a separate gate using a user-provided ignored `.env.local` key; absence of a key is not a code failure.

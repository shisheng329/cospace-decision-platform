# Design

## Architecture

P2.4 adds one semantic boundary without weakening the P2 execution boundary:

```text
user language
  -> DecisionLanguageInterpreter
  -> validated AssistantDecisionResponse / DecisionIntent
  -> DeterministicDecisionPlanner + existing analysis and validators
  -> DecisionProposal
  -> Candidate
  -> explicit user acceptance
  -> LayoutTransaction
```

`domain/` owns the request, response, intent, evidence, assumption, capability, and conversation contracts. `engines/decision-engine/` owns semantic-context construction, validation, local basic interpretation, deterministic planning, and destructive/stale policy. `app/api/decision-assistant/route.ts` owns the server-only DeepSeek transport. `features/studio/` owns conversation presentation and orchestration. Repository and layout transaction responsibilities do not move.

## Server-only DeepSeek boundary

The route uses Node 22 native `fetch` and `DEEPSEEK_API_KEY` only on the server. It calls `https://api.deepseek.com/chat/completions` with `deepseek-v4-flash`, non-streaming JSON Output, `thinking: { type: "disabled" }`, `temperature: 0`, and `max_tokens: 1200`. No OpenAI-compatible SDK is added.

`DecisionInterpreterPromptV1` has prompt version `decision-intent-v1`. The system prompt explicitly requires one JSON object, supplies complete `answer`, `clarification`, and `intent` examples, forbids Markdown fences and implementation fields, includes current capability and evidence catalogs, instructs the model to adopt safe obvious interpretations as assumptions, and makes current semantic context authoritative over conversation history.

One request has a 25-second wall-clock budget. Attempt one receives at most 15 seconds. A second attempt is allowed only for empty content, invalid JSON, or schema/semantic repair and uses the remaining budget. Repair feedback contains only missing, unknown, invalid-enum, and invalid-type summaries. Authentication and ordinary client errors are not retried; `429` is retried only when a short `Retry-After` fits the remaining budget. Browser cancellation aborts all attempts.

## Request envelope and data minimization

`DecisionAssistantRequestEnvelope` contains `projectId`, `designId`, `workingRevisionId`, `contextFingerprint`, and `requestId` for CoSpace request correlation and stale checks, plus bounded conversation and `DeepSeekSemanticContext`. The internal identifiers never enter the model prompt.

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

A validated non-executable but plannable intent is retained in session memory. The UI first explains the interpretation and offers a `生成调整方案` action; that action sends the same validated intent directly to the deterministic planner without another model call.

## Deterministic planning and destructive provenance

The current `LocalDecisionProvider` planning work is extracted behind `DeterministicDecisionPlanner`. It receives only validated intent plus the complete local `DecisionContext`. Existing `TargetRegionResolver`, scoring, spatial analysis, candidate evaluation, validation, Proposal, Candidate, numbering, envelope persistence, and transaction rules remain authoritative.

Hard constraints are filtered before ranking. Target-region deltas precede global deltas; primary goal, secondary goals, overall score, and stable operation/coordinate order complete deterministic ranking. A general optimization never produces remove, protected placements are never moved/rotated/removed, and add never carries a formal number. “Do not significantly reduce” defaults to at most three normalized score points and is surfaced as an assumption.

Remove across clarification turns uses session-only `DestructiveIntentState`: the destructive source must be a user message, the target remains pending until a later user turn confirms a formal display code, and the model cannot upgrade optimization into deletion. Project/design changes, conversation clearing, and cancellation clear this state. The planner still applies display-code, locked, protected, and layout validation.

## Conversation, capability, and stale guards

Conversation retains at most six complete user-to-assistant exchanges (twelve historical messages); the current message is separate. Long messages and the total history are bounded, no additional model summarization occurs, and current context overrides obsolete spatial statements.

After interpretation and before planning, Studio rechecks project, design, working revision, context fingerprint, and request ID. A mismatch discards the response, creates no Candidate, and asks the user to regenerate for the updated layout.

Capability questions are answered from `CapabilityCatalog`, not from unrestricted model knowledge. Dynamic examples are generated locally from selection, weakest score dimension, current analysis, and supported capabilities. They never trigger a model request and only fill the input.

## Studio and disclosure

The Assistant presents answer, clarification, interpreted non-executable intent, executable Candidate, failure, retry, cancel, and explicit basic-parser states without duplicating the same result. It provides a compact notice that natural-language requirements are sent to an AI service for semantic understanding while spatial calculation and final changes remain in CoSpace and only the necessary summary is sent.

Missing server configuration and model failures use the product message `自然语言助手暂时不可用。`; development diagnostics may record bounded stage/code metadata without prompt text, user input, raw response, or secrets. The user may explicitly select `使用基础解析`; no automatic fallback occurs.

## Abuse protection and deployment scope

The route checks same-origin metadata when present, caps request size, limits concurrent requests, and applies best-effort in-memory/IP throttling. These are demonstration safeguards only. Durable rate limiting, authenticated users, project authorization, and user quotas remain P3 work and are not claimed by P2.4.

## Verification and commits

Automated tests mock the same-origin route and never contact DeepSeek. Unit and route tests cover prompt/version contracts, repair, budget/abort/429 behavior, data minimization, evidence/catalog checks, clarification policy, mode/executable separation, CTA reuse, destructive provenance, capability answers, stale results, deterministic planning, and log/secret boundaries. Component and E2E tests cover conversational states and assert no browser-direct model traffic.

Implementation is split into three local commits: the server/schema boundary, deterministic planner connection, and Studio experience. Node 22.23.1 runs quality, E2E, an independent build, strict OpenSpec validation, and diff/status checks. Real-model acceptance is a separate gate using a user-provided ignored `.env.local` key; absence of a key is not a code failure.

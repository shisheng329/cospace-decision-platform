# AI Decision Assistant Delta

## ADDED Requirements

### Requirement: Remote language interpretation cannot bypass deterministic planning

The platform SHALL use the remote model only to produce a strictly validated high-level response or `DecisionIntent`. Coordinates, layout operations, Candidate state, formal numbering, validation, persistence, and history SHALL remain local and deterministic.

#### Scenario: The model returns an executable intent

- **WHEN** a remote response requests a supported adjustment and passes schema and semantic validation
- **THEN** the local deterministic planner derives any operations from the current `DecisionContext`
- **AND** no formal layout changes before explicit Candidate acceptance.

#### Scenario: The model returns implementation fields

- **WHEN** a response includes a row, column, placement ID, layout operation, Candidate status, formal instance number, or unknown field
- **THEN** the response is repaired or rejected
- **AND** no Candidate is created from that data.

### Requirement: DeepSeek requests use a bounded versioned JSON contract

The server SHALL use a versioned system prompt that explicitly requires one JSON object, includes complete examples for every response type, forbids Markdown fences, and supplies current capabilities and evidence. One user request SHALL share a maximum 25-second budget and at most one repair attempt.

#### Scenario: The first response is empty or invalid

- **WHEN** attempt one returns empty content, invalid JSON, or schema-invalid data
- **THEN** attempt two contains compact repair guidance rather than an identical request
- **AND** both attempts remain inside the shared budget and abort signal.

#### Scenario: The service rejects authorization

- **WHEN** DeepSeek returns an authentication or ordinary client error
- **THEN** the server does not retry
- **AND** the product reports temporary unavailability without exposing key terminology.

### Requirement: Remote semantic context is minimized

Internal request identity SHALL remain inside CoSpace while the model prompt receives only business-facing semantic data necessary to interpret the request. The platform SHALL NOT send complete contexts, grids, repository records, history, internal IDs, fingerprints, Candidate internals, or workspace preferences.

#### Scenario: A Studio request is interpreted

- **WHEN** the browser submits project, design, revision, fingerprint, and request identifiers for stale protection
- **THEN** those identifiers are not included in the DeepSeek prompt
- **AND** only bounded selection, reference, region, score/analysis, evidence, capability, and SpaceUnit summaries are sent.

### Requirement: Evidence and facts remain system owned

Model evidence references and claims SHALL be subsets of the request `EvidenceCatalog`. CoSpace SHALL render exact values, units, statuses, and Candidate deltas from local evidence and analysis rather than trusting copied model numbers.

#### Scenario: A response invents evidence

- **WHEN** an answer or intent references an unknown evidence ID, display code, metric, region, or SpaceUnit
- **THEN** semantic validation requests repair or rejects the response
- **AND** unsupported facts are not shown as system evidence.

### Requirement: Safe obvious interpretations minimize clarification

For non-destructive language, the interpreter SHALL use current selection, conversation referents, known regions, the target resolver, display codes, and current analysis when one obvious safe interpretation exists. It SHALL expose that interpretation as an assumption instead of asking for unnecessary optional details.

#### Scenario: The user describes a crowded middle

- **WHEN** the project has a resolvable central region and the user says the middle feels crowded
- **THEN** the response interprets the target as the central region with a non-confirming assumption
- **AND** it does not ask which region the user means.

#### Scenario: Ambiguity blocks safe action

- **WHEN** a destructive target is unclear or a move pronoun has no selection or conversation referent
- **THEN** the response requests the minimum required clarification
- **AND** it creates no Candidate.

### Requirement: Discussed behavior and executable requests are independent

`DecisionIntent.mode` SHALL identify the discussed spatial behavior while `executableRequested` SHALL independently identify whether the user currently requests a Candidate. Only a complete, valid, executable intent MAY enter the planner immediately.

#### Scenario: A user asks a hypothetical move question

- **WHEN** the user asks whether moving A3 north would improve the design
- **THEN** the result may use move mode but remains non-executable
- **AND** the Assistant answers first and offers a local action to generate an adjustment without another model request.

### Requirement: Destructive intent retains user provenance across turns

A remove plan SHALL require destructive intent originating in a user message and a user-confirmed formal target. The model SHALL NOT upgrade a non-destructive optimization into removal.

#### Scenario: The user confirms a clarified remove target

- **WHEN** the user first requests removal of an ambiguous residential unit and later confirms A3
- **THEN** session state may combine the original destructive request with the confirmed display code
- **AND** locked, protected, display-code, and layout validators still run before a Candidate is created.

### Requirement: Model results are guarded against layout changes

The browser SHALL associate each request with the current project, design, revision, context fingerprint, and request ID and SHALL recheck them after interpretation before planning.

#### Scenario: The layout changes during interpretation

- **WHEN** any request-context identifier differs when the response returns
- **THEN** the response is discarded without creating a Candidate
- **AND** the user is asked to regenerate for the updated design.

### Requirement: Basic parsing is an explicit degradation

Remote-service failure SHALL NOT silently invoke the local keyword parser. The user MAY explicitly choose the bounded basic parser after being told the natural-language assistant is temporarily unavailable.

#### Scenario: Server configuration is absent

- **WHEN** the server has no DeepSeek key
- **THEN** normal UI shows only that the natural-language assistant is temporarily unavailable
- **AND** development diagnostics may identify missing server configuration without exposing secrets.

### Requirement: Planner output remains deterministic

The local planner SHALL apply hard constraints and stable target-first ranking to a validated normalized intent. An identical intent and `DecisionContext` SHALL produce an identical Proposal independent of model wording.

#### Scenario: Equivalent model prose normalizes identically

- **WHEN** two valid responses produce the same normalized `DecisionIntent`
- **THEN** the deterministic planner emits the same operation order, evidence, issues, and Candidate input.

### Requirement: Explicit metrics are grounded to one authoritative catalog

The platform SHALL ground every decision metric through a project-derived `MetricCatalog` that distinguishes raw values, scores, targets, objective semantics, composite dependencies, evidence, and operation sensitivity. An unambiguous metric named by the user SHALL NOT be omitted or replaced by another metric.

#### Scenario: Public space is not replaced by greenery

- **WHEN** the user explicitly asks to increase public open-space ratio
- **THEN** the primary grounded goal uses the public open-space raw ratio
- **AND** Candidate ranking and presentation do not substitute green ratio.

#### Scenario: Improvement follows configured objective semantics

- **WHEN** the user asks to improve wind without specifying increase or decrease
- **THEN** the grounded goal follows the catalog score or target objective
- **AND** it does not blindly maximize relative wind strength.

### Requirement: Composite dimensions decompose into actionable metrics

Composite score dimensions SHALL use their scoring-rule dependency graph to select real actionable child metrics. A dimension that cannot be reliably decomposed SHALL remain analyze-only.

#### Scenario: Environmental quality is requested

- **WHEN** the user asks to improve environmental quality
- **THEN** the grounder selects weak and plannable environmental child metrics from current evidence
- **AND** it does not arbitrarily default to greenery.

### Requirement: Feasibility precedes Candidate search

The platform SHALL intersect grounded goals, operation sensitivity, user constraints, capacity, protected/locked objects, and legal geometry before evaluating Candidates.

#### Scenario: Allowed operations cannot change the primary metric

- **WHEN** the user asks to increase total public-open-space ratio while forbidding add and remove
- **THEN** the Assistant explains that move and rotate cannot change that total raw ratio
- **AND** it creates no unrelated Candidate.

### Requirement: Planning strategies produce iteratively combinable Candidate options

The planner SHALL produce up to three deterministic `CandidateOption` plans. An option SHALL contain one or two operation references and local goal-satisfaction evidence. Multi-step search SHALL have depth two and run only when no legal single-step option satisfies every primary goal.

#### Scenario: A combinable option is accepted

- **WHEN** the user accepts one Candidate option
- **THEN** all operations in that option commit atomically as one layout transaction and one Undo entry
- **AND** only options in the same explicit semantic alternative group become terminal
- **AND** unrelated options remain pending without introducing a second persisted option-status authority.

#### Scenario: Remaining comparisons are refreshed after acceptance

- **WHEN** accepting an option advances the Candidate base Revision and context fingerprint
- **THEN** remaining options whose evaluation Revision or fingerprint no longer matches are derived as refresh-required
- **AND** stale deltas, goal satisfaction, and recommendation badges are not displayed or actionable
- **AND** a guarded second-stage evaluation revalidates and reranks options against the new formal layout.

#### Scenario: Refresh fails after the selected option committed

- **WHEN** the formal option transaction succeeds but remaining-option analysis fails
- **THEN** the selected option and formal layout remain committed
- **AND** the remaining options expose a retryable refresh state rather than old comparison values.

#### Scenario: A remaining option is no longer beneficial

- **WHEN** a structurally legal remaining option no longer has positive aggregate primary-goal utility or violates a declared tolerance
- **THEN** its operations become terminal with a product reason
- **AND** it is removed from the recommendation pool without adding a persisted option-status authority.

### Requirement: Model providers are replaceable behind one contract

The Agent core SHALL depend on a model-provider contract and provider capabilities rather than DeepSeek-specific request fields. Server configuration MAY select another configured provider or model without changing grounding, planning, Candidate, or Studio code.

#### Scenario: An OpenAI-compatible provider preset changes

- **WHEN** server configuration switches from the DeepSeek preset to another compatible profile
- **THEN** provider request adaptation changes inside the adapter
- **AND** the validated semantic intent enters the same Agent core.

### Requirement: Conversation routing precedes planning

The platform SHALL use a deterministic local fast path for stable capability, confirmation, cancellation, and pending-clarification turns, then use the model provider only for unresolved semantic classification. Only planning and refinement turns MAY enter goal grounding.

#### Scenario: The user asks what the Assistant can do

- **WHEN** the user asks a capability question
- **THEN** the local capability catalog answers without a model request
- **AND** no clarification, grounding, Planner, or Candidate is created.

### Requirement: Reusable actions and active Candidates remain context safe

Planning actions SHALL bind layout and rule context. Active Candidates SHALL permit ordinary questions, while Candidate replacement by refinement SHALL persist the valid replacement and terminal old state coherently or keep the old Candidate unchanged.

#### Scenario: A retained planning action becomes stale

- **WHEN** the layout or relevant scoring, simulation, or metric-catalog revision changes before the action is used
- **THEN** the old grounded goal is not directly applied
- **AND** the Assistant rechecks the goal against the current context or asks the user to regenerate.

### Requirement: Spatial anchors use one local direction reference

The platform SHALL resolve unambiguous viewport-relative direction language locally, convert it to geographic direction through the project north reference, and reject a model response that substitutes a conflicting region. Region geometry SHALL use stable in-site reference cells, while metric aggregation MAY use a metric-specific eligible subset.

#### Scenario: The user refers to the lower-left of a north-up canvas

- **WHEN** the user asks to improve greenery in the lower-left area and `northAngleDeg` is zero
- **THEN** CoSpace grounds the viewport-relative `bottom-left` anchor to the cardinal `southwest` region
- **AND** the same region cells remain stable when occupancy or active analysis eligibility changes.

### Requirement: Planning actions represent real grounded feasibility

The Assistant SHALL expose a planning action only when the validated intent has actionable grounded coverage and a feasible local strategy. Analyze-only primary goals SHALL retain their priority and SHALL NOT be silently replaced by secondary actionable goals.

#### Scenario: Only part of a multi-goal request is actionable

- **WHEN** a primary goal is analyze-only and another goal is locally plannable
- **THEN** the Assistant explains the planning coverage accurately
- **AND** any offered action is labelled as planning only the adjustable goals.

### Requirement: Assistant requests have one terminal presentation

The browser SHALL bind remote results to the active request lifecycle. Aborted, stale, or superseded requests SHALL NOT append a late response, clarification, Candidate, or duplicate unavailable error.

#### Scenario: A newer request replaces a slower request

- **WHEN** request B supersedes request A and B succeeds
- **THEN** a late failure from request A is ignored
- **AND** the timeline contains only the terminal presentation for the current request.

### Requirement: Transaction follow-ups are deduplicated

The composer SHALL show at most one contextual follow-up for a layout transaction, keyed by `triggerTransactionId`. A later DecisionInsight MAY update that prompt but SHALL NOT create a second prompt for the same transaction.

#### Scenario: Insight follows a successful add transaction

- **WHEN** the add transaction creates a local follow-up and its Insight later completes
- **THEN** the same contextual prompt is retained or updated
- **AND** contextual and ordinary examples together occupy no more than two rows.

### Requirement: Provider recovery remains scoped to one conversation turn

The Assistant SHALL preserve one stable user-turn identity across remote retries and explicit local fallback. Each recovery attempt SHALL use a new request ID, and a new ordinary user turn SHALL return to the configured model provider.

#### Scenario: A failed turn uses local fallback

- **WHEN** a provider, network, timeout, rate-limit, or validated-response failure offers local fallback and the user selects it
- **THEN** the local interpreter processes the original requirement without adding another user message
- **AND** the successful business-facing exchange is available to the next bounded model conversation
- **AND** provider errors and parser diagnostics are excluded from that history.

#### Scenario: A request is stale or superseded

- **WHEN** a request becomes stale, aborted, or superseded
- **THEN** stale context offers only regeneration from the current layout
- **AND** aborted or superseded requests expose neither an unavailable error nor local fallback.

### Requirement: Rate-limit failures expose their operational source

The server SHALL distinguish local demonstration throttling from an upstream provider 429 in bounded diagnostics and API failure metadata without exposing secrets or request content.

#### Scenario: CoSpace rejects an excessive local request rate

- **WHEN** the local best-effort limiter rejects a request
- **THEN** the failure identifies `local` as its source
- **AND** it is not reported as evidence that the configured model provider is unstable.

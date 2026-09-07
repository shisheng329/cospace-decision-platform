# Delta: Personal Spatial Decision Agent Core

## ADDED Requirements

### Requirement: Agent sessions are actor-private and project-scoped

An AgentSession SHALL be identified by `actorId + projectId + designId`. Every Agent command SHALL carry `actorId`, `projectId`, `designId`, and `sessionId`. Switching the Project or Design SHALL close the current session scope, and a new session SHALL NOT apply the previous Project's Goals or memory.

#### Scenario: The user switches Designs

- **WHEN** the user opens a different Design in the same Project
- **THEN** the current AgentSession is closed with reason `scope_change`
- **AND** no GoalSetVersion or WorkingMemory item from the previous session is applied

#### Scenario: The page is refreshed

- **WHEN** the Studio is refreshed during an Agent session
- **THEN** the session-scoped GoalSet and WorkingMemory are cleared
- **AND** the Assistant timeline may present a resumed active Candidate without fabricating chat history

### Requirement: The language boundary stays answer/clarification/intent

The AssistantDecisionResponse contract SHALL remain the `answer | clarification | intent` discriminated union. Agent lifecycle transitions SHALL NOT be a top-level Provider response variant. The Provider MAY propose auxiliary hints but the authoritative transition SHALL be derived locally by the AgentTurnRouter and validated deterministically by the GoalManager.

#### Scenario: A Provider proposes a lifecycle transition

- **WHEN** a Provider response contains lifecycle-related auxiliary fields
- **THEN** the fields are treated as non-authoritative proposals
- **AND** the GoalManager validates the final transition against the current GoalSet, user utterance, Project Context, WorkingMemory, and Candidate state

#### Scenario: A transition cannot be validated

- **WHEN** the GoalManager rejects a transition proposal
- **THEN** no GoalSetVersion is committed
- **AND** the Agent explains the rejection without mutating Goals

### Requirement: AgentGoal identity is stable across refinement

An AgentGoal SHALL have a GoalManager-assigned `agentGoalId` that does not change when priority, status, coverage, or feasibility change. The `semanticKey` SHALL contain only the semantic identity elements (metricId, direction, scope, regionId) and SHALL be used for comparison and deduplication, not identity. A semantic replacement (for example changing the target region) SHALL create a new AgentGoal linked to the previous one through `supersedes`, and SHALL NOT leave two conflicting active Goals.

#### Scenario: Priority changes

- **WHEN** the user says a goal should no longer be prioritized ("绿化先不用管了，开放度优先")
- **THEN** the existing AgentGoal keeps its `agentGoalId`
- **AND** its priority and status are updated in a new GoalSetVersion

#### Scenario: The user corrects the region

- **WHEN** the user says "不是西侧，我说的是南侧"
- **THEN** the existing region Goal is superseded and a new AgentGoal for the south region is created
- **AND** the Agent does not keep both a west-region and a south-region Goal active

### Requirement: GoalSet versions record every transition

A GoalSet SHALL be versioned. Every confirmed transition (`new`, `refine`, `continue`, `cancel`, `system_revalidate`) SHALL create a new AgentGoalSetVersion recording the transition, source turn, baseline revision id, and baseline fingerprint. Ordinary answers, analyses, and failures SHALL NOT clear the current GoalSet.

#### Scenario: An analysis turn happens mid-goal

- **WHEN** the user asks a question while a GoalSet is active
- **THEN** the GoalSet remains active and unchanged
- **AND** no new GoalSetVersion is committed

#### Scenario: A continue happens after a layout change

- **WHEN** the user asks to continue after the formal layout revision changed
- **THEN** the GoalManager requires `system_revalidate` before the continue
- **AND** the continue does not execute against a stale baseline

#### Scenario: Cancel is ambiguous

- **WHEN** the user's utterance could cancel either one Goal or the whole GoalSet
- **THEN** the Agent asks a clarification instead of guessing

### Requirement: AgentGoalSetVersion exposes a stable immutable versionId

An `AgentGoalSetVersion` SHALL expose a stable immutable `versionId`. Candidate provenance, event-log references, and AgentRepository references SHALL use this `versionId`. Callers SHALL NOT reconstruct the provenance identity from `goalSetId + version`.

#### Scenario: Provenance identity is not recomposable

- **WHEN** a Candidate records the GoalSetVersion it was generated against
- **THEN** it stores the `AgentGoalSetVersion.versionId` verbatim
- **AND** no code path derives provenance identity from `goalSetId + version`

### Requirement: Candidate goal provenance states are canonical

Candidate goal provenance SHALL resolve to exactly one of four canonical states: `aligned`, `unresolved`, `unknown`, or `different`. `aligned` means the Candidate's `generatedAgainstGoalSetVersionId` equals the current GoalSetVersion `versionId`. `unresolved` means the Candidate has a `versionId` but the current session has no resolvable GoalSetVersion. `unknown` means the field is absent (for example, pre-P3 Candidates). `different` means the Candidate has a `versionId`, the current session has a GoalSetVersion, and the two differ. Human-facing descriptions may say current, historical, or older, but domain and test terminology SHALL use the four canonical values.

#### Scenario: A pre-P3 Candidate resolves to unknown

- **WHEN** a Candidate has no `generatedAgainstGoalSetVersionId`
- **THEN** its provenance state is `unknown`

#### Scenario: A Candidate after session loss resolves to unresolved

- **WHEN** a Candidate has a `generatedAgainstGoalSetVersionId` but the current session has no resolvable GoalSetVersion
- **THEN** its provenance state is `unresolved`

#### Scenario: A Candidate from a different version resolves to different

- **WHEN** a Candidate has a `generatedAgainstGoalSetVersionId`, a current GoalSetVersion exists, and the two differ
- **THEN** its provenance state is `different`

### Requirement: GoalSet and Candidate provenance are independent

A confirmed Goal refinement SHALL form a new GoalSetVersion that is NOT transactionally rolled back with a Candidate replacement. A Candidate SHALL record `generatedAgainstGoalSetVersionId` equal to the `AgentGoalSetVersion.versionId` it was generated against. Cancelling a Candidate replacement SHALL NOT revert the confirmed Goal refinement. A Candidate generated against an older GoalSetVersion SHALL be identifiable and SHALL NOT be presented as compliant with the latest Goals.

#### Scenario: The user cancels a replacement Candidate

- **WHEN** GoalSet v3 produced Candidate A, the user refined to v4 producing Candidate B, and the user then cancels B
- **THEN** GoalSet v4 remains committed
- **AND** Candidate A is marked as generated against v3
- **AND** Candidate A is never presented as satisfying the v4 Goals

### Requirement: WorkingMemory items carry provenance and invalidation

Every WorkingMemory item SHALL record its kind, provenance, observed revision id, observed fingerprint, status, and invalidation rule. When the observed revision or fingerprint no longer matches the authoritative Context, the item SHALL become stale or superseded. Project and Repository facts SHALL always override memory.

#### Scenario: The layout changes after planning

- **WHEN** the user manually modifies the formal layout
- **THEN** planning-outcome and candidate-reference memory items become stale
- **AND** the Agent re-reads authoritative Context before acting on any reference

#### Scenario: A referent disappears

- **WHEN** a referenced display code no longer exists in the current Context
- **THEN** the referent memory becomes stale
- **AND** the Agent asks for a valid reference instead of using the dead one

### Requirement: Clarifications follow a consume protocol

A pending clarification SHALL NOT be cleared merely because the next user turn arrived. Each turn the AgentTurnRouter SHALL attempt to consume it: a genuine answer resolves and clears it, an unrelated turn leaves it active, and a new explicit intent supersedes it.

#### Scenario: The user pivots away from a clarification

- **WHEN** a clarification is pending and the user asks an unrelated question
- **THEN** the clarification remains active
- **AND** the unrelated question is answered normally

#### Scenario: The user finally answers

- **WHEN** the user later provides the requested information
- **THEN** the clarification is resolved and cleared
- **AND** the answer is incorporated into the goal interpretation

### Requirement: Agent tools are typed ports without autonomous loops

The Agent SHALL invoke existing deterministic engines only through typed tool ports with declared schemas. A single turn SHALL execute a single deterministic tool pipeline selected by the local router. The Agent SHALL NOT run an autonomous tool loop, and the Provider SHALL NOT choose arbitrary internal functions.

#### Scenario: A planning request

- **WHEN** the user requests an executable adjustment
- **THEN** the Coordinator runs the fixed pipeline (grounding, feasibility, planning, Candidate materialization)
- **AND** the Provider cannot bypass any stage

### Requirement: Agent tools are project-capability-driven

Agent Core SHALL NOT hard-code project-specific metric IDs, region IDs, region aliases, SpaceUnit types, display codes, scoring-rule IDs, simulation-layer IDs, or project-specific capability assumptions. These facts SHALL be resolved from the current authoritative Project Context and/or capability projection. Different projects MAY expose completely different project facts without requiring changes to Agent Core production source.

Project capability SHALL be distinguished from actor permission. Capability discovery answers whether the current project's technical model supports an operation; actor authorization is the responsibility of the AgentActionPolicy and SHALL NOT be folded into capability discovery.

Capability support SHALL be tri-state: `supported` when affirmative authoritative evidence exists, `unsupported` when the current Project explicitly does not support the capability, and `unknown` when the current Project Context lacks enough evidence to decide. Missing analysis data or results SHALL NOT be treated as `unsupported`.

Agent tools requiring Project facts SHALL consume a single authoritative snapshot for one operation pipeline, obtained through an injected `AgentProjectContextSource`. Agent Core SHALL NOT depend directly on the LocalStorage implementation, project upload format, or arbitrary Repository APIs. The snapshot is operation-local and SHALL NOT be persisted to WorkingMemory or AgentRepository, nor sent wholesale to the Provider.

#### Scenario: Two projects expose different facts

- **WHEN** Project A exposes CoSpace-like metrics and regions
- **AND** Project B exposes unrelated synthetic semantics (for example `evacuation-index` / `acoustic-comfort` metrics, `zone-blue` / `entrance-court` regions, and `X12` / `P07` references)
- **THEN** the same Agent Core resolves metrics, regions, and references from each project's supplied Context without source changes
- **AND** this proves the Agent Tool Layer is generic over the supplied Project Context, not that arbitrary project upload or Manifest ingestion is implemented

#### Scenario: A capability cannot be determined

- **WHEN** the current Project Context lacks enough evidence to prove or disprove a capability
- **THEN** the Agent reports `unknown`
- **AND** the Agent does not fabricate `supported` or misclassify missing data as `unsupported`

#### Scenario: Reference resolution preserves kind

- **WHEN** the Agent resolves a user reference against the current Project Context
- **THEN** zero matches resolve to `unresolved`, one match resolves with its kind and stable project identifier, and more than one match resolves to `ambiguous`
- **AND** the Agent distinguishes `placement` from `space_unit_type` and never guesses

#### Scenario: A turn selects one deterministic pipeline

- **WHEN** the Provider response is `answer` or `clarification` alone
- **THEN** it does not by itself authorize tool execution

- **WHEN** a locally and deterministically derived read action is selected
- **THEN** the Coordinator may run exactly the corresponding read pipeline:
  - capability inquiry → `capabilities`
  - scheme inquiry → `scheme_summary`
  - metric inquiry → `metric_query`
  - region inquiry → `region_query`
  - reference resolution → `reference_resolution`
  - explicit candidate read → `candidate_state` / `candidate_explanation`

- **WHEN** the validated intent is analysis-only
- **THEN** the Agent runs the analysis pipeline

- **WHEN** the validated intent is an executable optimize/add/move/rotate/remove request
- **THEN** the Agent runs the planning pipeline

- **WHEN** a non-executable new/refine Goal transition is confirmed
- **THEN** only the GoalManager updates the GoalSet
- **AND** the Agent does not automatically generate a Candidate plan

The Coordinator SHALL NOT infer a tool pipeline from Provider answer text and SHALL NOT become a second free-form NLP layer. The Provider SHALL NOT output a tool name, tool sequence, or arbitrary pipeline. The Agent SHALL NOT run an autonomous retry or LLM-driven tool loop.

### Requirement: Domain outcomes are not runtime failures

Deterministic domain outcomes such as `not_found`, `ambiguous`, `unsupported`, `unknown` capability, `infeasible`, and `candidate_not_found` SHALL be returned as normal outcomes, not as runtime errors. Unexpected technical failures SHALL map to the existing runtime error model and SHALL NOT create a second runtime failure registry.

#### Scenario: A tool cannot resolve a fact

- **WHEN** a metric, region, or reference cannot be resolved, is ambiguous, or the project capability is unknown or unsupported
- **THEN** the Agent returns a deterministic domain outcome
- **AND** no runtime failure is recorded

#### Scenario: A planning pipeline is infeasible

- **WHEN** feasibility returns `infeasible` or `unsupported`
- **THEN** the pipeline stops
- **AND** the deterministic Planner is not invoked

### Requirement: Candidate acceptance triggers revalidation

Accepting a Candidate and committing a formal revision SHALL trigger `system_revalidate` instead of directly marking Goals satisfied. The GoalManager SHALL derive each Goal's status from the authoritative Context, metrics, and coverage.

#### Scenario: A Candidate is accepted

- **WHEN** the user accepts a Candidate and a new revision is committed
- **THEN** the Agent triggers `system_revalidate` for the active GoalSet
- **AND** Goal statuses are derived from authoritative metrics and coverage, not from acceptance alone

### Requirement: Conversation clearing preserves Agent state

Clearing the conversation SHALL clear only the conversation/presentation/recovery state belonging to the assistant conversation projection. It SHALL NOT mutate GoalManager, change the current `AgentGoalSetVersion`, clear WorkingMemory or AgentEventLog, close AgentSession, reject/accept/replace Candidate, clear the CandidatePlanningGate, or mutate formal Layout. The same current GoalSetVersion and the same active Candidate SHALL remain intact and reviewable after clear. The UI SHALL distinguish clearing the conversation from ending the current goals.

#### Scenario: The user clears the conversation

- **WHEN** the user clears the conversation with an active GoalSetVersion V, active Candidate C, and WorkingMemory M
- **THEN** the conversation messages are removed
- **AND** the current GoalSetVersion remains exactly V
- **AND** WorkingMemory is unchanged
- **AND** Candidate remains C with unchanged status
- **AND** no Candidate accept/reject/replacement occurs

#### Scenario: Clear is unavailable during an active operation

- **WHEN** the assistant is interpreting/planning, or a CandidatePlanningGate operation is actively coordinating a replacement
- **THEN** Clear Conversation is disabled/unavailable
- **AND** no implicit request or gate cancellation occurs

#### Scenario: Clear does not erase audit, memory, or session

- **WHEN** the conversation is cleared
- **THEN** AgentEventLog, WorkingMemory, AgentSession, and GoalSet authority remain intact
- **AND** old chat messages are not repopulated from AgentEventLog

### Requirement: Agent UI projection is bounded and authoritative

The Agent UI projection SHALL be derived only from committed Agent state (the current `AgentGoalSetVersion` and `transition_validated` facts), never from Provider text, `retainedIntent`, user message text, `DecisionAssistantTimelineEntry`, or Candidate proposal text. It SHALL NOT become an Agent lifecycle state machine, and it SHALL NOT require widening the P2.4 `DecisionAssistantTimelineEntry` or Provider contract.

The current-goal summary SHALL be project-agnostic: labels are resolved from the current supplied project/context label projection, and no project-specific metric ID, region ID, alias, or display code is hard-coded. `cancelled` and `superseded` goals SHALL be excluded; the summary is one line, bounded (for example first 3 labels plus `+N`), and never uses `sourceMeaning` or raw user text as the canonical summary.

A visible goal-transition entry SHALL come only from a committed `AgentGoalSetVersion` / `transition_validated` fact, at most one per commit, and only for `new`, `refine`, or `cancel`. `continue` and `system_revalidate` SHALL remain audit facts and SHALL NOT be shown as user-facing goal-change entries. A rejected or clarification-required transition SHALL NOT be displayed as committed.

#### Scenario: The current goal summary is authoritative and project-agnostic

- **WHEN** a current GoalSetVersion exists
- **THEN** the summary derives from that version and the current supplied label projection
- **AND** it does not derive from Provider, user, or conversation text
- **AND** no project-specific metric or region identifier is hard-coded

#### Scenario: Visible goal transitions use committed facts

- **WHEN** `new`, `refine`, or `cancel` is committed
- **THEN** at most one bounded visible goal-transition entry is projected
- **AND** `continue` and `system_revalidate` are not shown as user-facing goal-change entries

#### Scenario: A rejected lifecycle change is not displayed as committed

- **WHEN** the GoalManager rejects or requires clarification for a transition
- **THEN** no validated goal-transition timeline item is shown
- **AND** the current goal summary remains based on the last committed version

### Requirement: Candidate goal provenance presentation uses the four canonical states

Candidate goal provenance SHALL be presented only through the four canonical states `aligned`, `unresolved`, `unknown`, and `different`. `unknown` and `unresolved` SHALL NOT be labeled as an old-goal Candidate. The old-goal marker "基于旧目标生成 / Generated for previous goals" SHALL appear only for `different`; `aligned` SHALL show no warning. The marker is informational only and SHALL NOT reject, disable review or acceptance of, or mutate the Candidate or the CandidatePlanningGate.

#### Scenario: A different Candidate is marked

- **WHEN** the Candidate provenance state is `different`
- **THEN** the UI shows "基于旧目标生成"
- **AND** the Candidate is not presented as satisfying the latest Goals

#### Scenario: An aligned Candidate is not marked

- **WHEN** the provenance state is `aligned`
- **THEN** no old-goal marker is shown

#### Scenario: An unknown or unresolved Candidate is not mislabeled

- **WHEN** the provenance state is `unknown` or `unresolved`
- **THEN** the UI does not label it "基于旧目标生成"
- **AND** any displayed provenance wording is neutral

### Requirement: Ending current goals is an explicit lifecycle action

Ending the current goals SHALL be a distinct UI action, not conversation clearing. It SHALL route through `AgentTransitionProposal { transition: "cancel" }` to `GoalManager.applyTransition`, producing a committed `AgentGoalSetVersion`; no Provider interpretation is required. The action SHALL execute as a NEW local Agent lifecycle turn within the current active AgentSession: the host allocates a fresh authoritative `turnId` that becomes `AgentTransitionProposal.sourceTurnId` and the committed `AgentGoalSetVersion.sourceTurnId`. The UI SHALL NOT reuse the previous conversation turnId and SHALL NOT fabricate authoritative lifecycle identity. It SHALL use the current authoritative revision/fingerprint baseline, preserve GoalSet history, and SHALL NOT mutate formal Layout, accept/reject Candidate, clear the CandidatePlanningGate, or delete AgentEventLog/AgentSession.

#### Scenario: End current goal is deterministic

- **WHEN** the user activates the explicit End Current Goal UI action
- **THEN** no Provider lifecycle decision is required
- **AND** the GoalManager receives a deterministic whole-goal cancel within a fresh local lifecycle turn
- **AND** a successful commit creates a new AgentGoalSetVersion whose sourceTurnId is the fresh host-allocated turnId
- **AND** formal Layout and Candidate are not mutated

#### Scenario: End current goal does not reuse the previous turn identity

- **WHEN** the End Current Goal action is triggered
- **THEN** the cancel proposal and committed version use a fresh authoritative turnId
- **AND** the previous conversation turnId is not reused
- **AND** React/Zustand does not fabricate the lifecycle identity

### Requirement: Agent repository stores references only

The AgentRepository port SHALL persist only references to business objects (revision ids, fingerprints, Candidate ids, GoalSetVersion ids). Formal objects SHALL remain under the existing Design Repository authority. The first implementation SHALL be a session-only in-memory adapter.

The repository SHALL NOT accept raw `AgentGoalSetVersion` or raw `WorkingMemoryItem` (whose `value` is `unknown`) into generic storage. It SHALL persist bounded repository records: `AgentGoalSetRepositoryRecord` excludes `groundedGoalSet` and per-goal `sourceMeaning`/`groundedGoal`/`coverage`; `AgentConstraintRepositoryRecord` excludes `sourceMeaning`; memory SHALL be a per-kind bounded union (`referent`, `constraint`, `goal_reference`, `planning_outcome`, `candidate_reference`, `pending_clarification`). `supersedes` SHALL use a bounded `reasonCode` (`"semantic_replacement"`), not arbitrary `reason: string`. The canonical `AgentGoalSetVersion.versionId` SHALL be preserved verbatim and never reconstructed from `goalSetId + version`.

The existing producer's `planning_outcome.value.goalSetVersionId` field is misnamed: its value is a `contextFingerprint`, not `AgentGoalSetVersion.versionId`. The bounded `planning_outcome` memory value SHALL be `{ feasible: boolean }` only, with baseline references carried by the common `observedRevisionId?` / `observedFingerprint?` metadata. A `contextFingerprint` SHALL NOT masquerade as `goalSetVersionId`; any true GoalSetVersion reference stored in the AgentRepository SHALL be the canonical `AgentGoalSetVersion.versionId` verbatim.

TypeScript record types are not the privacy boundary. The InMemory adapter SHALL perform runtime validation of the exact approved repository shapes before storing. `saveSession`/`saveGoalSet`/`saveMemory` SHALL fail closed on an invalid record; extra or unapproved nested fields SHALL be rejected rather than silently persisted; no partial write SHALL occur when validation fails; the adapter SHALL NOT merely `structuredClone` arbitrary caller objects or rely only on TypeScript excess-property checking.

Repository access SHALL be bound to verified `sessionId + actorId + projectId + designId` scope. A record belonging to another scope SHALL never be returned or overwritten through a mismatched scope. Provider/model output/user text SHALL NOT select or authorize scope.

The first implementation SHALL be in-memory only and SHALL NOT use `localStorage`, `sessionStorage`, `IndexedDB`, filesystem, or remote storage. A fresh adapter starts empty. `save*` SHALL defensively copy input, and `load*` SHALL return copies, so no mutable reference aliases across the boundary.

T8 SHALL NOT persist AgentEventLog, conversation, `DecisionAssistantTimelineEntry`, UI projection, or CandidatePlanningGate. It SHALL NOT move GoalManager/WorkingMemoryStore/AgentSessionManager ownership out of AgentHostRuntime, add a second Agent runtime, or invent a hydrate/restore lifecycle.

#### Scenario: Memory serialization

- **WHEN** Agent state is serialized through the AgentRepository
- **THEN** no Repository envelope, full DecisionContext, Candidate snapshot, prompt, or secret appears in the stored value

#### Scenario: GoalSet is stored as a bounded record

- **WHEN** a GoalSetVersion is saved through the AgentRepository
- **THEN** the stored record excludes `groundedGoalSet`, `sourceMeaning`, `groundedGoal`, and `coverage`
- **AND** the canonical `versionId` is preserved verbatim and is not reconstructed from `goalSetId + version`

#### Scenario: Memory is stored as a per-kind bounded record

- **WHEN** WorkingMemory is saved through the AgentRepository
- **THEN** each item is a bounded per-kind record
- **AND** no arbitrary `value: unknown`, full business object, or generic payload bag is stored

#### Scenario: A misnamed planning_outcome fingerprint is not a GoalSetVersion reference

- **WHEN** a planning_outcome memory record is stored
- **THEN** its `value` is `{ feasible: boolean }` only
- **AND** `contextFingerprint` is not stored as `goalSetVersionId`
- **AND** any true GoalSetVersion reference uses the canonical `AgentGoalSetVersion.versionId` verbatim

#### Scenario: Runtime shape enforcement fails closed

- **WHEN** a record with unapproved fields (for example `groundedGoalSet`, `goal.sourceMeaning`, `goal.groundedGoal`, `goal.coverage`, `constraint.sourceMeaning`, `planning_outcome.value.goalSetVersionId`, arbitrary payload/metadata, or a full business object) is supplied, including through `as any` or structural spread
- **THEN** the adapter rejects the record
- **AND** no partial write occurs

#### Scenario: Scope isolation

- **WHEN** repository access uses a scope that does not match the stored record's `sessionId + actorId + projectId + designId`
- **THEN** the record is neither read nor overwritten through the mismatched scope

#### Scenario: Session-only lifetime

- **WHEN** a new in-memory adapter is created
- **THEN** it starts empty
- **AND** no durable storage (`localStorage`, `sessionStorage`, `IndexedDB`, filesystem, or remote) is used

#### Scenario: Defensive copy

- **WHEN** a caller mutates input after `save*`, or mutates a value returned by `load*`
- **THEN** the repository state is unchanged

### Requirement: Agent actions are authorized deterministically outside the language model

The AgentActionPolicy SHALL decide authorization deterministically from a host-verified actor/session scope and existing safety authorities. The language model, Provider response, and user natural-language text SHALL NOT authorize an Agent action. Actor identity SHALL come from the host/platform actor authority, never from the Provider, model output, or user text.

The AgentActionPolicy SHALL return one of `allow`, `requires_confirmation`, `blocked`, or `defer_to_host_gate`. A scope mismatch (sessionId, actorId, projectId, designId) SHALL deterministically block the action. Advisory Agent actions SHALL NOT mutate the formal Design; formal Candidate/Layout mutation remains behind the existing host/repository/Candidate gates. An `allow` for proposal generation SHALL NOT grant permission to mutate the formal Layout.

The policy SHALL NOT invent platform edit permissions or role-based authorization. `DesignPermissions.canDelete` remains authoritative only for deleting an entire Design, which is outside the current Agent action surface; it SHALL NOT be generalized into `canEdit`, `canPlan`, `canUseAgent`, or `canAcceptCandidate`, and `ParticipantRole` SHALL NOT be mapped to Agent permissions.

#### Scenario: The Provider proposes authorization

- **WHEN** a Provider response contains authorization-related fields
- **THEN** the fields are treated as non-authoritative
- **AND** the AgentActionPolicy is the only authorization authority

#### Scenario: Actor or session scope does not match

- **WHEN** the actor, session, project, or design identity of the action does not match the verified scope
- **THEN** the action is `blocked`
- **AND** no Agent state or formal mutation occurs

#### Scenario: Existing platform permissions are not fabricated

- **WHEN** the current platform exposes only Design-deletion permission
- **THEN** the Agent does not invent `canEdit`, `canPlan`, or Candidate-accept permissions
- **AND** `ParticipantRole` is not treated as an authorization authority

#### Scenario: A destructive removal lacks matching confirmation

- **WHEN** a destructive remove intent lacks a valid target-specific confirmation bound to the current session, actor, project, and design scope
- **THEN** the policy returns `requires_confirmation`
- **AND** the Planner does not run yet

#### Scenario: An active Candidate conflicts with planning

- **WHEN** a new planning action conflicts with an active Candidate
- **THEN** the policy defers to the existing CandidatePlanningGate
- **AND** the Agent does not silently replace, reject, mutate, or clear the Candidate

### Requirement: AgentEventLog is a safe typed projection

The AgentEventLog SHALL be an audit-safe, session-scoped, actor-private, append-only projection of Agent facts. It SHALL NOT be conversation history, a debugging dump, a Provider transcript, a Repository snapshot, or an analytics warehouse. Different collaborators on the same Project SHALL NOT share one personal Agent EventLog.

The event types SHALL be a closed set: `session_opened`, `session_closed`, `transition_proposed`, `transition_validated`, `tool_invoked`, `domain_outcome`, `candidate_provenance`, and `runtime_failure`. Each event SHALL be sourced from an authoritative object and SHALL carry only bounded identity references and status/digest fields. An arbitrary `eventType + payload` projection SHALL NOT be permitted.

The AgentEventLog SHALL be constructed bound to one exact `sessionId + actorId + projectId + designId` and SHALL reject events from a mismatched scope. Events SHALL append in deterministic order with a deterministic session-local `eventId` and injected `createdAt`, and previously appended events SHALL NOT be mutated.

#### Scenario: A tool invocation is projected from AgentOperation

- **WHEN** the Coordinator produces an AgentOperation for an actually invoked typed tool
- **THEN** the AgentEventLog projects it as exactly one `tool_invoked` event
- **AND** no second tool-call tracking system runs in parallel

#### Scenario: A runtime failure is safely projected

- **WHEN** an AgentOperation records `outcome: runtime_failure`
- **THEN** the AgentEventLog projects it as a `runtime_failure` event with the bounded `runtimeFailureKey`
- **AND** no new runtime failure registry or store is created

#### Scenario: A domain outcome is not a runtime failure

- **WHEN** a deterministic outcome such as `not_found`, `ambiguous`, `unsupported`, `unknown`, `infeasible`, `candidate_not_found`, `confirmation_required`, or `candidate_operation_locked` occurs
- **THEN** it is recorded as a `domain_outcome` event from the authoritative pipeline/host result
- **AND** it is not inferred from the AgentOperation alone

#### Scenario: Sensitive or raw objects cannot be logged

- **WHEN** the AgentEventLog appends an event
- **THEN** API keys, secrets, prompts, Provider raw output, full user messages, full conversation, full DecisionContext, snapshots, Repository envelopes, full Candidate or Proposal objects, and analysis cell arrays cannot be stored
- **AND** only bounded identity, status, and digest fields are allowed

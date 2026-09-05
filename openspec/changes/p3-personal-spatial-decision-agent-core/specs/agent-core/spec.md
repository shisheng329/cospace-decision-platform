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

### Requirement: Candidate acceptance triggers revalidation

Accepting a Candidate and committing a formal revision SHALL trigger `system_revalidate` instead of directly marking Goals satisfied. The GoalManager SHALL derive each Goal's status from the authoritative Context, metrics, and coverage.

#### Scenario: A Candidate is accepted

- **WHEN** the user accepts a Candidate and a new revision is committed
- **THEN** the Agent triggers `system_revalidate` for the active GoalSet
- **AND** Goal statuses are derived from authoritative metrics and coverage, not from acceptance alone

### Requirement: Conversation clearing preserves Goals

Clearing the conversation SHALL clear only the conversation projection. The GoalSet and WorkingMemory SHALL remain until an explicit cancel or reset lifecycle command. The UI SHALL distinguish clearing the conversation from ending the current goals.

#### Scenario: The user clears the conversation

- **WHEN** the user clears the conversation with an active GoalSet
- **THEN** the GoalSet remains active
- **AND** the timeline no longer shows the previous messages

### Requirement: Agent repository stores references only

The AgentRepository port SHALL persist only references to business objects (revision ids, fingerprints, Candidate ids, GoalSetVersion ids). Formal objects SHALL remain under the existing Design Repository authority. The first implementation SHALL be a session-only in-memory adapter.

#### Scenario: Memory serialization

- **WHEN** Agent state is serialized through the AgentRepository
- **THEN** no Repository envelope, full DecisionContext, Candidate snapshot, prompt, or secret appears in the stored value

# ai-decision-assistant Specification

## Purpose
TBD - created by archiving change p2-ai-decision-assistant-and-candidate-preview. Update Purpose after archive.
## Requirements
### Requirement: Formal numbering has one Design authority

A saved Design SHALL allocate formal instance numbers only from Design.nextInstanceNumberBySpaceUnitId. A WorkingLayoutRevision SHALL expose number information only as a read-only snapshot. A draft SHALL use an independent persisted DraftInstanceAllocator.

#### Scenario: A saved Design commits a placement

- **WHEN** a layout or Candidate is committed for an existing Design
- **THEN** the repository reads and advances only the Design allocator
- **AND** the WorkingRevision snapshot and placement numbers agree with that allocator
- **AND** removing or undoing a placement never decreases the allocator.

#### Scenario: A draft becomes a Design

- **WHEN** a draft with used or reserved numbers is first saved
- **THEN** one Envelope write safely merges the draft allocator and placed-number maximum into the new Design allocator
- **AND** the draft allocator is removed
- **AND** later allocations use only the Design allocator.

#### Scenario: Historical counters disagree

- **WHEN** an old Envelope contains inconsistent Design, revision-snapshot, or placement maxima
- **THEN** one monotonic recovery migration records a diagnostic and safe upper bound
- **AND** later commits do not treat the snapshot as a second allocator.

### Requirement: Layout and Candidate persistence is coordinated

A formal layout operation SHALL prepare its revision, placement numbers, Candidate state, and allocator update before a single validated Envelope write. Store state, Undo/Redo history, and analysis tasks SHALL advance only after that write succeeds.

#### Scenario: Repository persistence fails

- **WHEN** the coordinated Envelope write fails
- **THEN** the previous revision, Candidate, allocator, Store, and history remain unchanged.

#### Scenario: Candidate acceptance succeeds

- **WHEN** the user accepts one or all valid Candidate operations
- **THEN** formal numbers, remaining-operation validation, the new revision context, fingerprints, and Candidate baseline are written together
- **AND** the Candidate does not become stale merely because its own accepted operation changed the layout.

### Requirement: Decision data is validated and fingerprinted safely

The runtime SHALL validate DecisionContext, DecisionProposal, and DecisionProposalSnapshot with explicit schemas. Canonical serialization SHALL be deterministic, omit undefined object fields, and reject undefined array fields, non-finite numbers, and unsupported values. Fingerprinting SHALL use the asynchronous Web Crypto SHA-256 contract.

#### Scenario: Invalid provider data is rejected

- **WHEN** context or proposal data fails schema or fingerprint validation
- **THEN** the Provider does not run or persist the result
- **AND** development diagnostics identify the failing phase without exposing implementation errors in normal UI.

#### Scenario: Supported runtime is crypto-ready

- **WHEN** Node 22 or the supported local browser is checked
- **THEN** readiness reports the secure-context, crypto, and subtle states
- **AND** no alternate hash implementation is used unless a supported environment demonstrably lacks crypto.subtle.

### Requirement: Target-aware deterministic candidate ranking

The Provider SHALL preserve global aggregate data and SHALL add a target aggregate whenever a user supplies a clear spatial target. Candidate ranking SHALL compare target-region delta first, then global delta, then deterministic operation and coordinate order.

#### Scenario: Central green request

- **WHEN** the user asks to improve green coverage in the central region
- **THEN** the target cell set is the middle third of eligible analysis cells
- **AND** a candidate is selected because its target aggregate improves, not only because its whole-site aggregate improves.

#### Scenario: Unsupported or unsafe target

- **WHEN** entrance data is unavailable, a formal display code is unknown or ambiguous, or a target placement is locked
- **THEN** the Provider returns a clarification and no unsafe operation.

### Requirement: Project display codes are historical and template aware

The registry SHALL preserve codes referenced by historical Designs, reserve those codes, and reconcile built-in and custom units deterministically. DTwin P-T SHALL be an explicit checked migration for the current template only; other Projects SHALL use the generic next-available allocator.

#### Scenario: DTwin migration conflicts

- **WHEN** a proposed P-T code is already present in a stored mapping or reserved code
- **THEN** the historical mapping remains unchanged
- **AND** the missing unit receives the next safe generic code.

#### Scenario: A historical unit is missing

- **WHEN** a Design references a SpaceUnit no longer in the current library
- **THEN** its old project code remains reserved and is not assigned to a new unit.

### Requirement: Insight and cross-tab guards preserve user control

Insight, Provider, and Candidate tasks SHALL be cancelled or discarded when their request, revision, context, fingerprint, Candidate baseline, or design no longer matches. External revision and Candidate storage changes SHALL reload the latest layout and stale an unfinished mismatching Candidate.

#### Scenario: A newer tab commits first

- **WHEN** another Studio tab writes a newer revision or Candidate
- **THEN** the local task cannot overwrite it
- **AND** the local Store reloads the latest persisted state and clears incompatible history.

### Requirement: Candidate adds do not allocate formal numbers

A Provider add operation SHALL omit a formal instance number. Preview-only number materialization SHALL be separated from successful repository allocation and transaction commit.

#### Scenario: A proposal is parsed

- **WHEN** a proposal contains an add operation with a formal instance number
- **THEN** schema validation rejects the proposal before Candidate creation.

### Requirement: Proposal outcomes and Candidate activity are distinct

A completed Provider request SHALL create a Candidate only from validated executable operations. Clarifications and non-executable operations SHALL remain Proposal issues and SHALL NOT receive Ghosts, operation statuses, or Candidate actions. Only a Candidate with pending operations is active.

#### Scenario: No safe operation is available

- **WHEN** analysis completes but every proposed adjustment is unsafe or requires clarification
- **THEN** the Assistant explains the issue without creating an empty Candidate
- **AND** a terminal Candidate from an earlier request does not block a new request or reopen review after refresh.

### Requirement: One target resolver freezes spatial intent

Provider ranking, request baselines, Candidate comparison, and tests SHALL use one TargetRegionResolver and the exact same ordered target cell IDs. Project-defined regions take precedence over template regions and deterministic geometry.

#### Scenario: The geometric centre contains no valid cells

- **WHEN** the middle-third interpretation contains no analysis-enabled site cell
- **THEN** the resolver uses the nearest valid cell and its smallest stable valid neighbourhood
- **AND** a site without any valid analysis cell returns a `region_unavailable` issue instead of whole-site results.

### Requirement: Existing placement references use formal display codes

Move, rotate, and remove intents SHALL resolve an existing placement by its formal project display code before considering selection state. Grid coordinates describe locations and SHALL NOT replace object identity in user-facing text.

#### Scenario: A user names an existing placement

- **WHEN** the user asks to move, rotate, or remove `A3`
- **THEN** the Provider resolves exactly the placement whose formal display code is `A3`
- **AND** Candidate text and Ghosts identify it as `A3`, never by an internal ID or grid coordinate.

### Requirement: Local intent routing fails closed

The deterministic local Provider SHALL classify a request before resolving operations. Analysis or hypothetical language SHALL take precedence over mutation verbs; explicit remove, rotate, move, and add SHALL require their own safe inputs; green improvement MAY produce positive landscape adds; all other requests SHALL ask for clarification instead of moving an arbitrary placement.

#### Scenario: Analysis mentions a mutation

- **WHEN** a user asks to analyse or compare the impact of adding or deleting a unit
- **THEN** the Provider returns current analysis explanation with no operations
- **AND** the Assistant creates no Candidate or Ghost.

#### Scenario: Move lacks an object or destination

- **WHEN** a move request lacks a formal display code or selected object, or lacks a resolvable destination region
- **THEN** the Provider returns a clarification
- **AND** it does not select the first unlocked placement.

#### Scenario: Central green candidate has no positive target delta

- **WHEN** no legal landscape add improves the frozen central target cells
- **THEN** the Provider explains the constraint without producing a zero-delta Candidate.

### Requirement: Candidate mutation failures remain recoverable

Candidate accept, reject, and abandon actions SHALL expose a bounded failure result and SHALL always release UI busy state. A Candidate with no pending operation SHALL be terminal even when revalidation invalidates a remaining operation.

#### Scenario: Candidate persistence fails

- **WHEN** the coordinated Envelope write fails while accepting one or all operations
- **THEN** the formal layout, Design allocator, Candidate statuses, history, and interaction mode remain unchanged
- **AND** the controls become usable again with a product-facing error.

#### Scenario: An independent edit follows a completed Candidate

- **WHEN** the user performs a new formal layout transaction after Candidate completion
- **THEN** the non-interactive completion summary is cleared from the current Studio session
- **AND** the persisted terminal Candidate does not become active or stale.

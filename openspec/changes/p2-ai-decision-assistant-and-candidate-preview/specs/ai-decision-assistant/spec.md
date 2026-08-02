## ADDED Requirements

### Requirement: Deterministic local decision generation

The Studio SHALL generate a structured decision proposal from a normalized requirement and the current DecisionContext using a deterministic local provider. Request identifiers and timestamps SHALL be used only for cancellation and audit metadata and SHALL NOT affect proposal business content.

#### Scenario: Equivalent requests produce equivalent proposals

- **WHEN** the normalized requirement and DecisionContext are equal but request ID or requested time differs
- **THEN** operation types, targets, coordinates, ordering, rationale, and impact classifications are equal

#### Scenario: Bounded generation can be cancelled

- **WHEN** a request is cancelled or superseded during candidate search
- **THEN** the provider stops at a bounded cancellation point
- **AND** no obsolete proposal is written to the Studio store

### Requirement: Asynchronous decision context fingerprint

The DecisionContextBuilder SHALL asynchronously produce a canonical SHA-256 context fingerprint using the same Web Crypto and canonical serialization contract in Node and browsers. The fingerprint SHALL include every field that can affect provider output, including selected objects, active probe state, effective analysis parameters, allowed operations, and analysis input/version information.

#### Scenario: Business context changes invalidate a proposal

- **WHEN** a decision-relevant context field changes
- **THEN** the context fingerprint changes before a provider call or Candidate commit proceeds

#### Scenario: Request metadata and presentation state do not invalidate business context

- **WHEN** only request ID, request time, or UI presentation preferences change
- **THEN** the context fingerprint remains equal

### Requirement: Post-operation decision insights

The Studio SHALL show at most three concise DecisionInsights after a committed add, move, rotate, remove, undo, redo, or Candidate acceptance. Insights SHALL use the latest official analysis, SHALL NOT mutate layout or history, and SHALL be discarded when their source revision, fingerprint, transaction, task, or design no longer matches.

#### Scenario: New layout work supersedes old insight work

- **WHEN** a new formal transaction is committed while an insight task is pending
- **THEN** the older task is cancelled or discarded
- **AND** its result cannot replace feedback for the newer revision

#### Scenario: Candidate review remains visible

- **WHEN** a Candidate is being reviewed and an insight completes
- **THEN** the insight updates only the independent feedback area
- **AND** the Candidate review remains open and unchanged

### Requirement: Candidate transaction and status consistency

Candidate operationStatuses SHALL be the sole persisted operation-state authority. Candidate acceptance SHALL update the layout revision, formal numbering, Candidate baseline, remaining validation, and history through one coordinated repository transaction. Candidate-created revision changes SHALL NOT make the same Candidate stale.

#### Scenario: Accept one operation

- **WHEN** the user accepts one valid Candidate operation
- **THEN** only that operation is committed in one layout transaction
- **AND** the remaining operations are revalidated against the new current layout and context

#### Scenario: External change makes Candidate stale

- **WHEN** a manual edit, undo/redo, restore, design switch, definition/parameter change, or external-tab update changes the current context
- **THEN** unfinished Candidate operations are marked stale

### Requirement: Immutable analysis-state migration

Historical DesignVersions without analysisState SHALL be upgraded with a fixed versioned legacy snapshot. Migration SHALL create deep-copied normalized objects, preserve historical identity and meaning, and leave the original Envelope and cache unchanged when validation or persistence fails.

#### Scenario: Template defaults change after migration

- **WHEN** project template analysis defaults change after a historical version is migrated
- **THEN** restoring that historical version still uses its persisted legacy snapshot

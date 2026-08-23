# Delta: Formative-study logging

## ADDED Requirements

### Requirement: Explicit localhost Study mode

The system SHALL expose Study controls and write APIs only when Study mode is enabled and the request is local and same-origin.

#### Scenario: Ordinary Studio use

- **WHEN** Study mode is disabled
- **THEN** no Study control is rendered and Study APIs reject writes

### Requirement: Reconstructable continuous trajectory

The system SHALL record Manual, Assistant, and Review as stages of one continuous Design trajectory, without presenting them as comparative performance conditions.

#### Scenario: Participant continues after Assistant response

- **WHEN** a participant manually changes the layout after the first visible non-error Assistant response
- **THEN** the event is classified as a general post-AI revision regardless of the current UI stage

### Requirement: Authoritative durable evidence

The system SHALL append deduplicated, server-ordered JSONL events and explicit snapshots while retaining unacknowledged events in the browser.

#### Scenario: Page refresh

- **WHEN** an active Study page refreshes before all events are acknowledged
- **THEN** the same session resumes and queued events are retried without duplicate authoritative events

### Requirement: Candidate decision lineage

The system SHALL preserve identifiers linking the participant turn through Candidate decision and resulting layout Revision.

#### Scenario: Accepted suggestion is manually refined

- **WHEN** a later user transaction touches a placement affected by an accepted Candidate option
- **THEN** the trace identifies both a general post-AI revision and a Candidate-object revision

### Requirement: Atomic study-stage transition

The system SHALL prevent new layout mutations while it closes view lifecycles, stabilizes the authoritative Revision and evaluation, and binds the stage event to its snapshot.

#### Scenario: Evaluation does not stabilize

- **WHEN** the evaluation does not reach `complete` or `failed` before the transition timeout
- **THEN** the system records the failure, unlocks the interface, and remains in the original stage

### Requirement: Grounded metric explanation

The system SHALL answer metric-definition and calculation questions only from the versioned deterministic explanation catalog and current evidence.

#### Scenario: Causal mechanism is not verified

- **WHEN** a participant asks why an operation changed a metric and the system cannot isolate one cause
- **THEN** the answer reports the recomputed change and explicitly avoids asserting a unique causal mechanism

### Requirement: Independent quality and study integrity

The system SHALL report data completeness separately from grounding-policy compliance and SHALL not treat ordinary Agent failure or participant rejection as invalid data.

#### Scenario: Formal classification

- **WHEN** a researcher selects `valid`
- **THEN** the server accepts the classification only if both `quality.status` and `studyIntegrity.status` are `pass`

### Requirement: Region-faithful grounded planning

The system SHALL preserve unit-type, name, and display-code anchors as structured references, SHALL enumerate candidates across the full canvas, and SHALL recommend only options that genuinely satisfy the grounded goals.

#### Scenario: Named region with unrelated unit

- **WHEN** a participant asks to improve a named region and the only unit that would score well lies outside it
- **THEN** the system does not propose rotating or moving the unrelated unit and, when nothing inside the region qualifies, reports that no executable option exists

#### Scenario: No region named

- **WHEN** a participant asks for a global improvement without naming a region
- **THEN** candidate generation searches the whole canvas rather than a truncated prefix

#### Scenario: Corrected direction with negated alternative

- **WHEN** a participant writes "正东…而不是东南区域" (affirmative direction plus a negated one)
- **THEN** the system anchors to the affirmative direction, treats the negated direction as forbidden, and rejects any intent that uses it

#### Scenario: Named region with many equally good cells

- **WHEN** every cell of a named region satisfies the goal
- **THEN** the three materialized options are spatially spread across the region instead of clustering in one corner

#### Scenario: Improvement only at a measurable overall cost

- **WHEN** the only plans that genuinely improve the primary goal drop the overall score beyond the safety margin and no safe plan exists
- **THEN** the system offers those plans with an explicit per-option cost disclosure instead of reporting that no legal candidates exist, and the participant decides by adopting or not

#### Scenario: Semantic validation failure

- **WHEN** the provider's interpretation fails semantic validation
- **THEN** the surfaced message names the concrete problem (unrecognized metric/region, negated region, display code) instead of a bare retry instruction, and an automatic fallback to the local parser is announced in the timeline

### Requirement: Transparent data-driven weak-region priority

When no region is named and the driving metric has spatial analysis cells, the system SHALL bias the evaluation order toward the geometric band (direction or central) where that metric currently performs worst, SHALL state that band and its measured gap in the proposal summary, and SHALL invite the participant to name a preferred region when no candidate qualifies.

#### Scenario: Uniform analysis values

- **WHEN** every band has (near-)identical analysis values
- **THEN** the system applies no weak-region bias and makes no misleading claim about one band being worse

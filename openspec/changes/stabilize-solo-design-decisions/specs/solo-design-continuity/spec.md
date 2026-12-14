## ADDED Requirements

### Requirement: Readable recommendations and score changes
Studio SHALL present the first recommendation for review and distinguish small changes from unchanged scores.

#### Scenario: Narrow preview
- **WHEN** recommendations arrive in the default narrow layout
- **THEN** show the first option rather than jumping to the final dismissal control and respect manual resizing

#### Scenario: Sub-centesimal score change
- **WHEN** an edit changes a score by less than 0.01 points
- **THEN** indicate its direction and scale without presenting identical rounded scores alongside a nonzero numeric delta

### Requirement: Isolated design sessions
Studio SHALL isolate assistant state by actor, project and design and SHALL preserve editing history on a language change.

#### Scenario: Change design
- **WHEN** a participant switches between saved designs
- **THEN** previous messages, goals, pending requests and planning actions cannot appear in the new design

#### Scenario: Change language
- **WHEN** the interface language changes during editing
- **THEN** the selected design and undo history remain intact

### Requirement: Coherent decisions and revisions
A planning action SHALL be based on validated current goals and the current layout revision. Session records SHALL be bounded, isolated and validated before writes.

#### Scenario: Stale or ambiguous input
- **WHEN** a layout has changed or a goal transition needs clarification
- **THEN** revalidate or request clarification before presenting executable actions and do not change the formal layout

#### Scenario: Invalid memory array
- **WHEN** the memory collection is sparse or carries unsupported properties
- **THEN** reject the write without altering existing records

### Requirement: Consistent analysis and saved designs
Restoring a version SHALL update the displayed and persisted analysis together. Sunlight estimates SHALL stay within the configured time interval and comparisons SHALL distinguish incompatible calculations.

#### Scenario: Restore viewpoint
- **WHEN** a saved version with a different viewpoint is restored
- **THEN** the displayed viewpoint and analysis match the restored version without a reload

#### Scenario: View sunlight
- **WHEN** a participant views a completely unobstructed cell
- **THEN** its maximum time is the configured interval, including a partial final step at most once

### Requirement: Follow-up on the latest committed edit
The assistant SHALL resolve post-edit analysis prompts using the verified edit and current goal, without executing another edit or replacing a candidate.

#### Scenario: Inspect a rotation
- **WHEN** the user has a primary goal, rotates a unit and asks about the effect without repeating the unit or metric
- **THEN** report the actual unit and whole-layout score change for that goal, including a measured zero, and honor an explicit metric instead if supplied

#### Scenario: Conflicting reference
- **WHEN** a different unit, operation or revision is referenced
- **THEN** do not attribute the previous change to that reference

#### Scenario: Consecutive questions about a different indicator
- **WHEN** the user asks about a second indicator after an edit and immediately asks how much it changed
- **THEN** continue the comparison for the second indicator without changing the planning goal, and stop using this temporary focus after an unrelated turn, a new edit or a conversation clear

#### Scenario: Save between an edit and a question
- **WHEN** a user saves a new version of the same design without changing its layout or analysis in the current session
- **THEN** keep the verified comparison available for follow-up without reusing any superseded request, plan or cross-design session

### Requirement: Save preserves pending review
A save of an unchanged layout SHALL preserve a current candidate for review without applying it.

#### Scenario: Save before reviewing
- **WHEN** a draft or saved design with a pending recommendation is saved and reloaded
- **THEN** the user can review and accept the same recommendation from the saved layout, while stale or concurrently changed suggestions cannot be promoted

### Requirement: Restriction follow-ups preserve user intent
The assistant SHALL treat a prohibition as a restriction, never as a user confirmation of removal.

#### Scenario: Negated operation
- **WHEN** a user forbids deletion of a visible unit or asks hypothetically about deleting it
- **THEN** neither local interpretation nor a conflicting language response can authorize a removal suggestion, and a later unrelated answer cannot silently confirm it

#### Scenario: Constraint-only refinement
- **WHEN** a user adds a deletion prohibition, an overall score decrease bound and a protected object to a current goal
- **THEN** retain the goal with the validated restrictions, preserve the formal layout and apply the current restrictions on explicit continuation

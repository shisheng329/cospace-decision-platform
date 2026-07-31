# Platform Foundation Delta

## ADDED Requirements

### Requirement: Transactional layout operations

The system SHALL represent add, move, rotate, and remove as typed layout
operations and SHALL commit a multi-operation transaction atomically.

#### Scenario: A transaction contains an invalid operation

- **WHEN** any operation fails validation
- **THEN** no operation from that transaction modifies the working layout
- **AND** no undo entry is created

#### Scenario: A batch is undone

- **WHEN** a committed transaction contains multiple operations
- **THEN** one undo restores the complete layout that existed before the batch

### Requirement: Safe placement constraints

The system SHALL enforce locked placement constraints and SHALL apply placement
count limits only to operations that increase placement count.

#### Scenario: Moving at the placement limit

- **WHEN** a layout already contains `maxPlacedUnits`
- **AND** an unlocked existing placement is moved or rotated legally
- **THEN** the operation succeeds without a count-limit error

#### Scenario: Editing a locked placement

- **WHEN** a locked placement is moved, rotated, or removed
- **THEN** the operation is rejected and the layout remains unchanged

### Requirement: Single Studio shortcut owner

The system SHALL register one global Studio shortcut listener and SHALL ignore
keyboard commands originating from editable controls.

#### Scenario: User presses a destructive shortcut

- **WHEN** the user presses Delete or R outside an editable control
- **THEN** the corresponding operation executes exactly once

### Requirement: Versioned local designs

The system SHALL persist Design metadata and immutable DesignVersion records in a
validated v1 envelope.

#### Scenario: Saving an existing design

- **WHEN** the user saves a working layout for an existing design
- **THEN** a child version with the next version number is created
- **AND** previous versions remain unchanged

#### Scenario: Restoring a historical version

- **WHEN** the user restores an older version
- **THEN** a new version with source `restore` is created
- **AND** the restored historical record remains unchanged

### Requirement: Non-destructive legacy migration

The system SHALL migrate valid v0 local designs item by item and SHALL never
modify or delete the v0 storage key.

#### Scenario: Legacy storage contains malformed records

- **WHEN** the v0 array contains both valid and invalid entries
- **THEN** valid entries are migrated into v1
- **AND** invalid entries are reported and skipped
- **AND** the original v0 value remains unchanged

#### Scenario: V1 persistence fails

- **WHEN** writing the migrated v1 envelope throws
- **THEN** the v0 value remains available
- **AND** later migration attempts can retry safely

### Requirement: Reviewable candidate layouts

The system SHALL keep candidate operations separate from the working layout until
the user explicitly accepts them.

#### Scenario: Accepting one candidate operation

- **WHEN** the user accepts one operation
- **THEN** that operation is revalidated and committed
- **AND** remaining operations are revalidated against the new working layout

#### Scenario: Accepting all candidate operations

- **WHEN** all remaining operations are valid
- **THEN** they are committed as one transaction
- **AND** one undo reverts all accepted operations

#### Scenario: Rejecting a candidate

- **WHEN** the user rejects or exits candidate preview
- **THEN** the working layout is not modified

### Requirement: Refresh-safe editor state

The system SHALL restore version metadata and active candidate review state after
a browser refresh.

#### Scenario: Refresh during candidate review

- **WHEN** the user refreshes the Studio while a candidate is pending
- **THEN** the same candidate, operation states, and base revision are restored
- **AND** stale candidates are visibly blocked from acceptance

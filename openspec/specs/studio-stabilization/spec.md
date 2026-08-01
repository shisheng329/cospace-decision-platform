# studio-stabilization Specification

## Purpose
TBD - created by archiving change p1-1-productization-visualization-interaction-stabilization. Update Purpose after archive.
## Requirements
### Requirement: Product UI excludes engineering-stage wording
Normal product routes SHALL present user task language and SHALL NOT show engineering-stage terminology such as phase labels, mock/demo, deterministic, heuristic, legacy, provider, fallback, or unimplemented-future notices.

#### Scenario: Supported simulation terminology remains available
- **WHEN** a user views a simulation-related product route
- **THEN** normal terms such as simulation rules, simulation layers, and simulation analysis remain available
- **AND** engineering-stage claims are absent.

### Requirement: Static surfaces and dynamic occupancy remain independent
The platform SHALL represent static road, ground, restricted, and outside semantics independently from dynamic placed-unit occupancy and obstruction.

#### Scenario: A unit is moved after visibility analysis
- **WHEN** a placed unit is moved, removed, restored, or undone
- **THEN** its occupied and obstructing cells are derived from the current layout
- **AND** no stale static building footprint remains.

### Requirement: Analysis uses semantically eligible cells
The platform SHALL calculate each analysis layer for eligible in-site cells without fabricating values through interpolation.

#### Scenario: A road crosses the site
- **WHEN** a road cell is inside the site
- **THEN** sunlight, wind, and green-ratio receive calculated values
- **AND** visibility rays traverse it without treating it as an obstruction.

### Requirement: Axonometric view uses orthographic projection
The Studio SHALL render the axonometric mode with an orthographic camera fitted to the project site.

#### Scenario: A user opens axonometric view from 2D
- **WHEN** the user selects the axonometric view control
- **THEN** the Studio enters the Three.js view with an orthographic camera
- **AND** the active control, camera projection, target, and fitted scene agree.

### Requirement: Workspace reset preserves Design content
The Studio SHALL store workspace layout preferences independently from Design content and SHALL restore only workspace presentation, interaction mode, and current-view fit.

#### Scenario: A populated versioned Design resets its workspace
- **WHEN** the user restores the workspace layout
- **THEN** panel geometry and fit state return to defaults
- **AND** placements, Design identity, version relationships, candidates, probes, evaluation, and Undo/Redo remain unchanged.

### Requirement: Placement display codes are stable and project-scoped
The platform SHALL assign SpaceUnit letters per Project and instance numbers from the owning Design aggregate.

#### Scenario: The same SpaceUnit is used by multiple Designs
- **WHEN** two Designs in one Project place the same SpaceUnit
- **THEN** both use the same project letter
- **AND** each Design maintains its own monotonic instance sequence.

#### Scenario: A candidate placement is rejected
- **WHEN** a candidate add operation reserves and then rejects an instance number
- **THEN** the formal Design counter is unchanged
- **AND** an accepted candidate commits its reserved number without duplication.

### Requirement: Complete Design deletion is capability checked and recoverable
The local repository SHALL delete a complete Design only for an authorized actor through one validated core-envelope replacement and retryable auxiliary cleanup.

#### Scenario: Auxiliary cleanup fails after core deletion
- **WHEN** the core envelope is committed but design-scoped auxiliary state cannot be removed
- **THEN** the Design remains absent from Gallery and direct routes
- **AND** a persisted cleanup marker causes a later retry without resurrecting core data.

#### Scenario: An unauthorized actor requests deletion
- **WHEN** the actor does not own or manage the Design
- **THEN** the repository rejects the mutation
- **AND** all Design and version data remain unchanged.

### Requirement: Normal product views hide implementation provenance
Normal product routes SHALL show task-relevant analysis names, values, units, legends, statuses, errors, and constraints without engine names, internal versions, raw provenance enums, or development-stage explanations.

#### Scenario: A user inspects an analysis legend
- **WHEN** an analysis layer has a result
- **THEN** its value range, unit, and legend are visible
- **AND** implementation source and formula identifiers are absent.

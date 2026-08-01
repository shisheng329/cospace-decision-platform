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

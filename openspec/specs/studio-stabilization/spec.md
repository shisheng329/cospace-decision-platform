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

### Requirement: Analysis colors are stable and comparable

Viewport, Legend, current layout, and projected Candidate analysis SHALL use one AnalysisColorScale with stable business domains and identical stops. Missing data SHALL use a separate non-numeric style.

#### Scenario: A layout changes its observed range

- **WHEN** current or projected values have different observed minima and maxima
- **THEN** the same value keeps the same color in both views
- **AND** green uses [0,100] percent, relative wind uses [0,1], sunlight uses its configured stable range, and visibility uses visible/partial/blocked colors.

### Requirement: Right rail preferences preserve a simple primary work area

The Studio SHALL persist right-module order and collapsed state while keeping Score compact, Assistant flexible, and Version history collapsed by default. An optional Score-to-Assistant split SHALL be normalized rather than stored as an absolute pixel height, and the rail SHALL avoid three long-lived competing body scroll regions.

#### Scenario: Collapse, resize, refresh, and small viewport

- **WHEN** a user collapses and resizes modules, refreshes, re-expands, and uses a short window
- **THEN** valid order, collapse state, and the optional Score-to-Assistant split survive refresh
- **AND** the Assistant remains the primary usable body
- **AND** Version history does not reserve expanded body space while collapsed.

### Requirement: Radar dimensions remain keyboard and touch accessible

The five radar dimensions SHALL retain their visualization semantics while each dimension has a sufficiently large focusable hit target. Mouse, touch, Tab, Enter/Space, and Escape SHALL open and close the in-module detail.

#### Scenario: A keyboard user opens a dimension

- **WHEN** a user tabs to a radar dimension and presses Enter or Space
- **THEN** the corresponding detail opens inside the score module, provides a visible focus state, and closes on Escape.

### Requirement: Product feedback is separated from form state

Save errors, info/success/warning notifications, and error dismissal SHALL be separate from the save form fields. Timers SHALL be cleaned up on close and unmount, and the lower-left overlay SHALL keep the legend above vertically stacked display controls.

#### Scenario: A user restores workspace layout

- **WHEN** the user explicitly restores workspace presentation
- **THEN** one notification may confirm the action
- **AND** Design content, allocator, Candidate, analysis state, probes, and history remain unchanged.

### Requirement: The Assistant owns a compact Candidate review

Candidate review SHALL appear directly in the Assistant with compact operation cards and a sticky aggregate action bar. Score SHALL only explain current evaluation, and Version history SHALL only list and restore formal versions.

#### Scenario: A short viewport reviews a Candidate

- **WHEN** Candidate content exceeds the Assistant body height
- **THEN** operation cards scroll while accept-all and abandon-remaining controls stay visible at the bottom
- **AND** terminal Candidates remove all review controls while leaving an optional short completion summary.

### Requirement: The right rail has one primary work area

The default rail SHALL render compact auto-height Score content, a flexible Assistant body, and collapsed Version history. Legacy three-module ratios SHALL be migrated and SHALL NOT continue to make all three modules compete for height.

#### Scenario: Legacy workspace preferences are loaded

- **WHEN** stored preferences contain the previous score/assistant/version ratios
- **THEN** order and collapse preferences are safely read
- **AND** the simplified layout is written without modifying Design or analysis data.

### Requirement: Candidate Ghosts use shape and relationship semantics

Add, move, rotate, and remove previews SHALL remain distinguishable without relying only on color. Move shows origin, target, and direction; rotate shows before/after footprints and angle change; remove marks the current footprint; add marks only the target.

#### Scenario: Analysis colors are active during Candidate review

- **WHEN** the user reviews add, move, rotate, and remove operations while a colored analysis layer is visible
- **THEN** outline style, origin/target relationship, arrows, rotation marks, plus marks, or removal hatching distinguish the operation
- **AND** color alone is not required to understand the proposed change.

### Requirement: Both sidebar splitters share one accessible behavior

The left unit/layer boundary and right score/Assistant boundary SHALL use a visible 12 px normal-flow Splitter. Both SHALL persist normalized percentages, use pointer capture, support touch and ArrowUp/ArrowDown, clean up interrupted drags, and re-constrain after container-height changes while protecting approximately 160 px for each expanded pane.

#### Scenario: A short window is resized and refreshed

- **WHEN** a user adjusts either Splitter, changes the window height, and refreshes
- **THEN** the normalized preferences remain valid and recover
- **AND** neither pane is permanently constrained by the previous 45 percent score ceiling.

### Requirement: Canvas controls are narrow and Assistant text is selectable

The lower-left Legend and display-control stack SHALL share an 80 px width without truncating its Chinese labels. Right-module reordering SHALL begin only from the six-dot grip, so ordinary content and the Assistant textarea retain native text selection.

#### Scenario: A user selects part of a requirement

- **WHEN** the user drags across text inside the Assistant textarea
- **THEN** the browser creates a non-empty native selection
- **AND** the right module does not start reordering.

### Requirement: The default Assistant workspace is content-sized before user resizing

When no normalized score/Assistant split has been saved, the Studio SHALL size Score & analysis from its compact content and SHALL allocate the remaining usable height to Suggestions. The Studio SHALL create and persist a normalized split only after the user resizes by pointer or keyboard, while preserving compatible existing numeric preferences.

#### Scenario: The user opens Studio without a saved right-rail split

- **WHEN** Score & analysis and Suggestions are expanded and `scoreAssistantSplit` is absent
- **THEN** Score & analysis uses automatic compact sizing and Suggestions receives the remaining usable height
- **AND** loading or resizing the window does not invent a persisted percentage.

#### Scenario: The user explicitly resizes the two modules

- **WHEN** the user drags the shared splitter or operates it with the keyboard
- **THEN** the rendered score share becomes a constrained normalized percentage
- **AND** that percentage is restored on refresh and re-constrained for a shorter window.

### Requirement: Optional unit metadata is product-formatted

The Studio SHALL format optional height and placement-code metadata before rendering it. Missing height SHALL display as `不适用` or `N/A`, and a missing code SHALL display a recovery label rather than an empty string or internal placement identifier.

#### Scenario: A landscape SpaceUnit has no explicit height

- **WHEN** its formal placement label is rendered in the viewport
- **THEN** the accessible detail contains the localized not-applicable value
- **AND** it does not contain `undefinedm`, an empty code, or an internal placement ID.

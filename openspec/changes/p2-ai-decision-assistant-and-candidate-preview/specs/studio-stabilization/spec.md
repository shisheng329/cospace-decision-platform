# Studio Stabilization Specification

## ADDED Requirements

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

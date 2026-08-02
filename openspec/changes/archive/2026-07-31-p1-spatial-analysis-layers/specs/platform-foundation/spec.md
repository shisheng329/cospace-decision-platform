## MODIFIED Requirements

## Requirement: Shared environmental values

Greenery and sunlight spatial layers SHALL expose scalar-grid results derived from the same deterministic values used by S41 and S42. Wind SHALL expose vector-grid results whose magnitude is derived from the S43 calculation and whose direction is explicit. The existing S44 visual-permeability result SHALL remain a site-level score and SHALL NOT be presented as a user-defined viewpoint analysis.

Public-space and circulation SHALL remain score-only and SHALL NOT expose fabricated spatial matrices. Sunlight, wind, and visibility-probe results SHALL be visibly labelled with their provenance and simplified precision.

#### Scenario: Deterministic environmental recomputation

- **WHEN** the same project and layout are evaluated repeatedly
- **THEN** scalar and vector spatial results are identical
- **AND** a meaningful layout change changes affected spatial values

#### Scenario: Score-only dimensions

- **WHEN** the user opens the analysis layer panel
- **THEN** public-space and circulation explain that only an overall score is available
- **AND** neither can be activated as a spatial layer

## ADDED Requirements

### Requirement: Single primary 2D analysis layer

The Studio SHALL allow at most one primary analysis layer among Off, green ratio, sunlight, wind, and visibility. Grid, SpaceUnit outlines/names, selection, and candidate feedback SHALL remain independent auxiliary displays.

#### Scenario: Analysis overlay readability

- **WHEN** a primary analysis layer is active
- **THEN** SpaceUnit fills do not obscure the analysis
- **AND** SpaceUnit outlines and names remain readable above the analysis overlay
- **AND** the interface shows a legend, range, unit, opacity, provenance, precision, and applicable loading/empty/error state

#### Scenario: Wind vector display

- **WHEN** wind is the active primary layer
- **THEN** the viewport shows direction arrows and magnitude
- **AND** arrows are sampled densely enough to explain the field without severe overlap

### Requirement: User-controlled 2D visibility probe

The Studio SHALL create visibility spatial analysis only from an explicit user `VisibilityProbe`. A probe SHALL include `eyeHeightM`, `headingDeg`, `horizontalFovDeg`, and `maxDistanceM`, use the shared P1 coordinate convention, and be editable and removable.

#### Scenario: Create and confirm a probe

- **WHEN** the user activates visibility without an existing probe
- **THEN** the Studio enters 2D probe placement mode
- **AND** accepts only a legal grid position
- **AND** lets the user set heading and inspect all numeric parameters before confirmation

#### Scenario: Inspect probe visibility

- **WHEN** the user confirms a legal probe
- **THEN** the 2D viewport shows a divergent fan with visible, partially visible, and blocked classifications
- **AND** identifies the dominant blocking SpaceUnit when one exists
- **AND** labels the result as simplified envelope-level heuristic analysis

#### Scenario: No premature 3D capability

- **WHEN** the user inspects a P1 probe
- **THEN** Studio does not automatically enter 3D
- **AND** any 3D-viewpoint entry is visibly disabled until P4

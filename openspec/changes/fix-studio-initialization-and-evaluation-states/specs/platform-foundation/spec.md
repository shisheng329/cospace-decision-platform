# Platform Foundation Delta

## Requirement: Studio starts empty unless a layout is explicit

### Scenario: Ordinary Studio visit

- When a user opens Studio without a `layoutId`
- Then no Space Units are placed
- And evaluation remains idle
- And no browser-saved layout is restored automatically

### Scenario: Explicit saved layout

- When Studio receives a valid `layoutId`
- Then only that saved layout is loaded
- And the current platform_v2 configuration evaluates it

### Scenario: Restore default layout

- When the user confirms the restore-default action
- Then workspace layout settings reset
- And the current real-data demo layout is loaded

## Requirement: Evaluation has explicit lifecycle states

- Empty layouts SHALL remain idle and SHALL NOT execute evaluation.
- Non-empty layouts SHALL clear stale results before calculating.
- Missing data SHALL produce partial results rather than failed results or zero scores.
- Only runtime exceptions SHALL produce a failed state.
- Late results from superseded runs SHALL NOT update Studio.

## Requirement: Outdoor analysis uses legal unbuilt cells

- Outdoor cells SHALL equal allowed boundary cells minus building cells and blocked cells.
- Landscape cells SHALL remain outdoor cells.
- Unoccupied legal site cells SHALL remain outdoor cells.
- Outdoor analysis SHALL NOT inspect GLB geometry or model bounds.

## Requirement: Visibility uses deterministic fallback viewpoints

- Explicit public, path, courtyard, and landscape cells SHALL be preferred.
- When those cells are absent, sorted outdoor cells SHALL be used as estimated viewpoints.
- The same layout and parameters SHALL produce the same viewpoints and result.

## Requirement: Layer availability reflects valid data

- A layer is available only when its current result is complete or estimated and contains finite cell data.
- Incomplete and invalid layers SHALL be disabled and excluded from available and enabled counts.
- Empty layouts SHALL report zero available and zero enabled layers.


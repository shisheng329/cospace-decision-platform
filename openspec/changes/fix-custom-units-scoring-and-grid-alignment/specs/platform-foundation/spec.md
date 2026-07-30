# Platform Foundation Delta

## Custom SpaceUnit lifecycle

- The system SHALL allow deletion only for user-created custom SpaceUnits.
- The system SHALL block deletion when saved layouts reference the unit and report reference counts.
- The system SHALL allow manual regeneration of custom preview images without changing composition data.

## Scoring presentation

- The system SHALL expose the five dimensions and twelve indicators defined in workbook sheet `07_scoring`.
- The system SHALL retain mock calculation status until formal formulas are implemented.

## Three-dimensional grid

- The 3D grid SHALL use the configured rectangular row, column, and cell-size boundaries.
- The renderer SHALL NOT translate, normalize, or rescale GLB models to compensate for grid errors.

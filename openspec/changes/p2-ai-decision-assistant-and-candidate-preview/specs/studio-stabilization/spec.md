# Studio Stabilization Specification

## ADDED Requirements

### Requirement: Analysis colors are stable and comparable

Viewport, Legend, current layout, and projected Candidate analysis SHALL use one AnalysisColorScale with stable business domains and identical stops. Missing data SHALL use a separate non-numeric style.

#### Scenario: A layout changes its observed range

- **WHEN** current or projected values have different observed minima and maxima
- **THEN** the same value keeps the same color in both views
- **AND** green uses [0,100] percent, relative wind uses [0,1], sunlight uses its configured stable range, and visibility uses visible/partial/blocked colors.

### Requirement: Right rail preferences use normalized expanded ratios

The Studio SHALL persist right-module order, collapsed state, and normalized ratios. A collapsed module SHALL consume header height only; expanded modules SHALL redistribute remaining body height and enforce a 96 px expanded-body minimum.

#### Scenario: Collapse, resize, refresh, and small viewport

- **WHEN** a user collapses and resizes modules, refreshes, re-expands, and uses a short window
- **THEN** valid ratios and order survive refresh
- **AND** expanded modules remain usable
- **AND** resize handles exist only between adjacent expanded modules.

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

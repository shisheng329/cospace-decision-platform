# first-use-experience Specification

## Purpose
Help first-time participants place and edit spatial units, understand analysis results and return to locally saved designs without needing to learn editor shortcuts or technical terms.

## Requirements
### Requirement: Guided first design
The platform SHALL offer an immediately discoverable way into the workspace, plain-language instructions, and working category controls with understandable empty states.

#### Scenario: First visit
- **WHEN** a participant opens the home page and enters the workspace
- **THEN** the interface explains how to pick a unit, place it and inspect results without requiring a keyboard shortcut or a separate manual

### Requirement: Visible and reversible interaction
The workspace SHALL keep existing modes, editor constraints and shortcuts, and expose selection, inspection, editing, placement cancellation, view recovery and feedback directly.

#### Scenario: Editing an existing unit
- **WHEN** a user selects a placement
- **THEN** actions are visible and respect locks and preview restrictions

### Requirement: Understandable results and local versions
The UI SHALL distinguish analysis estimates, working layouts, saved designs and page links. It SHALL present saved layouts visually and only compare compatible scores.

#### Scenario: Returning to a saved design
- **WHEN** a participant saves a design, opens the gallery and inspects a version
- **THEN** they can recognize the layout, review its results, reopen it and compare it to another saved design when available

#### Scenario: Sharing a link
- **WHEN** a user copies the page URL
- **THEN** the interface explains that the link does not transfer local design data

# Platform Foundation Delta

## Requirement: Unit Builder starts a new composition

Unit Builder SHALL open with an empty composition name and no placed Base Units.

### Scenario: Re-entering Unit Builder

- Given a user previously edited or saved a composition
- When the user enters Unit Builder again
- Then the name, placements, selections, clipboard, rotation, and undo/redo history are empty

## Requirement: Successful save prepares the next composition

### Scenario: Saving a valid composition

- When a valid composition and preview are saved as a custom SpaceUnit
- Then the saved SpaceUnit remains available
- And the Unit Builder editor resets to an empty composition
- And the success message remains visible

### Scenario: Save fails

- When validation, preview persistence, or SpaceUnit persistence fails
- Then the current composition remains available for correction

## Requirement: Legacy drafts are discarded by project

- Unit Builder SHALL remove legacy composition drafts for the current project on entry
- Unit Builder SHALL NOT remove drafts belonging to another project

# Proposal: Reset Unit Builder after save

## Why

Unit Builder currently restores the latest local composition draft whenever the page opens and writes the saved composition back as a draft. Users therefore have to delete the previous composition before starting another one.

## What Changes

- Start every Unit Builder visit with an empty name, grid, selection, clipboard, and history.
- Discard legacy drafts for the current project without affecting other projects.
- Reset the editor only after a SpaceUnit is saved successfully.
- Keep the success message visible after the reset and preserve failed save state for correction.

## Boundaries

- Do not change saved SpaceUnits, previews, GLB assets, Studio layouts, scoring, or geometry behavior.
- Do not add draft recovery, autosave, a new-composition button, or leave-page confirmation.

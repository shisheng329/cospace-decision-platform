# Proposal: P1 spatial analysis layers and 2D visibility probe

## Why

The Studio currently exposes environmental outputs as independent checkboxes and renders every result as a scalar heatmap. This makes wind direction invisible, allows incompatible primary analyses to overlap, and conflates the platform v2 site-level visual-permeability score with a user-defined viewpoint analysis.

P1 turns the existing deterministic environmental calculation into explainable 2D analysis products and adds an explicit user-created `VisibilityProbe`, while preserving the existing platform v2 scores and every P0 editing/version workflow.

## What Changes

- Replace the generic scalar evaluation-layer shape with a discriminated spatial-analysis union.
- Produce scalar grids for green ratio and sunlight, a vector grid for wind, and a probe-specific visibility analysis.
- Add shared coordinate, heading, `VisibilityProbe`, and `VisibilityRayResult` contracts for later P4 reuse without implementing a 3D probe camera.
- Make the primary analysis layer single-select and keep grid, labels, outlines, candidates, and selection as independent auxiliary overlays.
- Add legends, units, ranges, opacity, provenance, precision disclosures, and loading/empty/error states.
- Add the complete 2D probe flow: select a legal cell, drag/set heading, edit parameters, confirm, inspect the fan and blockers, modify, or delete.
- Keep public-space and circulation score-only and explain that no spatial distribution is available.

## Boundaries

- Do not add AI, OpenAI, collaboration, authentication, Supabase, or P2-P4 product behavior.
- Do not implement a 3D viewpoint camera, Three.js ray interaction, arbitrary-angle SpaceUnit rotation, CFD, regulation-grade sunlight, survey-grade visibility, or professional physics simulation.
- Do not fabricate public-space or circulation grids.
- Do not change the platform v2 score formulas or hide their existing provenance.
- Do not break P0 operations, candidate review, version history, migration, persistence, Gallery, or Design Detail.

# Proposal: Platform v2 Real Scoring

## Problem

The current Studio scoring and simulation engines generate deterministic mock
signals. They cannot represent incomplete or estimated indicators, do not
expand placed SpaceUnits into BaseUnit instances for evaluation, and produce
simulation scores independently from scoring.

## Change

Import the confirmed `platform_v2` Excel configuration into auditable runtime
JSON, build one immutable evaluation context per layout revision, implement the
five dimensions and twelve indicators as registered TypeScript calculators,
derive four environmental layers from the same calculation results, and update
the UI and saved-design compatibility rules.

## Boundaries

- Excel is an import source only and is never parsed by the browser.
- No GLB geometry is used for scoring, paths, collision, sunlight, wind, or
  visibility.
- Sunlight and wind are deterministic simplified estimates, not Ladybug or CFD.
- Missing required indicators prevent an official overall score.
- Existing BaseUnit models, SpaceUnit composition rules, and Studio layout
  interactions remain unchanged.

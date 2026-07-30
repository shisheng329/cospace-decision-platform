# Design

## Data flow

`platform_v2.xlsx -> import script -> validation -> runtime JSON -> Project`

`Project + placed layout -> EvaluationContext -> formula registry ->
EvaluationResult + EnvironmentalLayerResult`

Studio consumes one evaluation run. Score cards use aggregate results and layer
controls use the cell/sample values from that same run.

## Modules

- `scripts/dtwin/`: Excel import and validation.
- `data/templates/dtwin-student-community/`: generated runtime configuration and
  import manifest.
- `domain/types.ts`: platform v2 configuration and evaluation result contracts.
- `engines/evaluation-context/`: SpaceUnit expansion, rotated entrances and
  ports, shared areas, demand/service points, and walkable graph.
- `engines/scoring-engine/`: registry-driven indicator calculators and weighted
  aggregation.
- `engines/environment-engine/`: deterministic sunlight, wind, visibility, and
  greenery cells.
- `features/studio/`: debounced run state and explainable UI.

## Compatibility

Legacy saved `mock: true` score/simulation results are never displayed as
platform v2 results. Opening a compatible layout recalculates it. Saving writes
the new evaluation structure while retaining legacy fields as optional read
compatibility only.

## Determinism and scheduling

Calculators are pure and receive a typed parameter resolver. Context expansion
and shortest paths are shared within a run. Studio uses a layout revision and
run id so stale async results cannot overwrite a newer layout.

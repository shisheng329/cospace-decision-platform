# Proposal: Add formative-study logging

## Why

The ICHEC formative evaluation needs crash-resilient, participant-isolated evidence that reconstructs a continuous Manual → Assistant → Review design trajectory. Existing layout revisions, Assistant timeline entries, and development console logs are separate, partly session-only, and cannot provide a research-grade lineage or export.

## What Changes

- Add a localhost-only Study mode with a locked baseline, per-participant Design clones, explicit stages, structured interventions, bookmarks, and session classification.
- Record semantic spatial, evidence, Assistant, Candidate, and post-AI revision events with client/server ordering and foreground-active elapsed time.
- Persist authoritative JSONL and snapshots outside Git, retain an IndexedDB delivery queue, and derive CSV reports without treating stage differences as performance effects.
- Record reproducibility metadata and a complete turn → proposal → Candidate → decision → transaction → Revision lineage without logging secrets, hidden prompts, or hidden model responses.
- Freeze Study Protocol v1.0, post-task items, and the semi-structured interview guide.

## Boundaries

- Study mode is disabled unless explicitly enabled and is served only on localhost.
- Logs describe behavior; they do not infer understanding, trust, agency, or causal performance improvement.
- JSONL and snapshots are authoritative. The final P1-readiness release also packages them with the derived CSV files in a ZIP; XLSX remains out of scope.
- Participant names and direct identifiers are not collected.

## Acceptance

- A PILOT session survives refresh and exports an ordered, deduplicated trace and four layout snapshots.
- P1/P2/P3 clone the same baseline without sharing layout, Assistant, Candidate, or queue state.
- Reject, abandon, stale, general post-AI revision, and same-Candidate-object revision remain distinct.
- Formal sessions are blocked when reproducibility metadata is unavailable or tracked source files are dirty.
- A formal session cannot be classified `valid` unless data quality and grounding-policy integrity both pass.

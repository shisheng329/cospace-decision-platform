# Design

## Architecture

`domain/study.ts` owns the Study contracts. `features/study/` owns browser session state, active-time accounting, IndexedDB delivery, baseline/session controls, and instrumentation helpers. `app/api/study/` owns the localhost boundary. `repositories/study/` owns append-only files, snapshots, deduplication, server sequencing, and CSV derivation.

Studio stores and components emit semantic events through one inert-by-default recorder. They never write files. Existing repositories and deterministic layout/Candidate authorities remain unchanged.

## Persistence

The server creates a safe session directory under `COSPACE_STUDY_DATA_DIR`. Events are accepted in bounded batches, deduplicated by event ID, assigned a monotonically increasing persistence sequence, and appended to `events.jsonl`. Interaction chronology is derived from session elapsed time and ID lineage, not storage adjacency. Browser events remain in IndexedDB until acknowledged. Snapshot and report failures cannot alter formal layout state.

## Timing and evidence

Each browser run owns a persistent ordinal and a client sequence. Foreground-active session and stage timers use `performance.now()` and pause on blur or hidden visibility. Session time is globally monotonic across stages and refreshes; only stage time resets. Evidence and Candidate Preview use identified open/close lifecycles; reports derive engaged Evidence views from at least 2,000 ms of active viewing.

## Stage transition barrier

Stage changes temporarily lock layout mutation, close active view lifecycles, cancel an in-flight Assistant request, wait for the working Revision and evaluation to reach a terminal state, then capture one authoritative Revision. The snapshot and `stage.ended` event share a transition, snapshot, and Revision identity. Failure keeps the user in the original stage and remains retryable.

## Lineage

Assistant request and Candidate events retain current domain identifiers. Candidate acceptance records affected placement IDs, transaction and resulting Revision. Later user-sourced layout transactions derive general post-AI and Candidate-object revision events independently of UI stage.

## Grounded explanations

A versioned Metric Explanation Catalog is derived from the platform's scoring and simulation rules. Metric-definition and calculation questions use a deterministic local route. Candidate explanations may report verified operations and recomputed before/after/delta values, but do not invent unverified causal mechanisms. Data completeness (`quality`) and grounding-policy compliance (`studyIntegrity`) are reported separately.

## Assistant behavioral hardening

The formative protocol depends on the assistant behaving predictably, each behavior covered by code and tests:

1. **Explanation routing.** Bare "为什么/为何" questions are answered from the explanation catalog and are never hijacked into metric-definition answers; repeated identical definition questions return a deterministic "same as before" variant (scoped by layout fingerprint) instead of silently duplicating text. Definition+change combinations ("怎么算的，为什么降低了？") are treated as change questions. Definitions match by the actually-hit alias (longest wins, single-character aliases excluded), all composite metrics (overall score, dimensions, openness) have real structural definitions instead of a "no verified definition" fallback, and numbers are formatted with localized units.
2. **Region fidelity.** Unit-type/name/display-code anchors are represented as `spaceUnitReferences`/`referencedDisplayCodes`, never collapsed into a generic region; explicit display codes are never omitted; region-scoped rotates only touch units anchored in or near the named region. Direction anchoring is negation-aware: "正东…而不是东南区域" anchors to east, a negated direction is a forbidden region for the intent validator, and the interpreter prompt states the rule so the provider grounds correctly on the first attempt. Negated metric mentions ("但不要绿化") are likewise never required as goals, overlapping aliases are disambiguated by the longest matched anchor, and "正南方中间区域"-style requests intersect the direction band with the central columns so the evaluated region matches the described one.
3. **Full-canvas grounded search.** Candidate generation enumerates the whole canvas (all legal cells × all available units) up to a bounded pool, pre-ranks heuristically (region goals rank every relocation by proximity to the region; ties break by the interleaved pool index so equal-rank adds and moves share the evaluation budget), then spends a strict evaluation budget that takes the top candidates first and stride-samples the remaining pool so distant-but-effective relocations are never starved, with an early exit once several genuinely distinct eligible alternatives exist. Materialized options are spatially spread within the target region so three options do not cluster in one corner; the recommended option stays the top-ranked plan. Repetition of a prior plan is detected by canonical operation shape and flagged transparently. The environment engine emits a per-cell visibility layer (same 72-ray formula as the visual-permeability indicator), and region-scoped goals always evaluate the region value (indicator goals ground to their raw basis regardless of whether the user phrased the request as 提高 or 优化, with a region-layer-delta fallback for score-basis goals).
4. **Tradeoff transparency.** When a plan genuinely improves the primary goal but drops the overall score beyond the safety margin, it is no longer silently discarded: when no safe plan exists, the best such plans are offered with an explicit per-option cost disclosure ("综合评分预计 −X，功能合理性 −Y"), and the user decides by adopting or not. Only plans that do not improve the primary goal keep the zero-option outcome.
5. **Weak-region priority and transparency.** When the user names no region, the analysis grid is subdivided into the same geometric bands the assistant understands (8 directions + central) and the band where the driving metric currently performs worst becomes a *soft* search bias: enumeration stays global, only the evaluation order changes. The chosen band and the data behind it are stated in the proposal summary and in the zero-option planner outcome; if nothing satisfies the goal, the reply invites the user to name a preferred region. Region-scoped raw metrics (green ratio, sunlight, wind, visual permeability) are evaluated on the region aggregate, not the global value.
6. **Failure and recovery UX.** Semantic-validation failures surface actionable reasons (unknown metric/region, negated region, display code) instead of a bare "please retry"; automatic fallback to the local parser is announced in the timeline. A superseded request fails through the stale path instead of leaving the panel spinning; continuation failures offer "regenerate from the current layout"; candidate-adopt failures offer a retry button; insight-analysis failures are visible instead of silently disappearing; clearing the conversation also clears the pending candidate; stale candidate snapshots are defensively accessed so corrupted local data cannot white-screen the panel.

## Safety

Study APIs require the feature flag, localhost Host, same-origin requests, strict IDs, bounded bodies, and server-generated directories. Reproducibility hashes are SHA-256 digests of canonical baseline and static prompt-template content; raw prompts and secrets are excluded.

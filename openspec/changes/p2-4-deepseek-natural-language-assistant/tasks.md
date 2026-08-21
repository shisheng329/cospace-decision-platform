# Tasks

## P2.4-1: contract and server boundary

- [x] Add domain contracts and strict Zod schemas for request envelopes, semantic context, evidence, capabilities, assumptions, `DecisionIntent`, and three response variants.
- [x] Add the versioned JSON-only prompt with complete examples, forbidden fields, catalog grounding, and minimal-clarification instructions.
- [x] Add the server-only DeepSeek transport with Node fetch, 25-second shared budget, abort, bounded repair retry, and safe error mapping.
- [x] Add request size, same-origin, concurrency, and best-effort in-memory/IP safeguards without claiming production authorization or quota enforcement.
- [x] Add `.env.example` without a key and prove secrets, prompts, user input, and raw model responses do not enter browser bundles or logs.
- [x] Add route and unit tests for prompt, schema, repair, budget, abort, 429, configuration, and data minimization.

## P2.4-2: deterministic planning connection

- [x] Separate `DecisionLanguageInterpreter` from `DeterministicDecisionPlanner` while preserving explicit local basic parsing.
- [x] Build the compact semantic context, `EvidenceCatalog`, and `CapabilityCatalog` from current local facts.
- [x] Validate all evidence, claims, display-code, metric, region, and SpaceUnit references before planning.
- [x] Implement minimal clarification, mode/executable separation, locally reused planning CTA, protected placements, and default score-degradation assumptions.
- [x] Add session-only destructive-intent provenance and six-exchange bounded conversation rules.
- [x] Recheck project, Design, revision, fingerprint, and request ID after interpretation and discard stale responses.
- [x] Prove identical normalized intent and `DecisionContext` produce identical Proposals.

## P2.4-3: Studio conversation experience

- [x] Render answer, clarification, non-executable intent, Candidate, failure, retry, cancel, and explicit basic-parser states without duplicate messages.
- [x] Add the compact remote-AI data explanation and product-safe unavailable wording.
- [x] Add locally generated dynamic examples and natural-language placeholder; example selection fills but does not submit.
- [x] Answer capability questions from the local catalog and expose unsupported geometry/form boundaries.
- [x] Add component and same-origin mocked E2E coverage for conversational interpretation, CTA planning, stale results, destructive confirmation, network boundaries, and Console/page errors.

## P2.4-4: verification and manual gate

- [ ] Run Node 22.23.1 typecheck, lint, unit, component, Fallow, E2E, independent build, strict OpenSpec validation, and diff/status checks.
- [ ] Create complete local implementation commits without archiving, pushing, opening a PR, or starting P3/P4.
- [x] If a local ignored key exists, run the bounded real-model acceptance matrix; otherwise ask the user to configure `.env.local` without sharing the key.
- [x] Record `P2.4 Human Acceptance: PASSED` after the user's explicit approval; keep this Change unarchived as instructed.

## P2.4-5: generalized grounding and Candidate planning

- [x] Build the project-derived `MetricCatalog`, objective semantics, composite dependency graph, Evidence mapping, operation sensitivity, and explicit metric-anchor validation.
- [x] Ground semantic intents into primary/secondary goals, constraints, protected objects, operation preferences, and assumptions without metric-specific Planner branches.
- [x] Add feasibility analysis and deterministic Add, Relocation, Rotation, ExplicitRemoval, and bounded two-step Combined strategies.
- [x] Add one-to-two-operation `CandidateOption` plans, goal satisfaction, deterministic ranking, legacy Candidate normalization, and atomic option acceptance while keeping `operationStatuses` authoritative.
- [x] Include scoring, simulation, and metric-catalog revisions in planning and CTA stale boundaries.
- [x] Cover public-space, greenery, sunlight, wind, visibility, composite dimensions, multi-goal priority, refinement, infeasible operations, protected objects, and capability translation through one architecture.

## P2.4-6: provider-independent conversational Agent

- [x] Add replaceable provider contracts, a provider registry and capabilities, a generic OpenAI-compatible adapter, a DeepSeek preset, and server-only `DECISION_ASSISTANT_*` configuration with legacy key compatibility.
- [x] Add local fast-path routing and a Conversation Orchestrator for capability, analysis, explanation, planning, refinement, clarification answers, confirmation, cancellation, general, and unsupported turns.
- [x] Add a formal deterministic `DecisionResponseComposer` boundary and keep exact facts and Candidate decisions local.
- [x] Replace the split Assistant UI with one bounded Conversation Timeline, one header, sticky composer, two local examples, Candidate-option references, controlled auto-scroll, and a new-message affordance.
- [x] Restore an active persisted Candidate into a new session through a synthetic `resumed-candidate` entry without fabricating chat history.
- [x] Allow ordinary questions during active Candidate review and replace an active Candidate only after a complete valid replacement can be persisted coherently.
- [x] Add unit, component, route, and E2E coverage for provider switching, routing, timeline behavior, refresh recovery, stale CTAs, active-Candidate questions, CandidateOption terminal state, and all final regression fixtures.

## P2.4-7: runtime and iterative recommendation convergence

- [x] Separate viewport-relative and cardinal directions, add local explicit spatial anchors, stable region reference cells, four-angle conversion tests, and a production Viewport compass.
- [x] Replace prose-driven planning CTAs with grounded `PlanningContinuation`, feasibility and planning-coverage checks without silently promoting analyze-only primary goals.
- [x] Clear the composer on send, retain only an explicit retry/basic-parser snapshot, and guard every request ID against late or duplicate terminal timeline entries.
- [x] Add bounded provider failure taxonomy and development diagnostics without logging prompts, user input, raw responses, or secrets.
- [x] Deduplicate transaction and Insight follow-up prompts by `triggerTransactionId` and share the two-row composer prompt budget.
- [x] Make Candidate options combinable by default, preserve only semantic alternative groups, and accept one option atomically without terminating unrelated options.
- [x] Persist comparison freshness, revalidate and rerank remaining options after acceptance, and recover or retry stale evaluation after refresh with CAS guards.
- [ ] Verify the final real-provider conversation matrix and iterative A → remaining options → C workflow in Node 22 without archiving this Change.

## P2.4-8: provider recovery and viewport runtime stabilization

- [x] Give each user turn a stable identity across remote retry and one-request local fallback without duplicating the user message.
- [x] Remove the long-lived basic mode and return every new user turn to the configured model provider.
- [x] Guard superseded, aborted, stale, and recovered request lifecycles so each request ID produces at most one terminal presentation.
- [x] Distinguish CoSpace-local and upstream-provider rate limiting and add bounded development diagnostics for route and provider attempts.
- [x] Move the existing 2D product compass into a Viewport-owned bottom-right safe overlay and hide it from unsupported free-camera modes.
- [x] Add unit, component, route, and E2E regressions for fallback continuity, duplicate prevention, late request results, rate-limit provenance, and compact viewport geometry.
- [x] Complete the real-provider 12-turn stability matrix and preserve the evidence outside Git.

## P2.4-9: runtime classification and multi-goal integrity

- [x] Make `DecisionAssistantRuntimeError` the sole stage/code/recovery authority and retain `failureKind` only as a derived compatibility projection.
- [x] Separate transport, decode, provider schema, semantic, context, fingerprint, grounding, feasibility, planning, Candidate materialization, Candidate persistence, stale, and unknown failures with safe diagnostics.
- [x] Preserve every explicit goal through stable identity, planning coverage, Candidate satisfaction, compact UI presentation, persistence, and remaining-option refresh.
- [x] Normalize legacy snapshots without inventing historical goals and cover populated, non-finite, and orphan-reference data boundaries.
- [ ] Complete Node 22 quality, E2E, build, populated/legacy browser, multi-goal, recovery, no-safe-candidate, and real-provider acceptance without archiving this Change.

## P2.4-10: stability closure

- [x] Replace the recovery-only proposal shortcut with a shared local language interpreter that returns answer, clarification, or intent; only intent enters the deterministic planning chain.
- [x] Separate request validation, response decoding, response-contract, provider-schema, semantic-validation, and transport failures while retaining rate-limit and retry metadata.
- [x] Store runtime failures in a bounded registry keyed by scope and operation identity so Assistant, continuation, Candidate creation/replacement/acceptance, and refresh failures cannot overwrite one another.
- [x] Canonicalize only set-like fingerprint inputs by complete business records while preserving goal, operation, conversation, and other semantic sequences.
- [x] Require Node 22.23.1 and mutually exclusive access to the shared `.next` directory through the repository npm launcher, with canonical repository keys and owner-only lock release.
- [ ] Re-run all Node 22 automated gates, guarded dev/build concurrency checks, browser recovery and multi-goal acceptance, and any available real-provider checks before marking the automated closure complete.
- [x] Record `P2.4 Human Acceptance: PASSED` after the user's explicit approval.

## P2.4-11: active Candidate planning-conflict gate

- [x] Lock all Candidate mutation and remaining-option refresh paths from Assistant submission until an ordinary result, explicit cancellation, or confirmed replacement resolves the gate.
- [x] Stage only an immutable normalized Proposal snapshot; keep the old Candidate and Ghost read-only and do not materialize the new Candidate before confirmation.
- [x] Replace through Candidate/WorkingRevision/context CAS in one repository envelope without changing layout history, versions, allocator state, or terminal-status authority.
- [x] Clear the session gate across conversation, project/design, refresh, restoration, and stale operation lifecycles, and cover Store/action and component behavior.
- [x] Keep full new/refine/continue/cancel, WorkingMemory, and GoalSet lifecycle work deferred to P2.4.1 Project-Agnostic Agent Core.
- [x] Re-run the complete Node 22 automated and browser acceptance gates; `P2.4 Human Acceptance: PASSED` is now recorded.

## P2.4-12: infeasible continuation stability patch

- [x] Preserve the validated Provider response while adding deterministic `planner_outcome` provenance to bounded session conversation and timeline for zero-safe-Candidate results.
- [x] Serialize planner outcomes explicitly as CoSpace local computation, exclude session-only Provider metadata from prompts, and keep conversation persistence deferred.
- [x] Add bounded structured schema diagnostics for initial and repair attempts with sensitive field-name filtering and no field values, prompts, contexts, messages, raw responses, or secrets.
- [x] Cover infeasible follow-up, revised executable goal, strict diagnostic safety, and clean post-refresh session behavior in Unit, Component, and E2E tests.
- [x] Re-run Node 22.23.1 typecheck, runtime guard, Unit, Component, quality, Fallow, strict OpenSpec, full E2E, diff checks, and independent build.
- [x] Record `P2.4 Human Acceptance: PASSED` after the user's explicit approval.

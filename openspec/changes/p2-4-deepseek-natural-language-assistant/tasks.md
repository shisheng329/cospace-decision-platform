# Tasks

## P2.4-1: contract and server boundary

- [x] Add domain contracts and strict Zod schemas for request envelopes, semantic context, evidence, capabilities, assumptions, `DecisionIntent`, and three response variants.
- [x] Add the versioned JSON-only prompt with complete examples, forbidden fields, catalog grounding, and minimal-clarification instructions.
- [x] Add the server-only DeepSeek transport with Node fetch, 25-second shared budget, abort, bounded repair retry, and safe error mapping.
- [x] Add request size, same-origin, concurrency, and best-effort in-memory/IP safeguards without claiming production authorization or quota enforcement.
- [x] Add `.env.example` without a key and prove secrets, prompts, user input, and raw model responses do not enter browser bundles or logs.
- [x] Add route and unit tests for prompt, schema, repair, budget, abort, 429, configuration, and data minimization.

## P2.4-2: deterministic planning connection

- [ ] Separate `DecisionLanguageInterpreter` from `DeterministicDecisionPlanner` while preserving explicit local basic parsing.
- [ ] Build the compact semantic context, `EvidenceCatalog`, and `CapabilityCatalog` from current local facts.
- [ ] Validate all evidence, claims, display-code, metric, region, and SpaceUnit references before planning.
- [ ] Implement minimal clarification, mode/executable separation, locally reused planning CTA, protected placements, and default score-degradation assumptions.
- [ ] Add session-only destructive-intent provenance and six-exchange bounded conversation rules.
- [ ] Recheck project, Design, revision, fingerprint, and request ID after interpretation and discard stale responses.
- [ ] Prove identical normalized intent and `DecisionContext` produce identical Proposals.

## P2.4-3: Studio conversation experience

- [ ] Render answer, clarification, non-executable intent, Candidate, failure, retry, cancel, and explicit basic-parser states without duplicate messages.
- [ ] Add the compact remote-AI data explanation and product-safe unavailable wording.
- [ ] Add locally generated dynamic examples and natural-language placeholder; example selection fills but does not submit.
- [ ] Answer capability questions from the local catalog and expose unsupported geometry/form boundaries.
- [ ] Add component and same-origin mocked E2E coverage for conversational interpretation, CTA planning, stale results, destructive confirmation, network boundaries, and Console/page errors.

## P2.4-4: verification and manual gate

- [ ] Run Node 22.23.1 typecheck, lint, unit, component, Fallow, E2E, independent build, strict OpenSpec validation, and diff/status checks.
- [ ] Create the three planned local implementation commits without archiving, pushing, opening a PR, or starting P3/P4.
- [ ] If a local ignored key exists, run the bounded real-model acceptance matrix; otherwise ask the user to configure `.env.local` without sharing the key.
- [ ] Complete P2.4 manual acceptance only after the user explicitly says `P2.4人工验收通过，可以归档OpenSpec`.

# Studio Stabilization Delta

## ADDED Requirements

### Requirement: The Assistant supports bounded natural conversation states

The Studio Assistant SHALL distinguish answers, clarifications, interpreted non-executable goals, executable Candidate review, temporary failure, retry, cancel, and explicit basic parsing. It SHALL retain at most six complete user-to-assistant exchanges in session memory and SHALL NOT persist the conversation as Design data.

#### Scenario: A non-executable goal is understood

- **WHEN** the Assistant validates a plannable intent whose `executableRequested` is false
- **THEN** it explains the interpretation and assumptions
- **AND** offers one action that reuses the validated intent locally to generate a Candidate.

#### Scenario: The project context changes

- **WHEN** the user changes project or Design, clears conversation, or cancels a destructive clarification
- **THEN** conversation referents, retained planning intent, and destructive-intent session state are cleared.

### Requirement: Natural-language data flow is disclosed compactly

The Assistant SHALL tell users that natural-language requirements are sent to an AI service for semantic understanding, that only the necessary design summary is sent, and that spatial calculation and final layout modification remain inside CoSpace.

#### Scenario: A user inspects the Assistant

- **WHEN** the natural-language mode is available
- **THEN** a compact information affordance exposes the data-flow statement
- **AND** the interface does not expose API keys, server configuration names, prompts, or raw model responses.

### Requirement: Examples and capability answers reflect current local capability

Example prompts SHALL be generated locally and deterministically from current selection, evaluation, analysis, and available capabilities. Capability answers SHALL be restricted to the current `CapabilityCatalog` and SHALL identify unsupported geometry or form-generation work.

#### Scenario: The user opens the Assistant with A3 selected

- **WHEN** A3 is a valid current selection
- **THEN** at least one local example may ask about or adjust A3
- **AND** selecting the example fills the input without sending a request.

#### Scenario: The user asks what the Assistant can do

- **WHEN** the user asks for available capabilities
- **THEN** the answer covers only supported analysis, scoring explanation, natural-language goals, Candidate operations, constraints, and user confirmation
- **AND** it does not claim unsupported geometry generation.

### Requirement: Browser traffic remains same-origin

The browser SHALL call only the CoSpace decision-assistant route. DeepSeek credentials and model traffic SHALL remain server-side, and automated browser tests SHALL mock the same-origin route rather than contact the live model.

#### Scenario: A browser request is generated

- **WHEN** Studio submits natural-language input
- **THEN** no browser request is sent directly to `api.deepseek.com`
- **AND** Console, page errors, and unexpected network requests remain absent in the mocked E2E path.

### Requirement: The Assistant is one continuous Conversation Timeline

The Studio SHALL render one `智能助手` header, a chronological scrollable Conversation Timeline, and a sticky composer. Replies, goal understanding, feasibility, clarification, Insights, Candidate option references, completion, and errors SHALL appear in that timeline rather than separate result regions.

#### Scenario: A user sends a message

- **WHEN** the user submits a turn
- **THEN** the user message appears immediately in chronological order
- **AND** the Assistant response follows it without duplicating the module title or result.

#### Scenario: A Candidate option is shown

- **WHEN** planning creates one or more Candidate options
- **THEN** the timeline renders Candidate cards by Candidate and option reference
- **AND** Candidate repository state remains the sole formal authority.

### Requirement: Conversation recovery does not fabricate history

Conversation SHALL remain session-only and bounded to 100 visible entries. A persisted active Candidate SHALL remain reachable after refresh even though prior chat text is not restored.

#### Scenario: Studio reloads with an active Candidate

- **WHEN** the new session timeline is empty and an active Candidate exists
- **THEN** Studio adds a non-persisted resumed-Candidate message and renders the current options
- **AND** it does not recreate historical user or Assistant text.

### Requirement: Composer and examples preserve workspace usability

The composer SHALL remain sticky at the bottom, preserve native text selection, and show at most two locally generated example prompts. New messages SHALL auto-scroll only while the user is already near the bottom.

#### Scenario: The user reads older messages

- **WHEN** a new response arrives while the user has scrolled upward
- **THEN** the timeline does not force the viewport to the bottom
- **AND** a lightweight new-message control is offered.

### Requirement: The product compass occupies a Viewport-owned safe overlay

The 2D Viewport SHALL render its existing north indicator in a semantic bottom-right overlay stack that is independent of pan and zoom and does not compete with the Studio toolbar or left-side analysis controls.

#### Scenario: The Studio uses a compact viewport

- **WHEN** the viewport is displayed at 1280 by 620
- **THEN** the compass remains visible inside the Viewport bottom-right region without covering the scrollbar or bottom guidance
- **AND** free-camera 3D modes do not present the fixed 2D compass as a camera-relative direction control.

# Delta: Assistant change answers, units, and planning outcomes

## ADDED Requirements

### Requirement: Session-grounded layout-change answers

The Assistant SHALL answer questions about the most recent committed layout change from a session-only change record containing the relevant before, after, and delta values. It SHALL NOT invent a previous value when no such record exists.

#### Scenario: A recorded metric changed

- **WHEN** the user asks how much a named metric changed after the most recent committed layout operation
- **THEN** the Assistant reports the recorded before, after, and delta values for that metric
- **AND** identifies the operation using the locally recorded operation label

#### Scenario: No previous-change snapshot exists

- **WHEN** the user asks how much a metric changed but the current session has no layout-change record
- **THEN** the Assistant explains that the previous value is unavailable
- **AND** does not infer a delta from the current value alone

#### Scenario: A Candidate option is queried

- **WHEN** the user asks how much a named metric changes in a specific active Candidate option
- **THEN** the Assistant answers from that option's computed goal-satisfaction observations
- **AND** does not request another Provider interpretation for the calculation

### Requirement: Canonical metric display units

The Assistant SHALL present score-backed visual-permeability observations on the official 0–100 score scale using `分`, while greenery-ratio observations SHALL remain percentages. Evidence and Candidate presentation SHALL use the same display policy.

#### Scenario: Visual-permeability change is displayed

- **WHEN** a Candidate or layout-change answer includes visual-permeability before and after values
- **THEN** the values and delta are displayed on the 0–100 score scale using `分`
- **AND** the same answer does not present the raw 0–1 ratio as a percentage

#### Scenario: Greenery ratio is displayed

- **WHEN** a Candidate or answer includes a greenery-ratio observation
- **THEN** the value remains displayed as a percentage

### Requirement: Planning attempts have an explicit terminal outcome

The Assistant SHALL finish every planning attempt with executable Candidate options or a concrete local explanation. A non-actionable intent or zero-operation Proposal SHALL NOT end with only a Provider acknowledgement.

#### Scenario: Preparation is not actionable

- **WHEN** the Provider returns a valid intent but deterministic preparation determines that it is not actionable
- **THEN** the Assistant presents the concrete feasibility reason and an available next step
- **AND** does not create a Candidate or RuntimeError for that domain result

#### Scenario: Planner returns no operations

- **WHEN** deterministic planning completes with zero legal operations
- **THEN** the Assistant records and presents a planner-outcome summary
- **AND** preserves that summary as session conversation provenance for a following question

### Requirement: Provider recovery remains explicit

Recoverable Remote Provider failures SHALL surface recovery actions without automatically running the local parser. Retry SHALL use the Remote Provider, while the basic parser SHALL run only after the user explicitly selects it for the failed Turn.

#### Scenario: Remote interpretation fails recoverably

- **WHEN** a Remote Provider request fails with a recoverable transport, response, schema, or semantic error
- **THEN** the Assistant displays Retry and `使用基础解析` when allowed by the recovery policy
- **AND** does not automatically invoke the local parser

#### Scenario: User selects the basic parser

- **WHEN** the user selects `使用基础解析` for a failed Turn
- **THEN** local recovery keeps the original Turn identity and creates a new request identity
- **AND** does not add a duplicate user message or make another Remote route request
- **AND** the next ordinary Turn uses the configured Remote Provider

#### Scenario: A request is aborted or superseded

- **WHEN** a Remote request is aborted or superseded by a newer request
- **THEN** its late completion does not create a failure presentation or invoke local recovery

### Requirement: Bounded Provider claim normalization

The Assistant SHALL normalize only the documented aliases for Provider `claimType` values before strict validation. Unknown values SHALL remain invalid and SHALL use the existing repair or failure path.

#### Scenario: A known claim alias is returned

- **WHEN** the Provider returns a documented alias such as `support` for `supports`
- **THEN** the Assistant normalizes it to the canonical enum value before validation

#### Scenario: An unknown claim type is returned

- **WHEN** the Provider returns an undocumented `claimType`
- **THEN** strict validation rejects it
- **AND** the schema is not widened to accept arbitrary values

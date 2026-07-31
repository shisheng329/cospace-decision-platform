# Platform Foundation Specification

## Purpose

定义 CoSpace Prototype 0.1 的平台边界、数据真实性和验证要求，使后续 AI 实现具有可检查的共同上下文。
## Requirements
### Requirement: Project-centered modular architecture

系统 MUST 以 Project 作为跨页面与核心逻辑的聚合对象，并保持 domain、repository、engine、feature 与 route 的职责分离。

#### Scenario: Studio evaluates a placement

- **WHEN** 用户在 Studio 尝试摆放 SpaceUnit
- **THEN** 页面通过 geometry engine 获得放置结果
- **AND** 不在 React 组件中复制几何校验规则

### Requirement: Transparent mixed data

系统 MUST 将 DTwin 模板标识为 mixed research-data，并在评分或模拟仍为 mock 时清楚展示其限制。

#### Scenario: User opens the 3D view

- **WHEN** 已放置单元有可用 GLB 资产
- **THEN** 3D 视图渲染该资产或安全回退
- **AND** 仍说明环境分析与评分是 mock

### Requirement: Controlled changes

系统 MUST 为新功能、明显行为变更和跨层重构维护 OpenSpec change；变更须在实现前描述范围、非目标和验证方式。

#### Scenario: A new feature is proposed

- **WHEN** 产品负责人提出未实现能力
- **THEN** 先在 openspec/changes/ 创建变更规格和任务
- **AND** 通过适用质量门后才归档该变更

### Requirement: Transactional layout operations

The system SHALL represent add, move, rotate, and remove as typed layout
operations and SHALL commit a multi-operation transaction atomically.

#### Scenario: A transaction contains an invalid operation

- **WHEN** any operation fails validation
- **THEN** no operation from that transaction modifies the working layout
- **AND** no undo entry is created

#### Scenario: A batch is undone

- **WHEN** a committed transaction contains multiple operations
- **THEN** one undo restores the complete layout that existed before the batch

### Requirement: Safe placement constraints

The system SHALL enforce locked placement constraints and SHALL apply placement
count limits only to operations that increase placement count.

#### Scenario: Moving at the placement limit

- **WHEN** a layout already contains `maxPlacedUnits`
- **AND** an unlocked existing placement is moved or rotated legally
- **THEN** the operation succeeds without a count-limit error

#### Scenario: Editing a locked placement

- **WHEN** a locked placement is moved, rotated, or removed
- **THEN** the operation is rejected and the layout remains unchanged

### Requirement: Single Studio shortcut owner

The system SHALL register one global Studio shortcut listener and SHALL ignore
keyboard commands originating from editable controls.

#### Scenario: User presses a destructive shortcut

- **WHEN** the user presses Delete or R outside an editable control
- **THEN** the corresponding operation executes exactly once

### Requirement: Versioned local designs

The system SHALL persist Design metadata and immutable DesignVersion records in a
validated v1 envelope.

#### Scenario: Saving an existing design

- **WHEN** the user saves a working layout for an existing design
- **THEN** a child version with the next version number is created
- **AND** previous versions remain unchanged

#### Scenario: Restoring a historical version

- **WHEN** the user restores an older version
- **THEN** a new version with source `restore` is created
- **AND** the restored historical record remains unchanged

### Requirement: Non-destructive legacy migration

The system SHALL migrate valid v0 local designs item by item and SHALL never
modify or delete the v0 storage key.

#### Scenario: Legacy storage contains malformed records

- **WHEN** the v0 array contains both valid and invalid entries
- **THEN** valid entries are migrated into v1
- **AND** invalid entries are reported and skipped
- **AND** the original v0 value remains unchanged

#### Scenario: V1 persistence fails

- **WHEN** writing the migrated v1 envelope throws
- **THEN** the v0 value remains available
- **AND** later migration attempts can retry safely

### Requirement: Reviewable candidate layouts

The system SHALL keep candidate operations separate from the working layout until
the user explicitly accepts them.

#### Scenario: Accepting one candidate operation

- **WHEN** the user accepts one operation
- **THEN** that operation is revalidated and committed
- **AND** remaining operations are revalidated against the new working layout

#### Scenario: Accepting all candidate operations

- **WHEN** all remaining operations are valid
- **THEN** they are committed as one transaction
- **AND** one undo reverts all accepted operations

#### Scenario: Rejecting a candidate

- **WHEN** the user rejects or exits candidate preview
- **THEN** the working layout is not modified

### Requirement: Refresh-safe editor state

The system SHALL restore version metadata and active candidate review state after
a browser refresh.

#### Scenario: Refresh during candidate review

- **WHEN** the user refreshes the Studio while a candidate is pending
- **THEN** the same candidate, operation states, and base revision are restored
- **AND** stale candidates are visibly blocked from acceptance

### Requirement: Single primary 2D analysis layer

The Studio SHALL allow at most one primary analysis layer among Off, green ratio, sunlight, wind, and visibility. Grid, SpaceUnit outlines/names, selection, and candidate feedback SHALL remain independent auxiliary displays.

#### Scenario: Analysis overlay readability

- **WHEN** a primary analysis layer is active
- **THEN** SpaceUnit fills do not obscure the analysis
- **AND** SpaceUnit outlines and names remain readable above the analysis overlay
- **AND** the interface shows a legend, range, unit, opacity, provenance, precision, and applicable loading/empty/error state

#### Scenario: Wind vector display

- **WHEN** wind is the active primary layer
- **THEN** the viewport shows direction arrows and magnitude
- **AND** arrows are sampled densely enough to explain the field without severe overlap

### Requirement: User-controlled 2D visibility probe

The Studio SHALL create visibility spatial analysis only from an explicit user `VisibilityProbe`. A probe SHALL include `eyeHeightM`, `headingDeg`, `horizontalFovDeg`, and `maxDistanceM`, use the shared P1 coordinate convention, and be editable and removable.

#### Scenario: Create and confirm a probe

- **WHEN** the user activates visibility without an existing probe
- **THEN** the Studio enters 2D probe placement mode
- **AND** accepts only a legal grid position
- **AND** lets the user set heading and inspect all numeric parameters before confirmation

#### Scenario: Inspect probe visibility

- **WHEN** the user confirms a legal probe
- **THEN** the 2D viewport shows a divergent fan with visible, partially visible, and blocked classifications
- **AND** identifies the dominant blocking SpaceUnit when one exists
- **AND** labels the result as simplified envelope-level heuristic analysis

#### Scenario: No premature 3D capability

- **WHEN** the user inspects a P1 probe
- **THEN** Studio does not automatically enter 3D
- **AND** any 3D-viewpoint entry is visibly disabled until P4

## platform_v2 Evaluation Requirements

## Requirement: Authoritative platform v2 configuration

The runtime SHALL use generated configuration derived from the confirmed
2026-07-30 workbook. It SHALL expose five dimensions, twelve unique formula
identifiers, typed parameters, and an import manifest containing the source
hash. The browser SHALL NOT parse XLSX.

## Requirement: Complete and explainable evaluation

Each indicator SHALL return status, score or null, raw value/unit, weights,
inputs, breakdown, warnings, formula id, and `platform_v2` version. Overall
score SHALL be null unless every required indicator is complete or estimated.

## Requirement: Shared resolved layout

All calculators SHALL consume the same evaluation context. SpaceUnits SHALL be
expanded into individual BaseUnit instances with parent and local rotations.
Unique occupied cells SHALL determine occupied area; BaseUnit instances SHALL
determine floor, green, public, demand, service, form, and culture quantities.

## Requirement: Shared environmental values

Greenery and sunlight spatial layers SHALL expose scalar-grid results derived from the same deterministic values used by S41 and S42. Wind SHALL expose vector-grid results whose magnitude is derived from the S43 calculation and whose direction is explicit. The existing S44 visual-permeability result SHALL remain a site-level score and SHALL NOT be presented as a user-defined viewpoint analysis.

Public-space and circulation SHALL remain score-only and SHALL NOT expose fabricated spatial matrices. Sunlight, wind, and visibility-probe results SHALL be visibly labelled with their provenance and simplified precision.

### Scenario: Deterministic environmental recomputation

- **WHEN** the same project and layout are evaluated repeatedly
- **THEN** scalar and vector spatial results are identical
- **AND** a meaningful layout change changes affected spatial values

### Scenario: Score-only dimensions

- **WHEN** the user opens the analysis layer panel
- **THEN** public-space and circulation explain that only an overall score is available
- **AND** neither can be activated as a spatial layer

## Requirement: Legacy safety

Legacy mock results SHALL be labelled legacy/mock and SHALL NOT be presented as
current official scores. Missing data SHALL NOT be replaced by placeholder
scores or normalized away.

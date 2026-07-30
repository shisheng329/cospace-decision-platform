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

Greenery, sunlight, wind, and visibility layers SHALL be derived from the same
values used by S41-S44. Public-space and circulation SHALL remain score-only.
Sunlight and wind SHALL be visibly marked as estimated.

## Requirement: Legacy safety

Legacy mock results SHALL be labelled legacy/mock and SHALL NOT be presented as
current official scores. Missing data SHALL NOT be replaced by placeholder
scores or normalized away.

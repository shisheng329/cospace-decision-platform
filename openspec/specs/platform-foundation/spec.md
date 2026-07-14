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
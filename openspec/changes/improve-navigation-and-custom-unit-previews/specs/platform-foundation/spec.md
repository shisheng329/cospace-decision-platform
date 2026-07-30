# Platform Foundation Delta

## ADDED Requirements

### Requirement: Responsive project navigation

系统 MUST 在项目路由切换开始时立即显示可见反馈，并避免把非当前视图所需的 Three.js 代码同步加入首屏。

#### Scenario: User opens a project module

- **WHEN** 用户点击全局或项目内部导航
- **THEN** 当前目标立即显示 pending 或 loading 状态
- **AND** 2D 或列表首屏无需等待 3D 预览模块完成加载

### Requirement: Generated custom SpaceUnit preview

系统 MUST 为 Unit Builder 新保存的自定义 SpaceUnit 生成与其 Base Unit composition 一致的轴测预览，并在生成失败时安全回退。

#### Scenario: User saves a composition

- **WHEN** 当前 composition 包含有效 Base Unit 且模型已加载
- **THEN** 系统生成固定白底轴测 WebP 并写入 `previewImage`
- **AND** Studio、空间单元管理和详情使用同一预览
- **AND** 截图不修改模型的位置、比例、材质或原点

#### Scenario: Preview capture fails

- **WHEN** 模型加载、截图编码或存储大小检查失败
- **THEN** composition 仍正常保存
- **AND** 使用第一个 Base Unit 图片作为明确的备用预览

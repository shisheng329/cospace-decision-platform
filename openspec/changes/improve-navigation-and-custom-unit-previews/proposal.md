# Proposal: improve navigation and custom unit previews

## Why

项目子路由在本地开发模式首次编译时存在明显等待，同时 Three.js 被静态打入 Studio、Unit Builder 和空间单元页面首屏。Unit Builder 保存自定义 SpaceUnit 时还固定使用第一个 Base Unit 的预览图，导致缩略图与实际组合不一致。

## What Changes

- 本地 CoSpace 开发脚本默认使用 Turbopack，并保留 Webpack 回退脚本。
- 为路由跳转增加即时进度反馈和 loading boundary。
- 将 Three.js 预览改为按需加载，保持现有路由和 2D/3D 工作流。
- Unit Builder 保存时从当前组合场景生成固定白底轴测 WebP 预览，并保存到现有 SpaceUnit `previewImage` 字段。

## Non-goals

- 不修改 GLB、评分公式、碰撞算法、真实数据 JSON、路由结构或页面视觉架构。
- 不引入后端、IndexedDB 或新的第三方依赖。
- 不批量重建历史自定义单元预览；历史单元在下次保存时更新。

## Data Truthfulness

生成图片只表示用户在 Unit Builder 中组合的 Base Unit 模型，不代表真实评分、环境分析或仿真结果。

## Acceptance

- 点击导航后立即出现可见反馈，项目动态路由具备 loading UI。
- Studio 2D、空间单元页和 Unit Builder 首屏不再同步加载完整 Three.js 模块。
- 新保存的自定义 SpaceUnit 在列表、Studio 和详情中显示与组合一致的白底轴测图，刷新后仍保留。
- 截图失败不会丢失组合数据，并明确使用备用图片。

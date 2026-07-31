# CoSpace Decision Platform 项目上下文

> 用途：让新的 Codex 聊天或新的开发者快速理解项目背景、边界、当前状态和后续开发原则。

## 1. 项目基本信息

- 项目名称：CoSpace Decision Platform Prototype 0.1
- 当前目录：`E:\vscodeprojects\20260529-cospace-decision-platform`
- 项目定位：参与式空间决策平台的前端原型。
- 当前阶段：Prototype 0.1，主要验证信息架构、页面结构、Studio 交互、空间单元摆放、混合数据展示、mock 评分和 mock 模拟反馈。
- 内置示例：DTwin Student Community 是第一个内置 mixed research-data 模板，不是平台唯一支持场景。

## 2. 项目目标

CoSpace Decision Platform 的目标是提供一个可配置的线上空间决策平台，让不同参与者可以基于项目模板、场地网格和空间单元，共同创建、摆放、保存和比较空间方案。

当前 Prototype 0.1 的目标不是接入真实后端或真实仿真，而是先建立清晰、可维护、可继续扩展的前端项目骨架。

## 3. 使用场景

- 创建空间决策项目。
- 从模板库选择项目模板。
- 配置或查看项目场地、网格和空间单元。
- 在 Studio 中摆放 `SpaceUnit`。
- 查看 mock 评分结果。
- 查看 mock 模拟图层反馈。
- 将方案保存到浏览器 `localStorage`。
- 在方案库中查看已保存方案。

## 4. 核心用户

- 学生
- 设计师
- 管理者
- 公众参与者
- 其他参与角色

这些角色目前体现在 `ParticipantRole`、方案保存表单和 mock 项目参与配置中。

## 5. 当前主要功能逻辑

- 项目以 `Project` 为核心抽象。
- `ProjectTemplate` 用于承载和复制项目模板。
- `BaseUnit` 是基础空间单元，`SpaceUnit` 可以由一个或多个 `BaseUnit` 组合而来。
- Studio 中用户摆放的是 `SpaceUnit`，不是 `BaseUnit`。
- `geometry-engine` 负责放置校验，包括越界、阻塞格、碰撞和项目最大数量限制。
- `simulation-engine` 负责生成 mock 模拟图层结果。
- `scoring-engine` 负责生成 mock 评分结果。
- repositories/json 读取内置 JSON 项目数据。
- repositories/local-storage 保存和读取浏览器本地方案与 Unit Builder 草稿。
- UI 组件只消费数据和引擎结果，不应把评分或模拟算法硬写在页面组件里。

## 6. 页面结构

当前主要路由包括：

- `/`：平台首页。
- `/templates`：模板库。
- `/projects`：项目列表。
- `/projects/new`：项目创建向导占位。
- `/projects/[projectId]`：项目首页。
- `/projects/[projectId]/studio`：共创工作台。
- `/projects/[projectId]/units`：空间单元管理。
- `/projects/[projectId]/builder`：Unit Builder 占位。
- `/projects/[projectId]/rules`：评分规则页。
- `/projects/[projectId]/sim`：模拟规则页。
- `/projects/[projectId]/gallery`：方案库。
- `/projects/[projectId]/members`：成员与邀请占位。
- `/projects/[projectId]/settings`：项目设置占位。
- `/design/[designId]`：方案详情页。
- `/docs`：文档入口。

## 7. 关键概念与数据结构

主要类型定义在 `domain/types.ts`。

- `Project`：平台核心对象，包含场地、网格、空间单元、评分规则、模拟规则、参与配置和方案。
- `ProjectTemplate`：项目模板元信息。
- `SiteConfig`：场地配置。
- `GridConfig`：网格配置，包含行列、格子尺寸、允许格和阻塞格。
- `BaseUnit`：基础单元。
- `SpaceUnit`：Studio 中可放置的空间单元。
- `PlacedSpaceUnit`：已经放置在网格上的空间单元实例。
- `DesignLayout`：用户保存的方案。
- `ScoringRuleSet`：评分规则集。
- `SimulationRuleSet`：模拟规则集。
- `SimulationLayer`：模拟图层。

## 8. 已确定的设计规则

- UI 方向是轻量、干净、dashboard-like，适合反复进行设计评审和空间决策。
- Studio 是工具界面，不做营销式 hero。
- Studio 当前采用三栏工作台布局：左侧 SpaceUnit 库，中间 viewport，右侧评分面板。
- 评分和模拟逻辑必须放在 `engines/`，不要硬写进 React 组件。
- mock 数据必须用 `mock: true` 或可见标签明确标记。
- Studio 默认打开 2D 网格模式。
- 3D 视图可渲染导入 GLB 模型并在加载失败时回退；它不是高精度三维场景，也不代表真实仿真。
- SpaceUnit 旋转和视图旋转必须分离。
- 右键菜单不能直接旋转视图。
- 保存方案必须填写昵称，角色可选但推荐填写。

## 9. 当前技术栈

- Next.js
- React
- TypeScript
- Tailwind CSS
- Zustand
- Recharts
- lucide-react
- Three.js GLB 模型预览
- JSON mixed research-data 与 mock 规则数据
- localStorage
- npm

## 10. 重要文件和目录

- `app/`：Next.js App Router 路由入口。
- `features/`：页面级功能模块，如 Home、Projects、Studio、Gallery、Unit Builder。
- `domain/`：核心 TypeScript 类型。
- `data/templates/`：内置 mock 模板数据。
- `repositories/`：数据访问层，包括 JSON mock 数据和 localStorage。
- `engines/`：核心逻辑层，包括 geometry、formula、scoring、simulation。
- `components/`：共享布局和 UI 组件。
- `docs/`：设计系统、交互说明、部署说明。
- `public/placeholders/`：占位图形资源。
- tests/：Vitest 单元测试和 DTwin 资产完整性测试。
- docs/data-import.md：真实数据导入边界说明；openspec/ 保存平台基线和后续变更规格。

## 11. 用户已经明确提出过的关键需求

- 代码要干净、逻辑紧密。
- 不要为了实现某个功能，强行把其他功能的代码变得奇怪。
- 需要审查是否存在“垃圾代码”。
- 当前任务是整理项目上下文、需求、开发状态和后续计划，方便新的 Codex 聊天继续开发。
- 文档应使用中文，技术名词可以保留英文。
- 不删除现有代码文件。
- 不进行大规模功能开发。
- README 需要保留现有有价值内容后重写或补充。
- 如果某些内容不确定，需要标注“待确认”。

## 12. 不希望被随意改动的设定

- DTwin Student Community 只是第一个内置模板，不是平台唯一场景。
- `Project` 是平台核心抽象。
- Studio 中摆放的是 `SpaceUnit`。
- mock 数据不能被包装成真实设计、真实调查或真实模拟结果。
- Prototype 0.1 暂不接入 Supabase、登录、真实上传、实时协作、Docker、高精度 CFD。
- repository / engine / UI 的分层边界应保持清晰。

## 13. 继续开发时优先遵守的原则

- 当前构建已在 portable Node 22.23.1 下修复；继续开发时保持 typecheck、lint、单元测试和 build 通过。
- 不要让参考资料或原型草稿参与正式构建和类型检查。
- 新功能优先沿用 `domain/`、`repositories/`、`engines/`、`features/` 的分层方式。
- 修改前先阅读现有实现和现有文档。
- UI 文案的中英文显示要统一，不要混杂。
- mock、TODO、placeholder 要明确标记。
- 不确定的产品决策先标注“待确认”，不要擅自扩展成正式需求。

## 14. 当前信息来源说明

本文档基于当前聊天记录、用户粘贴过的历史 Codex 对话内容、以及当前仓库文件整理。未粘贴到本聊天中的其他 Codex 聊天原文无法直接读取，因此相关内容不做编造。



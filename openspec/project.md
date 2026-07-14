# CoSpace 平台基线

## 产品定位

CoSpace Decision Platform 是一个参与式空间决策前端原型。参与者基于 Project、项目模板、场地网格和 SpaceUnit 共同创建、摆放、保存和比较空间方案。

当前目标是验证信息架构、Studio 工作流、数据边界和交互，不接入账户、后端、实时协作、真实上传或高精度 CFD。

## 架构边界

- domain/：共享领域类型；Project 是核心抽象。
- repositories/：内置 JSON 与浏览器 localStorage 的数据访问。
- engines/：几何、评分、模拟和公式逻辑。
- features/：页面级界面；app/：Next.js 路由接线。
- React 组件只消费 repository 与 engine 的结果，不承载评分、模拟或几何规则。

## 数据真实性

DTwin Student Community 是第一个内置模板，不是唯一场景。它目前是 mixed、research-data：项目几何、单元资料和 GLB/PNG 资产来自导入资料；评分和环境模拟仍是 mock。任何 UI、数据或文档都不得把 mock 结果包装为真实分析。

## Studio 体验

Studio 的主流程是选择 SpaceUnit、在 2D 网格上放置、进行几何校验、查看 mock 评分/模拟、填写昵称保存方案。2D 占位、单元旋转和视图旋转必须保持独立；3D 视图可渲染导入 GLB，但不等同于真实仿真。

## 质量门

使用 Node 22.23.1 与 npm。每项实现完成后运行 typecheck、lint、Vitest 和 Fallow audit；在没有 dev server 写入同一 .next 时，单独以硬超时运行 production build。
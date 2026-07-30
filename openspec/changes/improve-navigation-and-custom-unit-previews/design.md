# Design

## Navigation

保留 Next `Link`、现有 pending 状态和预取逻辑。AppShell 与 ProjectNav 只增加细进度条；`app/loading.tsx` 和项目动态段 `loading.tsx` 提供稳定占位。Three.js 通过客户端动态组件延后加载，不改变业务组件接口和路由 URL。

## Preview Capture

`ThreeModelCanvas` 继续持久化一个 renderer/scene。模型同步完成后通过可选回调暴露异步截图函数。截图使用同一个 renderer 和临时 `WebGLRenderTarget`，以固定正交轴测相机渲染当前真实模型节点；捕获期间临时隐藏 ground、grid 和 proxy，完成后恢复运行时状态并 dispose render target。

输出为 384 x 384 WebP（quality 0.82）。Data URL 超过约 250 KiB、模型未就绪或编码失败时，Unit Builder 继续保存组合，但使用第一个 Base Unit 的预览图并显示提示。

## Ownership

- `features/studio/Viewport`：Three.js 生命周期、动态加载和截图。
- `features/unit-builder`：保存时请求截图并把结果传入 SpaceUnit 创建函数。
- `repositories/local-storage`：继续原样持久化 SpaceUnit，不解析或生成图片。
- `app` / `components/layout`：路由 loading 与导航反馈。

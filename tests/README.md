# Tests

Prototype 0.1 使用三层质量门：

```bash
npm run typecheck
npm run lint
npm test
```

说明：

- `npm run typecheck` 执行 `tsc --noEmit --incremental false`。
- `npm run lint` 执行 ESLint flat config 检查正式源码。
- `npm test` 先执行 typecheck，再执行 Vitest 单元测试。

当前最小测试覆盖：

- `geometry-engine`：正常放置、越界、阻塞格、碰撞、旋转 footprint、最大数量限制。
- `scoring-engine` / `simulation-engine`：mock 分数、图层状态、0-100 分数范围。
- `repositories`：内置 mock project 读取、localStorage 保存/读取/删除、坏 JSON 防护。

`npm run build` 仍应使用硬超时验证；如果卡在 Next SWC production build 阶段，不要长时间等待。

# 接入与扩展

## 一次运行的边界

`createEngine(config)` 可复用。每次 `run({ goal, material }, options)` 独立维护用户原话、回答、计划、产物和核验意见。没有全局会话数据库。节点得到原始目标、用户补充、规划器分配的指令和选定输入。规划、评审模型能够读取目标与材料，必须由宿主选择可信的服务。

`Designer.plan` 可以提问、停止或返回本轮要做的工作。步骤按顺序执行，输入 M 指用户材料，A1、A2 等指实际成功的产物。只有已存在的输入可读。程序在本轮执行前检查工具名、引用和步数。设置 `deliver: false` 可以先取得观察结果，再让模型决定下一步。首轮生成的检查建议会保留供后续规划参考，不会自动成为用户的要求。

失败会终止本轮下游工作。下一轮重查可用能力，已完成的产物仍可引用。外部调用不可自动回滚，宿主应在执行器内处理幂等、取消和最终批准。每轮默认上限由统一的运行预算约束，默认总计 5 轮规划、10 次执行、3 次回答、240 秒。模型评审和绑定工具参数也会产生推理开销，执行步数并非模型请求数。

## 注册真实能力

下面的例子给模型一个读取受控材料的工具。它只能看到宿主提供的值，没有任意读文件权限。

```ts
import { createEngine, type Capability } from '@dreamnight16/intent-engineering'
import { aiDesigner, writer } from '@dreamnight16/intent-engineering/ai'
import type { LanguageModel } from 'ai'

export function service(planner: LanguageModel, editor: LanguageModel, note: string) {
  const record: Capability = {
    name: 'record',
    description: '读取本周发布记录，包含具体日期与验收结论。',
    effect: 'local',
    evidenceOnly: true,
    run: () => ({ text: note }),
  }

  return createEngine({
    designer: aiDesigner(planner, editor),
    capabilities: [writer(editor)],
    discover: () => note ? [record] : [],
    verify: ({ evidence }) => [{
      name: '发布记录',
      pass: evidence.some(a => a.via === 'record'),
      detail: '周报需要引用本周的发布记录。',
    }],
  })
}
```

自定义工具既可返回文本，也可以返回 `{ text, data, references }`。请返回可序列化的小型值。规划器用文本摘要决定下一步，执行器可以读到被选中的完整产物。工具可调用 `await call.ask({ question, options })` 提出执行中发现的问题，例如只有计算后才出现的指标冲突。

## 权限与能力发现

- `capabilities` 注册持续可用的工具，`discover(state)` 在每轮规划前查询实际环境。可用工具名须唯一。比如 [discoverReadme](../src/sources.ts) 只在 GitHub 检索出真实仓库后才提供读取能力，并核对目标仓库属于本次结果。
- `effect` 为 `network` 或 `external` 的步骤默认拒绝。宿主通过 `authorize(descriptor, step)` 决定能否调用。模型本身和发现函数是宿主配置的受信依赖，这个回调不会拦截它们的网络访问，也不是进程沙箱。
- [MCP 接入示例](../examples/mcp/index.ts) 通过官方客户端获取工具集合，取宿主允许的子集。实际参数由模型按工具的输入模式填充，再通过宿主的参数检查。依赖原工具交互式审批或流式输出的工具应由宿主单独适配。集成示例需要安装 `@ai-sdk/mcp`，使用示例中的类型还需要 `ai`。
- 不要给不受信执行器标记 `local`。只授权可以接受实际副作用的工具。可在不同模型之间分配任务，例如两个名字不同、能力描述不同的 `writer(model, { name, description })`。第三方模型可能收到用户信息，外部服务须单独评估。

## 对话与验收

`run` 接受 `ask`、`onEvent` 和 `signal`。交互式宿主的 `ask` 可返回一个等待用户输入的 Promise，回答后沿用现场继续。没有回答则返回 `needs_input`，调用已结束，不会将等待中的执行状态写入数据库。工作台通过 NDJSON 推送事件，并用一次性 ID 接收答案。

`verify` 返回的硬检查优先于 `review`。前者失败时，修订意见送回规划器和执行器。通过后再用原话、用户补充、证据与候选结果做语义复核。可通过实现 `Designer` 替换两项模型行为。只要未通过，候选仍作为中间产物保留，不会作为成功交付返回。

| 返回状态 | 宿主可做的事 |
| --- | --- |
| `completed` | 读取 `output` 与 `events`，保留可核对的依据 |
| `needs_input` | 显示 `request`，由宿主管理下一次输入 |
| `blocked` | 显示缺失能力、验收问题或预算耗尽原因 |
| `cancelled` | 停止等待。工具实际终止依赖它是否遵守 AbortSignal |

工作台监听 IPv4 回环地址。默认不向外部搜索服务发送任务。服务端只暴露公开界面资产和示例记录。不要将示例服务直接暴露到公网。

## 在本地工作台试自己的执行器

从源码导入 `examples/studio/server.ts` 的 `startStudio`。传入 `{ port, engine, examples, localOnly, hint }` 即可在单独端口使用自己的引擎工厂和目标示例。工厂接收本机模型 ID 和联网开关，返回 `createEngine` 的结果。设置 `localOnly: true` 会在服务端关闭工作台的联网开关。宿主仍须自行控制插件的外部访问。

自定义示例可用 `{ name, wish: { goal, material }, replay: false }`，从输入界面开始运行。通过验收后，若产物在 `data.file` 中提供 `name` 和字符串 `content`，用户可手动保存 TXT、MD、CSV、TSV、JSON 或 ICS 文件。文件内容由宿主验证，工作台不会自动打开或发送。

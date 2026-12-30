# Intent Engineering

从一个目标出发，让模型自己选择可用能力、组织步骤、执行任务，并根据证据决定是否交付。

这是一个可嵌入的 TypeScript 框架，附带中文工作台、命令行和跨领域示例。工作流在运行时生成。简单的任务可以一步完成，复杂的任务可以先取证、询问、执行，再根据实际结果调整。开发者负责提供可信能力、权限和可检验的业务条件。

![使用工作台比较三款录音笔](docs/studio.png)

## 试一次

需要 Node.js 24 或更新版本。克隆后在根目录运行以下命令。

```sh
npm ci
npm start
```

打开 [本机工作台](http://127.0.0.1:4781/)。没有模型也能看四份标注为“示例记录”的本地实跑结果。选择“比较录音笔”，再点“换一批数据”。目标完全相同，第一批数据会问你看重哪一项，第二批数据可以直接选出结果。在“执行路径”里可展开每个节点的指令与产物。

要处理新任务，请先启动本机 [Ollama](https://ollama.com/) 并下载一个支持结构化输出的模型，例如下列 [Qwen3 4B Instruct](https://ollama.com/library/qwen3:4b-instruct-2507-q4_K_M)。

```sh
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

点击顶栏的运行环境按钮重新检测。也可在启动工作台前设置 `IE_BASE_URL` 和 `IE_MODEL`，指向支持 `/models`、`/chat/completions` 和 JSON Schema 的本机 HTTP 服务。默认地址为 `http://127.0.0.1:11434/v1`。模型权重不在仓库中。

## 命令行

```sh
npm run example -- choose
npm run example -- agree
npm run example -- research
npm run example -- notice
npm run example -- "把这些会议笔记整理为下一步行动，未确定的负责人留空" --file meeting.txt
npm run example -- "请查 GitHub，找一个浏览器可用的 CSV 解析库，附项目地址" --online
```

默认只使用本机能力。工作台的检索开关或 CLI 的 `--online` 会允许查询词发往 GitHub、Crossref 和 MDN，检索词可能包含材料中的信息。可通过 `IE_SEARCH_URL` 指向受信的 [SearXNG](https://docs.searxng.org/dev/search_api.html) 实例的 `/search` 路径以补充网页搜索，需启用 JSON 响应。工作台不自动保存输入。导出的运行记录包含原始材料和中间产物，请谨慎分享。

## 嵌入自己的应用

在本仓库执行 `npm run build`，再执行 `npm pack`。在另一个 Node.js 项目里用 `npm install <生成的.tgz路径>` 安装。本项目尚未发布到 npm 注册表。

```ts
import { createEngine } from '@dreamnight16/intent-engineering'
import { aiDesigner, compatibleModel, writer } from '@dreamnight16/intent-engineering/ai'

const model = compatibleModel('qwen3:4b-instruct-2507-q4_K_M')
const app = createEngine({
  designer: aiDesigner(model),
  capabilities: [writer(model)],
})

const result = await app.run({
  goal: '把下面的记录压缩成一句话，保留还没解决的问题。',
  material: '试用版已经交付。测试设备还没有到，下一次验收时间待确认。',
})

if (result.status === 'completed') console.log(result.output.text)
else if (result.status === 'needs_input') console.log(result.request.question)
else console.log(result.reason)
```

框架不依赖网页。开发者可以替换规划模型、复核模型、执行器和发现函数。一个能力可以是普通函数、另一个模型、受控的 Agent、服务或 MCP 工具。详见[接入指南](docs/integration.md)和[研究与实验](docs/research.md)。

## 示例与源码

| 路径 | 用途 |
| --- | --- |
| [src/engine.ts](src/engine.ts) | 管理原始愿望、动态发现、执行、追问、反馈、预算与交付 |
| [src/ai.ts](src/ai.ts) | 基于 AI SDK 的规划、单节点写作、复核及工具适配 |
| [src/sources.ts](src/sources.ts) | 论文、项目、说明文档和网页检索，检查候选交付物的来源 |
| [examples/analysis](examples/analysis) | 对比实际计算结果，只有选项发生变化时才询问偏好 |
| [examples/research](examples/research) | 研究摘记和外部检索，保留可追溯的链接 |
| [examples/writing](examples/writing) | 对通知中的字数、词语、改期方向和原因进行检查 |
| [examples/mcp](examples/mcp) | 在宿主授权范围内动态接入已有 MCP 服务 |
| [examples/studio](examples/studio) 与 [public](public) | 本地流式工作台，复用 [DNDL 4.0](public/dndl/SOURCE.md) |
| [experiments](experiments) 与 [test](test) | 可重复的机制实验、模型实测、单元与浏览器测试 |

## 验证

```sh
npm run check
npm run build
npm test
npm run evaluate
npx playwright install chromium
npm run test:ui
```

有本机模型时可运行 `npm run evaluate:live`、`npm run evaluate:judge` 和 `npm run evaluate:adapt`。这三组实验不要求外部检索，结果随模型和运行环境而变。CI 只运行不需要推理服务的测试。

## 当前边界

框架只能执行宿主注册或发现且授权的能力。它可以检索项目并查阅 README，不会自行安装搜索结果、运行任意代码、代替用户发信或部署。模型提出的路径和复核判断都可能出错。业务验收条件应由宿主独立给出。比较示例面向第一列是唯一名称、其余为纯数字的表格，演示单指标选择与并列保留，不处理任意约束优化。

第三方组件和字体的来源、版本及许可见 [DNDL 资源说明](public/dndl/SOURCE.md)。

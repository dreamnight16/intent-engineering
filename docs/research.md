# 框架设计依据与可复现实验

这里记录工程实现的取舍。工作台中的固定演示和机制测试不用于推断模型在真实用户中的成功率。

## 为什么从目标开始

[SpecBench](https://arxiv.org/abs/2606.20585) 研究怎样通过有限交互确定符合用户偏好的任务规格。[Ambig-DS](https://arxiv.org/abs/2605.09698) 将预测对象或目标指标的歧义引入数据科学任务。两篇均为 2026 年预印本。它们提示我们，跑通一个错误定义的任务也可能产出看似完整的结果。

[示例编程中的歧义消解](https://www.microsoft.com/en-us/research/publication/user-interaction-models-disambiguation-programming-example/) 讨论了如何拿实际输入中的例子提问。[Value of Information](https://arxiv.org/abs/2601.06407) 研究追问的收益和用户负担。这里选择一个范围明确、可以核对的特例，数值表中不同标准产生不同入选集合时，再让人看到各自的具体后果。

## 为什么保留可替换的规划器

- [DSPy](https://dspy.ai/current/getting-started/metrics/) 提供以指标为依据的程序优化。[AFlow](https://arxiv.org/abs/2410.10762) 研究如何通过搜索自动优化工作流。当前示例无需训练集，也不在每个新目标上搜索大量工作流。
- [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/workflows-agents) 与 [Building Effective Agents](https://www.anthropic.com/research/building-effective-agents) 讨论预定义流程和动态决策的差异。[Magentic-One](https://arxiv.org/abs/2411.04468) 展示了跟踪进度、处理失败和重拟计划的编排器。这里保留运行时重拟计划的能力，一步任务可以直接返回。
- 模型结构化输出采用 [AI SDK](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data)，对接外部工具复用 [MCP 客户端](https://ai-sdk.dev/docs/ai-sdk-core/mcp-tools)，CSV 解析采用 [Papa Parse](https://www.papaparse.com/docs)。工作台直接使用 [DNDL 4.0](../public/dndl/SOURCE.md) 固定层。
- [τ-bench](https://arxiv.org/abs/2406.12045) 采用任务执行后的状态评价交互表现。框架允许应用把业务事实检查放在模型复核之前，例如核对精确时间、链接来源和实际工具产物。来源检查只能确认链接在证据中，不能保证论文支持具体陈述。

## 本机复现

使用 Node.js 24。示例记录来自 Ollama 本地导入的 [Qwen3 4B Instruct 2507 Q4_K_M](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9)，模型别名 `ie-qwen:4b`。GGUF 的 SHA-256 为 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`。推理温度 0。不同模型、量化、聊天模板和服务版本可能改变决策。仓库中的 JSON 是示例的真实记录，包含修订失败的中间版本。

| 命令 | 检查对象 | 观察 |
| --- | --- | --- |
| `npm run evaluate` | 3 个选项，3 个数值标准，各列严格排列，用户只关心其中一列 | 648 种组合，始终选最低价命中 360 次。始终追问命中 648 次。仅在分歧时追问同样命中 648 次，提问 576 次 |
| `npm run evaluate:live` | 同一模型运行两次比较、一次写作、一次取证、缺少用户信息和缺少联网许可 | 用例会报告实际路径和未通过项。运行时可加 `-- --verbose` 查看重试原因 |
| `npm run evaluate:judge` | 正确通知、写错时间、编造原因、错误链接等十个对照 | 输出哪一层接受或拒绝候选。样本用于开发，不能估计泛化效果 |
| `npm run evaluate:adapt` | 同一目标下正常可用、首选来源失效、无资料源 | 先记录模型选择，再停用该来源。实测模型从目录转到读书会存档，移除两者后请求补充，未虚报完成 |

排列实验假设模拟用户总能给出正确偏好，且不涉及并列、多指标权重或对话成本。它验证的是比较工具的决策规则。故障实验中的来源是相同公开摘记的两份本地视图，离线故障是主动注入的。任何单次演示都不等于真实服务的可靠性。

## 已知失败

早期模型把写作指令交给只能检索的工具，遗漏证据输入，在没有理由的情况下追问风格，并把自己提出的“性价比”当成用户要求。一次写作核验甚至放过了“因场地停电”这个材料里不存在的理由。现在区分取证和交付，复核器读取原话与用户补充，并为特定约束配置程序检查。中文短语匹配只覆盖常见写法，对隐含语义仍可能误判。

[桌面截图](studio.png) 与 [手机截图](mobile.png) 分别来自 1440 × 900 和 390 × 844 的浏览器视口，滚动页面使用全页截图。

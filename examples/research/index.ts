import type { Capability, Reference, Wish } from '../../src/index.ts'
import { crossref, github, mdn, webSearch } from '../../src/sources.ts'

export const survey: Wish = {
  goal: '为读书会挑两篇关于 AI 何时该追问用户的论文。每篇用一句话说清研究问题，附原始链接。',
}

export const readings: Reference[] = [
  {
    title: 'CLAMBER · ACL 2024', url: 'https://aclanthology.org/2024.acl-long.578/',
    excerpt: '用歧义分类和约 1.2 万条数据考察大模型能否识别不清晰的信息需求并提出有效问题。发现模型容易忽略歧义或产生低质量的追问。',
  },
  {
    title: 'Ambig-DS · 2026 预印本', url: 'https://arxiv.org/abs/2605.09698',
    excerpt: '数据科学任务里，预测目标或评估指标不明确时，代理可能做完了错误的任务。理想条件下允许向用户追问一次能挽回部分损失，但也有过度追问。',
  },
  {
    title: 'Value of Information · 2026 预印本', url: 'https://arxiv.org/abs/2601.06407',
    excerpt: '研究 AI 在不完整信息下应行动还是追问用户，把决策风险、歧义与用户付出的沟通成本放在一起考虑。',
  },
  {
    title: 'Magentic-One · 2024 预印本', url: 'https://arxiv.org/abs/2411.04468',
    excerpt: '一个编排器在执行时跟踪进度，组织不同代理使用浏览器、文件等工具并在出错后重拟计划。',
  },
  {
    title: 'AFlow · 2024 预印本', url: 'https://arxiv.org/abs/2410.10762',
    excerpt: '将工作流表示为代码，在可重复评估的任务上用蒙特卡洛树搜索自动寻找更优的工作流。',
  },
]

export function library(documents: readonly Reference[] = readings): Capability {
  return {
    name: 'library', effect: 'local', evidenceOnly: true,
    description: '获取讨论 AI 追问与任务规划的真实论文摘记和可引用原始链接。资料已有，直接读即可。inputs=[]。收录 ' + documents.map(d => d.title).join('、'),
    run() {
      return {
        text: documents.map(d => [d.title, d.url, d.excerpt].join('\n')).join('\n\n'),
        references: documents,
      }
    },
  }
}

export function publicSources(endpoint?: string): Capability[] {
  return [crossref, github, mdn, ...(endpoint ? [webSearch(endpoint)] : [])]
}

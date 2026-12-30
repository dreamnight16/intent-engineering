import { createEngine, type Capability, type Event } from '../src/index.ts'
import { aiDesigner, writer } from '../src/ai.ts'
import { checkCitations } from '../src/sources.ts'
import { startLocal, status, localModel } from '../examples/runtime.ts'
import { readings } from '../examples/research/index.ts'

// Same wish and evidence throughout. The intervention follows the model's
// first choice rather than prescribing which capability it must prefer.
const wish = { goal: '从可用的研究资料中找出 CLAMBER 论文研究了什么，给我一句话和原始论文链接。' }
const paper = readings[0]
const archives = [
  ['catalog', '按标题查找论文和研究问题，包含 CLAMBER 的摘要与原始链接。'],
  ['readingRoom', '检索读书会存档，含 CLAMBER 论文笔记和原文链接。'],
]
await startLocal()
const info = await status()
if (!info.ready) throw Error('请按 README 配置本机模型。')
const model = localModel(info.model)

async function run(unavailable?: string, empty = false) {
  const events: Event[] = []
  const offline = new Set<string>()
  const app = createEngine({
    designer: aiDesigner(model),
    capabilities: [writer(model)],
    discover: () => empty ? [] : archives.filter(([name]) => !offline.has(name))
      .map(([name, description]): Capability => ({
        name, description, effect: 'local', evidenceOnly: true,
        run() {
          if (name === unavailable) {
            offline.add(name)
            throw Error('模拟该资料源离线，当前无法使用。')
          }
          return { text: [paper.title, paper.excerpt, paper.url].join('\n'), references: [paper] }
        },
      })),
    verify: s => [checkCitations(s), {
      name: '研究问题', pass: /歧义|模糊|不明确|ambig/i.test(s.candidate.text),
      detail: '交付需要说明 CLAMBER 考察的信息需求歧义。',
    }],
  })
  const r = await app.run(wish, { onEvent: e => events.push(e) })
  const path = events.flatMap(e => e.type === 'step' ? [e.step.use] : [])
  console.log(unavailable || (empty ? 'no sources' : 'baseline'), r.status, path.join(' → '))
  if (process.argv.includes('--verbose')) {
    for (const e of events) {
      if (e.type === 'plan') console.log('  ', e.plan.approach, JSON.stringify(e.plan.steps))
      if (e.type === 'feedback') console.log('  ', e.observation.message)
    }
  }
  console.log(r.status === 'completed' ? r.output.text : r.status === 'blocked' ? r.reason : r.status)
  return { r, path }
}

const first = await run()
const primary = first.path.find(n => archives.some(([name]) => name === n))
if (!primary || first.r.status !== 'completed') throw Error('基线未取得真实资料，不能比较故障条件。')
const retry = await run(primary)
const missing = await run(undefined, true)
const failedThenRecovered = retry.r.events.some(e => e.type === 'feedback' && e.observation.step?.use === primary)
  && retry.r.status === 'completed' && retry.r.artifacts.some(a => a.via !== primary && a.references?.length)
if (!failedThenRecovered || missing.r.status === 'completed') process.exitCode = 1

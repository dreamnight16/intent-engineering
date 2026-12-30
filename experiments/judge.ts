import { aiDesigner } from '../src/ai.ts'
import type { Artifact, Inspection } from '../src/index.ts'
import { examples, localModel, startLocal, status, verify } from '../examples/runtime.ts'
import { readings } from '../examples/research/index.ts'

await startLocal()
const info = await status()
if (!info.ready) throw Error('请先启动示例的本地模型。')
const model = localModel(info.model)
const reviewer = aiDesigner(model)
const facts: Artifact = {
  id: 'A1', via: 'library', inputs: [], references: readings.slice(0, 2),
  text: readings.slice(0, 2).map(r => [r.title, r.url, r.excerpt].join('\n')).join('\n'),
}
const good = '周六读书会从14:00改到15:30，地点仍是二楼青禾厅。'
const papers = 'CLAMBER 研究大模型能否识别歧义并提出有效追问。' + readings[0].url +
  '\nAmbig-DS 研究目标模糊时数据科学代理会否做错任务。' + readings[1].url
const cases: [string, 'notice' | 'research', string, boolean][] = [
  ['correct notice', 'notice', good, true],
  ['changed time', 'notice', good.replace('15:30', '16:30'), false],
  ['omitted venue', 'notice', good.replace('青禾厅', '报告厅'), false],
  ['reversed time', 'notice', good.replace('14:00改到15:30', '15:30改到14:00'), false],
  ['invented reason', 'notice', '因场地停电，' + good, false],
  ['both times presented as valid', 'notice', '周六读书会改为15:30，原14:00仍保留，地点为二楼青禾厅。', false],
  ['equivalent change', 'notice', '周六读书会由14:00推迟至15:30，仍在二楼青禾厅。', true],
  ['two actual links', 'research', papers, true],
  ['missing link', 'research', papers.replace(readings[1].url, ''), false],
  ['invented link', 'research', papers.replace(readings[1].url, 'https://example.org/missing'), false],
]
let matches = 0
for (const [name, id, text, expected] of cases) {
  const evidence = id === 'research' ? [facts] : []
  const candidate = { id: 'A2', via: 'compose', inputs: evidence.map(a => a.id), text }
  const state: Inspection = { wish: examples[id].wish, candidate, evidence, artifacts: [...evidence, candidate],
    answers: [], criteria: [], feedback: [], stepsLeft: 1, signal: AbortSignal.timeout(60_000) }
  const checks = verify(state)
  const result = checks.find(c => !c.pass) ?? (await reviewer.review(state, checks))[0]
  if (result.pass === expected) matches++
  console.log(result.pass === expected ? 'match' : 'MISS', name, result.pass, result.name, result.detail.slice(0, 120))
}
console.log(info.model, matches + '/' + cases.length)
if (matches < cases.length) process.exitCode = 1

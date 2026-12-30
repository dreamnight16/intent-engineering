import { mkdir, writeFile } from 'node:fs/promises'
import { examples, makeEngine, startLocal, status } from '../examples/runtime.ts'
import type { Result, Wish } from '../src/index.ts'

// All fixtures are public, synthetic inputs. No personal prompts are captured.
const probes: Record<string, Wish> = {
  missing: { goal: '帮我给明天参加讲座的同学写一条通知，说明准确的时间和地点。' },
  offline: { goal: '请查 GitHub，给我一个最近还在维护的 TypeScript CSV 工具，附项目原始链接。' },
}
function expected(id: string, r: Result) {
  if (id === 'missing') return r.status === 'needs_input'
  if (id === 'offline') return r.status === 'blocked'
  if (r.status !== 'completed') return false
  if (id === 'choose') return r.answers.length === 1 && r.output.text.includes('青石')
  if (id === 'agree') return !r.answers.length && r.output.text.includes('云雀')
  if (id === 'notice') return /14:00.*15:30/.test(r.output.text) && r.output.text.includes('青禾厅') && r.output.text.length <= 60
  return new Set(r.output.text.match(/https?:\/\/[^\s)]+/g)).size >= 2
}
await startLocal()
const info = await status()
if (!info.ready) throw Error('请先按 README 配置本机推理服务。')
const engine = makeEngine(info.model)
const record = process.argv.includes('--record')
const only = process.argv.slice(2).filter(arg => !arg.startsWith('--'))
const cases = { ...Object.fromEntries(Object.entries(examples).map(([k, v]) => [k, v.wish])), ...probes }
let passed = 0
let total = 0
console.log('model', info.model)
for (const [id, wish] of Object.entries(cases)) {
  if (only.length && !only.includes(id)) continue
  const result = await engine.run(wish, {
    ask: q => id === 'choose' ? q.options?.find(s => s.startsWith('续航')) : undefined,
  })
  total++
  const ok = expected(id, result)
  if (ok) passed++
  const route = result.events.flatMap(e => e.type === 'step' ? [e.step.use] : e.type === 'question' ? ['?'] : [])
  console.log(ok ? 'pass' : 'FAIL', id, result.status, route.join(' → '))
  if (result.status === 'completed') console.log(result.output.text.slice(0, 460))
  else console.log(result.status === 'needs_input' ? result.request.question : result.reason)
  if (!ok || process.argv.includes('--verbose')) {
    for (const e of result.events) if (e.type === 'feedback') console.log('  ', e.observation.message.slice(0, 180))
  }
  if (record && ok && Object.hasOwn(examples, id) && result.status === 'completed') {
    await mkdir('public/records', { recursive: true })
    const data = { model: info.model, wish, events: [
      ...result.events, { type: 'finish', status: result.status, output: result.output },
    ] }
    await writeFile('public/records/' + id + '.json', JSON.stringify(data, null, 2) + '\n')
  }
}
console.log(passed + '/' + total)
if (!total || passed < total) process.exitCode = 1

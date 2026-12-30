import { createInterface } from 'node:readline/promises'
import { readFile } from 'node:fs/promises'
import { examples, makeEngine, startLocal, status } from './runtime.ts'

const args = process.argv.slice(2)
const [target] = args
if (!target || target === '--help') {
  console.log('npm run example -- <choose|agree|notice|research|自己的目标> [--file 文件] [--online]')
  process.exit(0)
}
const wish = Object.hasOwn(examples, target)
  ? { ...examples[target as keyof typeof examples].wish }
  : { goal: target, material: '' }
if (args.includes('--file')) wish.material = await readFile(args[args.indexOf('--file') + 1], 'utf8')
await startLocal()
const info = await status()
if (!info.ready) {
  console.error('需要本地模型。请启动 Ollama 并下载 qwen3:4b-instruct-2507-q4_K_M，或按 README 配置本机兼容服务。')
  process.exit(1)
}
console.error(wish.goal)
const result = await makeEngine(info.model, args.includes('--online')).run(wish, {
  onEvent(event) {
    if (event.type === 'plan') console.error('方案 ·', event.plan.approach)
    if (event.type === 'step') console.error(event.id, event.step.use, event.step.instruction)
    if (event.type === 'feedback') console.error('调整 ·', event.observation.message)
    if (event.type === 'review') for (const c of event.checks) console.error(c.pass ? '✓' : '×', c.name, c.detail)
  },
  async ask(q) {
    if (!process.stdin.isTTY) return
    const rl = createInterface({ input: process.stdin, output: process.stderr })
    try {
      for (const [i, choice] of (q.options ?? []).entries()) console.error(i + 1, choice)
      const text = await rl.question(q.question + ' ')
      return q.options?.[Number(text) - 1] ?? text
    } finally { rl.close() }
  },
})
if (result.status === 'completed') console.log(result.output.text)
else {
  console.error(result.status === 'needs_input' ? result.request.question : result.reason)
  process.exitCode = 1
}

import assert from 'node:assert/strict'
import { analysisTools } from '../examples/analysis/index.ts'

// Cross all strict rankings of three items on each of three metrics.
// The hidden preference is available only to the simulated user.
const orders = [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]
const labels = ['甲', '乙', '丙']
const metrics = ['价格', '续航', '重量']
let total = 0
let baseline = 0
let questions = 0
let correct = 0
for (const price of orders) for (const battery of orders) for (const weight of orders) {
  const rows = labels.map((name, i) => [name, price[i], battery[i], weight[i]].join(','))
  const raw = ['型号,价格,续航,重量', ...rows].join('\n')
  const compare = analysisTools(raw).find(t => t.name === 'compare')!
  const targets = [price.indexOf(1), battery.indexOf(3), weight.indexOf(1)]
  for (const [preference, winner] of targets.entries()) {
    total++
    baseline += Number(targets[0] === winner)
    const r = await compare.run({
      wish: { goal: '帮我选一款。' }, instruction: '逐项比较', inputs: [{ id: 'M', text: raw, inputs: [], via: 'user' }],
      criteria: [], answers: [], signal: new AbortController().signal,
      ask: async request => {
        questions++
        return request.options!.find(option => option.startsWith(metrics[preference]))!
      },
    })
    if (typeof r !== 'string' && r.text.split('\n')[0] === '建议选择' + labels[winner] + '。') correct++
  }
}
console.table([
  { policy: 'always choose lowest price', correct: baseline, questions: 0, total },
  { policy: 'always ask (oracle)', correct: total, questions: total, total },
  { policy: 'ask on disagreement', correct, questions, total },
])
assert.deepEqual({ total, baseline, correct, questions }, { total: 648, baseline: 360, correct: 648, questions: 576 })

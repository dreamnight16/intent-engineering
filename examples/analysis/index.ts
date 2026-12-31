import Papa from 'papaparse'
import type { Capability, Check, Inspection, Wish } from '../../src/index.ts'

export const comparison: Wish = {
  goal: '表里的三款录音笔，帮我比较一下，选哪款好？',
  material: '型号,价格（元）,续航（小时）,重量（克）\n云雀,349,16,48\n青石,429,28,64\n远帆,399,20,42',
}

export const aligned: Wish = {
  goal: comparison.goal,
  material: '型号,价格（元）,续航（小时）,重量（克）\n云雀,329,30,40\n青石,429,28,64\n远帆,399,20,42',
}

type Metric = { name: string, values: number[], lower?: boolean }
type Table = { labels: string[], metrics: Metric[] }

function direction(header: string) {
  if (/成本|费用|价格|耗时|误差|延迟|距离|重量|用时|能耗|cost|price|latency|error|weight/i.test(header)) return true
  if (/评分|收入|收益|销售|准确率|精度|转化率|续航|销量|分数|得分|score|accuracy|revenue|sales|auc/i.test(header)) return false
}

/** This particular example accepts one label and pure numeric columns only. */
export function readTable(raw = ''): Table | undefined {
  if (!raw.includes('\n') || raw.length > 100_000) return
  const parsed = Papa.parse<string[]>(raw.trim(), { skipEmptyLines: 'greedy', delimitersToGuess: [',', '\t', ';'] })
  if (parsed.errors.length || parsed.data.length < 3) return
  const [head, ...rows] = parsed.data.map(row => row.map(cell => cell.trim()))
  if (head.length < 2 || head.length > 12 || head.some(s => !s) || new Set(head).size !== head.length) return
  if (rows.some(row => row.length !== head.length || !row[0])) return
  const labels = rows.map(row => row[0])
  if (new Set(labels).size !== labels.length) return
  const metrics: Metric[] = []
  for (let j = 1; j < head.length; j++) {
    const values = rows.map(row => row[j])
    if (values.some(v => !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v) || !Number.isFinite(Number(v)))) return
    metrics.push({ name: head[j], values: values.map(Number), lower: direction(head[j]) })
  }
  return { labels, metrics }
}

function best(labels: string[], m: Metric, lower: boolean) {
  const extreme = lower ? Math.min(...m.values) : Math.max(...m.values)
  const winners = labels.filter((_, i) => m.values[i] === extreme)
  const criterion = m.name + (lower ? '最低' : '最高')
  return { criterion, winners, line: criterion + ' → ' + winners.join('、') + '（' + extreme + '）' }
}

function mentioned(text: string, name: string) {
  return text.toLowerCase().includes(name.split(/[（(]/)[0].toLowerCase())
}

export function analysisTools(raw?: string): Capability[] {
  const table = readTable(raw)
  if (!table) return []
  const { labels, metrics } = table
  const available = metrics.map(m => m.name).join('、')
  function choices(text: string, fallback: boolean) {
    const named = metrics.filter(m => mentioned(text, m.name))
    const scope = named.length || !fallback ? named : metrics
    const min = /最[低小少短轻]|越[低小少短轻]越好|\b(lowest|minimum|smallest|cheapest)\b/i.test(text)
    const max = /最(?:[高大多长]|重(?!要))|越[高大多长重]越好|\b(highest|maximum|largest|heaviest)\b/i.test(text)
    return scope.flatMap(m => {
      const preference = named.length === 1 && min !== max ? min : m.lower
      return (preference === undefined ? [false, true] : [preference])
        .map(lower => ({ ...best(labels, m, lower), name: m.name, lower }))
    })
  }
  return [{
    name: 'statistics', effect: 'local', evidenceOnly: true,
    description: '计算 M 表格各列的合计、均值与极值。inputs=["M"]。数值列为 ' + available,
    run({ inputs }) {
      if (!inputs.some(a => a.id === 'M')) throw Error('统计需要原表，请将 M 加入 inputs。')
      return metrics.map(m => {
        const sum = m.values.reduce((a, b) => a + b, 0)
        if (!Number.isFinite(sum)) throw Error('合计超出安全计算范围。')
        const avg = Number((sum / labels.length).toFixed(6))
        return [m.name, '合计 ' + Number(sum.toFixed(6)), '平均 ' + avg,
          best(labels, m, false).line, best(labels, m, true).line].join(' · ')
      }).join('\n')
    },
  }, {
    name: 'compare', effect: 'local',
    description: '根据数值表选一项并直接交付推荐与依据。实算最优项、保留并列、结论分歧时自动询问用户，inputs=["M"]。不支持加权或阈值。可比较 ' + available,
    async run({ wish, inputs, ask, answers }) {
      if (!inputs.some(a => a.id === 'M')) throw Error('比较需要原表，请将 M 加入 inputs。')
      const preference = answers.at(-1)?.answer || wish.goal
      const candidates = choices(preference, true)
      const effects = new Set(candidates.map(v => JSON.stringify(v.winners)))
      let selected = candidates[0]
      if (effects.size > 1) {
        const answer = await ask({
          question: '不同标准会选出不同结果。你更看重哪一项？',
          options: candidates.map(c => c.line),
        })
        const exact = candidates.find(c => c.line === answer || c.criterion === answer)
        const matching = choices(answer, false)
        if (!exact && matching.length !== 1) throw Error('用户补充了其他要求。单指标比较无法直接解决，请结合补充说明调整方案。')
        selected = exact ?? matching[0]
      }
      const comparison = metrics.map(m => m.name + ' · ' + labels.map((name, i) => name + ' ' + m.values[i]).join('，'))
      const agreed = effects.size === 1 && candidates.length > 1
      const description = selected.name.split(/[（(]/)[0]
      const reason = agreed
        ? '它的' + candidates.map(v => v.name.split(/[（(]/)[0] + (v.lower ? '最低' : '最高')).join('、') + '，无需额外取舍。'
        : '优先考虑' + description + '，它在这一项的数值' + (selected.lower ? '最低' : '最高') + '。'
      const title = '建议选择' + selected.winners.join('、') + '。'
      return {
        text: [title, reason, '', ...comparison].join('\n'),
        data: { kind: 'comparison', labels, metrics, winners: selected.winners, title, reason, agreed },
      }
    },
  }]
}

export function verifySelection(s: Inspection): Check[] {
  const computed = [...s.evidence, s.candidate].findLast(a => a.via === 'compare')
  if (!computed) {
    if (readTable(s.wish.material) && /选哪|哪款|哪个最好|推荐一|选出|挑一|选一款/.test(s.wish.goal)) {
      return [{ name: '比较依据', pass: false, detail: '推荐缺少实算结果。使用 compare 计算候选，并将它的结果纳入交付。' }]
    }
    return []
  }
  const selected = computed.text.split('\n')[0].slice('建议选择'.length, -1)
  return [{
    name: '实算结果', pass: selected.split('、').every(label => s.candidate.text.includes(label)),
    detail: '比较工具选出 ' + selected + '。核对交付文字是否包含全部入选名称。',
  }]
}

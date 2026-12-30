import type { Check, Inspection, Wish } from '../../src/index.ts'

export const notice: Wish = {
  goal: '帮我写一条能直接发给报名者的短信，60字以内，保留时间和场地。必须包含“青禾厅”，不要编造原因。',
  material: '周六读书会从14:00调整到15:30，地点还是二楼青禾厅。',
}

export function verifyWriting(s: Inspection): Check[] {
  const text = s.candidate.text
  const requirements = [s.wish.goal, ...s.answers.map(a => a.answer)].join('\n')
  const checks: Check[] = []
  const facts = [s.wish.material, ...s.answers.map(a => a.answer)].filter(Boolean).join('\n')
  if (/保留[^。\n]{0,12}时间/.test(requirements)) {
    // The direction of a reschedule matters even if both clock times appear.
    const changes = (value: string) => [...value.matchAll(
      /(\d{1,2}[:：]\d{2})\s*[,，]?\s*(?:现|将)?(?:调整|更改|改|变更|移|推迟|提前|延后|改期|延期)(?:到|至|为)\s*(\d{1,2}[:：]\d{2})/g,
    )].map(m => [m[1], m[2]].map(t => t.replace('：', ':')).join(' → '))
    const expected = changes(facts)
    const actual = changes(text)
    const times = [...new Set(facts.match(/\b\d{1,2}:\d{2}\b/g))]
    if (expected.length) {
      const pass = expected.every(pair => actual.includes(pair)) && actual.every(pair => expected.includes(pair))
      checks.push({ name: '时间变更方向', pass, detail: '按原文清晰写出时间变更 ' + expected.join('、') + '。可直接沿用材料中的时间变更短语。' })
    } else if (times.length) {
      checks.push({ name: '原始时间', pass: times.every(t => text.includes(t)), detail: '保留 ' + times.join('、') })
    }
  }
  if (/(?:不要|不得|不能|禁止)(?:自行)?(?:添加|补充|编造|虚构|杜撰)原因/.test(requirements)) {
    const causes = [...text.matchAll(/(?:^|[\s，。,！：])(?:因为|由于|因|鉴于|出于)([^，,。！；\n]{1,40})/g)]
    const added = causes.filter(c => !facts.includes(c[1].trim()) && !s.wish.goal.includes(c[1].trim()))
    checks.push({ name: '显式原因', pass: added.length === 0,
      detail: added.length ? '删去材料没有提供的原因：' + added.map(m => m[1]).join('、') : '未发现额外的显式原因短语。' })
  }
  const limit = /(?:不超过|最多|限)\s*(\d+)\s*[个]?字|(\d+)\s*[个]?字(?:以内|之内)/.exec(requirements)
  if (limit) {
    const cap = Number(limit[1] || limit[2])
    const length = Array.from(text.replace(/\s/g, '')).length
    checks.push({ name: '字数上限', pass: length <= cap, detail: '除空白共 ' + length + ' 字，上限 ' + cap + ' 字。' })
  }
  for (const match of requirements.matchAll(/(必须包含|务必保留|不得出现|不要写|不能包含)\s*[“「"]([^”」"\n]+)[”」"]/g)) {
    const required = /必须|务必/.test(match[1])
    checks.push({ name: '原文用词', pass: text.includes(match[2]) === required, detail: match[0] })
  }
  return checks
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { analysisTools, aligned, comparison, readTable } from '../examples/analysis/index.ts'
import { checkCitations, discoverReadme } from '../src/sources.ts'
import type { Artifact, Inspection, Invocation, Wish } from '../src/index.ts'
import { verifyWriting } from '../examples/writing/index.ts'

function invocation(wish: Wish, ask: Invocation['ask']): Invocation {
  return {
    wish, ask, answers: [], criteria: [], instruction: '比较',
    inputs: [{ id: 'M', text: wish.material!, inputs: [], via: 'user' }],
    signal: new AbortController().signal,
  }
}

const noQuestion = async () => assert.fail('unexpected question')
const compare = async (wish: Wish, ask = noQuestion as Invocation['ask']) => {
  const result = await analysisTools(wish.material).find(c => c.name === 'compare')!.run(invocation(wish, ask))
  assert.notEqual(typeof result, 'string')
  return typeof result === 'string' ? result : result.text
}

test('identical request, different data: ask about real consequences only', async () => {
  assert.equal(aligned.goal, comparison.goal)
  assert.match(await compare(aligned), /^建议选择云雀/)
  for (const [i, label] of ['云雀', '青石', '远帆'].entries()) {
    let count = 0
    const result = await compare(comparison, async q => {
      count++
      assert.equal(q.options?.length, 3)
      assert.ok(q.options![i].includes(label))
      return q.options![i]
    })
    assert.equal(count, 1)
    assert.ok(result.startsWith('建议选择' + label))
  }
})

test('explicit metric avoids questions, preserves ties and handles quoted CSV', async () => {
  const wish = { goal: '选续航最高的', material: '型号,续航,价格\n"青,石",28,200\n远帆,28,300' }
  assert.match(await compare(wish), /^建议选择青,石、远帆/)
  assert.equal(readTable('型号,价格\n甲,3\n甲,4'), undefined)
  assert.equal(readTable('型号,价格\n甲,3\n乙,'), undefined)
  assert.equal(readTable('任意文字'), undefined)
})

test('user direction overrides defaults and only named dimensions compete', async () => {
  assert.match(await compare({ ...comparison, goal: '找价格最高的一款' }), /^建议选择青石/)
  assert.match(await compare({ ...comparison, goal: '价格最重要' }), /^建议选择云雀/)
  assert.match(await compare({ ...comparison, goal: '选续航最短的型号' }), /^建议选择云雀/)
  const result = await compare({ ...comparison, goal: '比较续航和重量，选哪款好？' }, async q => {
    assert.equal(q.options?.length, 2)
    assert.ok(q.options?.every(s => !s.includes('价格')))
    return '选重量最大的'
  })
  assert.match(result, /^建议选择青石/)
})

const a1: Artifact = {
  id: 'A1', text: 'paper', via: 'papers', inputs: [],
  references: [{ title: 'Paper', url: 'https://example.org/p' }],
}
function inspect(text: string): Inspection {
  return {
    wish: { goal: '4字以内，必须包含“星”，不得出现“月”' }, criteria: [], answers: [], feedback: [],
    stepsLeft: 1, signal: new AbortController().signal, evidence: [a1], artifacts: [a1],
    candidate: { id: 'A2', via: 'compose', inputs: ['A1'], text },
  }
}
test('citations require distinct known URLs on the actual evidence path', () => {
  assert.ok(checkCitations(inspect('[paper](https://example.org/p)')).pass)
  assert.ok(!checkCitations(inspect('https://example.org/p https://example.org/p'), 2).pass)
  assert.ok(!checkCitations(inspect('https://example.org/p https://example.org/other')).pass)
  assert.ok(!checkCitations({ ...inspect('https://example.org/p'), evidence: [] }).pass)
})

test('check length by code points and explicit phrases independently', () => {
  assert.deepEqual(verifyWriting(inspect('星 🪐 夜色')).map(c => c.pass), [true, true, true])
  assert.deepEqual(verifyWriting(inspect('今晚月亮好明亮')).map(c => c.pass), [false, false, false])
})

test('README capability appears only after repository evidence and refuses unrelated inputs', async () => {
  const s = inspect('test')
  assert.deepEqual(await discoverReadme(s), [])
  const [read] = await discoverReadme({ ...s, artifacts: [{ ...a1, via: 'projects' }] })
  assert.equal(read.name, 'readme')
  await assert.rejects(async () => read.run(invocation(comparison, noQuestion)), /仓库名/)
})

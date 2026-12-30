import assert from 'node:assert/strict'
import test from 'node:test'
import { createEngine, type Capability, type Designer, type Plan, type Step } from '../src/index.ts'

const step = (use: string, inputs: string[] = [], instruction = use): Step => ({ use, inputs, instruction })
const plan = (...steps: Step[]): Plan => ({
  kind: 'plan', approach: 'test', steps, criteria: ['keep the goal'], deliver: true,
})
const tool = (name: string, run: Capability['run']): Capability => ({ name, description: name, effect: 'local', run })
const pass = async () => [{ name: 'review', pass: true, detail: 'satisfied' }]
const design = (plan: Designer['plan']): Designer => ({ plan, review: pass })

test('discovers a new capability after failure and reuses only relevant evidence', async () => {
  let calls = 0
  const source = tool('source', () => { calls++; return 'ground truth' })
  const engine = createEngine({
    capabilities: [source, tool('extra', () => 'unrelated'), tool('bad', () => { throw Error('offline') })],
    discover: state => state.feedback.length ? [tool('new', ({ inputs }) => inputs[0].text)] : [],
    designer: design(async state => {
      assert.equal(state.wish.goal, 'original')
      if (!state.feedback.length) return plan(step('source', ['M']), step('extra'), step('bad'), step('source'))
      assert.ok(state.available.some(t => t.name === 'new'))
      assert.equal(state.feedback[0].message, 'offline')
      return plan(step('new', ['A1']))
    }),
    verify: ({ evidence }) => {
      assert.deepEqual(evidence.map(a => a.id), ['A1'])
      return []
    },
  })
  const result = await engine.run({ goal: 'original', material: 'data' })
  assert.equal(result.status, 'completed')
  assert.equal(result.output.text, 'ground truth')
  assert.equal(calls, 1)
  assert.deepEqual(result.artifacts.map(a => a.via), ['source', 'extra', 'new'])
})

test('checks the whole plan before any tool runs and separates material from the goal', async () => {
  const seen: string[][] = []
  const echo = tool('echo', ({ inputs, wish }) => {
    assert.equal('material' in wish, false)
    seen.push(inputs.map(i => i.text))
    return inputs[0]?.text ?? 'private'
  })
  const result = await createEngine({
    capabilities: [echo],
    designer: design(async state => state.feedback.length
      ? plan(step('echo'), step('echo', ['M']), step('echo', ['A2']))
      : plan(step('echo'), step('echo', ['A3']))),
  }).run({ goal: 'copy', material: 'raw' })
  assert.equal(result.status, 'completed')
  assert.deepEqual(seen, [[], ['raw'], ['raw']])
})

test('a missing user decision suspends work and can be answered in an interactive host', async () => {
  const engine = createEngine({
    capabilities: [tool('write', ({ answers }) => answers[0].answer)],
    designer: design(async s => s.answers.length
      ? plan(step('write'))
      : { kind: 'ask', question: 'For whom?', options: ['staff', 'public'] }),
  })
  const pending = await engine.run({ goal: 'write' })
  assert.equal(pending.status, 'needs_input')
  assert.equal(pending.artifacts.length, 0)
  const done = await engine.run({ goal: 'write' }, { ask: () => 'staff' })
  assert.equal(done.status, 'completed')
  assert.equal(done.output.text, 'staff')
  assert.equal(done.wish.goal, 'write')
})

test('host denial and an identical failed call cannot be bypassed by the planner', async () => {
  let calls = 0
  const external: Capability = { ...tool('send', () => { calls++; return 'sent' }), effect: 'external' }
  const result = await createEngine({
    designer: design(async () => plan(step('send'))), capabilities: [external], limits: { plans: 2 },
  }).run({ goal: 'send' })
  assert.equal(result.status, 'blocked')
  assert.equal(calls, 0)
  assert.equal(result.events.filter(e => e.type === 'step').length, 2)
})

test('hard checks force repair and the replacement plan cannot relax the original criteria', async () => {
  let reviews = 0
  const result = await createEngine({
    capabilities: [tool('draft', call => call.instruction)],
    designer: {
      plan: async s => s.feedback.length
        ? { ...plan(step('draft', ['A1'], 'fixed')), criteria: ['looser'] }
        : plan(step('draft')),
      review: async () => { reviews++; return pass() },
    },
    verify: s => [{ name: 'required fact', pass: s.candidate.text === 'fixed', detail: 'missing' }],
  }).run({ goal: 'fix' })
  assert.equal(result.status, 'completed')
  assert.equal(result.output.text, 'fixed')
  assert.deepEqual(result.criteria, ['keep the goal'])
  assert.equal(reviews, 1)
})

test('an intermediate observation can trigger fresh discovery without claiming completion', async () => {
  const result = await createEngine({
    designer: design(async s => s.artifacts.length
      ? plan(step('explain', ['A1']))
      : { ...plan(step('read')), deliver: false }),
    discover: s => s.artifacts.length ? [tool('explain', () => 'answer')] : [tool('read', () => 'notes')],
  }).run({ goal: 'explain' })
  assert.equal(result.status, 'completed')
  assert.deepEqual(result.artifacts.map(a => a.via), ['read', 'explain'])
})

test('a blocked question inside a tool never looks like a successful empty result', async () => {
  const result = await createEngine({
    designer: design(async () => plan(step('compare'))),
    capabilities: [tool('compare', call => call.ask({ question: 'A or B?' }))],
  }).run({ goal: 'pick' })
  assert.equal(result.status, 'needs_input')
  assert.equal(result.request.question, 'A or B?')
})

test('cancellation stops waiting for a callback that ignores its signal', async () => {
  const controller = new AbortController()
  const task = createEngine({
    designer: design(async () => new Promise(() => {})),
  }).run({ goal: 'wait' }, { signal: controller.signal })
  controller.abort()
  assert.equal((await task).status, 'cancelled')
})

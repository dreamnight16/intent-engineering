import type {
  Answer, Artifact, Check, Config, Descriptor, Event, Inspection, Observation, Output,
  Plan, Question, Result, RunOptions, State, Step, Wish,
} from './types.ts'

/** An unrelated search elsewhere in a run must not count towards this answer. */
export function traceEvidence(artifacts: readonly Artifact[], candidate: Artifact): Artifact[] {
  const used = new Set(candidate.inputs)
  for (const item of artifacts.toReversed()) {
    if (used.has(item.id)) for (const id of item.inputs) used.add(id)
  }
  return artifacts.filter(item => used.has(item.id))
}

function validatePlan(plan: Plan, state: State, names: Set<string>) {
  if (!plan.steps.length || plan.steps.length > state.stepsLeft) return '计划为空或超出剩余步数。'
  const ids = new Set(state.artifacts.map(item => item.id))
  if (state.wish.material) ids.add('M')
  let next = state.artifacts.length + 1
  for (const step of plan.steps) {
    if (!names.has(step.use)) return '未提供能力 ' + step.use + '。请从当前清单选择。'
    if (!step.instruction.trim()) return '需要给每一步具体指令。'
    for (const id of step.inputs) {
      if (!ids.has(id)) return step.use + ' 尚无输入 ' + id + (ids.size ? '。可用 ' + [...ids].join('、') : '。首步请用 inputs=[]。')
    }
    ids.add('A' + next++)
  }
}

function describe({ name, description, effect, evidenceOnly }: Descriptor): Descriptor {
  return { name, description, effect, evidenceOnly }
}

class Pause extends Error {
  request: Question
  constructor(request: Question) {
    super(request.question)
    this.request = request
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 400) : '执行器未能返回结果。'
}

export function createEngine(config: Config) {
  const limits = { plans: 5, steps: 10, questions: 3, timeoutMs: 240_000, ...config.limits }
  for (const value of Object.values(limits)) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('运行预算应为非负整数。')
  }

  async function run(input: Wish, options: RunOptions = {}): Promise<Result> {
    if (!input.goal?.trim()) throw new Error('请提供目标。')
    const wish = Object.freeze({ goal: input.goal, material: input.material })
    const timeout = AbortSignal.timeout(limits.timeoutMs)
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
    const events: Event[] = []
    const answers: Answer[] = []
    const artifacts: Artifact[] = []
    const feedback: Observation[] = []
    const failures = new Set<string>()
    let revision: string | undefined
    let criteria: readonly string[] = []
    let stepsLeft = limits.steps

    function emit(event: Event) {
      signal.throwIfAborted()
      events.push(structuredClone(event))
      options.onEvent?.(structuredClone(event))
    }
    function record() { return { wish, criteria, answers, artifacts, events } }
    function state(): State {
      return { wish, criteria, answers: [...answers], artifacts: [...artifacts], feedback: [...feedback], stepsLeft, signal }
    }
    function blocked(reason: string): Result { return { ...record(), status: 'blocked', reason } }
    function observe(note: string, step?: Step) {
      const observation = { message: note, step }
      feedback.push(observation)
      emit({ type: 'feedback', observation })
    }
    async function ask(request: Question) {
      if (!request.question.trim()) throw new Error('追问缺少具体问题。')
      const known = answers.find(a => a.question === request.question)
      if (known) return known.answer
      emit({ type: 'question', request })
      if (answers.length >= limits.questions) throw new Pause(request)
      const answer = (await options.ask?.(request))?.trim()
      signal.throwIfAborted()
      if (!answer) throw new Pause(request)
      const reply = Object.freeze({ question: request.question, answer })
      answers.push(reply)
      emit({ type: 'answer', reply })
      return answer
    }

    async function solve(): Promise<Result> {
      for (let round = 0; round < limits.plans && stepsLeft > 0; round++) {
        signal.throwIfAborted()
        const discovered = await config.discover?.(state()) ?? []
        const tools = [...(config.capabilities ?? []), ...discovered]
        const names = new Set(tools.map(t => t.name))
        if (names.size !== tools.length) return blocked('能力名称重复，请检查宿主配置。')
        const available = tools.map(describe)
        emit({ type: 'inventory', tools: available })
        const plan = await config.designer.plan({ ...state(), available })
        signal.throwIfAborted()
        if (plan.kind === 'stop') return blocked(plan.reason)
        if (plan.kind === 'ask') {
          if (answers.some(a => a.question === plan.question)) {
            observe('相同问题已经回答。请使用用户补充的信息。')
          } else {
            await ask({ question: plan.question, options: plan.options })
          }
          continue
        }
        const problem = validatePlan(plan, state(), names)
        if (problem) {
          observe(problem)
          continue
        }
        // A later, easier plan cannot silently weaken the first acceptance criteria.
        if (!criteria.length) criteria = Object.freeze([...plan.criteria])
        emit({ type: 'plan', plan, firstId: artifacts.length + 1 })
        let complete = true
        for (const step of plan.steps) {
          signal.throwIfAborted()
          const tool = tools.find(item => item.name === step.use)!
          const id = 'A' + (artifacts.length + 1)
          const signature = JSON.stringify([step.use, step.instruction.trim(), step.inputs])
          stepsLeft--
          emit({ type: 'step', id, step })
          try {
            if (failures.has(signature)) throw new Error('相同步骤已经失败，请换用其他途径。')
            if (tool.effect !== 'local' && !await config.authorize?.(describe(tool), structuredClone(step))) {
              throw new Error('宿主未授权该调用，请改用已许可的能力，无法完成时说明缺口。')
            }
            signal.throwIfAborted()
            const inputs = step.inputs.map(key => key === 'M'
              ? { id: 'M', text: wish.material!, via: 'user', inputs: [] }
              : artifacts.find(item => item.id === key)!)
            const result = await tool.run({
              instruction: step.instruction, inputs: structuredClone(inputs), ask,
              answers: [...answers], wish: { goal: wish.goal }, criteria, revision, signal,
            })
            signal.throwIfAborted()
            const { text, data, references }: Output = typeof result === 'string' ? { text: result } : result
            if (!text?.trim()) throw new Error('未产生可用内容。')
            const artifact: Artifact = Object.freeze({
              id, via: tool.name, inputs: Object.freeze([...step.inputs]), text,
              data: structuredClone(data), references: structuredClone(references),
            })
            artifacts.push(artifact)
            emit({ type: 'artifact', artifact })
          } catch (error) {
            if (error instanceof Pause || signal.aborted) throw error
            failures.add(signature)
            observe(message(error), step)
            complete = false
            // Never run downstream nodes against a missing result.
            break
          }
        }
        if (!complete || !plan.deliver) continue
        const candidate = artifacts.at(-1)!
        if (tools.find(t => t.name === candidate.via)?.evidenceOnly) {
          observe(candidate.id + ' 是原始证据，请以它为输入完成用户要求的交付物。')
          continue
        }
        const inspection: Inspection = { ...state(), candidate, evidence: traceEvidence(artifacts, candidate) }
        const checks: Check[] = [...(await config.verify?.(inspection) ?? [])]
        if (checks.every(c => c.pass)) {
          const review = await config.designer.review(inspection, structuredClone(checks))
          if (!review.length) return blocked('评审没有返回结论。')
          checks.push(...review)
        }
        signal.throwIfAborted()
        emit({ type: 'review', id: candidate.id, checks })
        const failed = checks.filter(c => c.pass !== true)
        if (!failed.length) return { ...record(), status: 'completed', output: candidate }
        revision = failed.map(c => c.name + ' — ' + c.detail).join('；')
        observe('交付核验未通过。' + revision)
      }
      return blocked('已用完计划或执行步数。' + (feedback.at(-1)?.message ?? '尚未得到通过核验的成果。'))
    }

    // Third-party callbacks can ignore abort. Stop waiting even in that case.
    let onAbort: () => void
    const interrupted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      return await Promise.race([solve(), interrupted])
    } catch (error) {
      if (signal.aborted) {
        return { ...record(), status: 'cancelled', reason: timeout.aborted ? '任务超时。' : '任务已停止。' }
      }
      if (error instanceof Pause) return { ...record(), status: 'needs_input', request: error.request }
      return blocked(message(error))
    } finally {
      signal.removeEventListener('abort', onAbort!)
    }
  }

  return { run }
}

/** The user owns the goal. Additional answers never overwrite the original. */
export interface Wish {
  goal: string
  material?: string
}

export interface Question {
  question: string
  options?: readonly string[]
}

export interface Answer {
  question: string
  answer: string
}

export interface Reference {
  title: string
  url: string
  excerpt?: string
}

export interface Output {
  text: string
  /** Optional structured payload for downstream tools and host renderers. */
  data?: unknown
  references?: readonly Reference[]
}

export interface Artifact extends Output {
  id: string
  via: string
  inputs: readonly string[]
}

export interface Step {
  use: string
  instruction: string
  /** M = user material. A1, A2, ... = prior successful outputs in creation order. */
  inputs: readonly string[]
}

export interface Plan {
  kind: 'plan'
  approach: string
  criteria: readonly string[]
  steps: readonly Step[]
  /** False when the last result is an observation, not a proposed deliverable. */
  deliver: boolean
}

export type Proposal = Plan | ({ kind: 'ask' } & Question) | { kind: 'stop', reason: string }

export interface Check {
  name: string
  pass: boolean
  detail: string
}

export interface Descriptor {
  name: string
  description: string
  effect: 'local' | 'network' | 'external'
  evidenceOnly?: boolean
}

export interface Observation {
  step?: Step
  message: string
}

export interface State {
  wish: Readonly<Wish>
  answers: readonly Answer[]
  criteria: readonly string[]
  artifacts: readonly Artifact[]
  feedback: readonly Observation[]
  stepsLeft: number
  signal: AbortSignal
}

export interface Planning extends State {
  available: readonly Descriptor[]
}

export interface Inspection extends State {
  candidate: Artifact
  /** Only artifacts on the path to this candidate. */
  evidence: readonly Artifact[]
}

export interface Designer {
  plan(state: Planning): Promise<Proposal>
  review(state: Inspection, verified: readonly Check[]): Promise<Check[]>
}

export interface Invocation {
  wish: Readonly<Pick<Wish, 'goal'>>
  answers: readonly Answer[]
  criteria: readonly string[]
  revision?: string
  instruction: string
  inputs: readonly Artifact[]
  signal: AbortSignal
  ask(question: Question): Promise<string>
}

export interface Capability extends Descriptor {
  run(call: Invocation): Promise<Output | string> | Output | string
}

export type Verifier = (state: Inspection) => Check[] | Promise<Check[]>
export type Discovery = (state: State) => readonly Capability[] | Promise<readonly Capability[]>

export interface Config {
  designer: Designer
  capabilities?: readonly Capability[]
  discover?: Discovery
  verify?: Verifier
  /** Network and external actions require explicit host authorization. */
  authorize?: (capability: Descriptor, step: Step) => boolean | Promise<boolean>
  limits?: Partial<{ plans: number, steps: number, questions: number, timeoutMs: number }>
}

export type Event =
  | { type: 'inventory', tools: Descriptor[] }
  | { type: 'plan', plan: Plan, firstId: number }
  | { type: 'question', request: Question }
  | { type: 'answer', reply: Answer }
  | { type: 'step', id: string, step: Step }
  | { type: 'artifact', artifact: Artifact }
  | { type: 'feedback', observation: Observation }
  | { type: 'review', id: string, checks: Check[] }

export interface RunOptions {
  ask?: (question: Question) => Promise<string | undefined> | string | undefined
  onEvent?: (event: Event) => void
  signal?: AbortSignal
}

interface RecordOfWork {
  wish: Readonly<Wish>
  answers: readonly Answer[]
  criteria: readonly string[]
  artifacts: readonly Artifact[]
  events: readonly Event[]
}

export type Result = RecordOfWork & (
  | { status: 'completed', output: Artifact }
  | { status: 'needs_input', request: Question }
  | { status: 'blocked' | 'cancelled', reason: string }
)

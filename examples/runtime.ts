import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createEngine, type Inspection, type Wish } from '../src/index.ts'
import { aiDesigner, compatibleModel, writer } from '../src/ai.ts'
import { checkCitations, discoverReadme, evidenceLinks } from '../src/sources.ts'
import { aligned, analysisTools, comparison, verifySelection } from './analysis/index.ts'
import { library, publicSources, survey } from './research/index.ts'
import { notice, verifyWriting } from './writing/index.ts'

export const examples = {
  choose: { name: '比较录音笔', wish: comparison },
  agree: { name: '换一批数据', wish: aligned },
  research: { name: '研究导读', wish: survey },
  notice: { name: '改写通知', wish: notice },
} satisfies Record<string, { name: string, wish: Wish }>

const cached = existsSync('.local/models')
const local = 'http://127.0.0.1:14761/v1'
const url = process.env.IE_BASE_URL || (cached ? local : 'http://127.0.0.1:11434/v1')
const base = new URL(url)
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.protocol !== 'http:' ||
    base.username || base.password || base.search || base.hash) {
  throw Error('示例只连接本机 HTTP 模型服务。远程模型请在自己的宿主里显式配置。')
}

async function models(): Promise<string[] | undefined> {
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/models', { signal: AbortSignal.timeout(8000), redirect: 'error' })
    if (!r.ok) return
    const body = await r.json() as { data: { id: string }[] }
    return body.data.map(m => m.id).filter(id => !/[:\-]cloud\b/i.test(id))
  } catch { return }
}

// Only a project-local model cache opts into starting an isolated Ollama process.
export async function startLocal() {
  if (!cached || url !== local || await models() !== undefined) return
  const child = spawn('ollama', ['serve'], {
    windowsHide: true, stdio: 'ignore',
    env: { ...process.env, OLLAMA_HOST: base.host, OLLAMA_MODELS: resolve('.local/models'),
      OLLAMA_NO_CLOUD: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_CONTEXT_LENGTH: '16384' },
  })
  let failed = false
  child.once('error', () => { failed = true })
  child.unref()
  process.once('exit', () => { if (child.exitCode === null && !failed) child.kill() })
  for (let i = 0; i < 20 && !failed && child.exitCode === null; i++) {
    await delay(500)
    if (await models() !== undefined) return
  }
}

export async function status() {
  const list = await models()
  const id = process.env.IE_MODEL || list?.find(m => /^(ie-qwen:4b|qwen3:4b-instruct)/.test(m)) || list?.[0]
  return { ready: Boolean(id && list?.includes(id)), model: id ?? '', web: Boolean(process.env.IE_SEARCH_URL) }
}

export function verify(s: Inspection) {
  const checks = [...verifyWriting(s), ...verifySelection(s)]
  const wantsSource = /(?:链接|网址|引用来源|附来源|附出处|附上出处|\b(?:sources?|urls?|links?)\b)/i.test(s.wish.goal)
  const references = evidenceLinks(s)
  if (wantsSource || references.length || /https?:\/\//i.test(s.candidate.text)) {
    const count = /(?:两个|两篇|两项|2\s*[个篇]|two)\s*[^，。\n]{0,30}(?:论文|原始|文献|来源|研究|链接|sources|links)/i.test(s.wish.goal) ? 2 : 1
    checks.push(checkCitations(s, wantsSource ? count : 0))
  }
  return checks
}

export function localModel(id: string) {
  return compatibleModel(id, url)
}

export function makeEngine(id: string, online = false) {
  const model = localModel(id)
  const designer = aiDesigner(model)
  return createEngine({
    designer: {
      ...designer,
      async plan(state) {
        if (!online && /(?:请|帮我|需要|^)(?:联网(?:搜|查)|(?:查|搜|检索|查询|搜索)\s*(?:GitHub|全网|互联网))/i.test(state.wish.goal)) {
          return { kind: 'stop', reason: '这个目标明确要求在线查询。请打开“允许检索公开资料”，或在命令行加 --online。' }
        }
        return designer.plan(state)
      },
    },
    capabilities: [library(), ...(online ? publicSources(process.env.IE_SEARCH_URL) : [])],
    discover: async state => [
      ...analysisTools(state.wish.material),
      ...(online ? await discoverReadme(state) : []),
      writer(model, { description: '仅创作和编辑文字。不能代替数值比较或查询工具。需要实算或查证时，将对应工具产物作为输入。' }),
    ],
    authorize: tool => online && tool.effect === 'network',
    verify,
  })
}

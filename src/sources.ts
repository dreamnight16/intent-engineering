import { z } from 'zod'
import type { Capability, Check, Discovery, Inspection, Output, Reference } from './types.ts'

const agent = 'IntentEngineering/0.1 (https://github.com/dreamnight16/intent-engineering)'

async function get(url: URL, signal: AbortSignal, accept = 'application/json') {
  const response = await fetch(url, {
    headers: { Accept: accept, 'User-Agent': agent },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    redirect: 'error',
  })
  if (!response.ok) throw new Error(url.hostname + ' 返回 HTTP ' + response.status)
  return response
}

function describe(refs: Reference[]): Output {
  if (!refs.length) throw new Error('没有匹配的资料。尝试更短的关键词或另一个来源。')
  return { references: refs, text: refs.map(r => [r.title, r.url, r.excerpt].filter(Boolean).join('\n')).join('\n\n') }
}

function query(instruction: string) {
  // Some planners surround a short quoted query with prose. Never forward the wrapper.
  const quoted = [...instruction.matchAll(/['"“‘「]([^'"”’」\n]+)['"”’」]/g)]
  const term = (quoted.length === 1 ? quoted[0][1] : instruction).trim()
  if (!term || term.length > 120 || /[\r\n]/.test(term)) throw new Error('检索指令应是单行关键词，最多 120 字。')
  if (/[，。；]|^(请|检索|查找|搜索|使用)/.test(term)) throw new Error('只填查询词，去掉完整句子和工具指令。')
  return term
}

const papers = z.object({ message: z.object({ items: z.array(z.object({
  DOI: z.string(), title: z.array(z.string()).optional(), abstract: z.string().optional(),
  published: z.object({ 'date-parts': z.array(z.array(z.number())) }).optional(),
})) }) })

export const crossref: Capability = {
  name: 'papers', effect: 'network', evidenceOnly: true,
  description: '检索 Crossref 论文题录，返回标题、年份、DOI 和可用摘要。instruction 仅填英文论文主题关键词，inputs 为空。',
  async run({ instruction, signal }) {
    const url = new URL('https://api.crossref.org/works')
    url.search = new URLSearchParams({ 'query.bibliographic': query(instruction), rows: '5' }).toString()
    const { message } = papers.parse(await (await get(url, signal)).json())
    return describe(message.items.flatMap(paper => {
      if (!paper.title?.[0]) return []
      const year = paper.published?.['date-parts'][0]?.[0]
      const abstract = paper.abstract?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 550)
      return [{
        title: paper.title[0], url: 'https://doi.org/' + paper.DOI,
        excerpt: [year, abstract || '仅有题录，未读取正文'].filter(Boolean).join(' · '),
      }]
    }))
  },
}

const repos = z.object({ items: z.array(z.object({
  full_name: z.string(), html_url: z.string(), description: z.string().nullable(),
  pushed_at: z.string().nullable(), archived: z.boolean(), license: z.object({ spdx_id: z.string().nullable() }).nullable(),
})) })

export const github: Capability = {
  name: 'projects', effect: 'network', evidenceOnly: true,
  description: '发现 GitHub 公开仓库，提供用途、链接、许可和推送日期。instruction 仅填简短项目名或核心英文关键词，如 csv parser javascript。inputs=[]。需要读 README 可先观察结果再发现能力。',
  async run({ instruction, signal }) {
    const url = new URL('https://api.github.com/search/repositories')
    url.search = new URLSearchParams({ q: query(instruction), per_page: '5' }).toString()
    const data = repos.parse(await (await get(url, signal)).json())
    return describe(data.items.map(r => ({
      title: r.full_name, url: r.html_url,
      excerpt: [r.description?.slice(0, 330), r.license?.spdx_id ?? '未列明许可',
        r.archived ? '已归档' : '', '最近推送 ' + (r.pushed_at?.slice(0, 10) ?? '未知')].filter(Boolean).join(' · '),
    })))
  },
}

/** Only allow reading a repository actually found in this run, never an arbitrary URL. */
export const discoverReadme: Discovery = state => {
  const found = state.artifacts.filter(a => a.via === github.name).flatMap(a => a.references ?? [])
  if (!found.length) return []
  return [{
    name: 'readme', effect: 'network', evidenceOnly: true,
    description: '读取发现的仓库说明。instruction 只填一个 owner/repo，inputs 包含对应 projects 产物。可选 ' +
      found.map(r => r.title).join('、'),
    async run({ instruction, inputs, signal }) {
      const matches = inputs.filter(a => a.via === github.name).flatMap(a => a.references ?? [])
        .filter(r => instruction.includes(r.title))
      const ref = matches[0]
      const name = ref?.title
      if (matches.length !== 1 || !/^[\w.-]+\/[\w.-]+$/.test(name) || name.split('/').some(x => /^\.+$/.test(x))) {
        throw new Error('需要传入 projects 的结果及其中一个准确仓库名。')
      }
      const url = new URL('https://api.github.com/repos/' + name + '/readme')
      const readme = await (await get(url, signal, 'application/vnd.github.raw+json')).text()
      return describe([{ title: name + ' README', url: ref.url + '#readme', excerpt: readme.slice(0, 5500) }])
    },
  }]
}

export const mdn: Capability = {
  name: 'mdn', effect: 'network', evidenceOnly: true,
  description: '搜索 MDN Web 开发文档摘要和页面链接。instruction 只填 Web API 名称或英文关键词，inputs 为空。',
  async run({ instruction, signal }) {
    const url = new URL('https://developer.mozilla.org/api/v1/search')
    url.searchParams.set('q', query(instruction))
    const body = z.object({ documents: z.array(z.object({
      mdn_url: z.string(), title: z.string(), summary: z.string().nullish(),
    })) }).parse(await (await get(url, signal)).json())
    return describe(body.documents.slice(0, 4).map(item => ({
      title: item.title, url: url.origin + item.mdn_url, excerpt: item.summary?.slice(0, 500),
    })))
  },
}

/** The host supplies a trusted SearXNG instance with JSON responses enabled. */
export function webSearch(endpoint: string): Capability {
  return {
    name: 'web', effect: 'network', evidenceOnly: true,
    description: '在互联网上搜索公开网页摘要及链接。instruction 只填检索词，inputs 为空。',
    async run({ instruction, signal }) {
      const url = new URL(endpoint)
      url.searchParams.set('q', query(instruction))
      url.searchParams.set('format', 'json')
      const data = z.object({ results: z.array(z.object({
        title: z.string(), url: z.string(), content: z.string().nullish(),
      })) }).parse(await (await get(url, signal)).json())
      return describe(data.results.filter(r => /^https?:\/\//i.test(r.url)).slice(0, 5)
        .map(r => ({ title: r.title, url: r.url, excerpt: r.content?.slice(0, 600) })))
    },
  }
}

export function evidenceLinks(state: Inspection) {
  const sources = [...state.evidence, state.candidate].flatMap(a => a.references ?? [])
  return [...new Map(sources.map(s => [s.url, s])).values()]
}

/** Count distinct retrieved URLs actually cited. This does not check entailment. */
export function checkCitations(state: Inspection, minimum = 1): Check {
  const links = new Set(evidenceLinks(state).map(s => s.url))
  const original = [state.wish.goal, state.wish.material, ...state.answers.map(a => a.answer)].join('\n')
  for (const url of original.match(/https?:\/\/[^\s<>"'，。；：、）】]+/g) ?? []) links.add(url.replace(/[\]).,;!?]+$/g, ''))
  const cited = new Set((state.candidate.text.match(/https?:\/\/[^\s<>"'，。；：、）】]+/g) ?? [])
    .map(s => s.replace(/[\].,;!?]+$/g, '')).map(s => links.has(s) ? s : s.replace(/\)$/, '')))
  const unknown = [...cited].filter(s => !links.has(s))
  return {
    name: '引用来源', pass: !unknown.length && cited.size >= minimum,
    detail: unknown.length ? '以下链接不在本次证据中，请改为原始 URL。' + unknown.join('、')
      : '引用了 ' + cited.size + ' 个不同的已知链接，至少需要 ' + minimum + ' 个。',
  }
}

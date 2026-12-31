import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { z } from 'zod'
import { examples, makeEngine, startLocal, status } from '../runtime.ts'

interface StudioOptions {
  port?: number
  examples?: Record<string, { name: string, wish: { goal: string, material?: string }, replay?: boolean }>
  engine?: typeof makeEngine
  localOnly?: boolean
  hint?: string
}
const publicRoot = new URL('../../public/', import.meta.url)
const types: Record<string, string> = {
  html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml',
  ttf: 'font/ttf', woff2: 'font/woff2', json: 'application/json',
}
const input = z.object({
  goal: z.string().trim().min(1).max(3000), material: z.string().max(12000).optional(), online: z.boolean(),
}).strict()
const response = z.object({ id: z.uuid(), answer: z.string().trim().min(1).max(2000) }).strict()
const pending = new Map<string, (value: string) => void>()

function json(res: ServerResponse, code: number, value: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 100_000) throw new Error('内容过长。')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function stream(res: ServerResponse, request: z.infer<typeof input>, model: string, engine: typeof makeEngine) {
  const controller = new AbortController()
  const { signal } = controller
  const stop = () => controller.abort()
  res.once('close', stop)
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
  res.flushHeaders()
  function send(value: unknown) {
    if (!res.destroyed) res.write(JSON.stringify(value) + '\n')
  }
  const result = await engine(model, request.online).run({ goal: request.goal, material: request.material }, {
    signal,
    onEvent: send,
    ask: q => new Promise(resolve => {
      const id = crypto.randomUUID()
      const cancel = () => { pending.delete(id); resolve(undefined) }
      pending.set(id, answer => {
        pending.delete(id)
        signal.removeEventListener('abort', cancel)
        resolve(answer)
      })
      signal.addEventListener('abort', cancel, { once: true })
      send({ type: 'pause', id, request: q })
    }),
  })
  send({ type: 'finish', status: result.status,
    output: result.status === 'completed' ? result.output : undefined,
    reason: result.status === 'needs_input' ? result.request.question : 'reason' in result ? result.reason : undefined,
  })
  controller.abort()
  res.end()
}

export async function startStudio(options: StudioOptions = {}) {
  const port = options.port ?? Number(process.env.PORT || 4781)
  const origin = 'http://127.0.0.1:' + port
  const app = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    try {
      const allowed = ['127.0.0.1:' + port, 'localhost:' + port]
      if (!allowed.includes(req.headers.host ?? '') ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
        return json(res, 403, { error: '只允许本机同源访问。' })
      }
      const path = new URL(req.url ?? '/', origin).pathname
      if (req.method === 'POST') {
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') return json(res, 415, { error: '需要 JSON。' })
        const data = await body(req)
        if (path === '/api/answer') {
          const { id, answer } = response.parse(data)
          const resume = pending.get(id)
          if (!resume) return json(res, 409, { error: '提问已过期，请重新运行。' })
          resume(answer)
          return json(res, 200, { ok: true })
        }
        if (path === '/api/run') {
          const request = input.parse(data)
          const model = await status()
          if (!model.ready) return json(res, 503, { error: '本地模型没有就绪，请检查运行环境。' })
          if (options.localOnly) request.online = false
          await stream(res, request, model.model, options.engine ?? makeEngine)
          return
        }
      }
      if (req.method === 'GET') {
        if (path === '/api/status') return json(res, 200, { ...await status(), localOnly: options.localOnly, hint: options.hint })
        if (path === '/api/examples') return json(res, 200, options.examples ?? examples)
        const asset = path === '/' ? 'index.html' : path.slice(1)
        if (/^(?:index\.html|app\.(?:js|css)|records\/[a-z]+\.json|dndl\/[\w/-]+\.(?:css|js|svg|ttf|woff2))$/.test(asset)) {
          const data = await readFile(fileURLToPath(new URL(asset, publicRoot)))
          res.writeHead(200, { 'Content-Type': types[asset.split('.').at(-1)!] })
          return res.end(data)
        }
      }
      json(res, 404, { error: '找不到资源。' })
    } catch (error) {
      if (res.headersSent) return res.end()
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return json(res, 404, { error: '找不到资源。' })
      json(res, 400, { error: '请求有误，请检查目标和材料长度。' })
    }
  })
  await startLocal()
  return app.listen(port, '127.0.0.1', () => console.log('Intent Engineering  ' + origin))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await startStudio()

const $ = id => document.getElementById(id)
const editor = $('editor')
const icons = '/dndl/assets/icons.svg#i-'
const names = {
  compose: '撰写', compare: '比较数据', statistics: '统计', projects: 'GitHub 检索',
  library: '查阅本地文献', web: '搜索网页', papers: '查询论文', readme: '读取文档', mdn: 'MDN 检索',
}
let model = { ready: false }
let checkingModel = false
let demo = ''
let active
let pauseId
let run
let generation = 0

function el(tag, content, css) {
  const node = document.createElement(tag)
  if (content != null) node.textContent = content
  if (css) node.className = css
  return node
}

function state(text, kind, title) {
  $('state').className = 'dndl-status dndl-status--' + kind
  $('state').textContent = text
  $('headline').textContent = title
}

function error(text = '') {
  $('error').hidden = !text
  $('error').textContent = text
}

function controls() {
  const busy = Boolean(active)
  $('fields').disabled = busy
  for (const button of $('examples').querySelectorAll('button')) {
    button.disabled = busy
    button.setAttribute('aria-pressed', String(button.value === demo))
  }
  $('clear').disabled = busy
  $('start').hidden = busy
  $('cancel').hidden = !busy
  $('start').disabled = checkingModel
  $('refresh').disabled = checkingModel
  $('runLabel').textContent = checkingModel ? '正在检测本机模型…' : model.ready ? '运行任务' : '连接本地模型'
  $('online').closest('label').hidden = Boolean(model.localOnly)
  $('scope').textContent = $('online').checked
    ? '将向 GitHub、Crossref、MDN' + (model.web ? ' 或网页搜索服务' : '') + ' 发送检索词，请勿输入敏感内容。'
    : model.hint || '仅使用本机模型、已有材料和本地工具。'
}

function fresh() {
  generation++
  run = undefined
  pauseId = undefined
  $('question').hidden = true
  $('export').hidden = true
  $('log').hidden = true
  for (const id of ['answer', 'structured', 'sources', 'route', 'events', 'checks', 'provenance']) $(id).replaceChildren()
  $('empty').hidden = false
  $('empty').textContent = '运行后在这里查看成果。'
  $('events').append(el('p', '任务开始后会显示执行步骤。', 'dndl-meta'))
  $('checks').append(el('p', '尚无待核验的成果。', 'dndl-meta'))
  $('answerTab').click()
  state('待运行', 'idle', '还没有运行记录')
  error()
}

function timeline(title, text, detail) {
  const item = el('div', null, 'dndl-timeline__item')
  item.append(el('span', '', 'dndl-timeline__mark'), el('p', title, 'dndl-timeline__title'))
  if (text) item.append(el('p', text, 'dndl-timeline__text'))
  if (detail) {
    const expand = el('details')
    expand.append(el('summary', '查看内容'), el('div', detail, 'ie-text'))
    item.append(expand)
  }
  $('events').querySelector(':scope > .dndl-meta')?.remove()
  $('events').append(item)
}

function route(text) {
  if ($('route').childElementCount) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const use = document.createElementNS(svg.namespaceURI, 'use')
    use.setAttribute('href', icons + 'arrow-right')
    svg.setAttribute('aria-hidden', 'true')
    svg.append(use)
    $('route').append(svg)
  }
  $('route').append(el('span', text))
}

function criteria(items) {
  if (!items.length || $('checks').querySelector('ul')) return
  const list = el('ul', null, 'ie-summary')
  list.append(...items.map(text => el('li', text)))
  $('checks').replaceChildren(el('p', '规划时建议检查的内容', 'dndl-h4'), list)
}

function renderTable(data) {
  const wrap = el('div', null, 'dndl-table-wrap')
  const table = el('table', null, 'dndl-table')
  const head = table.createTHead().insertRow()
  head.append(el('th', '选项'))
  for (const column of data.metrics) head.append(el('th', column.name, 'dndl-num'))
  const body = table.createTBody()
  data.labels.forEach((name, index) => {
    const row = body.insertRow()
    if (data.winners.includes(name)) row.setAttribute('aria-selected', 'true')
    row.append(el('td', name))
    for (const column of data.metrics) row.append(el('td', column.values[index], 'dndl-num'))
  })
  wrap.append(table)
  $('structured').append(el('h3', data.title, 'dndl-h3'), el('p', data.reason, 'ie-text'), wrap)
}

function renderAnswer(output) {
  $('empty').hidden = true
  $('export').hidden = false
  $('answer').textContent = output.text
  const file = output.data?.file
  const downloadable = typeof file?.content === 'string' && typeof file.name === 'string'
    && /^[\p{L}\p{N}_ -]{1,64}\.(?:txt|md|csv|tsv|json|ics)$/u.test(file.name)
  $('save').lastChild.textContent = downloadable ? '保存 ' + file.name : '保存文本'
  $('save').onclick = () => downloadable ? download(file.name, file.content) : download('result.txt', output.text)
  $('answer').hidden = output.data?.kind === 'comparison'
  if ($('answer').hidden) renderTable(output.data)
  const seen = new Set()
  for (const event of run.events) {
    if (event.type !== 'artifact') continue
    for (const ref of event.artifact.references ?? []) {
      if (!/^https?:\/\//.test(ref.url) || !output.text.includes(ref.url) || seen.has(ref.url)) continue
      const link = el('a', ref.title + ' ↗', 'ie-source')
      link.href = ref.url
      link.target = '_blank'
      link.rel = 'noreferrer'
      $('sources').append(link)
      seen.add(ref.url)
    }
  }
}

function pause(event) {
  pauseId = event.id
  state('需要补充', 'warn', '有一项需要你决定')
  $('question').hidden = false
  $('query').textContent = event.request.question
  $('reply').value = ''
  $('options').replaceChildren()
  for (const choice of event.request.options ?? []) {
    const button = el('button', choice, 'dndl-btn dndl-btn--outline dndl-btn--lg')
    button.type = 'button'
    button.onclick = () => { $('reply').value = choice; $('question').requestSubmit() }
    $('options').append(button)
  }
  const first = $('options').firstChild || $('reply')
  first.focus()
}

function render(event) {
  if (event.type === 'pause') return pause(event)
  run.events.push(event)
  switch (event.type) {
    case 'inventory':
      timeline('可用能力', event.tools.map(t => names[t.name] ?? t.name).join('、'))
      break
    case 'plan':
      state('执行中', 'running', '已设计 ' + event.plan.steps.length + ' 个步骤')
      criteria(event.plan.criteria)
      timeline('执行方案', event.plan.approach, event.plan.steps.map((s, i) =>
        'A' + (event.firstId + i) + ' · ' + (names[s.use] ?? s.use) + '\n' + s.instruction).join('\n\n'))
      break
    case 'step': {
      const name = names[event.step.use] ?? event.step.use
      route(name)
      state('执行中', 'running', '正在' + name)
      const inputs = event.step.inputs.map(a => a === 'M' ? '用户材料' : a)
      timeline(event.id + ' · ' + name + (inputs.length ? ' ← ' + inputs.join('、') : ''), event.step.instruction)
      break
    }
    case 'artifact':
      timeline(event.artifact.id + ' · 产物', '', event.artifact.text)
      state('执行中', 'running', '正在检查结果')
      break
    case 'question':
      route('追问')
      timeline('向用户确认', event.request.question, event.request.options?.join('\n'))
      break
    case 'answer':
      timeline('用户补充', event.reply.answer)
      break
    case 'feedback':
      route('调整方案')
      timeline('调整依据', event.observation.message)
      state('调整中', 'warn', '根据结果重新设计方案')
      break
    case 'review':
      route('核验')
      $('checks').querySelector(':scope > .dndl-meta')?.remove()
      for (const check of event.checks) {
        const row = el('div', null, 'ie-review')
        row.append(el('span', event.id + ' · ' + check.name + (check.pass ? ' · 通过' : ' · 未通过'),
          'dndl-status dndl-status--' + (check.pass ? 'ok' : 'warn')), el('p', check.detail, 'dndl-meta'))
        $('checks').append(row)
      }
      timeline('核验 ' + event.id, event.checks.map(c => c.name + (c.pass ? '通过' : '未通过')).join('、'))
      break
    case 'finish':
      $('question').hidden = true
      $('log').hidden = false
      if (event.status === 'completed') {
        const question = run.events.find(e => e.type === 'question')
        const title = event.output.data?.kind === 'comparison'
          ? (question ? '确认偏好后选出结果' : event.output.data.agreed === false ? '已按指定标准比较' : '各项标准指向同一结果')
          : (run.replay ? '示例成果' : '已交付成果')
        state(run.replay ? '示例记录' : '已完成', 'ok', title)
        renderAnswer(event.output)
      } else {
        state(event.status === 'cancelled' ? '已停止' : '未完成', 'warn', '未交付成果')
        $('empty').textContent = event.reason
      }
      $('answerTab').click()
      break
  }
}

async function inspect() {
  if (checkingModel) return
  checkingModel = true
  controls()
  $('modelState').textContent = '正在检测本机模型…'
  try {
    const response = await fetch('/api/status')
    if (!response.ok) throw Error()
    model = await response.json()
    $('modelState').textContent = model.ready ? '已连接 · ' + model.model : '未找到可用的本机模型'
    $('modelLabel').textContent = model.ready ? model.model : '连接模型'
  } catch {
    model.ready = false
    $('modelLabel').textContent = '连接模型'
    $('modelState').textContent = '无法连接工作台服务，请先运行 npm start。'
  }
  checkingModel = false
  controls()
}

async function example(id, item) {
  fresh()
  demo = id
  $('goal').value = item.wish.goal
  $('material').value = item.wish.material ?? ''
  $('online').checked = false
  $('sourceLabel').textContent = '演示数据'
  counts()
  controls()
  const version = generation
  if (item.replay === false) return
  try {
    const response = await fetch('/records/' + id + '.json')
    if (!response.ok) throw Error()
    const record = await response.json()
    if (version !== generation || record.wish.goal !== item.wish.goal || record.wish.material !== item.wish.material) return
    run = { wish: item.wish, replay: true, model: record.model, events: [] }
    $('provenance').textContent = record.model + ' · 历史实跑'
    record.events.forEach(render)
  } catch {
    if (version === generation) $('empty').textContent = '可以编辑这份演示数据，再运行任务。'
  }
}

function counts() {
  $('materialCount').textContent = $('material').value.length.toLocaleString() + ' / 12,000'
}

function edited() {
  if (active) return
  if (run || demo) fresh()
  demo = ''
  $('sourceLabel').textContent = '本次输入'
  counts()
  controls()
}

async function post(url, data, signal) {
  const result = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal })
  if (!result.ok) throw Error((await result.json()).error || '请求失败。')
  return result
}

editor.onsubmit = async event => {
  event.preventDefault()
  if (active || checkingModel) return
  if (!model.ready) { $('model').click(); return }
  if (!$('goal').value.trim()) { error('请写下目标。'); $('goal').focus(); return }
  fresh()
  active = new AbortController()
  controls()
  const wish = { goal: $('goal').value.trim(), material: $('material').value, online: $('online').checked }
  run = { wish, replay: false, model: model.model, events: [] }
  $('provenance').textContent = model.model + ' · 本次运行'
  $('empty').textContent = '执行完成并通过核验后，将在这里显示成果。'
  state('执行中', 'running', '正在设计执行方案')
  $('traceTab').click()
  $('work').focus({ preventScroll: true })
  if (matchMedia('(max-width: 900px)').matches) $('work').scrollIntoView()
  try {
    const result = await post('/api/run', wish, active.signal)
    const reader = result.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()
      for (const line of lines) if (line) render(JSON.parse(line))
    }
    if (run.events.at(-1)?.type !== 'finish') throw Error('执行连接已中断，请检查服务后重试。')
  } catch (err) {
    const cancelled = active.signal.aborted
    render({ type: 'finish', status: cancelled ? 'cancelled' : 'blocked',
      reason: cancelled ? '你已停止任务。' : err.message })
  } finally {
    active = undefined
    pauseId = undefined
    controls()
  }
}

$('question').onsubmit = async event => {
  event.preventDefault()
  const answer = $('reply').value.trim()
  if (!answer || !pauseId) return
  const id = pauseId
  pauseId = undefined
  $('question').hidden = true
  state('执行中', 'running', '已收到补充，继续执行')
  try { await post('/api/answer', { id, answer }, active.signal) }
  catch (err) {
    if (active && !active.signal.aborted) {
      pauseId = id
      $('question').hidden = false
      error(err.message)
    }
  }
}

function download(name, text) {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = el('a')
  link.href = href
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

$('cancel').onclick = () => active?.abort()
$('refresh').onclick = inspect
$('clear').onclick = () => {
  fresh()
  editor.reset()
  demo = ''
  $('sourceLabel').textContent = '新任务'
  counts()
  controls()
  $('goal').focus()
}
$('log').onclick = () => download('run.intent.json', JSON.stringify(run, null, 2))
$('upload').onclick = () => $('file').click()
$('file').onchange = async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  if (file.size > 48000) { error('文件过大，请截取不超过 12,000 字符的部分。'); return }
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (content.length > 12000 || content.includes('\0')) throw Error()
    if (active) return
    $('material').value = content
    edited()
    $('material').focus()
  } catch { error('需要 12,000 字符以内的 UTF-8 文本。') }
}
for (const id of ['goal', 'material', 'online']) $(id).oninput = edited
fresh()
counts()
const catalog = await fetch('/api/examples').then(r => r.json())
for (const [id, item] of Object.entries(catalog)) {
  const button = el('button', item.name, 'dndl-btn dndl-btn--ghost')
  button.value = id
  button.onclick = () => example(id, item)
  $('examples').append(button)
}
const firstId = Object.keys(catalog)[0]
await Promise.all([inspect(), firstId ? example(firstId, catalog[firstId]) : undefined])

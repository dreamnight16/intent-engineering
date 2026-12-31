import { test, expect } from '@playwright/test'

test('waits for model status before offering to run or reconnect', async ({ page }) => {
  let resume!: () => void
  const pending = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/api/status', async route => {
    await pending
    await route.fulfill({ json: { ready: true, model: 'fixture' } })
  })
  await page.goto('/', { waitUntil: 'commit' })
  try {
    await page.locator('button[value="notice"]').click()
    await expect(page.locator('#start')).toBeDisabled()
    await expect(page.locator('#runLabel')).toHaveText('正在检测本机模型…')
  } finally {
    resume()
  }
  await expect(page.locator('#runLabel')).toHaveText('运行任务')
  await expect(page.locator('#start')).toBeEnabled()
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test('record, tabs, keyboard, file input and layout at ' + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport)
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()) })
    await page.goto('/')
    await expect(page.locator('#state')).toHaveText('示例记录')
    await expect(page.locator('#structured')).toContainText('青石')
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready
      return Array.from(document.fonts).filter(f => f.status === 'loaded').map(f => f.family)
    })
    expect(fonts).toEqual(expect.arrayContaining(['Noto Sans SC', 'Saira', 'IBM Plex Mono']))
    await page.locator('#model').click()
    await expect(page.locator('#environment')).toBeVisible()
    // Native focus restoration precedes the close event handled by DNDL.
    const dialog = await page.locator('#environment').evaluateHandle(node => ({
      closed: new Promise<void>(resolve => node.addEventListener('close', () => resolve(), { once: true })),
    }))
    await page.keyboard.press('Escape')
    await dialog.evaluate(state => state.closed)
    await expect(page.locator('#model')).toBeFocused()
    await page.locator('#answerTab').focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#trace')).toBeVisible()
    await expect(page.locator('#trace')).toContainText('用户补充')
    await page.keyboard.press('End')
    await expect(page.locator('#review')).toBeVisible()
    await expect(page.locator('#checks')).toContainText('实算结果')
    for (const [id, text] of [['agree', '云雀'], ['research', 'https://'], ['notice', '青禾厅']]) {
      await page.locator('button[value="' + id + '"]').click()
      await expect(page.locator('#delivery')).toContainText(text)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
    }
    const download = page.waitForEvent('download')
    await page.locator('#save').click()
    expect((await download).suggestedFilename()).toBe('result.txt')
    await page.locator('#clear').click()
    await expect(page.locator('#goal')).toHaveValue('')
    await expect(page.locator('#export')).toBeHidden()
    await page.locator('#file').setInputFiles({
      name: 'example.txt', mimeType: 'text/plain', buffer: Buffer.from('需要汇总的会议笔记'),
    })
    await expect(page.locator('#material')).toHaveValue('需要汇总的会议笔记')
    expect(errors).toEqual([])
  })
}

test('interrupted streaming never leaves a false completion or a stale prompt', async ({ page }) => {
  const fixture = { ready: true, model: 'fixture', web: false }
  await page.route('**/api/status', route => route.fulfill({ json: fixture }))
  await page.route('**/api/run', async route => {
    expect(route.request().postDataJSON().online).toBe(false)
    await route.fulfill({ contentType: 'application/x-ndjson', body: [
      { type: 'question', request: { question: '哪天？' } },
      { type: 'pause', id: 'x', request: { question: '哪天？', options: ['周一'] } },
    ].map(e => JSON.stringify(e)).join('\n') + '\n' })
  })
  await page.goto('/')
  await expect(page.locator('#modelLabel')).toHaveText('fixture')
  await page.locator('#start').click()
  await expect(page.locator('#empty')).toContainText('中断')
  await expect(page.locator('#export')).toBeHidden()
})

test('rejects foreign origins and prevents access to source, Git and local caches', async ({ request }) => {
  for (const path of ['/.git/config', '/src/ai.ts', '/.local/Modelfile', '/dndl/../package.json']) {
    expect((await request.get(path)).status()).toBe(404)
  }
  expect((await request.post('/api/run', { headers: { Origin: 'https://example.org' }, data: { goal: 'hi', online: false } })).status()).toBe(403)
  expect((await request.post('/api/run', { data: { goal: '', online: false } })).status()).toBe(400)
  expect((await request.post('/api/answer', { data: { id: crypto.randomUUID(), answer: 'yes' } })).status()).toBe(409)
})

test('a local-only host can supply a new task and a downloadable text artifact', async ({ page }) => {
  await page.route('**/api/status', route => route.fulfill({json:{ready:true,model:'fixture',localOnly:true}}))
  await page.route('**/api/examples', route => route.fulfill({
    json:{ notes:{ name:'摘要', wish:{goal:'整理一份纪要'}, replay:false } },
  }))
  await page.route('**/api/run', route => route.fulfill({
    contentType:'application/x-ndjson',
    body:JSON.stringify({type:'finish',status:'completed',output:{
      text:'纪要已生成。', data:{file:{name:'notes.md',content:'# 会议纪要'}},
    }})+'\n',
  }))
  await page.goto('/')
  await expect(page.locator('#goal')).toHaveValue('整理一份纪要')
  await expect(page.locator('#modelLabel')).toHaveText('fixture')
  await expect(page.locator('label.dndl-switch')).toBeHidden()
  await page.locator('#start').click()
  await expect(page.locator('#save')).toHaveText('保存 notes.md')
  const downloaded = page.waitForEvent('download')
  await page.locator('#save').click()
  expect((await downloaded).suggestedFilename()).toBe('notes.md')
})

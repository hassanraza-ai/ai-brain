import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const open = async (page: Page, tier = 32) => {
  await page.addInitScript(value => { localStorage.setItem('ai-brain-capacity-v1', String(value)) }, tier)
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Guided edit' })).toBeEnabled()
}
const score = '.scores .score-row.leading strong'

test('desktop teaches drawing, edits the real graph, undoes, and reloads checkpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await open(page)
  await expect(page.locator('.canvas-caption')).toHaveText('32 hidden')
  await expect(page.locator('.score-row.leading')).toContainText('Circle')
  if (process.env.AI_BRAIN_SCREENSHOTS) await page.screenshot({ path: '/tmp/ai-brain-desktop.png', fullPage: true })
  const before = await page.locator(score).innerText()
  await page.getByRole('button', { name: 'Guided edit' }).click()
  const weight = page.getByRole('spinbutton', { name: 'Weight' })
  const original = Number(await weight.inputValue())
  await weight.fill(original > 0 ? '-16' : '16')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.locator('.scores')).toContainText('Pinned / current')
  await expect.poll(async () => (await page.locator(score).innerText()).split('/ ').at(-1)).not.toBe(before)
  await page.getByRole('button', { name: 'Undo edit' }).click()
  await expect.poll(async () => (await page.locator(score).innerText()).split('/ ').at(-1)).toBe(before)
  await page.getByRole('button', { name: 'Add neuron' }).click()
  await expect(page.locator('.canvas-caption')).toHaveText('33 hidden')
  await page.getByRole('button', { name: 'Guided edit' }).click()
  await page.getByRole('button', { name: 'Clear comparison' }).click()
  await page.getByRole('textbox', { name: 'New drawing label' }).fill('My shape')
  await page.getByRole('button', { name: 'Add drawing label' }).click()
  await expect(page.getByRole('combobox', { name: 'Correct label' })).toHaveValue('3')
  const drawLine = async () => {
    const pad = page.getByRole('img', { name: 'Drawing pad' })
    await pad.scrollIntoViewIfNeeded()
    const box = (await pad.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.25)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.67, box.y + box.height * 0.75, { steps: 12 })
    await page.mouse.up()
  }
  await drawLine()
  await page.getByRole('button', { name: 'Teach example' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '32')
  await expect(page.locator('.score-row.leading')).toContainText('My shape')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Guided edit' })).toBeEnabled()
  await drawLine()
  await expect(page.locator('.score-row.leading')).toContainText('My shape')
  await expect(page.locator('.canvas-caption')).toHaveText('33 hidden')
  expect(errors).toEqual([])
})

test('touch layout selects a graph layer, records a move, and replays the starter', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL:
    process.env.AI_BRAIN_URL || 'http://localhost:4173/' })
  try {
    const page = await context.newPage()
    await open(page, 128)
    await expect(page.locator('.canvas-caption')).toHaveText('128 hidden')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    if (process.env.AI_BRAIN_SCREENSHOTS) await page.screenshot({ path: '/tmp/ai-brain-mobile.png', fullPage: true })
    const canvas = page.getByRole('img', { name: /Neural network/ })
    await canvas.scrollIntoViewIfNeeded()
    const box = (await canvas.boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.52)
    await expect(page.getByText('Hidden detail')).toBeVisible()
    await page.getByRole('button', { name: 'Agent playground' }).tap()
    await page.getByRole('button', { name: 'Right', exact: true }).tap()
    await expect(page.getByText('1,966 training examples', { exact: false })).toBeVisible()
    await page.getByRole('combobox', { name: 'Map' }).selectOption('2')
    await page.getByRole('button', { name: 'Pin baseline' }).tap()
    await expect(page.getByText('Pinned goal reached', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Run brain' }).tap()
    await expect(page.getByText('Goal reached · 12 steps · 0 collisions', { exact: true })).toBeVisible()
  } finally { await context.close() }
})

test('CSV trains under a device-sized brain and settings export and reopen it', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Numeric patterns' }).click()
  await page.locator('input[accept*=".csv"]').setInputFiles({ name: 'patterns.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Value,Class\n-3,Left\n-2,Left\n-1,Left\n1,Right\n2,Right\n3,Right') })
  await page.getByRole('button', { name: 'Load dataset' }).click()
  await expect(page.getByText(/4 training examples · 2 held out/)).toBeVisible()
  await page.getByRole('button', { name: 'Train brain' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '200')
  await expect(page.getByText('Held-out accuracy')).toContainText('100%')
  await page.getByRole('button', { name: 'Brain settings' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export brain' }).click()
  const artifact = await (await download).path()
  await page.getByRole('button', { name: 'New starter brain' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Input A' })).toBeVisible()
  await page.getByRole('button', { name: 'Brain settings' }).click()
  await page.locator('input[accept=".json,application/json"]').setInputFiles(artifact)
  await expect(page.getByRole('spinbutton', { name: 'Value' })).toBeVisible()
})

test('interrupted training resumes from a complete IndexedDB checkpoint', async ({ page, context }) => {
  await open(page)
  await page.getByRole('button', { name: 'Numeric patterns' }).click()
  await page.getByRole('button', { name: 'Untrained XOR' }).click()
  await expect(page.getByText(/0 batches completed/)).toBeVisible()
  await page.getByRole('button', { name: 'Train brain' }).click()
  let saved = 0
  await expect.poll(async () => {
    saved = Number(await page.getByRole('progressbar').getAttribute('value'))
    return saved
  }, { intervals: [15, 25, 40] }).toBeGreaterThan(0)
  if (saved >= 200) throw new Error('Training finished before the interruption.')
  // Closing the tab terminates its worker immediately. Reload can keep it alive until the next response.
  await page.close()
  const reopened = await context.newPage()
  await open(reopened)
  await reopened.getByRole('button', { name: 'Numeric patterns' }).click()
  const info = await reopened.getByText(/batches completed/).innerText()
  const recovered = Number(info.match(/(\d+) batches completed/)?.[1])
  expect(recovered).toBeGreaterThanOrEqual(saved)
  expect(recovered).toBeLessThan(200)
})

test('stale tabs preserve their copy without overwriting a newer graph checkpoint', async ({ page, context }) => {
  await open(page)
  const second = await context.newPage()
  await open(second)
  await page.getByRole('button', { name: 'Add neuron' }).click()
  await expect(page.locator('.canvas-caption')).toHaveText('33 hidden')
  await second.getByRole('button', { name: 'Add neuron' }).click()
  await expect(second.getByText(/Another tab saved changes/)).toBeVisible()
  await second.getByRole('button', { name: 'Add neuron' }).click()
  await expect(second.locator('.canvas-caption')).toHaveText('34 hidden')
  await page.reload()
  await expect(page.locator('.canvas-caption')).toHaveText('33 hidden')
})

test('a clean visit calibrates and saves the measured device tier', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Guided edit' })).toBeEnabled()
  const tier = await page.evaluate(() => Number(localStorage.getItem('ai-brain-capacity-v1')))
  expect([32, 128, 512, 2048]).toContain(tier)
  await expect(page.locator('.canvas-caption')).toHaveText(tier.toLocaleString('en-US') + ' hidden')
  await page.getByRole('button', { name: 'Brain settings' }).click()
  await page.getByRole('combobox', { name: 'New brain capacity' }).selectOption('32')
  await page.getByRole('button', { name: 'New starter brain' }).click()
  await expect(page.locator('.canvas-caption')).toHaveText('32 hidden')
})

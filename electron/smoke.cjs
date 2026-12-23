const { _electron: electron, expect } = require('@playwright/test')
const { mkdtemp, rm, stat } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

async function main() {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'artiling-desktop-'))
  const launch = () => electron.launch({
    args: ['.', '--smoke-test'],
    env: { ...process.env, ARTILING_TEST_USER_DATA: profile },
  })
  let instance
  try {
    instance = await launch()
    console.log('Launched Electron')
    let page = await instance.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await expect(page.getByRole('heading', { name: 'Start a sink design.' })).toBeVisible()
    await page.getByRole('button', { name: /Start new design/ }).click()
    console.log('Opened designer')
    await page.getByRole('button', { name: /Vanity & extras/ }).click()
    await page.getByRole('switch', { name: /Wall to wall/ }).check()
    await expect(page.getByRole('switch', { name: /Left & right upstands/ })).toBeChecked()
    await page.getByRole('textbox', { name: 'Upstand height', exact: true }).fill('300')
    await page.getByRole('textbox', { name: 'Upstand height', exact: true }).blur()
    await expect.poll(async () => JSON.parse(await page.evaluate(() => localStorage.getItem('artiling-sink-draft-v1'))).backUpstandHeight).toBe(300)
    const draft = JSON.parse(await page.evaluate(() => localStorage.getItem('artiling-sink-draft-v1')))
    expect(draft.wallToWall).toBe(true)
    expect(draft.sideUpstandsEnabled).toBe(true)
    expect(draft.backUpstandHeight).toBe(300)
    await page.getByRole('tab', { name: /Axonometric/i }).click()
    await expect(page.locator('.drawing-stage [aria-label="Side upstand"]')).toHaveCount(2)
    await page.screenshot({ path: 'wall-to-wall-drawing.png' })
    await expect(page.locator('.drawing-stage svg').first()).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Saved designs (1)' })).toBeVisible()
    const snapshot = await page.evaluate(() => localStorage.getItem('artiling-sink-designs-v1'))
    expect(JSON.parse(snapshot)).toHaveLength(1)
    console.log('Saved design')
    // Redirect native export dialogs only inside this isolated test instance.
    await instance.evaluate(({ session }, target) => {
      globalThis.artilingTestDownloads = []
      session.defaultSession.on('will-download', (_event, item) => {
        const name = item.getFilename()
        item.setSavePath(`${target}/${name}`)
        item.once('done', (_done, state) => globalThis.artilingTestDownloads.push({ name, state }))
      })
    }, profile)
    console.log('Configured export checks')
    for (const [label, extension] of [['Current view SVG', 'svg'], ['Current view PNG', 'png'], ['Client sheet PDF', 'pdf']]) {
      await page.locator('.export-menu summary').click()
      await page.getByRole('button', { name: label }).click()
      await expect.poll(() => instance.evaluate(() => globalThis.artilingTestDownloads.filter(file => file.state === 'completed').map(file => file.name)), { timeout: 20000 }).toContainEqual(expect.stringMatching(new RegExp(`\\.${extension}$`)))
      const name = await instance.evaluate((_electron, extension) => globalThis.artilingTestDownloads.find(file => file.name.endsWith(`.${extension}`)).name, extension)
      await expect.poll(async () => {
        try { return (await stat(path.join(profile, name))).size } catch { return 0 }
      }, { timeout: 20000 }).toBeGreaterThan(100)
      console.log(`Exported ${extension}`)
    }
    await page.getByRole('tab', { name: '3D', exact: true }).click()
    await expect(page.locator('.drawing-stage canvas')).toBeVisible({ timeout: 30000 })
    await expect.poll(() => page.locator('.drawing-stage canvas').evaluate(canvas => canvas.width)).toBeGreaterThan(0)
    const dimensions = page.getByRole('button', { name: 'Dimensions', exact: true })
    const drawingLines = page.getByRole('button', { name: 'Drawing lines', exact: true })
    const perspective = page.getByRole('button', { name: 'perspective', exact: true })
    const labels = page.locator('.view-3d-dimensions text')
    await drawingLines.click()
    await expect(drawingLines).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => labels.count()).toBeGreaterThanOrEqual(3)
    await expect.poll(() => labels.count()).toBeLessThanOrEqual(5)
    await expect(page.locator('[data-dimension="Overall width"] text')).toHaveText('800 mm')
    await expect(page.locator('[data-dimension="Overall width"] path')).toHaveCount(2)
    const canvas = page.locator('.drawing-stage canvas')
    const initialImage = await canvas.evaluate(el => el.toDataURL())
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2 + 45, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => canvas.evaluate(el => el.toDataURL())).not.toBe(initialImage)
    const rotated = await canvas.evaluate(el => el.toDataURL())
    await perspective.click()
    await expect.poll(() => labels.count()).toBeGreaterThanOrEqual(3)
    await expect.poll(() => canvas.evaluate(el => el.toDataURL())).not.toBe(rotated)
    await dimensions.click()
    await expect(labels).toHaveCount(0)
    await expect(drawingLines).toHaveAttribute('aria-pressed', 'true')
    await dimensions.click()
    await expect.poll(() => labels.count()).toBeGreaterThanOrEqual(3)
    await page.getByRole('button', { name: 'realistic', exact: true }).click()
    await page.waitForTimeout(3000)
    await page.screenshot({ path: 'wall-to-wall-3d.png' })
    await page.getByRole('switch', { name: /Wall to wall/ }).uncheck()
    await page.getByRole('switch', { name: /Wall to wall/ }).check()
    await expect.poll(async () => JSON.parse(await page.evaluate(() => localStorage.getItem('artiling-sink-draft-v1'))).wallToWall).toBe(true)
    expect(errors).toEqual([])
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    await instance.close()
    instance = await launch()
    page = await instance.firstWindow()
    await expect(page.getByRole('button', { name: 'Saved designs (1)' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('artiling-sink-designs-v1'))).toBe(snapshot)
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('artiling-sink-draft-v1'))).wallToWall).toBe(true)
    console.log('Desktop smoke passed: launch, drawings, save, SVG/PNG/PDF, 3D, sandbox, persistence after restart.')
  } catch (error) {
    console.error(error)
    throw error
  } finally {
    if (instance) {
      const timer = setTimeout(() => instance.process().kill(), 5000)
      await instance.close().catch(() => {})
      clearTimeout(timer)
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

import { expect, test, type Page } from '@playwright/test'

/** Records errors and any request that leaves our own site. */
function watch(page: Page) {
  const outside: string[] = []
  const errors: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.protocol.startsWith('http') && url.host !== 'localhost:5290') outside.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return { outside, errors }
}

const verdict = (page: Page) => page.getByRole('status', { name: 'Trip verdict' })
const follow = (page: Page) => page.getByRole('button', { name: 'Follow vehicle' })

test('landing page leads to a planned trip without contacting other sites', async ({ page }) => {
  const seen = watch(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sit on the shady side.' })).toBeVisible()
  await page.getByRole('link', { name: /Naga City.*Legazpi City/ }).click()
  await expect(page).toHaveURL(/\/plan\//)
  await expect(verdict(page)).toContainText(/Sit|Best:|Sunny|Any seat|No sun/)
  await expect(follow(page)).toBeEnabled({ timeout: 20_000 })
  await page.waitForTimeout(2000)
  expect(seen.outside).toEqual([])
  expect(seen.errors).toEqual([])
})

test('searching, choosing a seat and playing the trip', async ({ page }) => {
  const seen = watch(page)
  await page.goto('/plan/')
  const boxes = page.getByRole('combobox')
  await boxes.nth(0).fill('daraga')
  await page.keyboard.press('Enter')
  await boxes.nth(1).fill('tabaco')
  await page.keyboard.press('Enter')
  await expect(verdict(page)).toBeVisible()
  await expect(follow(page)).toBeEnabled({ timeout: 20_000 })

  const slider = page.getByRole('slider')
  const before = Number(await slider.inputValue())
  const max = Number(await slider.getAttribute('max'))
  await page.getByRole('button', { name: /^Play/ }).click()
  await page.waitForTimeout(4000)
  const after = Number(await slider.inputValue())
  expect((after - before) / max).toBeGreaterThan(0.08)
  expect((after - before) / max).toBeLessThan(0.3)
  expect(seen.errors).toEqual([])
})

for (const vehicle of ['car', 'van', 'jeepney', 'bus']) {
  test(`${vehicle} trip on a phone fits the screen`, async ({ page }) => {
    const seen = watch(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`/plan/?from=Legazpi%20City&to=Sorsogon%20City&vehicle=${vehicle}`)
    await expect(verdict(page)).toBeVisible()
    await expect(follow(page)).toBeEnabled({ timeout: 20_000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `test-results/phone-${vehicle}.png` })
    expect(seen.errors).toEqual([])
  })
}

test('a small phone gets a long time slider and no empty space below the planner', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/plan/')
  await expect(page.getByRole('heading', { name: 'Where are you headed?' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Bus', exact: true })).toBeChecked()
  await page.goto('/plan/?from=Naga%20City&to=Caramoan&vehicle=bus')
  const slider = page.getByRole('slider', { name: 'Trip timeline' })
  await expect(slider).toBeVisible()
  expect((await slider.boundingBox())!.width).toBeGreaterThan(170)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
})

test('Mayon hides the late sun between Legazpi and Tabaco', async ({ page }) => {
  await page.goto('/plan/')
  await page.locator('input[type=date]').fill('2026-12-29')
  await page.locator('input[type=time]').fill('16:20')
  for (const [box, name] of [[0, 'Legazpi City'], [1, 'Tabaco City']] as const) {
    await page.getByRole('combobox').nth(box).fill(name)
    await page.getByRole('option').first().click()
  }
  await expect(page.getByText(/^Mountains hide the sun for about \d+ min$/)).toBeVisible()
  const slider = page.getByRole('slider', { name: 'Trip timeline' })
  const hidden = page.getByText(/: sun behind a mountain$/)
  await slider.focus()
  for (let i = 0; i < 10 && !(await hidden.isVisible()); i++) {
    await page.keyboard.press('Shift+ArrowRight')
    await page.waitForTimeout(1100)
  }
  await expect(hidden).toBeVisible()
  await page.screenshot({ path: 'test-results/mountain.png' })
})

test('the roof view shows the sun angle until the map is moved by hand', async ({ page }) => {
  const seen = watch(page)
  await page.goto('/plan/?from=Naga%20City&to=Caramoan&vehicle=bus')
  const roof = page.getByRole('button', { name: 'Sun view from the roof' })
  await expect(roof).toBeEnabled({ timeout: 20_000 })
  await roof.click()
  await expect(roof).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Sun angle' })).toContainText(/high|Night/)
  await page.waitForTimeout(2500)
  await page.mouse.move(800, 400)
  await page.mouse.down()
  await page.mouse.move(700, 430, { steps: 5 })
  await page.mouse.up()
  await expect(roof).toHaveAttribute('aria-pressed', 'false')
  expect(seen.errors).toEqual([])
  expect(seen.outside).toEqual([])
})

test('the phone sheet slides between its heights', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/plan/?from=Naga%20City&to=Caramoan&vehicle=bus')
  await expect(verdict(page)).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Trip planner controls' })
  const height = async () => Math.round((await panel.boundingBox())!.height)
  await expect.poll(height).toBe(Math.round(844 * 0.46))
  const drag = async (to: number) => {
    const grip = (await panel.getByRole('button').first().boundingBox())!
    await page.mouse.move(195, grip.y + 14)
    await page.mouse.down()
    await page.mouse.move(195, to, { steps: 12 })
    await page.waitForTimeout(120)
    await page.mouse.move(195, to)
    await page.mouse.up()
  }
  await drag(90)
  await expect.poll(height).toBe(Math.round(844 * 0.92))
  await drag(700)
  await expect.poll(height).toBe(156)
  await page.getByRole('button', { name: 'Change this trip' }).click()
  await expect.poll(height).toBe(Math.round(844 * 0.92))
  await expect(page.getByRole('combobox').first()).toBeVisible()
})

test('missing road data gives a clear message', async ({ page }) => {
  await page.route('**/map/roads.pack.gz*', (r) => r.fulfill({ status: 404 }))
  await page.goto('/plan/?from=Naga%20City&to=Goa&vehicle=car')
  await expect(page.getByText('The road map did not load.')).toBeVisible()
})

for (const width of [1280, 375]) {
  test(`you can go between the home page and the planner at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/')
    await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Plan a trip' }).click()
    await expect(page).toHaveURL(/\/plan\/$/)
    await page.screenshot({ path: `test-results/nav-plan-${width}.png` })
    await page.getByRole('link', { name: /^Home$|home page$/ }).filter({ visible: true }).click()
    await expect(page.getByRole('heading', { name: 'Sit on the shady side.' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `test-results/nav-home-${width}.png` })
  })
}

test('the bus interior follows the chosen seat and the time', async ({ page }) => {
  const seen = watch(page)
  await page.setViewportSize({ width: 375, height: 900 })
  await page.goto('/plan/?from=Naga%20City&to=Caramoan&vehicle=bus')
  await expect(page.getByText('Buses on this route: Florencia and MRR')).toBeVisible()
  const cabin = page.getByRole('region', { name: 'Inside the bus' })
  await cabin.scrollIntoViewIfNeeded()
  await expect(cabin.getByRole('radio', { name: 'My seat' })).toBeChecked()
  await expect(cabin.getByText('Best overall')).toHaveCSS('opacity', '1')

  await page.getByLabel(/^Back bench, right of centre/).first().click()
  await expect(cabin.getByText('You', { exact: true })).toHaveCSS('opacity', '1')
  await page.waitForTimeout(1200)
  await cabin.screenshot({ path: 'test-results/bus-back-bench.png' })

  const line = cabin.locator('p').first()
  await expect(line).toHaveText(/AM|PM|No sun now/)
  const before = await line.textContent()
  await page.getByRole('slider').first().focus()
  for (let i = 0; i < 5; i++) await page.keyboard.press('PageUp')
  await expect(line).not.toHaveText(before!)

  await cabin.getByRole('radio', { name: 'Whole bus' }).click()
  await expect(cabin.getByRole('radio', { name: 'Whole bus' })).toBeChecked()
  await page.waitForTimeout(500)
  await cabin.screenshot({ path: 'test-results/bus-whole.png' })
  expect(seen.errors).toEqual([])
})

for (const width of [1280, 375]) {
  test(`a walk in Goa names the shady side at ${width}px`, async ({ page }) => {
    const seen = watch(page)
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/plan/')
    await page.locator('input[type=date]').fill('2026-12-29')
    await page.locator('input[type=time]').fill('15:30')
    await page.getByRole('radio', { name: 'Walk', exact: true }).check({ force: true })
    await page.screenshot({ path: `test-results/walk-form-${width}.png` })
    for (const [box, name] of [[0, 'Partido State University'], [1, 'Goa Integrated Central Terminal']] as const) {
      await page.getByRole('combobox').nth(box).fill(name)
      await page.getByRole('option').first().click()
    }
    await expect(verdict(page)).toContainText(/min on foot, with \d+ min in the sun/)
    await expect(page.getByRole('heading', { name: 'Which side to walk on' })).toBeAttached()
    await expect(page.getByText(/^(Left|Right) side of Burgos Street$/).first()).toBeAttached()
    await expect(page.getByText(/Shade in Goa is estimated from [\d,]+ mapped buildings/)).toBeAttached()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    expect(seen.errors).toEqual([])
    expect(seen.outside).toEqual([])
  })
}

test('a walk without shade data says so, and a very long one is refused', async ({ page }) => {
  await page.goto('/plan/?from=Goa&to=Tigaon&vehicle=walk')
  await expect(page.getByText(/both places are in the same town/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Which side to walk on' })).toHaveCount(0)
  await page.goto('/plan/?from=Naga%20City&to=Caramoan&vehicle=walk')
  await expect(page.getByText(/too far to walk/i)).toBeVisible()
})

for (const [width, height] of [[1892, 940], [1000, 700], [800, 1000], [740, 360], [375, 812]]) {
  test(`the home page sun slider keeps its size at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/?t=8')
    const slider = page.getByRole('slider', { name: 'Move the sun' })
    await expect(slider).toHaveValue('480')
    await page.evaluate(() => document.fonts.ready)
    for (const way of ['Driving north', 'Driving south']) {
      await page.getByRole('button', { name: way }).click()
      const sizes = await slider.evaluate(async (el: HTMLInputElement) => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        const seen = new Set<string>()
        for (let m = 360; m <= 1080; m += 5) {
          set.call(el, String(m))
          el.dispatchEvent(new Event('input', { bubbles: true }))
          await new Promise((done) => setTimeout(done))
          const { left, width, top } = el.getBoundingClientRect()
          seen.add([left, width, top + scrollY].map(Math.round).join())
        }
        return [...seen]
      })
      expect(sizes).toHaveLength(1)
    }

    // Holding the mouse still near sunset must not move the time
    const box = (await slider.boundingBox())!
    expect(box.width).toBeGreaterThan(150)
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
    await page.mouse.down()
    let last = 720
    for (let share = 0.5; share <= 0.99; share += 0.01) {
      await page.mouse.move(box.x + box.width * share, box.y + box.height / 2)
      const now = Number(await slider.inputValue())
      expect(now).toBeGreaterThanOrEqual(last - 5)
      expect(now - last).toBeLessThanOrEqual(20)
      last = now
    }
    await page.mouse.up()
  })
}
